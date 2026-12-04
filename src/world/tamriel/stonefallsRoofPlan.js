import { clip, cross, dot, sub, unit } from './stonefallsGeometryMesh.js';

const epsilon = 1e-6;
const pitch = 0.72;
const keyOf = (p) =>
  p
    .slice(0, 3)
    .map((v) => Math.round(v * 1000))
    .join(',');
const xzArea = (poly) =>
  Math.abs(
    poly.reduce((sum, p, i) => {
      const q = poly[(i + 1) % poly.length];
      return sum + p[0] * q[2] - p[2] * q[0];
    }, 0),
  ) / 2;

// RMB divides one deck into convex panels with internal diagonals and T joints.
// Cancel shared spans before finding hips. A grid seam must never become a valley.
function perimeter(polygons) {
  const lines = new Map(),
    result = [];
  for (const poly of polygons)
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length],
        dx = b[0] - a[0],
        dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);
      if (length < epsilon) continue;
      const sign = dx < -epsilon || (Math.abs(dx) < epsilon && dz < 0) ? -1 : 1;
      const x = (sign * dx) / length,
        z = (sign * dz) / length,
        k = x * a[2] - z * a[0];
      const key = [x, z, k].map((v) => Math.round(v * 100000)).join(',');
      if (!lines.has(key)) lines.set(key, { x, z, k, cuts: new Map() });
      const { cuts } = lines.get(key);
      for (const point of [a, b]) {
        const t = Math.round((x * point[0] + z * point[2]) * 100000) / 100000;
        cuts.set(t, (cuts.get(t) ?? 0) + 1);
      }
    }
  for (const { x, z, k, cuts } of lines.values()) {
    const limits = [...cuts]
      .filter(([, n]) => n % 2)
      .map(([v]) => v)
      .sort((a, b) => a - b);
    const point = (t) => [x * t - z * k, 0, z * t + x * k];
    for (let i = 0; i < limits.length; i += 2) result.push([point(limits[i]), point(limits[i + 1])]);
  }
  return result;
}

// The distance to a finite eave in the square (L-infinity) metric is the
// maximum of its end and side half-planes. The minimum over all eaves makes
// a planar, watertight hipped roof, including valleys at re-entrant corners.
function edgePlanes([a, b]) {
  const dx = b[0] - a[0],
    dz = b[2] - a[2],
    sum = Math.abs(dx) + Math.abs(dz);
  const nx = -dz / sum,
    nz = dx / sum,
    k = -nx * a[0] - nz * a[2];
  const out = [
    [1, 0, -Math.max(a[0], b[0])],
    [-1, 0, Math.min(a[0], b[0])],
    [0, 1, -Math.max(a[2], b[2])],
    [0, -1, Math.min(a[2], b[2])],
    [nx, nz, k],
    [-nx, -nz, -k],
  ];
  return out.filter((p, i) => out.slice(0, i).every((q) => !samePlane(p, q)));
}
const samePlane = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < epsilon);
const at = (s, p) => s[0] * p[0] + s[1] * p[2] + s[2];
function cutPolygon(poly, d) {
  const ds = poly.map(d);
  if (ds.every((v) => v >= -epsilon)) return poly;
  if (ds.every((v) => v <= epsilon)) return [];
  return clip(poly, d);
}
// Remove the convex region satisfying all the planes, retaining convex pieces.
function difference(pieces, constraints) {
  if (!constraints.length) return [];
  const out = [];
  for (const piece of pieces) {
    if (constraints.some((d) => piece.every((p) => d(p) <= epsilon))) {
      out.push(piece);
      continue;
    }
    let mid = piece;
    for (const d of constraints) {
      const outside = cutPolygon(mid, (p) => -d(p));
      if (outside.length >= 3 && xzArea(outside) > epsilon) out.push(outside);
      mid = cutPolygon(mid, d);
      if (mid.length < 3 || xzArea(mid) < epsilon) break;
    }
  }
  return out;
}

function hipPanels(poly, edges, base, record, put) {
  for (let i = 0; i < edges.length; i++)
    for (const plane of edges[i]) {
      let patch = poly;
      for (const other of edges[i]) {
        if (plane === other) continue;
        patch = cutPolygon(patch, (p) => at(plane, p) - at(other, p));
        if (patch.length < 3) break;
      }
      if (patch.length < 3 || xzArea(patch) < epsilon) continue;
      let pieces = [patch];
      for (let j = 0; j < edges.length && pieces.length; j++) {
        if (j === i) continue;
        // Collinear pieces share their distance plane over an area. Give the
        // tie to exactly one eave so their roof triangles can never z-fight.
        const tied = edges[j].some((q) => samePlane(q, plane));
        if (tied && j > i) continue;
        const less = edges[j].filter((q) => !samePlane(q, plane)).map((q) => (p) => at(plane, p) - at(q, p));
        pieces = difference(pieces, less);
      }
      const normal = unit([-pitch * plane[0], 1, -pitch * plane[1]]);
      for (const piece of pieces)
        put(
          piece.map((p) => [p[0], base + pitch * at(plane, p), p[2]]),
          normal,
          record,
        );
    }
}

// A raised entrance opening on the deck needs the full exterior landing
// (door centre + 1.05 m). Give it a boarded landing under a separate lean-to.
function upperLandings(doors, base, polys) {
  const out = [];
  for (const d of doors) {
    if (d.type !== 1 || Math.abs(d.vert1.y - base) > 0.14) continue;
    const n = [d.normal.x, d.normal.z],
      t = [-n[1], n[0]];
    const x = (d.vert1.x + d.vert2.x) * 0.5,
      z = (d.vert1.z + d.vert2.z) * 0.5;
    const high = Math.max(d.vert0.y, d.vert1.y, d.vert2.y) - base;
    const width = Math.hypot(d.vert2.x - d.vert1.x, d.vert2.z - d.vert1.z) * 0.5 + 0.24;
    const at = (s, v, h = 0) => [x + t[0] * s + n[0] * v, base + h, z + t[1] * s + n[1] * v];
    const rect = [at(-width, 0), at(width, 0), at(width, 1.56), at(-width, 1.56)];
    const constraints = [
      (p) => width + (p[0] - x) * t[0] + (p[2] - z) * t[1],
      (p) => width - (p[0] - x) * t[0] - (p[2] - z) * t[1],
      (p) => (p[0] - x) * n[0] + (p[2] - z) * n[1] + 0.0001,
      (p) => 1.56 - (p[0] - x) * n[0] - (p[2] - z) * n[1],
    ];
    const overlap = polys.reduce((v, p) => v + xzArea(constraints.reduce((q, f) => cutPolygon(q, f), p)), 0);
    if (overlap < width * 2 * 1.56 * 0.995) continue;
    const canopy = [
      at(-width, 0, high + 0.93),
      at(width, 0, high + 0.93),
      at(width, 1.56, high + 0.13),
      at(-width, 1.56, high + 0.13),
    ];
    out.push({ rect, constraints, canopy, normal: unit([(n[0] * 0.8) / 1.56, 1, (n[1] * 0.8) / 1.56]) });
  }
  return out;
}

export function roofCollisionMesh(faces) {
  const positions = [],
    indices = [];
  for (const { points, normal } of faces) {
    const first = positions.length / 3;
    for (const p of points) positions.push(...p.slice(0, 3));
    for (let i = 1; i < points.length - 1; i++) {
      const n = cross(sub(points[i], points[0]), sub(points[i + 1], points[0]));
      if (dot(n, n) < 1e-12) continue;
      if (dot(n, normal) > 0) indices.push(first, first + i, first + i + 1);
      else indices.push(first, first + i + 1, first + i);
    }
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

// Some stepped entrances use the same material as the roof. Identify a flight
// by adjacent narrow treads joined at a riser, including its topmost step.
function stairTreads(roofs) {
  const narrow = [];
  for (const [i, f] of roofs.entries()) {
    if (f.normal[1] < 0.999) continue;
    const xs = f.points.map((p) => p[0]),
      zs = f.points.map((p) => p[2]);
    const loX = Math.min(...xs),
      hiX = Math.max(...xs),
      loZ = Math.min(...zs),
      hiZ = Math.max(...zs);
    if (Math.min(hiX - loX, hiZ - loZ) < 0.55) narrow.push({ i, h: f.points[0][1], loX, hiX, loZ, hiZ });
  }
  const same = (a, b) => Math.abs(a - b) < 0.005,
    steps = new Set();
  for (const a of narrow)
    for (const b of narrow) {
      if (a.h - b.h < 0.15 || a.h - b.h > 0.46) continue;
      if (
        (same(a.loX, b.loX) && same(a.hiX, b.hiX) && (same(a.loZ, b.hiZ) || same(a.hiZ, b.loZ))) ||
        (same(a.loZ, b.loZ) && same(a.hiZ, b.hiZ) && (same(a.loX, b.hiX) || same(a.hiX, b.loX)))
      ) {
        steps.add(a.i);
        steps.add(b.i);
      }
    }
  return steps;
}

// A former terrace has no reserved overhang outside its walls. Stand the
// roof on a timber wall plate inside its original perimeter. Exclude spans
// buried in taller wings, where a second vertical face would fight the wall.
function wallPlates(rim, panels, walls, height, thickness, record, put) {
  const inside = (x, z) =>
    panels.some((poly) => {
      let min = Infinity,
        max = -Infinity;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i],
          b = poly[(i + 1) % poly.length],
          side = (b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0]);
        min = Math.min(min, side);
        max = Math.max(max, side);
      }
      return min >= -epsilon || max <= epsilon;
    });
  for (const [a, b] of rim) {
    const dir = unit(sub(b, a)),
      length = Math.hypot(b[0] - a[0], b[2] - a[2]),
      normal = [dir[2], 0, -dir[0]];
    const along = (p) => (p[0] - a[0]) * dir[0] + (p[2] - a[2]) * dir[2];
    let spans = [[0, length]];
    for (const f of walls) {
      if (Math.abs(dot(normal, f.normal)) < 0.998 || Math.abs(dot(normal, sub(f.points[0].slice(0, 3), a))) > 0.01)
        continue;
      const section = clip(f.points, (p) => p[1] - height - 0.005);
      if (!section.length || section.every((p) => p[1] > height + thickness)) continue;
      const coords = section.map(along),
        low = Math.min(...coords),
        high = Math.max(...coords);
      spans = spans.flatMap(([l, r]) =>
        [
          [l, Math.min(low, r)],
          [Math.max(high, l), r],
        ].filter(([s, t]) => t - s > epsilon),
      );
      if (!spans.length) break;
    }
    for (const [l, r] of spans) {
      const at = (t, h) => [a[0] + dir[0] * t, h, a[2] + dir[2] * t];
      const m = at((l + r) * 0.5, height);
      const outward = inside(m[0] + normal[0] * 0.003, m[2] + normal[2] * 0.003) ? normal.map((v) => -v) : normal;
      put(
        [at(l, height), at(r, height), at(r, height + thickness), at(l, height + thickness)],
        outward,
        record,
        'wallPlate',
      );
    }
  }
}

export function planRoofDeck(native, h, record, doors, walls) {
  const surfaces = [];
  const put = (points, normal, record, kind = 'cover') => surfaces.push({ points, normal, record, kind });
  const landings = upperLandings(doors, h, native);
  let panels = native;
  for (const l of landings) panels = difference(panels, l.constraints);
  const rim = perimeter(panels),
    edges = rim.map(edgePlanes),
    thickness = 0.18;
  for (const poly of panels) hipPanels(poly, edges, h + thickness, record, put);
  wallPlates(rim, panels, walls, h, thickness, record, put);
  for (const { rect, canopy, normal } of landings) {
    put(rect, [0, 1, 0], record, 'landing');
    put(canopy, normal, record);
    const under = canopy.map((p) => [p[0], p[1] - 0.09, p[2]]);
    put(
      under,
      normal.map((v) => -v),
      record,
      'soffit',
    );
    for (let i = 1; i < 4; i++) {
      const j = (i + 1) % 4,
        v = sub(canopy[j], canopy[i]);
      put([canopy[i], canopy[j], under[j], under[i]], unit([-v[2], 0, v[0]]), record, 'fascia');
    }
  }
  return surfaces;
}

export function planStonefallsRoof(roofs, doors = [], walls = []) {
  const skip = new Set(),
    surfaces = [],
    levels = new Map(),
    lifted = new Map();
  const steps = stairTreads(roofs);
  const peak = Math.max(-Infinity, ...roofs.flatMap((f) => f.points.map((p) => p[1])));
  const put = (points, normal, record, kind = 'cover') => surfaces.push({ points, normal, record, kind });
  for (const [i, f] of roofs.entries()) {
    if (f.normal[1] <= 0 || steps.has(i)) continue;
    const tangent = Math.hypot(f.normal[0], f.normal[2]) / f.normal[1];
    if (tangent < 0.03) {
      const h = f.points[0][1];
      if (!levels.has(h)) levels.set(h, []);
      levels.get(h).push(f);
      skip.add(i);
    } else if (tangent < 0.58 && f.points.some((p) => p[1] >= peak - 0.05)) {
      // Preserve the gutter of a shallow slope. Shared ridge points raise
      // its adjoining hips by exactly the same amount. A lean-to below an
      // upper-storey window must retain its flashing and sill clearance.
      const eave = Math.min(...f.points.map((p) => p[1]));
      for (const p of f.points) {
        const dy = (p[1] - eave) * (pitch / tangent - 1);
        if (dy > epsilon) lifted.set(keyOf(p), Math.max(dy, lifted.get(keyOf(p)) ?? 0));
      }
    }
  }
  for (const [h, fs] of levels)
    surfaces.push(
      ...planRoofDeck(
        fs.map((f) => f.points),
        h,
        fs[0].record,
        doors,
        walls,
      ),
    );
  const borders = new Map();
  for (const [i, f] of roofs.entries()) {
    if (skip.has(i) || f.normal[1] < 0 || !f.points.some((p) => lifted.has(keyOf(p)))) continue;
    skip.add(i);
    const up = f.points.map((p) => [p[0], p[1] + (lifted.get(keyOf(p)) ?? 0), p[2]]);
    for (let k = 1; k < up.length - 1; k++) {
      const triangle = [up[0], up[k], up[k + 1]],
        normal = unit(cross(sub(up[k], up[0]), sub(up[k + 1], up[0])));
      if (normal[1] < 0) normal.forEach((v, a) => (normal[a] = -v));
      put(triangle, normal, f.record);
    }
    for (let k = 0; k < up.length; k++) {
      const j = (k + 1) % up.length,
        a = f.points[k],
        b = f.points[j];
      if (up[k][1] === a[1] && up[j][1] === b[1]) continue;
      const id = [keyOf(a), keyOf(b)].sort().join('/');
      if (borders.has(id)) {
        borders.delete(id);
        continue;
      }
      const mid = f.points.reduce((v, p) => [v[0] + p[0] / f.points.length, v[1] + p[2] / f.points.length], [0, 0]);
      const n = unit([b[2] - a[2], 0, a[0] - b[0]]);
      if (n[0] * (a[0] - mid[0]) + n[2] * (a[2] - mid[1]) < 0) n.forEach((v, j) => (n[j] = -v));
      borders.set(id, { points: [a, b, up[j], up[k]], normal: n, record: f.record, kind: 'fascia' });
    }
  }
  surfaces.push(...borders.values());
  const height = Math.max(-Infinity, ...surfaces.flatMap((f) => f.points.map((p) => p[1])));
  return { skip, surfaces, height, steps, collision: surfaces.length ? roofCollisionMesh(surfaces) : null };
}
