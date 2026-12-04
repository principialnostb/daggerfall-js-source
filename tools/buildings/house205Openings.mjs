import { cottageUV } from './cottage205UV.mjs';
import { plasterPatch } from './house205Surface.mjs';
import { buildWindowBox } from './house205WindowBox.mjs';

// Native ARCH3D metres. On the lower storey 112:3 repeats over 1.6 m
// bays. The glass occupies texels 8..56 and rows 36..70 of climate 012:3.
const shapes = {
  ground: { half: 0.6, sill: 1.4613, spring: 1.755, rise: 0.563, trim: 0.132 },
  loft: { half: 0.6, sill: 4.683, spring: 4.973, rise: 0.566, trim: 0.118 },
};

function row(axis, plane, sign, centres, shape = shapes.ground) {
  return centres.map((centre) => ({
    axis,
    plane,
    sign,
    centre,
    ...shape,
    lo: centre - shape.half,
    hi: centre + shape.half,
    bottom: shape.sill,
    top: shape.spring + shape.rise,
  }));
}
function loft(axis, plane, centre) {
  // Only the two complete native arches fit under each projecting hood.
  // Keep their original height and discard cropped repeats at the rake.
  return row(axis, plane, -1, [centre - 0.82, centre + 0.82], shapes.loft);
}
const windows = [
  ...row('z', -0.8, -1, [-3.2, -1.6]),
  ...row('x', 12, 1, [-3.2, -1.6]),
  ...row('z', 8.8, 1, [-6.4, -1.6, 0, 1.6, 3.2]),
  ...row('x', -10.4, -1, [3.2, 4.8]),
  ...row('z', -7.2, -1, [6.4, 8]),
  ...loft('x', -10.4, 4),
  ...loft('z', -7.2, 7.2),
];
const entrance = { axis: 'z', plane: -0.8, sign: -1, centre: -6.225, lo: -6.85, hi: -5.6, bottom: 0, top: 2.25 };
export const house205Holes = [...windows, entrance];

const rect = (l, b, r, t) => [
  [l, b],
  [r, b],
  [r, t],
  [l, t],
];
const wood = (s, t) => cottageUV('wood', s, t);

// Build in the vertical plane of a wall. Local s increases along the wall,
// y is height, d is positive towards the viewer on all four façades.
function facade(mesh, { axis, plane, sign, centre }) {
  const normal = (s, y, d) => (axis === 'z' ? [s, y, sign * d] : [sign * d, y, s]);
  const point = ([s, y], d) => (axis === 'z' ? [centre + s, y, plane + sign * d] : [plane + sign * d, y, centre + s]);
  const front = (p, d, uv) =>
    mesh.face(
      p.map((v) => point(v, d)),
      normal(0, 0, 1),
      uv,
    );
  const join = (a, b, da, c, e, dc, n, uv) =>
    mesh.face([point(a, da), point(b, da), point(e, dc), point(c, dc)], normal(...n), uv);
  return { point, normal, front, join };
}

// Outward normals of a counterclockwise convex block. All four side faces
// get a real length and depth in their UVs so the joints read from the side.
function block(f, poly, near, far, name, seed, bevel = 0.008) {
  const count = poly.length;
  const edges = poly.map(([s, y], i) => {
    const [u, v] = poly[(i + 1) % count],
      len = Math.hypot(u - s, v - y);
    return [(v - y) / len, (s - u) / len];
  });
  const inner = poly.map(([s, y], i) => {
    const a = edges[(i + count - 1) % count],
      b = edges[i],
      m = bevel / (1 + a[0] * b[0] + a[1] * b[1]);
    return [s - (a[0] + b[0]) * m, y - (a[1] + b[1]) * m];
  });
  const cx = poly.reduce((sum, p) => sum + p[0], 0) / count;
  const cy = poly.reduce((sum, p) => sum + p[1], 0) / count;
  const ox = 0.38 + ((seed * 13) % 7) * 0.036,
    oy = 0.35 + ((seed * 17) % 9) * 0.033;
  const coords = ([s, y], d = 0) =>
    cottageUV(
      name,
      Math.max(0.02, Math.min(0.98, ox + (s - cx) * 0.58)),
      Math.max(0.02, Math.min(0.98, oy - (y - cy + d) * 0.83)),
    );
  f.front(
    inner,
    far,
    inner.map((p) => coords(p)),
  );
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count,
      a = poly[i],
      b = poly[j],
      n = edges[i];
    f.join(
      a,
      b,
      near,
      a,
      b,
      far - bevel,
      [...n, 0],
      [coords(a, near - far), coords(b, near - far), coords(b), coords(a)],
    );
    f.join(
      a,
      b,
      far - bevel,
      inner[i],
      inner[j],
      far,
      [...n, 1],
      [coords(a), coords(b), coords(inner[j]), coords(inner[i])],
    );
  }
}

function windowMesh(mesh, opening, index) {
  const f = facade(mesh, opening),
    { half, sill, spring, rise, trim } = opening;
  const segments = 9,
    depth = -0.094;
  const arc = (a, w, h) => [Math.cos(a) * w, spring + Math.sin(a) * h];
  const outer = [],
    rim = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI;
    rim.push(arc(a, half, rise));
    outer.push(arc(a, half + trim, rise + trim));
  }
  const border = [...rim, [-half, sill], [half, sill]];
  const inset = border.map(([s, y]) => [
    (s * (half - 0.026)) / half,
    y >= spring ? spring + ((y - spring) * (rise - 0.028)) / rise : y + 0.024,
  ]);
  for (let i = 0; i < segments; i++) {
    const a = rim[i],
      b = rim[i + 1],
      top = spring + rise;
    plasterPatch(
      mesh,
      [a, b, [b[0], top], [a[0], top]].map((v) => f.point(v, 0)),
      f.normal(0, 0, 1),
    );
  }
  // Closed pane with independent lead texture and transmission. The reveal
  // and weather bead meet the glass at the inside face of the frame.
  const glass = ([x, y]) =>
    cottageUV(
      'glass',
      index % 2 ? 0.5 - x / (2 * half) : 0.5 + x / (2 * half),
      (spring + rise - y) / (spring + rise - sill),
    );
  f.front(border, depth, border.map(glass));
  for (let i = 0; i < border.length; i++) {
    const j = (i + 1) % border.length,
      a = border[i],
      b = border[j],
      len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = [(a[1] - b[1]) / len, (b[0] - a[0]) / len, 0];
    const frameUV = [wood(0.11, 0.18), wood(0.11 + len * 0.6, 0.18), wood(0.11 + len * 0.6, 0.72), wood(0.11, 0.72)];
    f.join(a, b, 0.012, a, b, -0.058, n, frameUV);
    f.join(a, b, -0.058, inset[i], inset[j], -0.066, [n[0], n[1], 1], frameUV);
    f.join(inset[i], inset[j], -0.066, inset[i], inset[j], depth, n, frameUV);
  }
  for (let i = 0; i < segments; i++) {
    const a = (Math.PI * i) / segments,
      b = (Math.PI * (i + 1)) / segments,
      gap = 0.0055;
    const bedding = [rim[i], outer[i], outer[i + 1], rim[i + 1]];
    f.front(
      bedding,
      0.004,
      bedding.map(() => cottageUV('sill', 0.53, 0.61)),
    );
    block(
      f,
      [
        arc(a + gap, half, rise),
        arc(a + gap, half + trim, rise + trim),
        arc(b - gap, half + trim, rise + trim),
        arc(b - gap, half, rise),
      ],
      0.005,
      0.076 + (i === 4 ? 0.013 : ((i + index) % 3) * 0.003),
      (i + index * 3) % 4 === 0 ? 'brick2' : 'brick',
      i + index,
    );
  }
  for (const s of [-1, 1]) {
    const l = s < 0 ? -half - trim : half,
      r = l + trim,
      mid = sill + (spring - sill) * 0.51;
    block(f, rect(l, sill, r, mid - 0.005), -0.005, 0.077, 'brick', index + 2);
    block(f, rect(l, mid + 0.005, r, spring), -0.005, 0.079, 'brick', index + 5);
  }
  // The cottage pack supplies warm sandstone for the sill and its two caps.
  const extent = half + trim + 0.025,
    mid = ((index % 3) - 1) * 0.04;
  for (const [l, r, seed] of [
    [-extent, mid - 0.003, 1],
    [mid + 0.003, extent, 4],
  ])
    block(f, rect(l, sill - 0.115, r, sill + 0.008), -0.008, 0.144, 'sill', index + seed, 0.011);
  // A single lightly profiled timber mullion supports each wide light.
  // Its shoulders extend just into the painted perimeter of the pane.
  if (half > 0.5) {
    const bar = rect(-0.016, sill + 0.012, 0.016, spring + rise - 0.013);
    f.front(
      bar,
      -0.057,
      bar.map(([s, y]) => wood(0.1 + 0.58 * (y - sill), 0.28 + s * 5)),
    );
    for (const s of [-0.016, 0.016]) {
      const a = [s, sill + 0.012],
        b = [s, spring + rise - 0.013];
      f.join(
        a,
        b,
        -0.057,
        a,
        b,
        depth,
        [Math.sign(s), 0, 0],
        [wood(0.1, 0.35), wood(0.64, 0.35), wood(0.64, 0.55), wood(0.1, 0.55)],
      );
    }
  }
}

function frameTimber(f, l, b, r, t, across) {
  const p = rect(l, b, r, t),
    near = -0.032,
    far = 0.088;
  const along = ([x, y]) => (across ? (x - l) / (r - l) : (y - b) / (t - b));
  const wide = ([x, y]) => (across ? (t - y) / (t - b) : (x - l) / (r - l));
  f.front(
    p,
    far,
    p.map((v) => wood(0.04 + 0.9 * along(v), 0.12 + 0.74 * wide(v))),
  );
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      a = p[i],
      z = p[j],
      n = [z[1] - a[1], a[0] - z[0], 0];
    const end = across ? i % 2 === 1 : i % 2 === 0;
    const uv = end
      ? rect(0.18, 0.18, 0.86, 0.72).map(([s, y]) => cottageUV('endgrain', s, y))
      : [wood(0.04, 0.77), wood(0.94, 0.77), wood(0.94, 0.19), wood(0.04, 0.19)];
    f.join(a, z, near, a, z, far, n, uv);
  }
}

function doorMesh(mesh) {
  const f = facade(mesh, entrance),
    w = 0.625,
    h = 2.25;
  // The actual leaf in wood_door.png occupies (25,22)..(233,506).
  // 'boards' retains this texture registration with the ironwork removed.
  // Bands and hammered bolt heads independently project the original iron.
  const xy = ([x, y]) => [((x - 25) / 208) * 1.25 - w, ((506 - y) / 484) * h];
  const uv = ([x, y], name = 'door') => cottageUV(name, (x - 25) / 208, (y - 22) / 484);
  const leaf = rect(25, 22, 233, 506);
  f.front(
    leaf.map(xy),
    -0.043,
    leaf.map((v) => uv(v, 'boards')),
  );
  const joints = [25, 82, 132, 180, 233];
  for (let i = 1; i < joints.length; i++) {
    const l = joints[i - 1] + 0.45,
      r = joints[i] - 0.45,
      front = -0.022 + (i % 3) * 0.002;
    const board = rect(l, 22, r, 506);
    f.front(
      board.map(xy),
      front,
      board.map((v) => uv(v, 'boards')),
    );
    for (const [x, side] of [
      [l, -1],
      [r, 1],
    ]) {
      const a = [x, 22],
        b = [x, 506],
        c = [x + side * 0.65, 22],
        e = [x + side * 0.65, 506];
      f.join(
        xy(a),
        xy(b),
        front,
        xy(c),
        xy(e),
        -0.043,
        [side, 0, 1],
        [a, b, e, c].map((v) => uv(v, 'boards')),
      );
    }
  }
  frameTimber(f, -w - 0.1, 0, -w, h, false);
  frameTimber(f, w, 0, w + 0.1, h, false);
  frameTimber(f, -w - 0.15, h, w + 0.15, h + 0.17, true);
  function ironPlate(outline, near, far) {
    const q = outline.map(xy);
    f.front(
      q,
      far,
      outline.map((v) => uv(v)),
    );
    for (let i = 0; i < q.length; i++) {
      const j = (i + 1) % q.length,
        a = q[i],
        b = q[j],
        dx = b[0] - a[0],
        dy = b[1] - a[1];
      f.join(
        a,
        b,
        far,
        a,
        b,
        near,
        [-dy, dx, 0],
        [
          [0.13, 0.83],
          [0.72, 0.83],
          [0.72, 0.48],
          [0.13, 0.48],
        ].map((v) => cottageUV('iron', ...v)),
      );
    }
  }
  function bolt(x, y) {
    const base = Array.from({ length: 8 }, (_, i) => [
      x + 6.9 * Math.cos((i * Math.PI) / 4),
      y + 9.1 * Math.sin((i * Math.PI) / 4),
    ]);
    const crown = base.map(([a, b]) => [x + (a - x) * 0.57, y + (b - y) * 0.57]);
    f.front(
      crown.map(xy),
      0.057,
      crown.map((v) => uv(v)),
    );
    for (let i = 0; i < base.length; i++) {
      const j = (i + 1) % 8,
        a = ((i + 0.5) * Math.PI) / 4;
      f.join(
        xy(base[i]),
        xy(base[j]),
        0.026,
        xy(crown[i]),
        xy(crown[j]),
        0.057,
        [Math.cos(a), -Math.sin(a), 1],
        [base[i], base[j], crown[j], crown[i]].map((v) => uv(v)),
      );
    }
  }
  for (const row of [114, 407]) {
    const t = row - 20,
      b = row + 20;
    ironPlate(
      [
        [27, t + 2],
        [30, t],
        [226, t],
        [229, t + 2],
        [229, b - 2],
        [226, b],
        [30, b],
        [27, b - 2],
      ],
      -0.021,
      0.026,
    );
    for (const x of [49, 92, 131, 171, 208]) bolt(x, row);
    // Forged pintle at the hinged edge with two knuckles and a raised cap.
    const [, middle] = xy([230, row]),
      shaft = 0.034;
    const lo = middle - 0.044,
      hi = middle + 0.044;
    // The oak casing stands in front of the leaf. An offset neck carries
    // the strap beyond that casing so the hinge pin can actually turn.
    const l = w - 0.067,
      r = w;
    f.join(
      [l, lo],
      [l, hi],
      0.025,
      [r, lo],
      [r, hi],
      0.109,
      [-0.5, 0, 1],
      [
        [0.23, 0.71],
        [0.23, 0.21],
        [0.72, 0.21],
        [0.72, 0.71],
      ].map((v) => cottageUV('iron', ...v)),
    );
    for (const [bottom, top, r] of [
      [-0.115, -0.012, shaft],
      [0.001, 0.115, shaft],
      [0.115, 0.128, 0.038],
    ]) {
      const rim = (k) => [w + 0.003 + r * Math.sin((k * Math.PI) / 4), 0.114 + r * Math.cos((k * Math.PI) / 4)];
      const cap = [];
      for (let k = 0; k < 8; k++) {
        const [s, d] = rim(k),
          [u, e] = rim(k + 1),
          a = ((k + 0.5) * Math.PI) / 4;
        const lo = middle + bottom,
          hi = middle + top;
        mesh.face(
          [f.point([s, lo], d), f.point([u, lo], e), f.point([u, hi], e), f.point([s, hi], d)],
          f.normal(Math.sin(a), 0, Math.cos(a)),
          [
            [0.11, 0.21],
            [0.72, 0.21],
            [0.72, 0.77],
            [0.11, 0.77],
          ].map((v) => cottageUV('iron', ...v)),
        );
        cap.push(f.point([s, hi], d));
      }
      mesh.face(
        cap,
        f.normal(0, 1, 0),
        cap.map(() => uv([51, 110])),
      );
    }
  }
  ironPlate(
    [
      [44, 233],
      [51, 221],
      [77, 220],
      [85, 230],
      [85, 254],
      [79, 261],
      [48, 261],
      [43, 253],
    ],
    -0.022,
    0.033,
  );
  const [s, y] = xy([68, 278]);
  const ring = (angle, around) => {
    const r = 0.11 + 0.017 * Math.cos(around);
    return f.point([s + r * Math.cos(angle), y + r * Math.sin(angle)], 0.088 + 0.017 * Math.sin(around));
  };
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 6; j++) {
      const a = (Math.PI * i) / 6,
        b = (Math.PI * (i + 1)) / 6,
        c = (Math.PI * j) / 3,
        d = (Math.PI * (j + 1)) / 3;
      const side = (a + b) * 0.5,
        radial = (c + d) * 0.5;
      const ringUV = (theta, phi) =>
        uv([68 + (19 + 2.7 * Math.cos(phi)) * Math.cos(theta), 278 - (23 + 3.1 * Math.cos(phi)) * Math.sin(theta)]);
      mesh.face(
        [ring(a, c), ring(b, c), ring(b, d), ring(a, d)],
        f.normal(Math.cos(side) * Math.cos(radial), Math.sin(side) * Math.cos(radial), Math.sin(radial)),
        [ringUV(a, c), ringUV(b, c), ringUV(b, d), ringUV(a, d)],
      );
    }
  ironPlate(
    [
      [59, 244],
      [65, 239],
      [72, 241],
      [75, 248],
      [74, 260],
      [69, 266],
      [60, 262],
      [57, 252],
    ],
    0.027,
    0.108,
  );
}

export function buildCottageThreshold(mesh) {
  const f = facade(mesh, entrance);
  for (const [l, r] of [
    [-0.75, -0.035],
    [-0.03, 0.75],
  ]) {
    const profile = [
      [-0.032, 0.062],
      [0.347, 0.062],
      [0.404, 0.033],
      [0.404, 0],
      [-0.032, 0],
    ];
    const world = (s, [d, y]) => f.point([s, y], d);
    for (let i = 0; i < profile.length - 1; i++) {
      const a = profile[i],
        b = profile[i + 1];
      mesh.face(
        [world(l, a), world(r, a), world(r, b), world(l, b)],
        f.normal(0, b[0] - a[0], a[1] - b[1]),
        [
          [l, a[0]],
          [r, a[0]],
          [r, b[0]],
          [l, b[0]],
        ].map(([s, d]) => cottageUV('sill', 0.5 + 0.55 * s, 0.3 + d * 0.9)),
      );
    }
    for (const s of [l, r])
      mesh.face(
        profile.map((p) => world(s, p)),
        f.normal(s === l ? -1 : 1, 0, 0),
        profile.map(([d, y]) => cottageUV('sill', 0.3 + d, 0.5 - y)),
      );
  }
}

export function buildOpenings(mesh) {
  windows.forEach((opening, index) => windowMesh(mesh, opening, index));
  doorMesh(mesh);
  buildCottageThreshold(mesh);
  buildWindowBox(mesh);
}
