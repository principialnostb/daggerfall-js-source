import test from 'node:test';
import assert from 'node:assert/strict';
import { classicModels, HAS_ARENA2 } from '../arena1Data.mjs';
import { rayTriangles } from '../../src/scenes/poiHost.js';
import { buildStonefallsExterior, buildStonefallsPaintExterior } from '../../src/world/tamriel/stonefallsGeometry.js';
import { nativeFaces, StonefallsMesh } from '../../src/world/tamriel/stonefallsGeometryMesh.js';
import { planStonefallsRoof } from '../../src/world/tamriel/stonefallsRoofPlan.js';
import { coverRoof } from '../../src/world/tamriel/stonefallsGeometryRoof.js';
import { eaveBoards, finishEave, vergeCharts } from '../../src/world/tamriel/stonefallsEaves.js';
import { stonefallsFinish } from '../../src/world/tamriel/stonefallsMaterials.js';
import { mergeRoofSheets, roofJoints } from '../../src/world/tamriel/stonefallsRoofCourses.js';

function height(mesh, x, z, from = 50) {
  const distance = rayTriangles([x, from, z], [0, -1, 0], mesh.positions, mesh.indices, 50);
  return distance === null ? null : from - distance;
}

function frontHit(mesh, origin, dir, max) {
  const indices = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = mesh.indices[i] * 3;
    if (mesh.normals[a] * dir[0] + mesh.normals[a + 1] * dir[1] + mesh.normals[a + 2] * dir[2] < -0.00001)
      indices.push(...mesh.indices.subarray(i, i + 3));
  }
  return rayTriangles(origin, dir, mesh.positions, indices, max);
}

test(
  'the 202 and 203 gables meet the soffit, with clear ground below the removed folded hems',
  { skip: !HAS_ARENA2 },
  () => {
    const classic = classicModels();
    for (const id of [202, 203]) {
      const native = classic(id),
        model = buildStonefallsExterior(native, { variant: 3 });
      assert.ok(height(native, -4.45, -9) > 4);
      for (const shape of [model, model.baseCollision, model.roofCollision])
        assert.equal(height(shape, -4.45, -9), null, 'no ghost eave on ' + id);
      assert.ok(height(model.roofCollision, -2.4, -9.1) > 8.4, 'the ridge is supported to its recorded extremity');
      const gables = [...nativeFaces(native)].filter(
        (f) => f.archive % 100 !== 69 && f.normal[1] === 0 && f.points.length === 3 && f.points.some((p) => p[1] > 7.8),
      );
      assert.equal(gables.length, 2);
      for (const g of gables) {
        const [l, r, top] = [...g.points].sort((a, b) => a[1] - b[1]);
        for (const foot of [l, r])
          for (const t of [0.08, 0.32, 0.49, 0.7, 0.95]) {
            const o = top.slice(0, 3).map((v, k) => v + t * (foot[k] - v) + g.normal[k] * 0.006);
            o[1] -= 0.04;
            assert.ok(
              frontHit(model, o, [0, 1, 0], 0.72) !== null,
              'visible board meets stone along the entire rake on ' + id,
            );
          }
      }
    }
  },
);

test('the 334 silver-shake courses finish on its visible fascias', { skip: !HAS_ARENA2 }, () => {
  const native = classicModels()(334),
    modern = buildStonefallsExterior(native, { variant: 1 });
  const roofs = [...nativeFaces(native)].filter((f) => f.archive % 100 === 69);
  for (const f of roofs) {
    const min = Math.min(...f.points.map((p) => p[1])),
      [a, b] = f.points.filter((p) => Math.abs(p[1] - min) < 0.00001);
    if (!b) continue;
    const x = f.normal[0],
      z = f.normal[2],
      len = Math.hypot(x, z),
      dir = [-x / len, 0, -z / len];
    for (const t of [0.03, 0.5, 0.97])
      for (const y of [-0.08, -0.002, 0.001]) {
        const o = a.slice(0, 3).map((v, k) => v + t * (b[k] - v) - 0.04 * dir[k]);
        o[1] += y;
        assert.ok(frontHit(modern, o, dir, 0.1) !== null, 'closed front face up to the lip of the lowest shake');
      }
  }
});

test('coplanar construction panels share continuous courses and one cap along a convex ridge', () => {
  const s = Math.SQRT1_2;
  const sheets = [];
  for (const [x, nx] of [
    [-2, -s],
    [2, s],
  ])
    for (const [a, b] of [
      [-4, -1],
      [-1, 3],
      [3, 8],
    ]) {
      sheets.push({
        normal: [nx, s, 0],
        record: 0,
        points: [
          [0, 5, a],
          [x, 3, a],
          [x, 3, b],
          [0, 5, b],
        ],
      });
    }
  const merged = mergeRoofSheets(sheets);
  assert.equal(merged.length, 2);
  assert.equal(roofJoints(sheets).filter((e) => e.faces.length === 2).length, 1);
  const valley = sheets.map((f) => ({
    ...f,
    normal: [-f.normal[0], s, 0],
    points: f.points.map(([x, y, z]) => [x, 8 - y, z]),
  }));
  assert.ok(roofJoints(valley).every((e) => e.faces.length === 1));
});

function projectedArea(points) {
  return (
    Math.abs(
      points.reduce((sum, p, i) => {
        const q = points[(i + 1) % points.length];
        return sum + p[0] * q[2] - p[2] * q[0];
      }, 0),
    ) / 2
  );
}

test('a compound roof spans RMB panel joints, folds around its inside corner and leaves the courtyard clear', () => {
  const panel = (xz) => ({ points: xz.map(([x, z]) => [x, 3, z]), normal: [0, 1, 0], record: 0 });
  const source = [
    panel([
      [0, 0],
      [4, 0],
      [4, 8],
      [0, 8],
    ]),
    panel([
      [4, 0],
      [10, 0],
      [10, 4],
    ]),
    panel([
      [4, 0],
      [10, 4],
      [4, 4],
    ]),
  ];
  const { collision, surfaces } = planStonefallsRoof(source);
  assert.ok(surfaces.filter((f) => f.kind === 'cover').every((f) => f.normal[1] > 0 && f.normal[1] < 0.94));
  assert.ok(surfaces.some((f) => f.kind === 'wallPlate' && Math.abs(f.points[2][1] - f.points[0][1] - 0.18) < 1e-6));
  assert.ok(Math.abs(surfaces.reduce((s, f) => s + projectedArea(f.points), 0) - 56) < 0.00001);
  assert.ok(Math.abs(height(collision, 4, 2) - 4.62) < 0.00001, 'rectangular panel seam remains at the ridge');
  assert.ok(Math.abs(height(collision, 3.8, 3.8) - 3.324) < 0.00001, 'valley descends towards the re-entrant corner');
  assert.equal(height(collision, 7, 6), null);
});

test('coplanar roof panels at different heights share their tile courses', () => {
  const record = 0,
    normal = [0, Math.SQRT1_2, Math.SQRT1_2];
  const sample = (lo, hi) => {
    const points = [
        [0, lo, -lo],
        [2, lo, -lo],
        [2, hi, -hi],
        [0, hi, -hi],
      ],
      mesh = new StonefallsMesh();
    coverRoof(mesh, { points, normal, record }, stonefallsFinish(0), 156, 0);
    for (let i = 0; i < mesh.positions.length; i += 3)
      if (mesh.positions[i] === 0 && mesh.positions[i + 2] === -3) {
        return mesh.uvs.slice((i / 3) * 2, (i / 3) * 2 + 2);
      }
  };
  assert.ok(sample(1, 3));
  assert.deepEqual(sample(1, 3), sample(3, 5));
});

test(
  'one continuous cut of timber follows the two warped triangles of each 340 gable verge',
  { skip: !HAS_ARENA2 },
  () => {
    const faces = [...nativeFaces(classicModels()(340))],
      roofs = faces.filter((f) => f.archive % 100 === 69);
    const charts = vergeCharts(faces, roofs);
    const rakes = [...charts].filter(([f]) => f.archive === 0);
    assert.equal(rakes.length, 8);
    for (let i = 0; i < rakes.length; i += 2) {
      const [a, ua] = rakes[i],
        [b, ub] = rakes[i + 1];
      const shared = a.points.filter((p) => b.points.some((q) => p.slice(0, 3).every((v, k) => v === q[k])));
      assert.equal(shared.length, 2);
      for (const p of shared) assert.deepEqual(ua(p), ub(p));
      const v = [...a.points.map(ua), ...b.points.map(ub)].map((x) => x[1]);
      assert.ok(Math.max(...v) - Math.min(...v) < 0.3, 'one board across the full width of the verge');
    }
  },
);

test(
  'the 332 overhang has a closed timber edge and board grain on the soffit, fascia and rafter ends',
  { skip: !HAS_ARENA2 },
  () => {
    const native = classicModels()(332),
      faces = [...nativeFaces(native)],
      finish = stonefallsFinish(0);
    const eaves = eaveBoards(
      faces,
      faces.filter((f) => f.archive % 100 === 69),
    );
    assert.equal(eaves.size, 4);
    for (const [f, edges] of eaves) {
      const mesh = new StonefallsMesh();
      finishEave(mesh, f, edges, finish);
      const eave = mesh.finish(native),
        rim = edges[0],
        a = f.points[rim],
        b = f.points[(rim + 1) % f.points.length];
      const [x, y, z] = a.map((v, k) => (v + b[k]) / 2);
      const dx = b[2] - a[2],
        dz = a[0] - b[0],
        len = Math.hypot(dx, dz),
        dir = [dx / len, 0, dz / len];
      const hit = rayTriangles(
        [x - dir[0] * 0.02, y - 0.05, z - dir[2] * 0.02],
        dir,
        eave.positions,
        eave.indices,
        0.05,
      );
      assert.ok(Math.abs(hit - 0.02) < 0.00001, 'closed board below the original zero-thickness edge');
      for (let j = 0; j < eave.indices.length; j += 3) {
        const [p, q, r] = Array.from(eave.indices.subarray(j, j + 3), (i) => eave.uvs.subarray(i * 2, i * 2 + 2));
        assert.ok(Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1])) > 1e-8, 'usable UV area');
      }
    }
  },
);

test(
  'the 544 upper exit, its landing and its sloped canopy agree in street, painted and collision models',
  { skip: !HAS_ARENA2 },
  () => {
    const native = classicModels()(544),
      door = native.doors.find((d) => d.type === 1 && d.vert1.y > 2);
    const x = (door.vert1.x + door.vert2.x) / 2 + door.normal.x * 1.05,
      z = (door.vert1.z + door.vert2.z) / 2 + door.normal.z * 1.05;
    const street = buildStonefallsExterior(native),
      painted = buildStonefallsPaintExterior(native);
    const floor = height(native, x, z, door.vert1.y + 0.5),
      canopy = height(street.roofCollision, x, z);
    assert.ok(Math.abs(floor - door.vert1.y) < 0.06);
    assert.ok(canopy - floor > 2.2);
    assert.equal(buildStonefallsExterior(native, { variant: 5 }).roofCollision, street.roofCollision);
    for (const model of [street, painted, street.roofCollision]) {
      assert.ok(Math.abs(height(model, x, z, floor + 0.5) - floor) < 0.00001);
      assert.ok(
        Math.abs(height(model, x, z) - canopy) < (model === street ? 0.055 : 0.00001),
        'walkable plane and outer roofing differ only by a tile lap',
      );
    }
    assert.equal(painted.doors, native.doors);
    const sourceRoof = native.subMeshes.find((sm) => sm.textureArchive % 100 === 69);
    const roofing = painted.subMeshes.find(
      (sm) => sm.textureArchive === sourceRoof.textureArchive && sm.textureRecord === sourceRoof.textureRecord,
    );
    assert.ok(roofing.primitiveCount > 8);
    const nativeDoor = [...nativeFaces(native)].find((f) => f.archive % 100 === 74);
    const paintedDoor = [...nativeFaces(painted)].find(
      (f) => f.archive === nativeDoor.archive && f.record === nativeDoor.record,
    );
    for (const p of nativeDoor.points) assert.ok(paintedDoor.points.some((q) => p.every((v, i) => v === q[i])));
  },
);

test(
  'native stair flights, attached roof flashings, good pitches and their openings retain original heights',
  { skip: !HAS_ARENA2 },
  () => {
    const classic = classicModels();
    for (const id of [707, 708, 709, 710]) {
      const native = classic(id),
        roofs = [...nativeFaces(native)].filter((f) => f.archive % 100 === 69);
      const plan = planStonefallsRoof(roofs, native.doors);
      assert.ok(plan.steps.size >= 8);
      for (const i of plan.steps) assert.ok(!plan.skip.has(i), 'preserve stair treads in ' + id);
    }
    for (const id of [243, 319, 415, 440]) {
      const native = classic(id);
      assert.equal(
        planStonefallsRoof(
          [...nativeFaces(native)].filter((f) => f.archive % 100 === 69),
          native.doors,
        ).skip.size,
        0,
        'existing slopes fit the adjoining wall and windows in ' + id,
      );
    }
    const native = classic(139),
      model = buildStonefallsExterior(native),
      painted = buildStonefallsPaintExterior(native);
    for (const m of [model, painted, model.roofCollision]) {
      assert.ok(Math.abs(height(m, -0.01, 0) - 6.959) < 0.01, 'independent main ridge is raised');
      assert.ok(
        Math.abs(height(m, -5.195, 0) - 3.229) < (m === model ? 0.055 : 0.01),
        'eave remains at native height beneath the tile lap',
      );
    }
  },
);
