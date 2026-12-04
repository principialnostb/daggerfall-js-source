import { cottageUV } from './cottage205UV.mjs';

// ARCH3D coordinates in metres, starting at the street corner beside the door.
const footprint = [
  [-10.4, -0.8],
  [2.4, -0.8],
  [2.4, -7.2],
  [12, -7.2],
  [12, 8.8],
  [-10.4, 8.8],
];
let distance = 0;
export const walls = footprint.map(([x, z], i) => {
  const [endX, endZ] = footprint[(i + 1) % footprint.length],
    length = Math.hypot(endX - x, endZ - z);
  const dx = (endX - x) / length,
    dz = (endZ - z) / length;
  const w = { x, z, endX, endZ, dx, dz, length, origin: distance, normal: [dz, 0, -dx] };
  distance += length;
  return w;
});

export function clip(points, axis, value, above) {
  const out = [];
  if (!points.length) return out;
  let a = points.at(-1),
    da = (a[axis] - value) * (above ? 1 : -1);
  for (const b of points) {
    const db = (b[axis] - value) * (above ? 1 : -1);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) out.push(a.map((x, k) => x + ((b[k] - x) * da) / (da - db)));
    if (db >= 0) out.push(b);
    a = b;
    da = db;
  }
  return out;
}

// UVs are attached before clipping, so a cut through a triangular gable or
// a hip does not distort the metric width of a stone, straw bundle or board.
export function visitCells(points, uStep, vStep, visit) {
  const us = points.map((p) => p[3]),
    vs = points.map((p) => p[4]);
  const i0 = Math.floor(Math.min(...us) / uStep),
    i1 = Math.ceil(Math.max(...us) / uStep);
  const j0 = Math.floor(Math.min(...vs) / vStep),
    j1 = Math.ceil(Math.max(...vs) / vStep);
  for (let i = i0; i < i1; i++) {
    const strip = clip(clip(points, 3, i * uStep, true), 3, (i + 1) * uStep, false);
    if (strip.length < 3) continue;
    for (let j = j0; j < j1; j++) {
      const cell = clip(clip(strip, 4, j * vStep, true), 4, (j + 1) * vStep, false);
      // Intersections at an original corner can coincide after Float32
      // conversion. Drop repeated/collinear rim vertices before fanning.
      for (let k = cell.length - 1; k >= 0 && cell.length >= 3; k--) {
        const a = cell[(k + cell.length - 1) % cell.length],
          b = cell[k],
          c = cell[(k + 1) % cell.length];
        const ux = b[0] - a[0],
          uy = b[1] - a[1],
          uz = b[2] - a[2],
          vx = c[0] - b[0],
          vy = c[1] - b[1],
          vz = c[2] - b[2];
        const size = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
        if (size < 1e-6 * (Math.hypot(ux, uy, uz) + Math.hypot(vx, vy, vz))) cell.splice(k, 1);
      }
      if (cell.length >= 3) visit(cell, i, j);
    }
  }
}

export function tiled(mesh, points, normal, name, project) {
  const decorated = points.map((p) => [...p, ...project(p)]);
  visitCells(decorated, 1, 1, (patch, i, j) => {
    mesh.face(
      patch.map((p) => p.slice(0, 3)),
      normal,
      patch.map((p) => cottageUV(name, p[3] - i, p[4] - j)),
    );
  });
}

function perimeter(w, p) {
  return w.origin + (p[0] - w.x) * w.dx + (p[2] - w.z) * w.dz;
}

export function plasterPatch(mesh, points, normal) {
  const [x, , z] = points[0];
  const w = walls.find(
    (w) =>
      w.normal[0] === normal[0] &&
      w.normal[2] === normal[2] &&
      Math.abs((x - w.x) * normal[0] + (z - w.z) * normal[2]) < 0.1,
  );
  if (!w) throw Error('Unrecognised plaster elevation at ' + points[0]);
  // Sixteen complete repeats around the footprint, with one continuous
  // projection across the cutouts and the returns beside the window arches.
  tiled(mesh, points, normal, 'plaster', (p) => [perimeter(w, p) / 4.8, (3.225 - p[1]) / 4.8]);
}

export function stonePatch(mesh, points, w) {
  tiled(mesh, points, w.normal, 'foundation', (p) => [perimeter(w, p) / 2.4, (0.56 - p[1]) / 0.84]);
}
