import test from 'node:test';
import assert from 'node:assert/strict';
import { classicModels, HAS_ARENA2 } from '../arena1Data.mjs';
import { rayTriangles } from '../../src/scenes/poiHost.js';
import { buildStonefallsExterior, stonefallsBuildingForm } from '../../src/world/tamriel/stonefallsGeometry.js';
import { nativeFaces } from '../../src/world/tamriel/stonefallsGeometryMesh.js';
import { isFamilyWall } from '../../src/world/tamriel/stonefallsGeometryWalls.js';
import { wallOpenings } from '../../src/world/tamriel/stonefallsGeometryShutters.js';
import { facadeBasis, nativeLights } from '../../src/world/tamriel/stonefallsGeometryOpenings.js';
import { STONEFALLS_ARCHIVE, stonefallsFinish } from '../../src/world/tamriel/stonefallsMaterials.js';

test(
  '202 opens one full-width pair at its recessed front wing and leaves its adjoining banks of windows clear',
  { skip: !HAS_ARENA2 },
  () => {
    const native = classicModels()(202),
      faces = [...nativeFaces(native)],
      walls = faces.filter(isFamilyWall);
    for (const variant of [0, 1, 2, 3, 4, 5]) {
      const panes = [...wallOpenings(walls, variant, faces).values()].flatMap(({ lights }) => lights);
      const dressed = panes.filter((l) => l.shutters);
      assert.equal(dressed.length, variant === 0 || variant === 5 ? 1 : 0);
      if (dressed.length) {
        const { l, r, shutters } = dressed[0];
        assert.ok(Math.abs((r - l) / 2 - shutters.leaf) < 0.05);
        assert.ok(shutters.cosine < 1 && shutters.sine > 0);
      }
    }
  },
);

function bounds(mesh) {
  const values = Array.from({ length: 3 }, (_, axis) => mesh.positions.filter((_, i) => i % 3 === axis));
  return values.map((axis) => [Math.min(...axis), Math.max(...axis)]);
}

test('a small service door with cropped native UVs receives one entire fitted leaf', { skip: !HAS_ARENA2 }, () => {
  const native = classicModels()(115),
    modern = buildStonefallsExterior(native);
  const door = modern.subMeshes.find(
    (sm) => sm.textureArchive === STONEFALLS_ARCHIVE && sm.textureRecord === stonefallsFinish(0).door,
  );
  const indices = modern.indices.slice(door.startIndex, door.startIndex + 3 * door.primitiveCount);
  for (const axis of [0, 1]) {
    const values = Array.from(indices, (i) => modern.uvs[i * 2 + axis]);
    assert.deepEqual([Math.min(...values), Math.max(...values)], [0, 1]);
  }
});

function firstSurface(mesh, origin, direction, frontOnly = false) {
  let nearest = null;
  for (const sm of mesh.subMeshes) {
    let indices = mesh.indices.subarray(sm.startIndex, sm.startIndex + sm.primitiveCount * 3);
    if (frontOnly) {
      indices = indices.filter((_, i) => {
        const n = 3 * indices[i - (i % 3)];
        return (
          mesh.normals[n] * direction[0] + mesh.normals[n + 1] * direction[1] + mesh.normals[n + 2] * direction[2] < 0
        );
      });
    }
    const distance = rayTriangles(origin, direction, mesh.positions, indices, nearest?.distance ?? 1);
    if (distance !== null) nearest = { distance, archive: sm.textureArchive, record: sm.textureRecord };
  }
  return nearest;
}

test(
  'the 202 entrance and the isolated 410 door seal the head, jambs and sill under oblique front-face rays',
  { skip: !HAS_ARENA2 },
  () => {
    const classic = classicModels();
    for (const id of [202, 410]) {
      const native = classic(id),
        mesh = buildStonefallsExterior(native);
      const door = [...nativeFaces(native)].find((f) => f.archive % 100 === 74);
      const basis = facadeBasis(door),
        s = door.points.map((p) => p[0] * basis.horizontal[0] + p[2] * basis.horizontal[2]);
      const l = Math.min(...s),
        r = Math.max(...s),
        mid = (l + r) / 2;
      const ys = door.points.map((p) => p[1]),
        head = Math.max(...ys),
        foot = Math.min(...ys);
      const probes = [
        ...[l + 0.025, mid - 0.13, mid, mid + 0.17, r - 0.025].map((x) => [
          [x, head - 0.65, 0.55],
          [x, head - 0.008],
        ]),
        [
          [l + 0.4, head - 0.5, 0.55],
          [l + 0.008, head - 0.5],
        ],
        [
          [r - 0.4, head - 0.5, 0.55],
          [r - 0.008, head - 0.5],
        ],
        [
          [mid, foot + 0.65, 0.55],
          [mid, foot + 0.019],
        ],
      ];
      for (const [camera, aim] of probes) {
        const origin = basis.position(...camera),
          target = basis.position(...aim);
        const dir = target.map((v, i) => v - origin[i]),
          travel = Math.hypot(...dir);
        const hit = firstSurface(
          mesh,
          origin,
          dir.map((v) => v / travel),
          true,
        );
        assert.equal(hit?.archive, STONEFALLS_ARCHIVE, 'unsealed door on ' + id + ' at ' + aim);
        assert.ok(hit.distance < travel + 0.14, 'first face stays in door casing');
      }
    }
  },
);

test(
  'Stonefalls follows three different native roof forms and keeps every lot and interaction plane',
  { skip: !HAS_ARENA2 },
  () => {
    const classic = classicModels();
    for (const [id, form] of [
      [156, 156],
      [205, 205],
      [245, 245],
      [319, 245],
      [410, 156],
      [411, 156],
      [863, 156],
    ]) {
      const native = classic(id);
      assert.equal(stonefallsBuildingForm(native), form);
      for (const variant of [0, 4]) {
        const modern = buildStonefallsExterior(native, { variant });
        const after = bounds(modern),
          before = bounds(native);
        assert.deepEqual([after[0], after[1][0], after[2]], [before[0], before[1][0], before[2]], String(id));
        if (id === 863) assert.ok(after[1][1] > before[1][1] + 1, 'flat hall receives a pitched roof');
        else if (id === 411)
          assert.ok(after[1][1] > before[1][1] + 0.5, 'raise the independent 29-degree hip while keeping its eaves');
        else assert.equal(after[1][1], before[1][1], String(id));
        assert.equal(modern.doors, native.doors);
        for (const { vert0, vert2, normal } of native.doors) {
          const d = [normal.x, normal.y, normal.z];
          const centre = ['x', 'y', 'z'].map((k) => (vert0[k] + vert2[k]) / 2);
          const hit = firstSurface(
            modern,
            centre.map((v, i) => v + 0.4 * d[i]),
            d.map((v) => -v),
          );
          assert.equal(hit?.record, stonefallsFinish(variant).door, 'native door ' + id);
          assert.equal(hit.archive, STONEFALLS_ARCHIVE);
          assert.ok(hit.distance >= 0.4 && hit.distance < 0.5, 'leaf inside original jamb');
        }
      }
    }
  },
);

test(
  'native repeated UV panels have individual recessed lights, including the timber casements on 172',
  { skip: !HAS_ARENA2 },
  () => {
    const classic = classicModels();
    for (const [id, n] of [
      [156, 3],
      [205, 17],
      [245, 47],
      [410, 4],
      [411, 4],
      [863, 30],
    ]) {
      const native = classic(id),
        modern = buildStonefallsExterior(native),
        finish = stonefallsFinish(0);
      let count = 0;
      for (const face of nativeFaces(native)) {
        if (Math.abs(face.normal[1]) > 0.03) continue;
        const basis = facadeBasis(face),
          d = face.normal.map((v) => -v);
        for (const { l, r, sill, head } of nativeLights(face, basis)) {
          const origin = basis.position((l + r) / 2, (sill + head) / 2, 0.33);
          const hit = firstSurface(modern, origin, d);
          assert.equal(hit?.record, finish.glass, 'clear aperture in ' + id);
          assert.ok(hit.distance > 0.36 && hit.distance < 0.5, 'pane recessed in ' + id);
          count++;
        }
      }
      assert.equal(count, n, 'native openings in ' + id);
    }
  },
);
