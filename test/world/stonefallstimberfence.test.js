import test from 'node:test';
import assert from 'node:assert/strict';
import { classicModels, HAS_ARENA2 } from '../arena1Data.mjs';
import { localAabb } from '../../src/render/frustum.js';
import { rayTriangles } from '../../src/scenes/poiHost.js';
import { weatheredTownFence } from '../../src/world/weatheredTownFence.js';
import { STONEFALLS_ARCHIVE, STONEFALLS_MATERIAL } from '../../src/world/tamriel/stonefallsMaterials.js';
import { isStonefallsTimberFence, stonefallsTimberFence } from '../../src/world/tamriel/stonefallsTimberFence.js';

const real = { skip: !HAS_ARENA2 && 'ARENA2_PATH not set' };
const wood = STONEFALLS_MATERIAL['fence-oak'],
  cut = STONEFALLS_MATERIAL['fence-endgrain'];
const hit = (mesh, origin, dir) => rayTriangles(origin, dir, mesh.positions, mesh.indices, 4);

test('only the stockades, two-rail runs and freestanding post use the regional joinery', () => {
  for (let id = 41200; id <= 41208; id++) assert.equal(isStonefallsTimberFence(id), true);
  assert.ok(isStonefallsTimberFence(41901));
  assert.equal(stonefallsTimberFence(41209, {}), null);
  assert.equal(stonefallsTimberFence(41901, null), null);
});

test(
  'both runtime source meshes keep their original fence bounds and receive longitudinal timber and cut end grain',
  real,
  () => {
    const get = classicModels();
    for (const id of [41200, 41201, 41202, 41203, 41204, 41205, 41206, 41207, 41208, 41901]) {
      const native = get(id);
      for (const src of new Set([native, weatheredTownFence(id, native)])) {
        const bounds = localAabb(src.positions),
          positions = src.positions.slice();
        const visual = stonefallsTimberFence(id, src, 1);
        assert.deepEqual(src.positions, positions);
        assert.deepEqual(localAabb(visual.positions), bounds);
        assert.ok(visual.uvs.every(Number.isFinite));
        assert.deepEqual(
          visual.subMeshes.map((s) => s.textureArchive),
          [STONEFALLS_ARCHIVE, STONEFALLS_ARCHIVE],
        );
        assert.deepEqual(
          visual.subMeshes.map((s) => s.textureRecord),
          [wood, cut],
        );
        assert.ok(visual.indices.length / 3 <= (id === 41901 ? 44 : id >= 41206 ? 100 : 230));
        // Changing the selected timber keeps the original location and openings.
        for (const variation of [0, 2, 3]) {
          const other = stonefallsTimberFence(id, src, variation);
          assert.deepEqual(localAabb(other.positions), bounds);
          assert.notDeepEqual(other.uvs, visual.uvs);
        }
      }
    }
  },
);

test(
  'opaque panels span their proper local axis, and rail joints preserve the open yard between the two rails',
  real,
  () => {
    const get = classicModels();
    for (const id of [41200, 41201, 41202, 41203, 41204, 41205]) {
      const m = stonefallsTimberFence(id, get(id)),
        b = localAabb(m.positions),
        along = id <= 41202 ? 0 : 2,
        cross = id <= 41202 ? 2 : 0;
      for (let i = 1; i < 64; i++) {
        const s = b[along] + 0.23 + ((b[along + 3] - b[along] - 0.46) * i) / 64;
        for (const sign of [-1, 1]) {
          const o = [0, 0.05, 0],
            n = [0, 0, 0];
          o[along] = s;
          o[cross] = sign;
          n[cross] = -sign;
          assert.notEqual(hit(m, o, n), null, 'closed board joint on ' + id);
        }
      }
    }
    for (const id of [41206, 41207, 41208]) {
      const src = get(id),
        m = stonefallsTimberFence(id, src),
        post = [];
      for (let i = 0; i < src.positions.length; i += 3) if (src.positions[i] > 0.005) post.push(src.positions[i + 2]);
      const z = (Math.min(...post) + Math.max(...post)) / 2;
      for (const sign of [-1, 1]) {
        const ray = [-sign, 0, 0];
        assert.equal(hit(m, [sign, 0.02, 0], ray), null);
        for (const y of [-0.42, 0.48]) assert.notEqual(hit(m, [sign, y, 0], ray), null);
        assert.notEqual(hit(m, [sign, 0.02, z], ray), null);
      }
      // Both terminal grain and long faces are visible: local Z must follow U
      // at 2.4m per repeat, independently on each side of the upper/lower rail.
      let metricEdges = 0;
      for (const group of m.subMeshes.filter((g) => g.textureRecord === wood)) {
        for (let k = group.startIndex; k < group.startIndex + 3 * group.primitiveCount; k += 3)
          for (let e = 0; e < 3; e++) {
            const a = m.indices[k + e],
              b = m.indices[k + ((e + 1) % 3)];
            const dz = m.positions[3 * b + 2] - m.positions[3 * a + 2];
            if (Math.abs(dz) < 2) continue;
            assert.ok(Math.abs(m.uvs[2 * b] - m.uvs[2 * a] - dz / 2.4) < 0.00001);
            metricEdges++;
          }
      }
      assert.ok(metricEdges >= 12);
    }
  },
);
