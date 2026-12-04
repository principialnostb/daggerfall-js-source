import test from 'node:test';
import assert from 'node:assert/strict';
import { classicModels, HAS_ARENA2 } from '../arena1Data.mjs';
import { rayTriangles } from '../../src/scenes/poiHost.js';
import { MeshBuilder } from '../../src/world/detStandIns.js';
import { identity, multiply, trs } from '../../src/world/mat4.js';
import { chimneyCapsByLot, stonefallsChimneys } from '../../src/world/tamriel/stonefallsChimneys.js';
import { buildStonefallsExterior } from '../../src/world/tamriel/stonefallsGeometry.js';
import {
  STONEFALLS_ARCHIVE,
  STONEFALLS_MATERIAL,
  stonefallsFinish,
} from '../../src/world/tamriel/stonefallsMaterials.js';

function indicesFor(model, record) {
  const group = model.subMeshes.find((g) => g.textureArchive === STONEFALLS_ARCHIVE && g.textureRecord === record);
  return model.indices.subarray(group.startIndex, group.startIndex + 3 * group.primitiveCount);
}

test('recorded hearths on a ridge are seated on a continuous pitch even when the lot is rotated', () => {
  const builder = new MeshBuilder(),
    slate = [STONEFALLS_ARCHIVE, stonefallsFinish(0).slate];
  for (const sign of [-1, 1]) {
    builder.quad(slate, [0, 2, -3], [3 * sign, 0, -3], [3 * sign, 0, 3], [0, 2, 3], [sign * 2, 3, 0]);
  }
  const roof = builder.build(),
    lot = trs(8, 1, 16, 0, 90, 0);
  const placements = [0, -1.7].map((z) => ({
    modelIdNum: 45077,
    recordIndex: 2,
    matrix: multiply(lot, trs(0, 0, z, 0, 0, 0)),
  }));
  placements.push({ ...placements[0], modelIdNum: 45076 }, { ...placements[0], recordIndex: undefined });
  const caps = chimneyCapsByLot(placements).get(2);
  assert.equal(caps.length, 2);
  const model = stonefallsChimneys(roof, lot, caps, 0),
    brick = indicesFor(model, STONEFALLS_MATERIAL['kiln-brick']);
  const pos = model.positions;
  for (const [j, z] of [0, -1.7].entries()) {
    const side = Array.from(brick.subarray(j * 24, (j + 1) * 24));
    const xs = side.map((k) => pos[3 * k]),
      zs = side.map((k) => pos[3 * k + 2]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
      cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const at = (x, z) =>
      Math.min(...side.filter((k) => pos[3 * k] === x && pos[3 * k + 2] === z).map((k) => pos[3 * k + 1]));
    const left = at(Math.min(...xs), Math.min(...zs)),
      right = at(Math.max(...xs), Math.min(...zs));
    assert.ok(Math.hypot(cx, cz - z) < 1.1, 'stack stays over the original hearth');
    for (let i = 0; i <= 12; i++)
      for (let k = 0; k <= 12; k++) {
        const x = cx + 0.58 * (i / 12 - 0.5),
          queryZ = cz + 0.58 * (k / 12 - 0.5);
        const hit = rayTriangles([x, 10, queryZ], [0, -1, 0], roof.positions, roof.indices, 12);
        assert.notEqual(hit, null);
        const bottom = left + ((right - left) * i) / 12;
        assert.ok(
          Math.abs(bottom - (10 - hit) - 0.085) < 0.002,
          'flashing follows the pitch under the entire brickwork',
        );
      }
  }
});

test(
  'the adjacent hearths on the 203 rear pitch share a masonry shaft centred between the two recorded axes',
  { skip: !HAS_ARENA2 },
  () => {
    const native = classicModels()(203);
    for (let variant = 0; variant < 6; variant++) {
      const roof = buildStonefallsExterior(native, { variant });
      const cap = (x, z) => trs(x, 3.25, z, 0, 0, 0);
      const stack = stonefallsChimneys(roof, identity(), [cap(1.6, 8), cap(3, 7.6)], variant);
      const coping = indicesFor(stack, STONEFALLS_MATERIAL.sill);
      assert.equal(coping.length, 72, 'one coping for the two RESIAS06 hearths');
      const xs = Array.from(coping, (k) => stack.positions[3 * k]),
        zs = Array.from(coping, (k) => stack.positions[3 * k + 2]);
      assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 2.3) < 1e-5);
      assert.ok(Math.abs((Math.min(...zs) + Math.max(...zs)) / 2 - 7.8) < 1e-5);
      const down = (x) => rayTriangles([x, 12, 7.8], [0, -1, 0], stack.positions, stack.indices, 12);
      const divider = down(2.3);
      for (const x of [2.2, 2.4])
        assert.ok(Math.abs(down(x) - divider - 0.111) < 1e-5, 'two open channels under one coping');
    }
  },
);

test('two nearby hearths on different wings keep separate shafts', () => {
  const builder = new MeshBuilder(),
    slate = [STONEFALLS_ARCHIVE, stonefallsFinish(0).slate];
  for (const [x0, x1] of [
    [-2, -0.12],
    [0.12, 2],
  ]) {
    builder.quad(slate, [x0, 3, -2], [x1, 3, -2], [x1, 3, 2], [x0, 3, 2], [0, 1, 0]);
  }
  const roof = builder.build(),
    caps = [-0.75, 0.75].map((x) => trs(x, 2, 0, 0, 0, 0));
  const stack = stonefallsChimneys(roof, identity(), caps, 0);
  assert.equal(indicesFor(stack, STONEFALLS_MATERIAL.sill).length, 144, 'the gap between roofs separates the wings');
});

test('the 332 cottage and both hearths of 340 keep their glazing clear on all storeys', { skip: !HAS_ARENA2 }, () => {
  const classic = classicModels();
  // CLOTAS02.RMB, records 0 and 5. The old chimney breasts crossed these
  // openings, including the lowest row several metres below the original cap.
  for (const [id, caps, windows] of [
    [332, [[-2.6, -1.4]], [[-3.2, 1.89, -0.8, -1, 0]]],
    [
      340,
      [
        [7.4, -1.6],
        [-2.4, 5.6],
      ],
      [
        ...[1.89, 5.115, 8.332].flatMap((y) => [-2.4, -0.8].map((z) => [8, y, z, 1, 0])),
        [-2.386, 1.89, 6.4, 0, 1],
        [-2.386, 5.115, 6.4, 0, 1],
      ],
    ],
  ]) {
    const native = classic(id);
    for (const variant of [0, 4]) {
      const house = buildStonefallsExterior(native, { variant });
      const glass = indicesFor(house, stonefallsFinish(variant).glass);
      const stack = stonefallsChimneys(
        house,
        identity(),
        caps.map(([x, z]) => trs(x, 0, z, 0, 0, 0)),
        variant,
      );
      assert.ok(stack);
      assert.equal(
        indicesFor(stack, STONEFALLS_MATERIAL.sill).length,
        72 * caps.length,
        'distant hearths retain their outlets',
      );
      for (const [x, y, z, dx, dz] of windows)
        for (const across of [-0.24, 0, 0.24]) {
          const origin = [x + dx * 2 + dz * across, y, z + dz * 2 - dx * across],
            dir = [-dx, 0, -dz];
          const pane = rayTriangles(origin, dir, house.positions, glass, 2.4);
          assert.notEqual(pane, null, 'expected glass at ' + origin);
          assert.equal(
            rayTriangles(origin, dir, house.positions, house.indices, 2.4),
            pane,
            'facade covers pane at ' + origin,
          );
          assert.equal(
            rayTriangles(origin, dir, stack.positions, stack.indices, pane),
            null,
            'hearth covers pane at ' + origin,
          );
        }
    }
  }
});
