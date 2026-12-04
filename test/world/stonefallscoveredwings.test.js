import test from 'node:test';
import assert from 'node:assert/strict';
import { classicModels, HAS_ARENA2 } from '../arena1Data.mjs';
import { rayTriangles } from '../../src/scenes/poiHost.js';
import { nativeFaces } from '../../src/world/tamriel/stonefallsGeometryMesh.js';
import { buildStonefallsExterior, buildStonefallsPaintExterior } from '../../src/world/tamriel/stonefallsGeometry.js';
import { planCoveredWings } from '../../src/world/tamriel/stonefallsCoveredWings.js';

const probe = (mesh, x, y, z, dir, range) => rayTriangles([x, y, z], dir, mesh.positions, mesh.indices, range);
test('a free-standing awning, ground floor and parapet caps retain their native faces', () => {
  const surface = (height, record) => ({
    archive: 171,
    record,
    normal: [0, 1, 0],
    points: [
      [-2, height, -2],
      [2, height, -2],
      [2, height, 2],
      [-2, height, 2],
    ],
  });
  const mock = [surface(0, 3), surface(3.225, 3), { ...surface(4.4, 0), archive: 9 }];
  assert.equal(planCoveredWings(mock).replaced.size, 0);
});

test(
  '463 roofs all three sides of its lower storey, including in the home painter and collision',
  { skip: !HAS_ARENA2 },
  () => {
    const native = classicModels()(463),
      faces = [...nativeFaces(native)],
      plan = planCoveredWings(faces, native.doors);
    assert.deepEqual(
      [...plan.replaced].map((f) => [f.archive, f.record]),
      Array.from({ length: 5 }, () => [171, 3]),
    );
    assert.ok(plan.surfaces.some((s) => s.kind === 'flashing'));
    const house = buildStonefallsExterior(native),
      paint = buildStonefallsPaintExterior(native);
    for (const [x, z] of [
      [-5, 0],
      [3, 7.3],
      [-0.8, -8.6],
    ]) {
      const origin = 8,
        collision = probe(house.roofCollision, x, origin, z, [0, -1, 0], 8);
      assert.ok(collision !== null && origin - collision > 3.9, 'visible pitched wing at ' + [x, z]);
      assert.ok(
        Math.abs(probe(paint, x, origin, z, [0, -1, 0], 8) - collision) < 0.055,
        'paint follows the solid slope',
      );
      assert.ok(
        Math.abs(probe(house, x, origin, z, [0, -1, 0], 8) - collision) < 0.14,
        'tile course or ridge cap on solid slope',
      );
      assert.equal(
        probe(house.baseCollision, x, 3.8, z, [0, -1, 0], 1),
        null,
        'old wall-chart roof removed from the body',
      );
    }
    assert.equal(
      probe(house.roofCollision, 1, 5, 0, [0, -1, 0], 3),
      null,
      'wing does not close across the taller main house',
    );
  },
);

test(
  'existing pitched cover, battlements and raised door landings survive roof classification',
  { skip: !HAS_ARENA2 },
  () => {
    const classic = classicModels();
    for (const id of [240, 340]) {
      const house = classic(id);
      assert.equal(
        planCoveredWings([...nativeFaces(house)], house.doors).replaced.size,
        0,
        'deck already sheltered on ' + id,
      );
    }
    const keep = classic(462),
      castle = planCoveredWings([...nativeFaces(keep)], keep.doors);
    assert.deepEqual(new Set([...castle.replaced].map((f) => f.archive + ':' + f.record)), new Set(['9:4']));
    for (const id of [108, 419]) {
      const native = classic(id),
        model = buildStonefallsExterior(native);
      for (const d of native.doors.filter((d) => d.vert1.y > 2)) {
        const { x: dx, z: dz } = d.normal,
          x = (d.vert1.x + d.vert2.x) / 2 + 1.05 * dx,
          z = (d.vert1.z + d.vert2.z) / 2 + 1.05 * dz,
          base = d.vert1.y;
        assert.ok(
          Math.abs(probe(model.roofCollision, x, base + 0.3, z, [0, -1, 0], 1) - 0.35) < 0.012,
          'native doorstep landing',
        );
        for (const h of [0.2, 1, 1.9]) {
          assert.equal(
            probe(model.roofCollision, x, base + h, z, [-dx, 0, -dz], 1.1),
            null,
            'approach under door canopy on ' + id,
          );
        }
      }
    }
  },
);
