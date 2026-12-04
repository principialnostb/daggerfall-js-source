import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classicModels, HAS_ARENA2 } from '../arena1Data.mjs';
import { stonefallsMasonryFence } from '../../src/world/tamriel/stonefallsBoundaryWall.js';
import { STONEFALLS_ARCHIVE, STONEFALLS_MATERIAL as mat } from '../../src/world/tamriel/stonefallsMaterials.js';
import { cross, sub, dot } from '../../src/world/tamriel/stonefallsGeometryMesh.js';
import { townFabricModel, townFabricModelSliced } from '../../src/world/urban/townFabricModel.js';
import { rayTriangles } from '../../src/scenes/poiHost.js';

function surface(mesh, check = false) {
  const { indices, positions, normals } = mesh;
  const seen = new Set();
  let total = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = Array.from(indices.subarray(i, i + 3), (id) =>
      Array.from(positions.subarray(id * 3, id * 3 + 3)),
    );
    const normal = cross(sub(b, a), sub(c, a)),
      area = Math.hypot(...normal) / 2;
    if (check) {
      assert.ok(area > 1e-8, 'triangle has visible area');
      assert.ok(dot(normal, normals.subarray(indices[i] * 3, indices[i] * 3 + 3)) > area * 1.99, 'outward unit normal');
      const key = [a, b, c]
        .map((p) => p.join(','))
        .sort()
        .join(';');
      assert.ok(!seen.has(key), 'one face per surface');
      seen.add(key);
    }
    total += area;
  }
  return total;
}

test(
  'stone and coping follow the full native fence surface including both sides of the gateway in model 520',
  { skip: !HAS_ARENA2 && 'ARENA2_PATH not set' },
  () => {
    const classic = classicModels();
    for (const id of [517, 518, 520, 21104, 21107]) {
      const native = classic(id),
        stone = stonefallsMasonryFence(id, native);
      assert.ok(stone.uvs.every(Number.isFinite));
      assert.ok(stone.subMeshes.every((s) => s.textureArchive === STONEFALLS_ARCHIVE));
      assert.ok(Math.abs(surface(native) - surface(stone, true)) < 0.00004, 'same surface on ' + id);
      if (id !== 520) continue;
      for (const sign of [-1, 1])
        for (const z of [-5, 0.94, 0.96, 1.53, 2.19, 2.22, 5.75])
          for (const h of [0.1, 0.35, 0.72, 0.89]) {
            const origin = [sign, h, z],
              d = [-sign, 0, 0];
            const cast = (m) => rayTriangles(origin, d, m.positions, m.indices, 2);
            assert.ok(Math.abs((cast(stone) ?? 3) - (cast(native) ?? 3)) < 1e-6);
          }
    }
    assert.equal(stonefallsMasonryFence(41200, classic(41200)), null, 'timber panel keeps its own builder');
  },
);

test('the town fabric seats two copings on one mitre and leaves a passage between capped gate pillars', async () => {
  const W = 9,
    H = 9,
    edge = (x, z, dir) => ({ inner: x + W * z, dir });
  const plan = {
    W,
    H,
    kind: new Uint8Array(W * H),
    under: new Uint8Array(W * H),
    props: [],
    walls: [],
    fences: [edge(2, 2, 1), edge(2, 3, 1), edge(2, 2, 3), edge(3, 2, 3), edge(6, 2, 3)],
    gates: [edge(4, 2, 3), edge(5, 2, 3)],
  };
  const regional = townFabricModel(plan, 'ochre', { stonefallsFences: true });
  assert.deepEqual(regional, await townFabricModelSliced(plan, 'ochre', { stonefallsFences: true }, () => {}));
  assert.ok(townFabricModel(plan, 'ochre').subMeshes.every((s) => s.textureArchive !== STONEFALLS_ARCHIVE));
  assert.ok(regional.subMeshes.some((s) => s.textureRecord === mat['moss-plinth']));
  assert.ok(regional.subMeshes.some((s) => s.textureRecord === mat['terrace-flags']));
  assert.ok(surface(regional, true) > 0);
  const top = (x, z) => 3 - rayTriangles([x, 3, z], [0, -1, 0], regional.positions, regional.indices, 3);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.00001, `${a} vs ${b}`);
  // Sample the outside and inside of the L just to either side of the mitre.
  for (const [x, z] of [
    [3.09, 3.1],
    [3.1, 3.09],
    [3.3, 3.31],
    [3.31, 3.3],
  ])
    near(top(x, z), 1.58);
  near(top(6.4, 3.2), 1.9);
  near(top(9.6, 3.2), 1.9);
  for (const x of [6.69, 8, 9.31])
    assert.equal(rayTriangles([x, 1, 1], [0, 0, 1], regional.positions, regional.indices, 6), null);
});
