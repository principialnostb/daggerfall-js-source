import assert from 'node:assert/strict';
import test from 'node:test';
import { classicModels, HAS_ARENA2 } from '../arena1Data.mjs';
import { rayTriangles } from '../../src/scenes/poiHost.js';
import { buildStonefallsExterior } from '../../src/world/tamriel/stonefallsGeometry.js';
import { StonefallsMesh, unit } from '../../src/world/tamriel/stonefallsGeometryMesh.js';
import { facadeBasis, dressWindow } from '../../src/world/tamriel/stonefallsGeometryOpenings.js';
import { dressWallCourses, PLINTH_TOP } from '../../src/world/tamriel/stonefallsWallCourses.js';
import { STONEFALLS_MATERIAL as mat, stonefallsFinish } from '../../src/world/tamriel/stonefallsMaterials.js';
import { archMasonry } from '../../src/world/tamriel/stonefallsWindowArch.js';

const roomyLot = { positions: [-8, 0, -8, 8, 7, 8] };
function first(mesh, from, dir) {
  let hit = null;
  for (const sm of mesh.subMeshes) {
    const indices = mesh.indices.subarray(sm.startIndex, sm.startIndex + 3 * sm.primitiveCount);
    const distance = rayTriangles(from, dir, mesh.positions, indices, hit?.distance ?? 1);
    if (distance !== null) hit = { record: sm.textureRecord, distance };
  }
  return hit;
}

test(
  'model 202 seats both corners of its door wing on a continuous coping in the final lot',
  { skip: !HAS_ARENA2 },
  () => {
    const model = buildStonefallsExterior(classicModels()(202)),
      finish = stonefallsFinish(0);
    for (const z of [-7.262, -0.862]) {
      const hit = first(model, [2.462, 1.3, z], [0, -1, 0]);
      assert.equal(hit?.record, finish.sill);
      assert.ok(Math.abs(1.3 - hit.distance - PLINTH_TOP) < 0.001);
    }
    for (const [h, z, depth, record] of [
      [0.23, -1.2, 0.099, finish.foundation],
      [0.49, -1.2, 0.118, finish.sill],
      [0.68, -1.2, 0, finish.wall],
      [0.23, -2.36, 0.075, finish.wood],
      [0.23, -3.1, -0.045, finish.door],
    ]) {
      const hit = first(model, [2.9, h, z], [-1, 0, 0]);
      assert.equal(hit?.record, record);
      assert.ok(Math.abs(0.5 - hit.distance - depth) < 0.002);
    }
  },
);

test(
  'model 340 turns its floor courses at wall corners and leaves the gable above the attic windows clear',
  { skip: !HAS_ARENA2 },
  () => {
    const model = buildStonefallsExterior(classicModels()(340), { variant: 1 }),
      finish = stonefallsFinish(1);
    for (const height of [3.13, 6.35]) assert.equal(first(model, [8.5, height, 0.09], [-1, 0, 0])?.record, finish.sill);
    assert.equal(first(model, [8.5, 9.58, 0.09], [-1, 0, 0])?.record, finish.wall);
  },
);

test('a continuous battered footing supports outward quoins, wraps inside returns, and stops at both jambs', () => {
  const plan = [
    [0, 0],
    [4, 0],
    [4, 2],
    [2, 2],
    [2, 4],
    [0, 4],
  ];
  const walls = plan.map(([x, z], i) => {
    const [u, v] = plan[(i + 1) % plan.length];
    return {
      archive: 112,
      record: 0,
      normal: unit([v - z, 0, x - u]),
      points: [
        [x, 0, z],
        [u, 0, v],
        [u, 3, v],
        [x, 3, z],
      ],
    };
  });
  const layouts = new Map(walls.map((wall) => [wall, { basis: facadeBasis(wall), lights: [] }]));
  const door = {
    archive: 74,
    record: 0,
    normal: [0, 0, -1],
    points: [
      [1, 0, 0],
      [2, 0, 0],
      [2, 2, 0],
      [1, 2, 0],
    ],
  };
  const finish = stonefallsFinish(0),
    mesh = new StonefallsMesh();
  dressWallCourses(mesh, walls, [...walls, door], layouts, finish, 156);
  const model = mesh.finish(roomyLot);
  for (const [x, z] of [
    [-0.065, -0.065],
    [2.065, 2.065],
  ]) {
    const hit = first(model, [x, 1, z], [0, -1, 0]);
    assert.equal(hit?.record, finish.sill);
    assert.ok(Math.abs(hit.distance - (1 - PLINTH_TOP)) < 0.001);
  }
  for (const x of [0.9, 2.1]) {
    const hit = first(model, [x, 0.25, -0.6], [0, 0, 1]);
    assert.equal(hit?.record, finish.foundation);
    assert.ok(0.6 - hit.distance > 0.09);
  }
  for (const x of [0.95, 1.5, 2.05]) assert.equal(first(model, [x, 0.25, -0.6], [0, 0, 1]), null);
  const jambEnd = first(model, [1, 0.25, -0.06], [-1, 0, 0]);
  assert.equal(jambEnd?.record, finish.stone);
  assert.ok(Math.abs(jambEnd.distance - 0.082) < 0.001);
});

test('the recessed arch follows its glass head, carries both jambs and leaves a mortar joint between sills', () => {
  const finish = stonefallsFinish(3),
    mesh = new StonefallsMesh();
  const basis = facadeBasis({ normal: [0, 0, 1], points: [[0, 0, 0]] });
  const a = { l: -0.8, r: 0.8, sill: 1, head: 2.1, rise: 0.55, rightWing: 0.08 };
  const b = { ...a, l: 0.986, r: 2.586, leftWing: 0.08 };
  for (const light of [a, b]) dressWindow(mesh, basis, light, finish, finish.wall, () => [0, 0], false);
  const model = mesh.finish(roomyLot);
  const at = (s, h) => first(model, [s, h, 0.5], [0, 0, -1]);
  const angle = Math.PI / 14;
  assert.equal(at(0.8 * 0.991 * Math.cos(angle), 1.55 + 0.55 * 0.991 * Math.sin(angle))?.record, finish.glass);
  for (const s of [-0.84, 0.84]) assert.equal(at(s, 1.3)?.record, finish.quoin);
  for (const s of [0.87, 0.916]) assert.equal(at(s, 0.95)?.record, finish.sill);
  assert.equal(at(0.893, 0.95), null);
});

test('brick and rubble windows have individually raked beds, a crowned key, and a clear native light', () => {
  const light = { l: -0.7, r: 0.7, sill: 0.9, head: 1.9, rise: 0.51 };
  const basis = facadeBasis({ normal: [0, 0, 1], points: [[0, 0, 0]] });
  for (const [variant, wall] of [
    [0, mat.limewash],
    [2, mat['kiln-brick']],
    [1, mat.fieldstone],
  ]) {
    const finish = stonefallsFinish(variant),
      mesh = new StonefallsMesh(),
      style = archMasonry(wall, finish, light);
    dressWindow(mesh, basis, light, finish, wall, () => [0, 0], false);
    const model = mesh.finish(roomyLot);
    const at = (theta, radial = 0) => {
      const s = (0.7 + radial) * Math.cos(theta),
        h = 1.39 + (0.51 + radial) * Math.sin(theta);
      return first(model, [s, h, 0.5], [0, 0, -1]);
    };
    const nearest = [];
    for (let i = 0; i < style.stones; i++) {
      const theta = ((i + 0.5) * Math.PI) / style.stones;
      const hit = at(theta, 0.07);
      assert.equal(hit?.record, i === (style.stones - 1) / 2 ? style.key : style.stone);
      nearest.push(hit.distance);
      if (i) {
        const seam = at((i * Math.PI) / style.stones, 0.07);
        assert.equal(seam?.record, finish.quoin);
        const recess = seam.distance - hit.distance;
        assert.ok(recess > 0.014 && recess < 0.058, 'raked mortar between neighbouring wedge faces');
      }
      assert.equal(at(theta, -0.025)?.record, finish.glass);
    }
    const key = (style.stones - 1) / 2;
    assert.ok(nearest[key] + 0.005 < Math.min(nearest[key - 1], nearest[key + 1]));
    assert.equal(at(Math.PI / 2, 0.165)?.record, style.key);
  }
  assert.equal(archMasonry(mat['wattle-render'], stonefallsFinish(4), light), null);
  assert.equal(archMasonry(mat.fieldstone, stonefallsFinish(1), { ...light, l: -0.24, r: 0.24 }), null);
  assert.equal(archMasonry(mat.fieldstone, stonefallsFinish(1), { ...light, sill: 4.1, head: 5.1 }), null);
});
