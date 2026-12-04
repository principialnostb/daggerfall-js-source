import { cottageUV } from './cottage205UV.mjs';
import { visitCells, tiled } from './house205Surface.mjs';

const ridge = 8.45,
  up = [0, 1, 0];
const clamp = (v, l, h) => Math.max(l, Math.min(h, v));

// Sample an uninterrupted straw pitch from the supplied Pixal mesh. Subtract
// its per-row profile: the grain and surface undulation are transferable, but
// the donor roof's pitch, gable and chimney are not this lot's measurements.
function strawRelief(scan) {
  const cols = 33,
    rows = 13,
    heights = new Float32Array(cols * rows).fill(-Infinity);
  const x0 = -0.265,
    x1 = 0.09,
    z0 = -0.064,
    z1 = 0.024,
    ix = (x) => ((x - x0) / (x1 - x0)) * (cols - 1),
    iz = (z) => ((z - z0) / (z1 - z0)) * (rows - 1);
  for (let i = 0; i < scan.indices.length; i += 3) {
    const a = 3 * scan.indices[i],
      b = 3 * scan.indices[i + 1],
      c = 3 * scan.indices[i + 2],
      p = scan.positions;
    const x = p[a],
      z = p[a + 2],
      xB = p[b] - x,
      zB = p[b + 2] - z,
      xC = p[c] - x,
      zC = p[c + 2] - z,
      det = xB * zC - zB * xC;
    if (Math.abs(det) < 1e-10 || Math.max(p[a + 1], p[b + 1], p[c + 1]) < 0.025) continue;
    const minX = Math.max(0, Math.ceil(ix(Math.min(x, p[b], p[c])))),
      maxX = Math.min(cols - 1, Math.floor(ix(Math.max(x, p[b], p[c]))));
    const minZ = Math.max(0, Math.ceil(iz(Math.min(z, p[b + 2], p[c + 2])))),
      maxZ = Math.min(rows - 1, Math.floor(iz(Math.max(z, p[b + 2], p[c + 2]))));
    for (let k = minZ; k <= maxZ; k++)
      for (let j = minX; j <= maxX; j++) {
        const rx = x0 + (j * (x1 - x0)) / (cols - 1) - x,
          rz = z0 + (k * (z1 - z0)) / (rows - 1) - z;
        const s = (rx * zC - rz * xC) / det,
          t = (xB * rz - zB * rx) / det;
        if (s >= 0 && t >= 0 && s + t <= 1)
          heights[j + k * cols] = Math.max(
            heights[j + k * cols],
            p[a + 1] + s * (p[b + 1] - p[a + 1]) + t * (p[c + 1] - p[a + 1]),
          );
      }
  }
  for (let z = 0; z < rows; z++) {
    const row = Array.from(heights.slice(z * cols, (z + 1) * cols))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (row.length < cols * 0.8) throw Error('Missing thatch surface in house 205 donor');
    const median = row[Math.floor(row.length / 2)];
    for (let x = 0; x < cols; x++) {
      const i = x + z * cols;
      heights[i] = Number.isFinite(heights[i]) ? clamp((heights[i] - median) * 4, -0.035, 0.035) : 0;
    }
  }
  const mirror = (v) => 1 - Math.abs(1 - (((v % 2) + 2) % 2));
  return (u, v) => {
    const x = mirror(u * 0.42) * (cols - 1),
      z = mirror(v * 1.13) * (rows - 1),
      i = Math.floor(x),
      k = Math.floor(z);
    const at = (dx, dz) => heights[Math.min(rows - 1, k + dz) * cols + Math.min(cols - 1, i + dx)];
    const a = at(0, 0) + (at(1, 0) - at(0, 0)) * (x - i),
      b = at(0, 1) + (at(1, 1) - at(0, 1)) * (x - i);
    return a + (b - a) * (z - k);
  };
}

const edgeKey = (a, b) =>
  [a, b]
    .map((p) => p.map((x) => Math.round(x * 1000)).join(','))
    .sort()
    .join('/');

function coverPitch(mesh, surface, relief, edges) {
  const { points, n } = surface,
    span = Math.hypot(n[0], n[2]),
    norm = Math.hypot(...n);
  const downDirection = [(n[0] * n[1]) / (norm * span), -span / norm, (n[2] * n[1]) / (norm * span)];
  // Follow one set of level courses even across the steeper turned gables.
  const u = (p) => (-n[2] * p[0] + n[0] * p[2]) / span,
    v = (p) => (ridge - p[1]) / 0.722;
  const uv = (p) => [u(p) / 3.2, v(p) / 2];
  // Decking under the thatch and a complete return on each verge prevent
  // light leaks where the pitch changes at the valley or a folded gable.
  const low = (p) => [p[0], p[1] - 0.125, p[2]],
    bed = points.map(low);
  tiled(mesh, bed, n, 'thatch', uv);
  const boundary = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      len = Math.hypot(...a.map((x, k) => b[k] - x));
    if (len < 0.001) continue;
    const dx = b[0] - a[0],
      dz = b[2] - a[2];
    boundary.push({ x: a[0], z: a[2], dx, dz, length: Math.hypot(dx, dz) });
    // At a fold the abutting pitches close on their shared edge. A vertical
    // fascia here would cut through the straw like an artificial diagonal fin.
    if (edges.get(edgeKey(a, b)) > 1) continue;
    const edge = [a, b, low(b), low(a)],
      mid = [(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2];
    const outward = mid.map((x, k) => (k === 1 ? 0 : x - points.reduce((s, p) => s + p[k] / points.length, 0)));
    const slope = (p) =>
      ((p[0] - a[0]) * (b[0] - a[0]) + (p[2] - a[2]) * (b[2] - a[2])) / ((b[0] - a[0]) ** 2 + (b[2] - a[2]) ** 2);
    tiled(mesh, edge, outward, 'thatchEdge', (p) => [
      (slope(p) * len) / 1.6,
      (a[1] + (b[1] - a[1]) * slope(p) - p[1]) / 0.16,
    ]);
  }
  // Four physical courses per image repeat. Subdivide across each bundle
  // to carry the roof relief without bending the registered lintel or ridge.
  visitCells(
    points.map((p) => [...p, ...uv(p)]),
    1 / 12,
    1 / 8,
    (poly, i, j) => {
      const row = Math.floor(j / 2),
        phase = (row * 7 + Math.floor(row / 3) * 5) % 12,
        tileX = Math.floor((i + phase) / 12);
      const repeatV = ((row + 2 * Math.floor(row / 4)) % 4) / 4;
      const warped = poly.map((p) => {
        const s = p[3] * 3.2,
          t = p[4] * 2;
        let edgeDistance = Infinity;
        for (const q of boundary)
          edgeDistance = Math.min(edgeDistance, Math.abs((p[0] - q.x) * q.dz - (p[2] - q.z) * q.dx) / q.length);
        const blend = clamp(edgeDistance / 0.32, 0, 1);
        // Hand-laid bundles sag over their neighbours. Both adjoining course
        // lips use the same deformation at the joint. Fade precisely into hips,
        // valleys and end verges so the original shell stays watertight.
        const sag =
          blend *
          (0.093 * Math.sin(s * 1.14 + 0.52 * t + 0.62 * Math.sin(s * 0.42 + t * 0.33)) +
            0.026 * Math.sin(s * 3.48 - 0.76 * t) +
            0.02 * Math.sin(s * 6.2 + t * 1.6));
        const base = downDirection.map((v, k) => p[k] + v * sag);
        const local = p[4] * 4 - row,
          scuff = relief(s, t);
        const bite = (0.021 + 0.012 * Math.sin(2.4 * s + t) ** 2) * (1 - local);
        return { base, top: [base[0], base[1] - clamp(bite - scuff * 0.65, 0.001, 0.061) * blend, base[2]] };
      });
      const top = warped.map((w) => w.top);
      const art = poly.map((p) => cottageUV('thatch', p[3] + phase / 12 - tileX, repeatV + p[4] - row / 4));
      mesh.face(top, n, art);
      if (j % 2 !== 1) return;
      for (let m = 0; m < poly.length; m++) {
        const k = (m + 1) % poly.length,
          a = poly[m],
          b = poly[k];
        if (Math.abs(a[4] * 4 - row - 1) + Math.abs(b[4] * 4 - row - 1) > 1e-7) continue;
        mesh.face(
          [top[m], top[k], low(warped[k].base), low(warped[m].base)],
          [n[0], 0, n[2]],
          [
            cottageUV('thatchEdge', a[3] + phase / 12 - tileX, 0),
            cottageUV('thatchEdge', b[3] + phase / 12 - tileX, 0),
            cottageUV('thatchEdge', b[3] + phase / 12 - tileX, 0.7),
            cottageUV('thatchEdge', a[3] + phase / 12 - tileX, 0.7),
          ],
        );
      }
    },
  );
}

function ridgeRoll(mesh, a, b) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    length = Math.hypot(dx, dz),
    nx = -dz / length,
    nz = dx / length;
  const sections = Math.ceil(length / 0.78),
    radius = 0.19;
  const point = (s, theta, r) => [
    a[0] + (dx * s) / length + nx * r * Math.cos(theta),
    ridge - radius + r * Math.sin(theta),
    a[1] + (dz * s) / length + nz * r * Math.cos(theta),
  ];
  for (let i = 0; i < sections; i++)
    for (let j = 0; j < 7; j++) {
      const s0 = (i * length) / sections,
        s1 = ((i + 1) * length) / sections,
        t0 = (j * Math.PI) / 7,
        t1 = ((j + 1) * Math.PI) / 7;
      const n = [nx * Math.cos((t0 + t1) / 2), Math.sin((t0 + t1) / 2), nz * Math.cos((t0 + t1) / 2)];
      const uv = [
        [0, j / 7],
        [(s1 - s0) / 1.6, j / 7],
        [(s1 - s0) / 1.6, (j + 1) / 7],
        [0, (j + 1) / 7],
      ];
      mesh.face(
        [point(s0, t0, radius), point(s1, t0, radius), point(s1, t1, radius), point(s0, t1, radius)],
        n,
        uv.map((v) => cottageUV('ridge', ...v)),
      );
    }
  for (const s of [0, length]) {
    const ring = Array.from({ length: 8 }, (_, j) => point(s, (j * Math.PI) / 7, radius));
    mesh.face(
      ring,
      [dx * (s ? 1 : -1), 0, dz * (s ? 1 : -1)],
      ring.map((_, j) =>
        cottageUV('thatchEdge', 0.5 + 0.45 * Math.cos((j * Math.PI) / 7), 0.8 - 0.6 * Math.sin((j * Math.PI) / 7)),
      ),
    );
  }
}

function stack(mesh, x, z, base, top) {
  // Keep the two original GENRAS chimney locations. A corbelled weathering
  // course and a hollow mouth stop rain entering the thatch and the flue.
  const ring = (y, r) =>
    [
      [-r, -r],
      [r, -r],
      [r, r],
      [-r, r],
    ].map(([a, b]) => [x + a, y, z + b]);
  const normals = [
    [0, 0, -1],
    [1, 0, 0],
    [0, 0, 1],
    [-1, 0, 0],
  ];
  const rings = [
    [base, 0.34],
    [top - 0.25, 0.34],
    [top - 0.19, 0.405],
    [top - 0.05, 0.405],
    [top, 0.36],
  ];
  for (let i = 1; i < rings.length; i++)
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4,
        [b, rb] = rings[i - 1],
        [t, rt] = rings[i],
        below = ring(b, rb),
        above = ring(t, rt);
      const faces = [below[j], below[k], above[k], above[j]],
        n = normals[j];
      if (i === 1)
        tiled(mesh, faces, n, 'stone', (p) => [((j % 2 ? p[2] - z : p[0] - x) + 0.83) / 1.6, (top - p[1]) / 1.06]);
      else
        mesh.face(
          faces,
          n,
          [
            [0, 0.96],
            [1, 0.96],
            [1, 0.08],
            [0, 0.08],
          ].map((v) => cottageUV('brick', ...v)),
        );
    }
  const outer = ring(top, 0.36),
    inner = ring(top, 0.2),
    floor = ring(top - 0.3, 0.2);
  for (let j = 0; j < 4; j++) {
    const k = (j + 1) % 4;
    mesh.face(
      [outer[j], outer[k], inner[k], inner[j]],
      up,
      [
        [0, 0.05],
        [1, 0.05],
        [0.8, 0.4],
        [0.2, 0.4],
      ].map((v) => cottageUV('brick', ...v)),
    );
    mesh.face(
      [inner[j], inner[k], floor[k], floor[j]],
      normals[j].map((v) => -v),
      [
        [0, 0.65],
        [0.4, 0.65],
        [0.4, 0.97],
        [0, 0.97],
      ].map((v) => cottageUV('stone', ...v)),
    );
  }
  mesh.face(
    floor,
    up,
    [
      [0, 0.5],
      [0.15, 0.5],
      [0.15, 0.6],
      [0, 0.6],
    ].map((v) => cottageUV('stone', ...v)),
  );
}

export function buildRoof(mesh, surfaces, scan) {
  const relief = strawRelief(scan);
  const roof = surfaces.filter((f) => f.archive === 169),
    edges = new Map();
  for (const { points } of roof)
    for (let i = 0; i < points.length; i++) {
      const key = edgeKey(points[i], points[(i + 1) % points.length]);
      edges.set(key, 1 + (edges.get(key) ?? 0));
    }
  for (const surface of roof) coverPitch(mesh, { points: surface.points, n: surface.normal }, relief, edges);
  ridgeRoll(mesh, [-10.4, 4], [7.2, 4]);
  ridgeRoll(mesh, [7.2, -7.2], [7.2, 4]);
  for (const chimney of chimneys) stack(mesh, ...chimney);
}

const chimneys = [
  [7.4, 8.0, 3.54, 5.72],
  [11.2, -6.4, 3.5, 5.82],
];
export function chimneyColliders(mesh) {
  for (const [x, z, bottom, top] of chimneys) {
    const rim = [
      [-0.36, -0.36],
      [0.36, -0.36],
      [0.36, 0.36],
      [-0.36, 0.36],
    ].map(([u, v]) => [x + u, top, z + v]);
    mesh.face(rim, up);
    for (let i = 0; i < 4; i++) {
      const a = rim[i],
        b = rim[(i + 1) % 4];
      mesh.face([a, b, [b[0], bottom, b[2]], [a[0], bottom, a[2]]], [b[2] - a[2], 0, a[0] - b[0]]);
    }
  }
}
