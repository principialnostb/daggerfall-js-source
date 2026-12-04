import { STONEFALLS_MATERIAL as mat } from './stonefallsMaterials.js';
import { clip, cross, dot, shifted, sub, unit } from './stonefallsGeometryMesh.js';
import { cutLights, dressWindow } from './stonefallsGeometryOpenings.js';
import { PLINTH_TOP as plinth } from './stonefallsWallCourses.js';

const rendered = new Set([mat.limewash, mat.chalkwash, mat['earth-render'], mat['wattle-render'], mat['elm-boards']]);
const exteriorWall = new Set([9, 10, 12, 13, 14, 15, 26, 27, 35, 38, 39, 42, 43, 58, 59, 61, 62, 64, 65]);
export const isFamilyWall = (f) =>
  (f.archive === 172 || exteriorWall.has(f.archive % 100)) &&
  [0, 1, 2, 3].includes(f.record) &&
  Math.abs(f.normal[1]) < 0.03;

// The recorded wall archive supplies the craft tradition; the individual
// finish supplies the mason's stone, wash, timber and joinery within it.
function surfaceRecord(archive, finish, variant, upper) {
  switch (archive % 100) {
    case 42:
    case 43:
      return variant % 3 === 2 ? mat['kiln-brick'] : mat['ochre-brick'];
    case 64:
    case 65:
      return variant % 2 === 0 ? mat.fieldstone : mat['earth-render'];
    case 26:
    case 27:
      return variant % 3 === 1 ? mat['fieldstone'] : mat['earth-render'];
    case 61:
    case 62:
      return variant % 2 === 0 ? mat['basalt-courses'] : mat['sandstone-ashlar'];
    case 35:
      return mat['lichen-ashlar'];
    case 72:
      return finish.boards;
    case 58:
    case 59:
      return upper ? finish.plaster : variant % 3 === 2 ? mat['sandstone-ashlar'] : mat['wattle-render'];
    case 38:
    case 39:
      return finish.timbered ? mat['chalkwash'] : finish.wall;
    default:
      return upper && finish.timbered ? finish.plaster : finish.wall;
  }
}

function trimStrip(mesh, basis, poly, record, depth, uv, sideOfStrip) {
  mesh.face(
    poly.map((p) => shifted(p, basis.normal, depth)),
    basis.normal,
    (_, i) => uv(poly[i]),
    record,
  );
  const centre = poly.reduce((sum, p) => sum.map((v, k) => v + p[k] / poly.length), [0, 0, 0]);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    if (!sideOfStrip(a, b)) continue;
    let outward = cross(sub(b, a), basis.normal);
    if (dot(outward, sub(a, centre)) < 0) outward = outward.map((v) => -v);
    mesh.face(
      [a, b, shifted(b, basis.normal, depth), shifted(a, basis.normal, depth)],
      outward,
      (p, j) => [uv(p)[0], j < 2 ? 0 : depth / 0.35],
      record,
    );
  }
}

function timberFrame(face, finish, wall) {
  return rendered.has(wall) && (face.archive === 172 || [58, 59].includes(face.archive % 100) || finish.timbered);
}
// For half-timbered buildings the rails and studs are clipped to each native
// panel and to the openings cut out of it. They cannot cross a door or pane.
function timberPanel(mesh, basis, poly, record) {
  const pos = (p) => dot(p, basis.horizontal),
    s = poly.map(pos),
    heights = poly.map((p) => p[1]);
  const l = Math.min(...s),
    r = Math.max(...s),
    b = Math.min(...heights),
    t = Math.max(...heights);
  const xStart = Math.ceil((l - 0.052) / 3.2),
    xEnd = Math.floor((r + 0.052) / 3.2);
  for (let i = xStart; i <= xEnd; i++) {
    const centre = i * 3.2;
    const band = clip(
      clip(poly, (p) => pos(p) - centre + 0.052),
      (p) => centre + 0.052 - pos(p),
    );
    if (band.length >= 3)
      trimStrip(
        mesh,
        basis,
        band,
        record,
        0.031,
        (p) => [p[1] / 1.8, (pos(p) - centre) / 0.3],
        (a, b) => Math.abs(pos(a) - pos(b)) < 0.001,
      );
  }
  for (let h = 3.225; h <= t + 0.072; h += 3.225) {
    if (h < b - 0.072) continue;
    const band = clip(
      clip(poly, (p) => p[1] - h + 0.071),
      (p) => h + 0.071 - p[1],
    );
    if (band.length >= 3)
      trimStrip(
        mesh,
        basis,
        band,
        record,
        0.043,
        (p) => [pos(p) / 1.8, p[1] / 0.35],
        (a, b) => Math.abs(a[1] - b[1]) < 0.001,
      );
  }
  if (b <= plinth + 0.02) {
    const band = clip(
      clip(poly, (p) => p[1] - plinth),
      (p) => plinth + 0.095 - p[1],
    );
    if (band.length >= 3)
      trimStrip(
        mesh,
        basis,
        band,
        record,
        0.032,
        (p) => [pos(p) / 1.8, p[1] / 0.35],
        (a, b) => Math.abs(a[1] - b[1]) < 0.001,
      );
  }
}

export function dressWall(mesh, face, finish, variant, { basis, lights }) {
  const { horizontal } = basis;
  const isUpper = face.points.every((p) => p[1] > 2.95);
  const wall = surfaceRecord(face.archive, finish, variant, isUpper);
  const framed = timberFrame(face, finish, wall);
  const norm = face.normal;
  const wallUV = (p) => [dot(p, horizontal) / 3.2, p[1] / 3.2];
  for (const piece of cutLights(face.points, lights, horizontal)) {
    const base = clip(piece, (p) => plinth - p[1]);
    if (base.length >= 3) mesh.face(base, norm, wallUV, finish.foundation);
    const above = clip(piece, (p) => p[1] - plinth);
    if (above.length >= 3) {
      mesh.face(above, norm, wallUV, wall);
      if (framed) timberPanel(mesh, basis, above, finish.wood);
    }
  }
  for (const l of lights) dressWindow(mesh, basis, l, finish, wall, wallUV, framed && !l.rise);
}

export function masonryCorners(mesh, faces, finish, variant) {
  const corners = new Map();
  for (const f of faces) {
    const p = f.points,
      centre = p.reduce((v, a) => [v[0] + a[0] / p.length, v[1] + a[2] / p.length], [0, 0]);
    for (let i = 0; i < p.length; i++) {
      const a = p[i],
        b = p[(i + 1) % p.length];
      if (Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.002 || Math.abs(a[1] - b[1]) < 0.18) continue;
      const key = Math.round(a[0] * 1000) + ',' + Math.round(a[2] * 1000);
      if (!corners.has(key)) corners.set(key, []);
      const edges = corners.get(key);
      edges.push({
        x: a[0],
        z: a[2],
        lo: Math.min(a[1], b[1]),
        hi: Math.max(a[1], b[1]),
        n: f.normal,
        timber: timberFrame(f, finish, surfaceRecord(f.archive, finish, variant, a[1] > 2.95 && b[1] > 2.95)),
        along: unit([centre[0] - a[0], 0, centre[1] - a[2]]),
      });
    }
  }
  for (const edges of corners.values()) {
    const done = new Set();
    for (let i = 0; i < edges.length; i++)
      for (let j = i + 1; j < edges.length; j++) {
        const a = edges[i],
          b = edges[j];
        if (Math.abs(dot(a.n, b.n)) > 0.08 || dot(a.along, b.n) > -0.25 || dot(b.along, a.n) > -0.25) continue;
        const low = Math.max(a.lo, b.lo, plinth),
          high = Math.min(a.hi, b.hi);
        if (high - low < 0.09) continue;

        const id = [low.toFixed(3), high.toFixed(3)].join(':');
        if (done.has(id)) continue;
        done.add(id);
        const timber = a.timber && b.timber;
        const record = timber ? finish.wood : finish.quoin;
        const width = timber ? 0.135 : 0.215;
        const depth = timber ? 0.04 : 0.036;
        const pier = [
          [-depth, width],
          [-depth, -depth],
          [width, -depth],
        ];
        const rim = [[0, width], ...pier, [width, 0], [0, 0]];
        const point = ([u, v], h) => [a.x - u * b.n[0] - v * a.n[0], h, a.z - u * b.n[2] - v * a.n[2]];
        const uv = ([u, v], h) => (timber ? [h / 1.8, (u - v) / 0.35] : [0.5 + (u - v) / 0.86, (h - plinth) / 1.5]);
        const outward = [a.n.map((n) => -n), b.n, a.n, b.n.map((n) => -n)];
        for (let k = 0; k < 4; k++) {
          const from = rim[k],
            to = rim[k + 1];
          mesh.face(
            [point(from, low), point(to, low), point(to, high), point(from, high)],
            outward[k],
            (_, i) => uv(i === 0 || i === 3 ? from : to, i < 2 ? low : high),
            record,
          );
        }
        for (const [h, ny] of [
          [low, -1],
          [high, 1],
        ]) {
          if (ny < 0 && Math.abs(h - plinth) < 0.001) continue;
          for (let k = 0; k < 4; k++)
            mesh.face(
              [point([0, 0], h), point(rim[k], h), point(rim[k + 1], h)],
              [0, ny, 0],
              (_, i) => [i === 0 ? 0 : rim[k + i - 1][0] / 0.6, i === 0 ? 0 : rim[k + i - 1][1] / 0.6],
              record,
            );
        }
        if (timber) continue;
        // Alternate headers and stretchers on the returns, with one continuous
        // core. Only the longer end of each bonded stone needs extra faces.
        for (let row = Math.max(0, Math.floor((low - plinth) / 0.3)); plinth + row * 0.3 < high - 0.001; row++) {
          const y0 = Math.max(low, plinth + row * 0.3),
            y1 = Math.min(high, plinth + (row + 1) * 0.3);
          if (y1 - y0 < 0.006) continue;
          const wing = row % 2,
            long = 0.34;
          const rect = [
            [width, -depth],
            [long, -depth],
            [long, 0],
            [width, 0],
          ].map((q) => (wing ? q : [q[1], q[0]]));
          for (const [k, n] of [
            [0, wing ? a.n : b.n],
            [1, (wing ? b.n : a.n).map((v) => -v)],
          ]) {
            const p = rect[k],
              q = rect[k + 1];
            mesh.face(
              [point(p, y0), point(q, y0), point(q, y1), point(p, y1)],
              n,
              (_, i) => uv(i === 0 || i === 3 ? p : q, i < 2 ? y0 : y1),
              record,
            );
          }
          for (const [h, up] of [
            [y0, -1],
            [y1, 1],
          ]) {
            if (up < 0 && Math.abs(h - plinth) < 0.001) continue;
            mesh.face(
              rect.map((q) => point(q, h)),
              [0, up, 0],
              (_, i) => rect[i].map((v) => v / 0.62),
              finish.stone,
            );
          }
        }
      }
  }
}
