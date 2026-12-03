import { MeshBench, add, sub, scl, cross, norm, prism } from './ships/galleonMesh.js';
import { addGardenLeaf, turnGardenSurface } from './approvedGardenProps.js';
import { groundcoverGeometry, groundcoverSurfaces } from '../render/villageGroundcover.js';
import { woodlandPlantModels, woodlandPlantPaint } from './woodlandPlantModels.js';
import { wildNatureFamilies } from './wildNatureModels.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';

const TAU = Math.PI * 2;
const spiral = 2.39996323;
const sample = (n) => 0.5 + 0.5 * Math.sin(n * 78.233 + 1.947);
const polar = ([x, y, z], a, r, h = 0) => [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r];
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const groundMaterials = 800;
let pigments;

const [
  LEAF,
  LIGHT,
  SHADE,
  DRY,
  STEM,
  SNOW,
  PINK,
  ROSE,
  GOLD,
  EYE,
  BLUE,
  SKY,
  IVORY,
  GREEN,
  VIOLET,
  DARK_CAP,
  GILL,
  MOSS,
  SNOW_STONE,
] = Array.from({ length: 19 }, (_, i) => 830 + i);
const palettes = new Map([
  [
    LEAF,
    [
      [26, 53, 26],
      [116, 150, 73],
    ],
  ],
  [
    LIGHT,
    [
      [55, 88, 34],
      [164, 183, 85],
    ],
  ],
  [
    SHADE,
    [
      [30, 48, 34],
      [82, 116, 63],
    ],
  ],
  [
    DRY,
    [
      [57, 48, 30],
      [170, 140, 83],
    ],
  ],
  [
    STEM,
    [
      [48, 39, 29],
      [111, 108, 61],
    ],
  ],
  [
    SNOW,
    [
      [130, 155, 158],
      [236, 239, 226],
    ],
  ],
  [
    PINK,
    [
      [110, 53, 96],
      [232, 150, 184],
    ],
  ],
  [
    ROSE,
    [
      [69, 40, 65],
      [176, 100, 146],
    ],
  ],
  [
    GOLD,
    [
      [144, 91, 24],
      [246, 202, 66],
    ],
  ],
  [
    EYE,
    [
      [86, 56, 23],
      [195, 141, 38],
    ],
  ],
  [
    BLUE,
    [
      [38, 63, 117],
      [115, 160, 215],
    ],
  ],
  [
    SKY,
    [
      [89, 130, 173],
      [182, 209, 229],
    ],
  ],
  [
    IVORY,
    [
      [147, 156, 142],
      [246, 239, 213],
    ],
  ],
  [
    GREEN,
    [
      [43, 62, 33],
      [129, 151, 60],
    ],
  ],
  [
    VIOLET,
    [
      [55, 48, 77],
      [163, 140, 188],
    ],
  ],
  [
    DARK_CAP,
    [
      [32, 24, 39],
      [102, 75, 110],
    ],
  ],
  [
    GILL,
    [
      [47, 36, 45],
      [146, 117, 129],
    ],
  ],
  [
    MOSS,
    [
      [37, 57, 27],
      [117, 133, 64],
    ],
  ],
  [
    SNOW_STONE,
    [
      [115, 137, 151],
      [230, 233, 221],
    ],
  ],
]);
const [SAND_FACE, SAND_EDGE, SLATE_FACE, SLATE_EDGE, DUSK_STIPE] = [849, 850, 851, 852, 853];
palettes.set(SAND_FACE, [
  [76, 58, 42],
  [157, 126, 89],
]);
palettes.set(SAND_EDGE, [
  [48, 39, 29],
  [112, 89, 61],
]);
palettes.set(SLATE_FACE, [
  [41, 48, 55],
  [117, 125, 133],
]);
palettes.set(SLATE_EDGE, [
  [28, 32, 36],
  [83, 92, 99],
]);
palettes.set(DUSK_STIPE, [
  [37, 29, 39],
  [92, 79, 97],
]);
const cache = new Map();
function shade(slot, [dark, light]) {
  const size = 48;
  const tile = image(size),
    coarse = noiseField(slot + 9, 6, size),
    fine = noiseField(slot + 76, 19, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const grain =
        slot >= SAND_FACE && slot <= SLATE_EDGE
          ? 0.11 * (fine(x, y) - 0.5) + 0.11 * Math.sin(y * 0.95 + x * 0.38 + coarse(x, y) * 4.3)
          : 0.09 * Math.sin(x * 1.4 + y * 0.14);
      const t = Math.max(0, Math.min(1, 0.19 + 0.53 * coarse(x, y) + 0.17 * fine(x, y) + grain));
      putTexel(tile, x, y, blendRgb(dark, light, t));
    }
  return tile;
}
export function regionalGroundPaint(slot) {
  if (cache.has(slot)) return cache.get(slot);
  const surface =
    slot >= groundMaterials && slot < LEAF ? (pigments ??= groundcoverSurfaces())[slot - groundMaterials] : null;
  const result = palettes.has(slot)
    ? shade(slot, palettes.get(slot))
    : surface
      ? { width: surface.width, height: surface.height, colors: surface.rgba }
      : woodlandPlantPaint(slot);
  if (!result?.colors.length) throw new Error('Unpainted ground material ' + slot);
  cache.set(slot, result);
  return result;
}
const finish = (build) => {
  const bench = new MeshBench();
  build(bench);
  return bench.finish();
};

function addMesh(b, mesh, point = (p) => p, normal = (n) => n, material = (s) => s) {
  for (const [part, group] of mesh.subMeshes.entries()) {
    const slot = mesh.slots[part].record;
    for (let i = group.startIndex; i < group.startIndex + group.primitiveCount * 3; i += 3) {
      const corners = Array.from(mesh.indices.subarray(i, i + 3));
      const p = corners.map((k) => point(Array.from(mesh.positions.subarray(k * 3, k * 3 + 3)), i));
      const n = corners.map((k) => normal(Array.from(mesh.normals.subarray(k * 3, k * 3 + 3))));
      const uv = corners.map((k) => Array.from(mesh.uvs.subarray(k * 2, k * 2 + 2)));
      const tile = material(slot, p, n, i);
      if (tile != null) b.tri(tile, ...p, ...uv, n[0], n);
    }
  }
}

function landscape(b, variant, scale = [1, 1, 1], winter = false, hue = null, offset = [0, 0, 0], petals = false) {
  const data = groundcoverGeometry(variant, 0);
  let min = Infinity,
    max = -Infinity;
  for (let i = 4; i < data.length; i += 9) {
    min = Math.min(min, data[i]);
    max = Math.max(max, data[i]);
  }
  const pos = (i) => [
    data[i + 3] * scale[0] + offset[0],
    (data[i + 4] - min) * scale[1] + offset[1],
    data[i + 5] * scale[2] + offset[2],
  ];
  const uv = (i) => [data[i], data[i + 1]];
  for (let i = 0; i < data.length; i += 27) {
    const p = pos(i),
      q = pos(i + 9),
      r = pos(i + 18);
    const n = norm([data[i + 6] / scale[0], data[i + 7] / scale[1], data[i + 8] / scale[2]]);
    const upper = (p[1] + q[1] + r[1]) / 3 - offset[1];
    const frosted =
      winter && n[1] > 0.11 && upper > (max - min) * scale[1] * (0.25 + 0.19 * Math.sin(p[0] * 19 + p[2] * 18));
    const pigment = data[i + 2];
    let slot = frosted ? SNOW : (hue ?? groundMaterials + pigment - 31);
    if (petals && pigment >= 39) {
      slot = winter && (pigment === 40 || upper > (max - min) * scale[1] * 0.64) ? IVORY : pigment === 39 ? PINK : ROSE;
    }
    b.tri(slot, p, q, r, uv(i), uv(i + 9), uv(i + 18), n);
    b.tri(slot === SNOW ? SHADE : slot, p, r, q, uv(i), uv(i + 18), uv(i + 9), scl(n, -1));
  }
}

function leaf(b, p, a, reach, rise, droop, width, slot = LEAF) {
  addGardenLeaf(b, slot, p, a, reach, rise, droop, width, 0.013 + 0.065 * width, 7);
}

function stem(b, points, radius, slot = STEM, tip = 0.0016) {
  for (let i = 1; i < points.length; i++) {
    const r = (t) => radius + (tip - radius) * (t / (points.length - 1));
    prism(b, slot, points[i - 1], points[i], r(i - 1), r(i), 6, { smooth: true, caps: [false, false] });
  }
}

function berry(b, center, size, slot, squash = 1) {
  const round = new MeshBench();
  turnGardenSurface(
    round,
    slot,
    [
      [0, -squash],
      [0.69, -0.72 * squash],
      [1, 0],
      [0.69, 0.72 * squash],
      [0, squash],
    ],
    9,
  );
  addMesh(b, round.finish(), (p) => add(center, scl(p, size)));
}

function bloom(b, p, r, slot, centerSlot, roll, lift = 0.3) {
  const turn = roll * 6;
  const axis = norm([0.49 * Math.cos(turn), lift + 0.55, 0.66 * Math.sin(turn)]);
  const u = norm(cross([0, 0, 1], axis)),
    v = cross(axis, u);
  const point = (a, rad, up) =>
    add(p, add(scl(u, rad * r * Math.cos(a)), add(scl(v, rad * r * Math.sin(a)), scl(axis, up * r))));
  for (let j = 0; j < 5; j++) {
    const a = turn + (j * TAU) / 5;
    const spread = 0.48 + 0.06 * sample(j + roll);
    const aa = point(a - spread, 0.48, 0.1),
      bb = point(a + spread, 0.48, 0.1);
    const ll = point(a - spread * 0.75, 0.83, 0.29),
      rr = point(a + spread * 0.75, 0.83, 0.27);
    const tip = point(a, 1.0, 0.33 + 0.09 * sample(j * 2));
    b.poly(
      slot,
      [p, aa, ll, tip, rr, bb],
      [
        [0.5, 0],
        [0.09, 0.42],
        [0.16, 0.83],
        [0.5, 1],
        [0.84, 0.83],
        [0.91, 0.42],
      ],
      axis,
    );
    b.poly(
      slot,
      [p, bb, rr, tip, ll, aa],
      [
        [0.5, 0],
        [0.91, 0.42],
        [0.84, 0.83],
        [0.5, 1],
        [0.16, 0.83],
        [0.09, 0.42],
      ],
      scl(axis, -1),
    );
  }
  berry(b, point(0, 0, 0.12), r * 0.19, centerSlot, 0.62);
}

export const regionalGroundForms = {
  sweep: ({ snow, variation }) =>
    finish((b) => {
      landscape(b, 2 + variation, [0.59, 0.53, 0.59], snow);
      for (let i = 0; i < 6; i++) {
        const a = i * spiral + variation * 0.47;
        const start = polar([0, 0.007, 0], a, 0.018, 0.02 * (i % 3));
        const reach = 0.26 + 0.1 * sample(i + 3),
          rise = 0.25 + 0.08 * sample(i + 11);
        leaf(
          b,
          start,
          a,
          reach,
          rise,
          0.08 + 0.04 * sample(i),
          0.029 + 0.011 * sample(i + 2),
          snow && i % 3 !== 1 ? SNOW : i % 3 === 0 ? LIGHT : LEAF,
        );
      }
    }),
  sedge: ({ snow, variation, dry }) =>
    finish((b) => {
      landscape(b, 8 + variation, [0.7, 1.05, 0.62], snow);
      for (let j = 0; j < 3; j++) {
        const a = j * spiral + 0.6;
        leaf(b, polar([0, 0.005, 0], a, 0.043), a, 0.24 + sample(j) * 0.17, 0.27, 0.02, 0.021, dry ? DRY : LIGHT);
      }
    }),
  rush: ({ snow, variation }) =>
    finish((b) => {
      landscape(b, 8 + variation, [0.46, 0.71, 0.46], snow);
      for (let j = 0; j < 6; j++) {
        const a = (j - 2) * 0.77,
          len = 0.37 + 0.14 * sample(j + variation * 13);
        const start = polar([0, 0.003, 0], a, 0.037 + 0.026 * sample(j));
        const end = polar(start, a, 0.11 + 0.16 * sample(2 * j), len);
        stem(b, [start, lerp(start, end, 0.59), end], 0.012, j % 3 ? LEAF : LIGHT, 0.005);
        for (let k = 0; k < 4; k++)
          leaf(
            b,
            lerp(start, end, 0.56 + 0.104 * k),
            a + k * 1.77,
            0.077,
            0.042,
            0.016,
            0.02,
            snow && k % 2 ? SNOW : j % 2 ? LEAF : LIGHT,
          );
      }
    }),
  dryFork: ({ snow, variation }) =>
    finish((b) => {
      for (let j = 0; j < 4; j++) {
        const a = j * spiral + variation * 0.26,
          start = polar([0, 0.002, 0], a, 0.023 + j * 0.014);
        const joint = polar(start, a, 0.06 + 0.062 * sample(j), 0.22 + 0.05 * j);
        const end = polar(joint, a, 0.09 + 0.055 * sample(j * 7), 0.065 + 0.103 * sample(j + 4));
        stem(b, [start, lerp(start, joint, 0.49), joint, end], 0.012 + 0.003 * j, j % 3 ? DRY : STEM);
        for (const dir of [-1, 1]) {
          const elbow = polar(joint, a + 0.93 * dir, 0.047, 0.035 + 0.016 * j);
          const point = polar(elbow, a + 0.6 * dir, 0.043, 0.036 + 0.062 * sample(j + dir));
          stem(b, [joint, elbow, point], 0.007, snow && dir === 1 ? SNOW : STEM);
        }
      }
    }),
  fern: ({ snow, variation, tight }) =>
    finish((b) => {
      const donor = woodlandPlantModels.narrowAgave(snow);
      addMesh(
        b,
        donor,
        ([x, y, z]) => [x * 0.88, y * (tight ? 0.79 : 0.61), z],
        ([x, y, z]) => norm([x / 0.88, y / (tight ? 0.79 : 0.61), z]),
      );
      for (let i = 0; i < 5; i++) {
        const a = i * spiral + variation * 0.8,
          end = polar([0, 0.07, 0], a, tight ? 0.24 : 0.36, 0.07 + 0.08 * sample(i));
        for (let j = 0; j < 4; j++) {
          const t = 0.28 + j * 0.17,
            at = lerp([0, 0.09, 0], end, t);
          for (const side of [-1, 1])
            leaf(b, at, a + side * 0.78, 0.1 * (1 - 0.37 * t), 0.04, 0.04, 0.021, snow && j % 2 ? SNOW : LEAF);
        }
      }
    }),
  foxglove: ({ snow, variation, thin }) =>
    finish((b) => {
      landscape(b, 6 + variation, [thin ? 0.45 : 0.65, 1.65, 0.71], snow, null, [0, 0, 0], true);
      landscape(b, 2 + variation, [0.51, 0.42, 0.52], snow);
      const root = [0, 0.006, 0],
        base = [-0.008, 0.21, 0.01],
        spike = [0.027, 0.417, 0.027];
      stem(b, [root, [-0.021, 0.12, 0], base, spike], 0.012, LEAF, 0.0039);
      for (let i = 0; i < 8; i++) {
        const along = 0.12 + 0.106 * i,
          turn = i * spiral + variation * 0.6;
        const at = lerp(base, spike, along);
        const flower = polar(at, turn, 0.04 * (1 - 0.48 * along), 0.007);
        const color = snow && i % 3 !== 1 ? IVORY : i % 3 === 0 ? ROSE : PINK;
        stem(b, [at, flower], 0.004, LEAF, 0.002);
        bloom(b, flower, 0.037 * (1 - 0.43 * along), color, snow ? IVORY : VIOLET, turn * 0.29, 0.16);
      }
      for (let i = 0; i < 4; i++) {
        const a = i * spiral;
        leaf(b, [0, 0.02, 0], a, 0.11 + 0.025 * sample(i), 0.066, 0.023, 0.024, snow && i === 2 ? SNOW : LEAF);
      }
    }),
  bellOrchid: ({ snow, variation, pink }) =>
    finish((b) => {
      landscape(b, 2 + variation, [0.61, 0.63, 0.73], snow);
      for (let i = 0; i < 4; i++) {
        const a = i * spiral + variation * 0.65,
          root = polar([0, 0.008, 0], a, 0.065);
        const elbow = polar(root, a, 0.08, 0.27 + 0.06 * sample(i));
        const tip = polar(elbow, a + 0.28, 0.1, 0.09 + 0.18 * sample(i + 4));
        stem(b, [root, lerp(root, elbow, 0.42), elbow, tip], 0.012, i % 2 ? LEAF : SHADE);
        leaf(b, lerp(root, elbow, 0.62), a - 0.56, 0.13, 0.065, 0.04, 0.026, LEAF);
        for (let k = 0; k < 4; k++) {
          const pos = lerp(elbow, tip, 0.2 + k * 0.24);
          bloom(
            b,
            polar(pos, a + k * spiral, 0.044),
            0.061 - k * 0.006,
            pink ? (k % 3 ? PINK : ROSE) : IVORY,
            EYE,
            i + k * 0.73,
            0.2,
          );
        }
      }
    }),
  flowerCarpet: ({ snow, variation, color }) =>
    finish((b) => {
      const reach = color === 'gold' ? 0.29 : 0.4;
      landscape(b, variation, [0.85, 0.91, 0.79], snow);
      const flower = color === 'gold' ? GOLD : color === 'pink' ? PINK : color === 'white' ? IVORY : BLUE;
      const light = color === 'blue' ? SKY : flower;
      for (let i = 0; i < 8; i++) {
        const a = i * spiral + variation,
          r = 0.041 + reach * Math.sqrt((i + 0.5) / 8);
        const base = polar([0, 0.006, 0], a, r * 0.61);
        const top = polar([0, 0.078 + 0.046 * sample(i + 7), 0], a, r, 0.02 * sample(i));
        stem(b, [base, lerp(base, top, 0.5), top], 0.005, LEAF);
        leaf(b, base, a - 0.47, 0.171, 0.09, 0.014, 0.047, i % 2 ? LIGHT : LEAF);
        bloom(
          b,
          top,
          0.055 + 0.025 * sample(i + variation),
          i % 4 ? flower : light,
          color === 'blue' ? IVORY : EYE,
          i * 0.53,
        );
      }
    }),
  goldenSprig: ({ snow, variation }) =>
    finish((b) => {
      landscape(b, 2 + variation, [0.54, 0.58, 0.5], snow);
      for (let i = 0; i < 5; i++) {
        const a = i * spiral,
          root = polar([0, 0.004, 0], a, 0.083);
        const tip = polar(root, a, 0.08 + 0.08 * sample(i), 0.32 + 0.19 * sample(i + 2));
        const joint = lerp(root, tip, 0.55);
        stem(b, [root, joint, tip], 0.01, SHADE);
        leaf(b, joint, a + 0.48, 0.145, 0.09, 0.037, 0.034, LEAF);
        for (let j = 0; j < 5; j++) {
          const at = polar(tip, j * spiral, 0.073 + 0.022 * sample(i + j), 0.06 * sample(i + j + 6));
          stem(b, [tip, at], 0.004, LEAF);
          bloom(b, at, 0.047 + 0.012 * sample(j + i), snow && j % 3 === 0 ? IVORY : GOLD, EYE, i + j * 1.41, 0.2);
        }
      }
    }),
  bulb: ({ variation, thin }) =>
    finish((b) => {
      const root = [0, 0.006, 0],
        foot = [-0.018, 0.039, 0.008],
        crown = [0.027, thin ? 0.213 : 0.262, -0.026];
      const body = new MeshBench();
      turnGardenSurface(
        body,
        GREEN,
        [
          [0, 0],
          [0.06, 0.02],
          [0.136, 0.09],
          [0.151, 0.168],
          [0.131, 0.224],
          [0.068, 0.252],
          [0.029, 0.271],
        ],
        22,
        (a, i) => 1 + 0.07 * Math.sin(a * 5 + i * 0.27),
      );
      addMesh(b, body.finish(), ([x, y, z]) => [
        foot[0] + x * 0.78,
        foot[1] + y * (thin ? 0.64 : 0.77),
        foot[2] + z,
      ]);
      stem(b, [root, foot, crown], 0.036, STEM, 0.022);
      for (let j = 0; j < 4; j++) {
        const a = j * spiral + variation * 0.8;
        const end = polar(crown, a, 0.07, 0.18 + 0.21 * sample(j + 5));
        const elbow = polar(crown, a - 0.43, 0.088, 0.1 + 0.06 * sample(j));
        stem(b, [crown, elbow, end], 0.014 + j * 0.002, LEAF, 0.0039);
        leaf(b, lerp(elbow, end, 0.4), a + 0.52, 0.124, 0.068, 0.018, 0.023, LIGHT);
        if (j % 2 === 0) leaf(b, crown, a - 0.44, 0.16, 0.09, 0.024, 0.02, LEAF);
      }
    }),
  uprightShoots: ({ variation }) =>
    finish((b) => {
      for (let i = 0; i < 7; i++) {
        const a = i * spiral + variation;
        const root = polar([0, 0.004, 0], a, 0.048 + 0.029 * sample(i));
        const bend = polar(root, a, 0.032 + 0.12 * sample(i), 0.22 + 0.12 * sample(i + 3));
        const tip = polar(bend, a + 0.31, 0.029 + 0.076 * sample(i + 5), 0.09 + 0.18 * sample(i));
        stem(b, [root, lerp(root, bend, 0.55), bend, tip], 0.019, i % 3 ? LEAF : STEM, 0.003);
        for (let j = 0; j < 4; j++) {
          const at = lerp(root, bend, 0.22 + j * 0.205);
          leaf(
            b,
            at,
            a + (j % 2 ? -0.83 : 0.83),
            0.105 + 0.065 * sample(i + j),
            0.065 + 0.025 * sample(i + j + 3),
            0.015,
            0.026,
            LEAF,
          );
        }
      }
    }),
  bracken: ({ snow, variation, compact }) =>
    finish((b) => {
      landscape(b, 4 + variation, [0.57, 0.58, 0.59], snow);
      for (let i = 0; i < (compact ? 7 : 5); i++) {
        const a = i * spiral + 0.2 * variation,
          root = polar([0, 0.015, 0], a, 0.025);
        const tip = polar(root, a, compact ? 0.29 : 0.21, compact ? 0.25 + 0.17 * sample(i) : 0.4 + 0.25 * sample(i));
        const knot = polar(lerp(root, tip, 0.45), a, 0.062, 0.047);
        stem(b, [root, knot, tip], 0.013, LEAF, 0.0026);
        for (let j = 0; j < 6; j++) {
          const t = 0.19 + j * 0.135,
            at = lerp(knot, tip, t);
          for (const side of [-1, 1]) {
            leaf(
              b,
              at,
              a + side * (1.34 - t * 0.64),
              0.17 * (1 - t * 0.54),
              0.05 + 0.042 * (1 - t),
              0.033,
              0.029 * (1 - 0.23 * t),
              snow && j % 3 !== 1 ? SNOW : j % 3 ? LEAF : LIGHT,
            );
          }
        }
      }
    }),
  succulent: ({ snow, variation }) =>
    finish((b) => {
      landscape(b, 2 + variation, [0.61, 0.62, 0.65], snow);
      for (let i = 0; i < 8; i++) {
        const a = i * spiral + 0.8,
          start = polar([0, 0.015, 0], a, 0.06);
        const mid = polar(start, a, 0.113, 0.11 + 0.11 * sample(i)),
          tip = polar(mid, a, 0.08 + 0.07 * sample(i + 4), 0.065 + 0.11 * sample(i + 2));
        stem(b, [start, mid, tip], 0.024, i % 3 ? LEAF : GREEN, 0.008);
        for (let k = 0; k < 4; k++) {
          const base = lerp(mid, tip, k * 0.24);
          leaf(
            b,
            base,
            a + (k % 2 ? -0.7 : 0.7),
            0.12 + 0.05 * sample(i + k),
            0.056,
            0.023,
            0.024,
            k % 3 === 0 && snow ? SNOW : LIGHT,
          );
        }
        if (i % 3 !== 1) bloom(b, tip, 0.052, snow && i % 2 ? IVORY : VIOLET, EYE, i * 0.23);
      }
    }),
  marshRunner: ({ snow, variation, broad }) =>
    finish((b) => {
      landscape(b, variation, [0.65, 0.55, 0.72], snow);
      for (let i = 0; i < 6; i++) {
        const a = i * spiral + variation * 0.44,
          base = polar([0, 0.005, 0], a, 0.021);
        const elbow = polar(base, a, 0.18 + 0.05 * sample(i), 0.04 + 0.04 * sample(i));
        const end = polar(elbow, a + 0.24, 0.13 + 0.06 * sample(i + 9), 0.09 + 0.13 * sample(i + 3));
        stem(b, [base, elbow, end], 0.014, LEAF, 0.0028);
        for (let j = 0; j < 4; j++) {
          const at = lerp(elbow, end, 0.16 + j * 0.23);
          leaf(
            b,
            at,
            a + (j % 2 ? 1 : -1) * 0.84,
            0.14,
            0.08,
            0.045,
            broad ? 0.061 : 0.046,
            snow && j % 2 ? SNOW : j % 3 ? LEAF : LIGHT,
          );
        }
      }
    }),
  tropicalBloom: ({ variation }) =>
    finish((b) => {
      const palm = woodlandPlantModels.youngPalm(true);
      addMesh(
        b,
        palm,
        ([x, y, z]) => [x * 0.64, y * 0.92, z * 0.7],
        ([x, y, z]) => norm([x / 0.64, y / 0.92, z / 0.7]),
      );
      for (let i = 0; i < 7; i++) {
        const a = i * spiral + variation,
          base = polar([0, 0.41, 0], a, 0.058);
        const end = polar(base, a, 0.13 + 0.17 * sample(i), 0.075 + 0.13 * sample(i + 5));
        stem(b, [base, lerp(base, end, 0.61), end], 0.008, LEAF);
        bloom(b, end, 0.059 + 0.014 * sample(i), i % 3 ? BLUE : SKY, IVORY, i * 0.72, 0.28);
      }
    }),
  sapling: ({ snow, variation }) =>
    finish((b) => {
      const root = [0, 0.004, 0],
        fork = [-0.044, 0.37, 0.025],
        tip = [0.022, 0.78, 0.021];
      stem(b, [root, [-0.06, 0.15, 0], fork, [0.043, 0.55, 0.044], tip], 0.055, STEM, 0.015);
      for (let i = 0; i < 13; i++) {
        const a = i * spiral + variation,
          level = 0.31 + (0.44 * i) / 12;
        const base = lerp(fork, tip, (level - 0.25) / 0.54);
        const reach = 0.31 * (1 - (i / 14) * 0.72) + 0.043 * sample(i);
        const joint = polar(base, a, reach * 0.45, 0.041),
          end = polar(joint, a + 0.21, reach * 0.55, 0.08);
        stem(b, [base, joint, end], 0.017 * (1 - i * 0.045), STEM, 0.003);
        for (let j = 0; j < 5; j++) {
          const at = lerp(joint, end, 0.13 + 0.18 * j);
          for (const d of [-1, 1])
            leaf(
              b,
              at,
              a + d * 0.7,
              0.112 * (1 - (0.41 * i) / 13),
              0.06,
              0.023,
              0.032,
              snow && (i + j) % 3 !== 0 ? SNOW : j % 3 ? LEAF : LIGHT,
            );
        }
      }
      for (let i = 0; i < 4; i++) leaf(b, root, i * spiral, 0.14, 0.046, 0.048, 0.03, LEAF);
    }),
};
const natureDonor = (key) => wildNatureFamilies.find((s) => s.temperate.includes(key)).geometry();

function stoneComponents(mesh) {
  const parent = new Map(),
    triangles = [];
  function root(value) {
    if (!parent.has(value)) return value;
    const top = root(parent.get(value));
    parent.set(value, top);
    return top;
  }
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const keys = [0, 1, 2].map((j) => {
      const at = mesh.indices[i + j] * 3;
      return Array.from(mesh.positions.subarray(at, at + 3), (v) => Math.round(v * 100000)).join(',');
    });
    const first = root(keys[0]);
    for (const k of keys.slice(1)) {
      const component = root(k);
      if (component !== first) parent.set(component, first);
    }
    triangles.push(keys[0]);
  }
  const counts = new Map();
  for (const key of triangles) {
    const r = root(key);
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  const orders = [...counts].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  return triangles.map((key) => orders.indexOf(root(key)));
}

const rocks = new Map();
function rocksOf(color) {
  if (!rocks.has(color)) {
    const mesh = natureDonor(color === 'sand' ? '503_3' : '500_29');
    rocks.set(color, { mesh, components: stoneComponents(mesh) });
  }
  return rocks.get(color);
}
regionalGroundForms.stone = ({ snow, variation, shape, color, moss }) =>
  finish((b) => {
    const { mesh, components } = rocksOf(color);
    const sx = shape === 'cluster' ? 1 : shape === 'slab' ? 1.1 : 0.88;
    const sy = shape === 'spire' ? 1.25 : shape === 'slab' ? 0.42 : shape === 'pebble' ? 0.47 : 0.79;
    const sz = shape === 'slab' ? 0.82 : shape === 'spire' ? 0.67 : 0.93;
    const a = variation * 0.57 + (shape === 'spire' ? 0.41 : 0);
    const rot = ([x, y, z]) => [x * Math.cos(a) - z * Math.sin(a), y, x * Math.sin(a) + z * Math.cos(a)];
    addMesh(
      b,
      mesh,
      ([x, y, z]) => rot([x * sx + (shape === 'spire' ? 0.31 * y : 0), y * sy, z * sz]),
      ([x, y, z]) => norm(rot([x / sx, (y - (shape === 'spire' ? (0.31 * x) / sx : 0)) / sy, z / sz])),
      (slot, p, n, i) => {
        const part = components[i / 3];
        if (shape !== 'cluster' && part !== 0 && !(shape === 'slab' && part === 1)) return null;
        const mid = p[0],
          up = n.reduce((sum, v) => sum + v[1], 0) / 3;
        const coating = mid[1] / sy + 0.07 * Math.sin(13 * mid[0] + 4 * mid[2]) + 0.04 * Math.cos(23 * mid[2]);
        if (snow && ((up > 0.21 && coating > 0.26 + 0.05 * Math.sin(16 * mid[2])) || (coating > 0.57 && up > 0.04)))
          return SNOW_STONE;
        if (
          moss &&
          up > 0.29 &&
          coating > 0.13 &&
          Math.sin(17 * mid[0] + 0.9) * Math.cos(14 * mid[2] + 2.1) + 0.46 * Math.sin(mid[1] * 21) > -0.2
        )
          return MOSS;
        return color === 'sand' ? (up > 0.32 ? SAND_FACE : SAND_EDGE) : up > 0.32 ? SLATE_FACE : SLATE_EDGE;
      },
    );
    if (moss) {
      for (let i = 0; i < 7; i++) {
        const a = i * spiral,
          root = polar([0, 0.021, 0], a, 0.5 + 0.13 * sample(i));
        leaf(b, root, a, 0.12, 0.064, 0.03, 0.021, i % 2 ? MOSS : SHADE);
      }
    }
  });
regionalGroundForms.mound = () =>
  finish((b) => {
    const { mesh, components } = rocksOf('sand');
    addMesh(
      b,
      mesh,
      ([x, y, z]) => [x * 0.99, y * 0.54, z * 0.82],
      ([x, y, z]) => norm([x / 0.99, y / 0.54, z / 0.82]),
      (_slot, _p, n, i) => (components[i / 3] === 0 ? (n[0][1] > 0.22 ? SAND_FACE : SAND_EDGE) : null),
    );
  });
regionalGroundForms.mushroom = () =>
  finish((b) => {
    const donor = natureDonor('504_23');
    const paintMap = new Map([
      [630, DARK_CAP],
      [631, GILL],
      [632, GILL],
      [633, DUSK_STIPE],
    ]);
    const bend = ([x, y, z]) => [
      x * (y > 0.38 ? 1.11 : 0.85) - 0.13 * y + 0.065 * y * y,
      y < 0.38 ? y : (y - 0.38) * 0.48 + 0.38,
      z * (y > 0.38 ? 0.97 : 0.79),
    ];
    addMesh(
      b,
      donor,
      bend,
      ([x, y, z]) => norm([x, y / 0.72, z]),
      (slot) => paintMap.get(slot) ?? slot,
    );
  });
