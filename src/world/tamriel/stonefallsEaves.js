import { dot, sub, unit } from './stonefallsGeometryMesh.js';
import { STONEFALLS_MATERIAL } from './stonefallsMaterials.js';

// A gable verge is often two twisted triangles (340). The same actual rake
// edge supplies their grain and phase, including its outwards lean in 3D.
export function vergeCharts(faces, roofs) {
  const runs = [];
  for (const f of roofs) {
    if (f.normal[1] <= 0) continue;
    for (let i = 0; i < f.points.length; i++) {
      const a = f.points[i].slice(0, 3),
        b = f.points[(i + 1) % f.points.length].slice(0, 3);
      const delta = sub(b, a),
        length = Math.hypot(...delta);
      if (length > 1 && Math.abs(delta[1]) > 0.1) runs.push({ a, axis: unit(delta), length });
    }
  }
  const charts = new Map();
  for (const f of faces) {
    if (
      f.normal[1] > -0.2 ||
      !((f.archive === 0 && (f.record === 74 || f.record === 75)) || (f.archive % 100 === 71 && f.record === 4))
    )
      continue;
    const points = f.points,
      ys = points.map((p) => p[1]);
    if (Math.max(...ys) - Math.min(...ys) < 0.3) continue;
    const centre = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k] / points.length, 0));
    const sides = points.map((p, i) => sub(points[(i + 1) % points.length].slice(0, 3), p));
    const major = unit(sides.reduce((a, b) => (dot(a, a) > dot(b, b) ? a : b)));
    let best = null,
      nearest = 2.2;
    for (const run of runs) {
      if (Math.abs(dot(major, run.axis)) < 0.85) continue;
      const relative = sub(centre, run.a),
        t = Math.max(0, Math.min(run.length, dot(relative, run.axis)));
      const dist = Math.hypot(...relative.map((v, k) => v - t * run.axis[k]));
      if (dist < nearest) {
        nearest = dist;
        best = run;
      }
    }
    if (!best) continue;
    charts.set(f, (p) => {
      const delta = sub(p.slice(0, 3), best.a),
        u = dot(delta, best.axis);
      const across = Math.hypot(...delta.map((v, k) => v - u * best.axis[k]));
      return [u / 2.75, 0.43 + across / 2.55];
    });
  }
  return charts;
}

export const bargeboard = STONEFALLS_MATERIAL['oak-beam'];

function onEdge(a, b, p) {
  const dx = b[0] - a[0],
    dz = b[2] - a[2],
    len = dx * dx + dz * dz;
  if (len < 0.01) return false;
  const t = ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / len;
  return (
    t >= -0.002 &&
    t <= 1.002 &&
    Math.hypot(p[0] - a[0] - t * dx, p[2] - a[2] - t * dz) < 0.006 &&
    Math.abs(p[1] - a[1] - t * (b[1] - a[1])) < 0.055
  );
}

// Where a native roof ends in a paper-thin overhang, the outer edge of
// the underboarding drops to the bottom of a continuous fascia board.
export function eaveBoards(faces, roofs) {
  const rim = [];
  for (const f of roofs)
    if (f.normal[1] > 0)
      for (let i = 0; i < f.points.length; i++) rim.push([f.points[i], f.points[(i + 1) % f.points.length]]);
  const eaves = new Map();
  for (const f of faces) {
    const paired = f.archive % 100 === 69 && f.record === 3;
    if ((!paired && (f.archive % 100 !== 71 || f.record !== 4)) || f.normal[1] > -0.2) continue;
    const edges = [];
    for (let i = 0; i < f.points.length; i++) {
      const a = f.points[i],
        b = f.points[(i + 1) % f.points.length];
      if (rim.filter(([p, q]) => onEdge(p, q, a) && onEdge(p, q, b)).length === 1) edges.push(i);
    }
    if (edges.length || paired) eaves.set(f, edges);
  }
  return eaves;
}

export function finishEave(mesh, f, edges, finish, verge) {
  const upper = f.points,
    lower = upper.map((p) => p.slice(0, 3)),
    n = upper.length;
  const centre = upper.reduce((m, p) => [m[0] + p[0] / n, m[1] + p[2] / n], [0, 0]);
  const firstEdge = edges[0] ?? 0,
    first = upper[firstEdge],
    next = upper[(firstEdge + 1) % n];
  const along = unit([next[0] - first[0], 0, next[2] - first[2]]);
  const grain = (p) => [dot(p, along) / 1.8, (p[2] * along[0] - p[0] * along[2]) / 0.55];
  if (f.archive % 100 === 69) for (const p of lower) p[1] -= 0.105;
  for (const i of edges) {
    const j = (i + 1) % n,
      a = upper[i],
      b = upper[j];
    lower[i][1] = a[1] - 0.105;
    lower[j][1] = b[1] - 0.105;
    const axis = unit([b[0] - a[0], 0, b[2] - a[2]]),
      out = [axis[2], 0, -axis[0]];
    if ((a[0] - centre[0]) * out[0] + (a[2] - centre[1]) * out[2] < 0) out.forEach((v, k) => (out[k] = -v));
    mesh.face(
      [a, b, lower[j], lower[i]],
      out,
      verge ?? ((p) => [dot(p, axis) / 1.8, p[1] / 0.46]),
      verge ? bargeboard : finish.wood,
    );
    const depth = Math.max(...upper.map((p) => (a[0] - p[0]) * out[0] + (a[2] - p[2]) * out[2]));
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    // Exposed horizontal swaths have room for the visible ends of the rafters.
    // At a gable the slanted verge board already closes the whole edge.
    if (Math.abs(a[1] - b[1]) > 0.015 || f.normal[1] > -0.995 || depth < 0.28 || depth > 0.9 || length < 1.6) continue;
    const count = Math.floor(length / 1.35);
    for (let k = 0; k < count; k++) {
      const s = ((k + 0.5) * length) / count;
      const v = (u, d, y) => [a[0] + (s + u) * axis[0] - d * out[0], a[1] - y, a[2] + (s + u) * axis[2] - d * out[2]];
      const at = 0.055,
        end = depth * 0.88,
        w = 0.07;
      for (const sign of [-1, 1]) {
        const k = sign * w;
        mesh.face(
          [v(k, at, 0.09), v(k, end, 0.025), v(k, end, 0.195), v(k, at, 0.225)],
          axis.map((t) => sign * t),
          (p) => [dot(p, out) / 1.8, p[1] / 0.45],
          finish.wood,
        );
      }
      mesh.face(
        [v(-w, at, 0.09), v(w, at, 0.09), v(w, at, 0.225), v(-w, at, 0.225)],
        out,
        (p) => [dot(p, axis) / 0.45, p[1] / 0.45],
        finish.wood,
      );
      mesh.face(
        [v(-w, at, 0.225), v(w, at, 0.225), v(w, end, 0.195), v(-w, end, 0.195)],
        [0, -1, 0],
        grain,
        finish.wood,
      );
    }
  }
  mesh.face(lower, f.normal, verge ?? grain, verge ? bargeboard : finish.boards);
}
