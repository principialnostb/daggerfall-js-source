import { cottageUV } from './cottage205UV.mjs';
import { clip, walls, plasterPatch, stonePatch, tiled } from './house205Surface.mjs';
import { house205Holes } from './house205Openings.mjs';

const plate = 3.225,
  plinth = 0.56,
  proud = 0.042;
const distinct = (values) => [...new Set(values)].sort((a, b) => a - b);

function elevation(mesh, w, index) {
  const axis = w.dx === 0 ? 'x' : 'z',
    plane = axis === 'x' ? w.x : w.z;
  const s0 = axis === 'x' ? w.z : w.x,
    s1 = axis === 'x' ? w.endZ : w.endX;
  const lo = Math.min(s0, s1),
    hi = Math.max(s0, s1),
    gable = index === 2 || index === 5;
  const outline = [
    [lo, 0],
    [hi, 0],
    [hi, plate],
  ];
  if (gable) outline.push([(lo + hi) / 2, 8.05]);
  outline.push([lo, plate]);
  const holes = house205Holes.filter((h) => h.axis === axis && Math.abs(h.plane - plane) < 0.001);
  const xs = distinct([lo, hi, ...holes.flatMap((h) => [h.lo, h.hi])]);
  const ys = distinct([0, plinth, plate, ...(gable ? [8.05] : []), ...holes.flatMap((h) => [h.bottom, h.top])]);
  const pos = (s, y) => (axis === 'x' ? [plane, y, s] : [s, y, plane]);
  // The foundation meets its neighbour on a mitre, including the inward
  // street corner. Leave the native door leaf and its jambs unobstructed.
  const before = walls[(index + 5) % 6].normal,
    after = walls[(index + 1) % 6].normal;
  const footing = (s, y) => {
    const p = pos(s, y),
      end = Math.abs(s - s0) < 0.00001 ? before : Math.abs(s - s1) < 0.00001 ? after : [0, 0, 0];
    return p.map((c, k) => c + proud * (w.normal[k] + end[k]));
  };
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < ys.length; j++) {
      const [l, r] = xs.slice(i - 1, i + 1),
        [b, t] = ys.slice(j - 1, j + 1);
      if (holes.some((h) => l >= h.lo && r <= h.hi && b >= h.bottom && t <= h.top)) continue;
      const patch = clip(clip(clip(clip(outline, 0, l, true), 0, r, false), 1, b, true), 1, t, false);
      if (patch.length < 3) continue;
      if (t <= plinth) {
        stonePatch(
          mesh,
          patch.map((v) => footing(...v)),
          w,
        );
        if (t === plinth) {
          const ledge = [footing(l, t), footing(r, t), pos(r, t), pos(l, t)];
          mesh.face(
            ledge,
            [0, 1, 0],
            [
              [0, 0.96],
              [1, 0.96],
              [1, 1],
              [0, 1],
            ].map((v) => cottageUV('foundation', ...v)),
          );
        }
      } else
        plasterPatch(
          mesh,
          patch.map((v) => pos(...v)),
          w.normal,
        );
    }
}

function timber(mesh, a, b, out, thickness, depth) {
  const length = Math.hypot(...a.map((v, k) => b[k] - v)),
    dir = a.map((v, k) => (b[k] - v) / length);
  const n = [dir[1] * out[2] - dir[2] * out[1], dir[2] * out[0] - dir[0] * out[2], dir[0] * out[1] - dir[1] * out[0]];
  const v = (u, y, z) => a.map((v, k) => v + dir[k] * u + n[k] * y + out[k] * z);
  for (const [h0, d0, h1, d1, normal] of [
    [-thickness / 2, depth, thickness / 2, depth, out],
    [thickness / 2, depth, thickness / 2, 0, n],
    [-thickness / 2, 0, -thickness / 2, depth, n.map((v) => -v)],
  ]) {
    const stations = Math.ceil(length / 1.6);
    for (let i = 0; i < stations; i++) {
      const u0 = (i * length) / stations,
        u1 = ((i + 1) * length) / stations;
      const tex = [
        [0, 0],
        [(u1 - u0) / 1.6, 0],
        [(u1 - u0) / 1.6, (thickness + depth) / 0.3],
        [0, (thickness + depth) / 0.3],
      ];
      mesh.face(
        [v(u0, h0, d0), v(u1, h0, d0), v(u1, h1, d1), v(u0, h1, d1)],
        normal,
        tex.map(([u, t]) => cottageUV('wood', u, Math.min(1, t))),
      );
    }
  }
}

function quoins(mesh, w, previous, i) {
  if (previous.dx * w.dz - previous.dz * w.dx < 0) return;
  const ax = w.dx,
    az = w.dz,
    bx = -previous.dx,
    bz = -previous.dz;
  const transform = (a, b, h) => [w.x + ax * a + bx * b, h, w.z + az * a + bz * b];
  const mortar = 0.013;
  for (let k = 0; k < 9; k++) {
    const b = plinth + (k * (plate - plinth)) / 9 + mortar,
      t = plinth + ((k + 1) * (plate - plinth)) / 9 - mortar;
    const short = 0.285 + 0.025 * Math.cos(k + i),
      long = 0.53 + 0.035 * Math.sin(3 * k + i);
    const [l, r] = (k + i) % 2 ? [long, short] : [short, long];
    const ext = 0.044,
      chip = 0.018;
    const outline = [
      [-ext + chip, -ext],
      [l - chip, -ext],
      [l, -ext + chip],
      [l, 0.003],
      [0.003, 0.003],
      [0.003, r],
      [-ext + chip, r],
      [-ext, r - chip],
      [-ext, -ext + chip],
    ];
    const clay = (k + 3 * i) % 7 === 2 || (k + 2 * i) % 5 === 0 ? 'brick2' : 'brick';
    const atlas = (s, h, cap = 0) => {
      const u = Math.min(0.997, Math.max(0.003, (s + 0.08) / 0.74));
      return cottageUV(
        clay,
        (i + k) % 2 ? 1 - u : u,
        Math.min(0.98, Math.max(0.02, 0.07 + (0.86 * (t - h)) / (t - b) + cap)),
      );
    };
    for (let j = 0; j < outline.length; j++) {
      if (j === 3 || j === 4) continue; // the rear of each arm is within the plaster
      const [a, c] = outline[j],
        [d, e] = outline[(j + 1) % outline.length];
      const n = [(e - c) * ax - (d - a) * bx, 0, (e - c) * az - (d - a) * bz];
      mesh.face([transform(a, c, b), transform(d, e, b), transform(d, e, t), transform(a, c, t)], n, [
        atlas(a + c, b),
        atlas(d + e, b),
        atlas(d + e, t),
        atlas(a + c, t),
      ]);
      for (const [h, up] of [
        [b, -1],
        [t, 1],
      ])
        mesh.face(
          [transform(0, 0, h), transform(a, c, h), transform(d, e, h)],
          [0, up, 0],
          [atlas(0, h), atlas(a + c, h, 0.03), atlas(d + e, h, 0.03)],
        );
    }
  }
}

export function buildWalls(mesh) {
  walls.forEach((w, i) => {
    elevation(mesh, w, i);
    quoins(mesh, w, walls[(i + 5) % 6], i);
    if (i === 2 || i === 5) {
      const [a, b] = [
          [w.x, plate, w.z],
          [w.endX, plate, w.endZ],
        ],
        peak = [(a[0] + b[0]) / 2, 7.99, (a[2] + b[2]) / 2];
      timber(mesh, a, b, w.normal, 0.12, 0.064);
      timber(mesh, a, peak, w.normal, 0.115, 0.07);
      timber(mesh, b, peak, w.normal, 0.115, 0.07);
    }
  });
}

// Sloping planked ceilings inside the two projecting verges.
export function buildSoffits(mesh, surfaces) {
  for (const { points: p, archive, normal } of surfaces.filter((f) => f.archive === 0 || f.archive === 171)) {
    const gableEnd = p.every((v) => v[0] < -9),
      along = (v) => (gableEnd ? v[2] : v[0]),
      across = (v) => (gableEnd ? v[0] : v[2]);
    const vertical = Math.abs(normal[1]) < 0.9;
    tiled(mesh, p, normal, 'wood', (v) => [
      (along(v) + 0.27) / 1.6,
      (vertical ? v[1] + 0.32 * across(v) : across(v)) / 0.24,
    ]);
    if (archive === 171) {
      // The deep projecting eave has exposed timber on its inner face.
      // Keep the bevel clear of the masonry at the two enclosed gable ends.
      const nearest = p.reduce((best, v) => (v[1] > best[1] ? v : best));
      const middle = p.filter((v) => v[1] < nearest[1]);
      if (middle.length === 2) {
        const foot = middle[0].map((v, k) => (v + middle[1][k]) / 2);
        timber(mesh, foot, nearest, normal, 0.12, 0.075);
      }
    }
  }
}
