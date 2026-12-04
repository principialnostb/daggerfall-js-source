import { cottageUV } from './cottage205UV.mjs';

// One box on the sheltered, street-facing window pair. Leaves and daisies
// are separate folded opaque surfaces and share the cottage's material.
const point = ([s, y, d]) => [-2.4 + s, y, -0.8 - d];
const normal = ([s, y, d]) => [s, y, -d];
const woodUV = (s, t) => cottageUV('wood', s, t);
const garden = (u, v) => cottageUV('garden', u, v);

function boxWood(draw, l, r, b, t, back, front, index) {
  const y0 = 0.08 + index * 0.17,
    y1 = y0 + 0.15;
  for (const [a, z, n] of [
    [front, front, [0, 0, 1]],
    [back, back, [0, 0, -1]],
    [front, back, [0, 1, 0]],
  ]) {
    const upper = n[1] === 1;
    const wide = r - l > 2,
      grain = 0.13 + index * 0.21;
    const plankUV = (s, t) => (wide ? cottageUV('boards', grain + t * 0.13, 0.09 + s * 0.84) : woodUV(s, t));
    draw(
      [
        [l, upper ? t : b, a],
        [r, upper ? t : b, a],
        [r, t, z],
        [l, t, z],
      ],
      n,
      [plankUV(0.03, y0), plankUV(0.96, y0), plankUV(0.96, y1), plankUV(0.03, y1)],
    );
  }
  for (const s of [l, r])
    draw(
      [
        [s, b, back],
        [s, b, front],
        [s, t, front],
        [s, t, back],
      ],
      [s === l ? -1 : 1, 0, 0],
      [
        [0.12, 0.24],
        [0.79, 0.24],
        [0.79, 0.72],
        [0.12, 0.72],
      ].map((p) => cottageUV('endgrain', ...p)),
    );
}

function stem(draw, a, b, radius) {
  const side = (p, k, r) => [p[0] + Math.cos((k * Math.PI) / 2) * r, p[1], p[2] + Math.sin((k * Math.PI) / 2) * r];
  for (let k = 0; k < 4; k++) {
    const angle = ((k + 0.5) * Math.PI) / 2;
    draw(
      [side(a, k, radius), side(a, k + 1, radius), side(b, k + 1, radius * 0.68), side(b, k, radius * 0.68)],
      [Math.cos(angle), 0, Math.sin(angle)],
      [garden(0.15, 0.16), garden(0.33, 0.31), garden(0.34, 0.4), garden(0.18, 0.32)],
    );
  }
}

function blade(draw, p, a, length, width, lift, tone) {
  const dx = Math.cos(a),
    dz = Math.sin(a);
  const at = (s, t, h) => [p[0] + s * dx - t * dz, p[1] + h, p[2] + s * dz + t * dx];
  const root = at(0, 0, 0),
    tip = at(length, 0, lift),
    ridge = at(length * 0.47, 0, lift * 0.76 + 0.014);
  for (const sign of [-1, 1]) {
    const edge = at(length * 0.54, sign * width, lift * 0.65 + sign * width * 0.82 * Math.cos(a + 0.4));
    for (const tri of [
      [root, edge, ridge],
      [ridge, edge, tip],
    ]) {
      const uvs = [garden(0.1 + tone, 0.3), garden(0.3 + tone, 0.13), garden(0.22 + tone, 0.36)];
      const orientation = sign * 0.25;
      draw(tri, [-orientation * dz, 1, orientation * dx], uvs);
      draw(
        tri.map(([x, y, d]) => [x, y - 0.0015, d]),
        [orientation * dz, -1, -orientation * dx],
        uvs,
      );
    }
  }
}

function daisy(draw, p, phase, scale) {
  // Faces lean out towards the street and the sky at different angles.
  const slope = 0.78 + 0.15 * Math.sin(phase),
    cos = Math.sqrt(1 - slope * slope);
  const n = [0, cos, slope];
  const at = (a, r, h = 0) => [
    p[0] + Math.cos(a) * r,
    p[1] - Math.sin(a) * r * slope + h * cos,
    p[2] + Math.sin(a) * r * cos + h * slope,
  ];
  const face = (poly, uv) => {
    draw(poly, n, uv);
    draw(
      poly.map(([x, y, d]) => [x, y - 0.0015, d]),
      [0, -cos, -slope],
      uv,
    );
  };
  for (let j = 0; j < 8; j++) {
    const a = phase + (j * Math.PI) / 4,
      len = scale * (0.86 + 0.12 * Math.sin(a * 3));
    face(
      [
        at(a - 0.21, len * 0.16),
        at(a - 0.31, len * 0.71),
        at(a - 0.18, len, 0.003),
        at(a + 0.14, len * 1.02, 0.003),
        at(a + 0.31, len * 0.7),
        at(a + 0.2, len * 0.16),
      ],
      [
        garden(0.2, 0.75),
        garden(0.34, 0.87),
        garden(0.42, 0.93),
        garden(0.39, 0.91),
        garden(0.29, 0.85),
        garden(0.21, 0.76),
      ],
    );
  }
  const centre = Array.from({ length: 8 }, (_, j) => at((j * Math.PI) / 4, scale * 0.21, 0.004));
  face(
    centre,
    centre.map(() => garden(0.84, 0.16)),
  );
}

export function buildWindowBox(mesh) {
  const draw = (pts, n, uv) => mesh.face(pts.map(point), normal(n), uv);
  const half = 1.3,
    bottom = 1.065,
    top = 1.295;
  boxWood(draw, -half, half, bottom, top, 0.048, 0.095, 0);
  boxWood(draw, -half, half, bottom, top - 0.11, 0.378, 0.42, 1);
  boxWood(draw, -half, half, top - 0.105, top, 0.378, 0.42, 2);
  boxWood(draw, -half - 0.012, half + 0.012, top - 0.022, top + 0.011, 0.37, 0.437, 1);
  boxWood(draw, -half, -half + 0.052, bottom, top, 0.094, 0.378, 0);
  boxWood(draw, half - 0.052, half, bottom, top, 0.094, 0.378, 0);
  const soil = [
    [-1.25, 1.271, 0.088],
    [1.25, 1.271, 0.088],
    [1.25, 1.271, 0.387],
    [-1.25, 1.271, 0.387],
  ];
  draw(soil, [0, 1, 0], [garden(0.56, 0.58), garden(0.94, 0.58), garden(0.94, 0.92), garden(0.56, 0.92)]);
  draw(
    [
      [-half, bottom, 0.048],
      [half, bottom, 0.048],
      [half, bottom, 0.42],
      [-half, bottom, 0.42],
    ],
    [0, -1, 0],
    [woodUV(0.03, 0.24), woodUV(0.97, 0.24), woodUV(0.97, 0.72), woodUV(0.03, 0.72)],
  );
  for (const x of [-0.94, 0.04, 0.94]) {
    const brace = [
      [0.018, 0.86],
      [0.018, bottom],
      [0.412, bottom],
      [0.412, 1.015],
      [0.12, 0.92],
      [0.09, 0.86],
    ];
    for (const sign of [-1, 1]) {
      // The lower edge bends inwards. Fan explicitly from the upper wall
      // corner so reversal of the cap winding cannot cross that concavity.
      for (const [a, b] of [
        [2, 3],
        [3, 4],
        [4, 5],
        [5, 0],
      ]) {
        const cap = [brace[1], brace[a], brace[b]];
        draw(
          cap.map(([d, y]) => [x + sign * 0.044, y, d]),
          [sign, 0, 0],
          cap.map(([d, y]) => woodUV(0.16 + d, 0.16 + (bottom - y))),
        );
      }
    }
    for (let i = 0; i < brace.length; i++) {
      const [d, y] = brace[i],
        [e, z] = brace[(i + 1) % brace.length];
      draw(
        [
          [x - 0.044, y, d],
          [x + 0.044, y, d],
          [x + 0.044, z, e],
          [x - 0.044, z, e],
        ],
        [0, d - e, z - y],
        [woodUV(0.34, 0.22), woodUV(0.34, 0.6), woodUV(0.73, 0.6), woodUV(0.73, 0.22)],
      );
    }
  }
  const planting = [
    [-1.16, 0.22, 0.0],
    [-1.02, 0.31, 0.079],
    [-0.86, 0.24, 0.051],
    [-0.62, 0.15, 0],
    [-0.48, 0.26, 0.062],
    [-0.31, 0.32, 0.073],
    [-0.09, 0.19, 0],
    [0.09, 0.25, 0.052],
    [0.28, 0.3, 0.081],
    [0.43, 0.22, 0.052],
    [0.68, 0.18, 0],
    [0.82, 0.31, 0.076],
    [1, 0.24, 0.056],
    [1.17, 0.17, 0],
  ];
  for (const [plant, [x, height, blossom]] of planting.entries()) {
    const angle = plant * 2.39996,
      d = 0.22 + 0.08 * Math.sin(plant * 3.71);
    const base = [x, 1.266, d];
    const top = [x + 0.07 * Math.cos(angle), base[1] + height, d + 0.069 * Math.sin(angle)];
    stem(draw, base, top, 0.009);
    // Basal leaves fill the spaces between blooms and break the rim line.
    for (let k = 0; k < 5; k++)
      blade(
        draw,
        base,
        angle + k * 2.35,
        0.192 + 0.038 * Math.cos(k + plant),
        0.041 + 0.011 * (k % 2),
        0.107 + 0.057 * Math.sin(k * 3.3 + plant),
        0.028 * (plant % 4),
      );
    for (let k = 0; k < 6; k++) {
      const t = 0.08 + k * 0.116;
      const p = base.map((v, i) => v + (top[i] - v) * t);
      blade(
        draw,
        p,
        angle + k * 2.45,
        0.145 + 0.052 * Math.sin(k * 1.81 + plant),
        0.033 + 0.013 * (k % 2),
        0.05 * Math.sin(k * 4 + plant) + (k > 1 ? 0.028 : -0.01),
        0.02 * (plant % 4),
      );
    }
    if (blossom) daisy(draw, top, angle, blossom);
  }
}
