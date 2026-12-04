import { addGardenLeaf, gardenVesselSkin, turnGardenSurface } from './approvedGardenProps.js';
import { fromMeadow } from './gardenCereal.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';
import { MeshBench, prism } from './ships/galleonMesh.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';

const LEAF = 201,
  LIGHT = 202,
  STEM = 204;
const DRY = 301,
  STRAW = 302,
  HUSK = 303,
  SHADE = 304,
  BERRY = 305,
  BRIGHT = 306;
const GOURD = 307,
  BLUE = 308,
  CREAM = 309,
  EARTH = 310,
  GRIT = 311,
  TWINE = 312,
  SAGE = 313,
  WAX = 314,
  MAUVE = 315;
const pigments = new Map([
  [
    DRY,
    [
      [69, 48, 29],
      [156, 119, 72],
    ],
  ],
  [
    STRAW,
    [
      [112, 85, 42],
      [200, 164, 92],
    ],
  ],
  [
    HUSK,
    [
      [31, 60, 32],
      [114, 142, 67],
    ],
  ],
  [
    SHADE,
    [
      [16, 40, 28],
      [53, 89, 47],
    ],
  ],
  [
    BERRY,
    [
      [71, 20, 22],
      [167, 51, 36],
    ],
  ],
  [
    BRIGHT,
    [
      [104, 29, 25],
      [217, 80, 54],
    ],
  ],
  [
    GOURD,
    [
      [117, 72, 29],
      [215, 156, 62],
    ],
  ],
  [
    BLUE,
    [
      [43, 69, 105],
      [121, 165, 203],
    ],
  ],
  [
    CREAM,
    [
      [105, 111, 72],
      [217, 221, 179],
    ],
  ],
  [
    EARTH,
    [
      [45, 30, 19],
      [121, 84, 55],
    ],
  ],
  [
    GRIT,
    [
      [58, 44, 32],
      [148, 122, 87],
    ],
  ],
  [
    TWINE,
    [
      [77, 56, 30],
      [153, 131, 75],
    ],
  ],
  [
    SAGE,
    [
      [31, 60, 35],
      [114, 151, 78],
    ],
  ],
  [
    WAX,
    [
      [28, 53, 45],
      [100, 143, 105],
    ],
  ],
  [
    MAUVE,
    [
      [87, 62, 81],
      [171, 137, 156],
    ],
  ],
]);
const turn = Math.PI * 2,
  spiral = 2.399963;
const wave = (n) => 0.5 + 0.5 * Math.sin(n * 78.233 + 1.947);
const radial = (p, angle, reach, lift = 0) => [
  p[0] + Math.cos(angle) * reach,
  p[1] + lift,
  p[2] + Math.sin(angle) * reach,
];
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);

class PlantMesh extends MeshBench {
  constructor(archive, compact = false) {
    super(archive);
    this.compact = compact;
  }
}

export function remainingSkin(slot) {
  if (!pigments.has(slot)) return gardenVesselSkin(slot);
  const [low, high] = pigments.get(slot),
    size = 48;
  const tile = image(size),
    coarse = noiseField(slot, 8, size),
    fine = noiseField(slot + 50, 25, size);
  const ground = slot === EARTH || slot === GRIT;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const fiber = ground ? 0.05 * Math.sin(x * 2.3 + y * 1.3) : 0.084 * Math.sin((x + 0.21 * y) * 0.81);
      const rib = [DRY, STRAW, HUSK, SAGE].includes(slot) ? 0.12 * Math.exp(-Math.abs(x - size / 2) * 0.25) : 0;
      const smooth = [GOURD, BERRY, BRIGHT, CREAM].includes(slot);
      const value =
        (smooth ? 0.43 : 0.26) +
        coarse(x, y) * (smooth ? 0.22 : 0.34) +
        fine(x, y) * (smooth ? 0.06 : 0.2) +
        fiber * (smooth ? 0.27 : 1) +
        rib;
      putTexel(tile, x, y, blendRgb(low, high, value));
    }
  return tile;
}

function stem(bench, slot, a, b, radius, sides = 5) {
  prism(bench, slot, a, b, radius, radius * 0.62, bench.compact ? Math.min(sides, 4) : sides, {
    smooth: true,
    caps: [false, false],
  });
}

function leaf(bench, slot, origin, angle, reach, rise, droop, width, segments = 5) {
  addGardenLeaf(
    bench,
    slot,
    origin,
    angle,
    reach,
    rise,
    droop,
    width,
    0.012 * Math.sin(angle * 2.7),
    bench.compact ? Math.max(3, Math.ceil(segments / 2)) : segments,
  );
}

function fruit(bench, slot, origin, radii, seed, sides = 9) {
  const [rx, ry, rz] = radii;
  const simplified = bench.compact && slot !== GOURD && !(slot === BERRY && rx > 0.036);
  const profile = simplified
    ? [
        [0, -1],
        [0.89, -0.45],
        [1, 0.28],
        [0, 1],
      ]
    : [
        [0, -1],
        [0.68, -0.78],
        [0.97, -0.29],
        [1, 0.23],
        [0.76, 0.77],
        [0, 1],
      ];
  if (bench.compact) sides = Math.min(sides, simplified ? 6 : 10);
  const levels = profile.length - 1;
  const point = (r, y, a) => {
    const lobes = 1 + 0.054 * Math.cos(a * 5 + seed);
    return [origin[0] + rx * r * lobes * Math.cos(a), origin[1] + ry * y, origin[2] + rz * r * lobes * Math.sin(a)];
  };
  const normal = (p) => p.map((v, i) => (v - origin[i]) / radii[i] ** 2);
  for (let ring = 0; ring < levels; ring++)
    for (let j = 0; j < sides; j++) {
      const [r, y] = profile[ring],
        [rr, yy] = profile[ring + 1];
      const a = (j * turn) / sides,
        b = ((j + 1) * turn) / sides;
      const points = [point(r, y, a), point(r, y, b), point(rr, yy, b), point(rr, yy, a)];
      const uv = [
        [j / sides, ring / levels],
        [(j + 1) / sides, ring / levels],
        [(j + 1) / sides, (ring + 1) / levels],
        [j / sides, (ring + 1) / levels],
      ];
      for (const ids of [
        [0, 1, 2],
        [0, 2, 3],
      ]) {
        const [u, v, w] = ids.map((i) => points[i]),
          normals = [u, v, w].map(normal);
        bench.tri(slot, u, v, w, ...ids.map((i) => uv[i]), normal(mix(u, w, 0.5)), normals);
      }
    }
}

function fieldStalks(archive, record, compact) {
  const bench = new PlantMesh(archive, compact),
    dry = record < 2;
  const count = dry ? (compact ? 8 : 9) : 3;
  for (let i = 0; i < count; i++) {
    const heading = i * spiral + record * 1.8,
      h = (0.78 + 0.31 * wave(i + record)) * (dry ? 1 : 1.25);
    const root = radial([0, 0.007, 0], heading, 0.026 + i * (dry ? 0.022 : 0.013));
    const middle = radial([0, dry ? 0.39 : h * 0.53, 0], heading, dry ? 0.025 + i * 0.006 : 0.051);
    const crown = radial([dry && record === 1 ? 0.051 : 0, h, 0], heading, dry ? 0.15 + 0.065 * wave(i) : 0.064);
    stem(bench, dry ? DRY : HUSK, root, middle, dry ? 0.018 : 0.009);
    stem(bench, dry ? STRAW : HUSK, middle, crown, 0.009);
    for (let j = 0; j < 5; j++) {
      const node = j < 2 ? mix(root, middle, (j + 1) / 3) : mix(middle, crown, (j - 1) / 4);
      const angle = heading + (j % 2 ? 1 : -1) * (0.8 + 0.35 * wave(i + j));
      leaf(
        bench,
        dry ? (j % 3 ? DRY : STRAW) : j % 3 ? SAGE : HUSK,
        node,
        angle,
        dry ? 0.11 + 0.18 * wave(j + i * 2) : 0.13 + 0.1 * wave(i + j),
        dry ? 0.087 + 0.07 * wave(i) : 0.19,
        dry ? 0.11 + 0.09 * wave(i + j) : 0.08,
        dry ? 0.036 : 0.031,
      );
      if (!dry && j > 1) {
        const end = radial(node, angle, 0.047, 0.093);
        stem(bench, HUSK, node, end, 0.026, 7);
        leaf(bench, HUSK, node, angle, 0.082, 0.135, 0.014, 0.025);
      }
    }
    for (let j = 0; j < (dry ? 4 : 3); j++) {
      const a = heading + j * 2.05;
      const start = mix(middle, crown, 0.81 + 0.055 * j);
      const end = radial(crown, a, 0.09 + 0.041 * wave(j + i), 0.018 + 0.058 * wave(i - j));
      stem(bench, dry ? DRY : HUSK, start, end, 0.0058);
      leaf(bench, dry ? STRAW : SAGE, end, a, 0.058, 0.045, 0.045, 0.016, 3);
    }
    if (dry)
      for (let j = 0; j < 3; j++) {
        leaf(
          bench,
          j % 2 ? STRAW : DRY,
          radial(root, heading, 0.03, 0.044 * j),
          heading + j * 0.63,
          0.24,
          0.18,
          0.16,
          0.022,
        );
      }
  }
  if (dry)
    turnGardenSurface(
      bench,
      TWINE,
      [
        [0.076, 0.373],
        [0.08, 0.379],
        [0.078, 0.39],
        [0.082, 0.398],
        [0.077, 0.411],
        [0.073, 0.416],
      ],
      compact ? 12 : 22,
      (a) => 1 + 0.093 * Math.sin(a * 3 + record),
    );
  return bench.finish();
}

function tiedSheaf(archive, compact) {
  const bench = new PlantMesh(archive, compact),
    count = compact ? 28 : 38;
  for (let i = 0; i < count; i++) {
    const a = i * spiral,
      width = Math.sqrt((i + 0.5) / count),
      h = 0.65 + 0.13 * wave(i);
    const root = radial([0, 0.009, 0], a, 0.28 * width),
      waist = radial([0, 0.34, 0], a, 0.105 * width);
    const crown = radial([0, h, 0], a, 0.218 * width),
      slot = i % 4 ? STRAW : DRY;
    stem(bench, slot, root, waist, 0.012, 4);
    stem(bench, slot, waist, crown, 0.01, 4);
    for (let j = 0; j < (compact ? 2 : 3); j++) {
      const node = mix(waist, crown, 0.66 + 0.11 * j);
      const end = radial(node, a + (j % 2 ? 1 : -1) * 0.84, 0.034, 0.057);
      stem(bench, i % 5 ? STRAW : DRY, node, end, 0.013, 5);
    }
  }
  turnGardenSurface(
    bench,
    TWINE,
    [
      [0.106, 0.322],
      [0.111, 0.327],
      [0.111, 0.346],
      [0.109, 0.35],
      [0.111, 0.358],
      [0.109, 0.37],
      [0.106, 0.374],
    ],
    25,
  );
  stem(bench, TWINE, [0.107, 0.354, 0], [0.151, 0.303, -0.014], 0.008);
  stem(bench, TWINE, [0.106, 0.35, 0], [0.151, 0.328, 0.04], 0.007);
  return bench.finish();
}

const bushes = new Map([
  [5, { crown: [0.72, 0.59, 0.63], branches: 14, reach: 0.174, width: 0.065, fruit: 0.033, crop: true }],
  [9, { crown: [0.24, 1.08, 0.24], branches: 9, reach: 0.145, width: 0.047, fruit: 0.021, crop: true }],
  [11, { crown: [0.49, 0.72, 0.44], branches: 12, reach: 0.167, width: 0.062, fruit: 0.04, crop: true }],
  [20, { crown: [0.62, 0.34, 0.47], branches: 12, reach: 0.199, width: 0.087, fruit: 0.025, crop: true }],
  ['hedge', { crown: [0.56, 0.84, 0.49], branches: 19, reach: 0.195, width: 0.07, fruit: 0, crop: false }],
  ['scrub', { crown: [0.82, 0.33, 0.51], branches: 14, reach: 0.183, width: 0.035, fruit: 0, crop: false }],
]);

function shrub(archive, key, compact) {
  const bench = new PlantMesh(archive, compact),
    { crown, branches, reach, width, fruit: radius, crop } = bushes.get(key);
  const [rx, height, rz] = crown;
  const upright = key === 9,
    scrub = key === 'scrub';
  if (upright) stem(bench, STEM, [0.006, 0, 0.014], [-0.018, height * 0.84, -0.01], 0.01, 6);
  if (!upright)
    fromMeadow(bench, scrub ? 2 : 0, [rx * 0.79, height * 1.61, rz * 0.85], [0, 0, 0], 1.27, () => SHADE, 2);
  for (let i = 0; i < branches; i++) {
    const a = i * spiral,
      t = (i + 0.65) / branches,
      r = Math.sqrt(t);
    const h = upright ? height * (0.12 + 0.86 * t) : height * (0.24 + 0.83 * Math.sqrt(1 - t) + 0.17 * wave(i));
    const root = upright ? [0.003, h * 0.62, 0.004] : radial([0, 0.008, 0], a, 0.063);
    const end = [Math.cos(a) * rx * r, h, Math.sin(a) * rz * r];
    const elbow = mix(root, end, 0.6);
    elbow[1] += height * 0.092;
    stem(bench, STEM, root, elbow, upright ? 0.008 : 0.014);
    stem(bench, SHADE, elbow, end, 0.009);
    for (let j = 0; j < (compact ? 6 : 7); j++) {
      const p = j < 2 ? mix(root, elbow, 0.51 + j * 0.17) : mix(elbow, end, (j - 1) / 5);
      const side = a + (j % 2 ? 0.96 : -1.02) + 0.41 * j;
      const color =
        j < 2 ? SHADE : scrub ? (j % 3 ? SAGE : HUSK) : (i + j) % 6 === 0 ? LIGHT : (i + j) % 3 === 0 ? WAX : LEAF;
      leaf(
        bench,
        color,
        p,
        side,
        reach * (0.68 + 0.54 * wave(i * 3 + j)),
        0.09,
        0.076,
        width * (0.77 + 0.23 * wave(i + j)),
      );
      if (crop && j > 2 && (i + j) % (key === 5 ? 2 : 3) !== 1 && (!compact || (i + j) % 5 !== 0)) {
        const tip = radial(p, side, 0.069 + j * 0.012, -0.037);
        const size = radius * (0.75 + 0.48 * wave(i + j * 3));
        stem(bench, SHADE, p, tip, 0.004, 4);
        fruit(
          bench,
          (i + j) % 4 === 0 ? BRIGHT : BERRY,
          tip,
          [size, size * (key === 11 ? 1.19 : 0.86), size],
          i + j,
          7,
        );
      }
    }
    if (key === 'hedge' && i % 4 !== 2) {
      const bud = radial(end, a, 0.058, 0.035);
      stem(bench, HUSK, end, bud, 0.0038, 4);
      for (let j = 0; j < 5; j++) leaf(bench, MAUVE, bud, a + (j * turn) / 5, 0.045, 0.016, 0.005, 0.014, 3);
      fruit(bench, CREAM, bud, [0.011, 0.01, 0.011], i, 6);
    }
  }
  if (!upright)
    for (let i = 0; i < branches; i++) {
      const a = i * spiral,
        root = radial([0, 0.055, 0], a, 0.066),
        offset = 0.16 + 0.18 * wave(i);
      const end = [Math.cos(a) * rx * 0.86, height * offset, Math.sin(a) * rz * 0.86];
      stem(bench, SHADE, root, end, 0.008);
      for (let j = 0; j < (compact ? 3 : 4); j++)
        leaf(
          bench,
          (i + j) % 4 === 0 ? WAX : j % 3 ? LEAF : SHADE,
          mix(root, end, (j + 1) / 4),
          a + (j % 2 ? 1 : -1) * 0.84,
          reach * (0.82 + 0.24 * wave(i + j)),
          0.077,
          0.055,
          width * 0.85,
        );
    }
  return bench.finish();
}

function runners(archive, blue, compact) {
  const bench = new PlantMesh(archive, compact);
  for (let i = 0; i < 7; i++) {
    const a = i * spiral,
      p = [Math.cos(a) * 0.56, 0.038, Math.sin(a) * 0.35];
    const root = [Math.sin(i) * 0.041, 0.014, Math.cos(i) * 0.031];
    const mid = radial(mix(root, p, 0.54), a + 0.7, 0.043, 0.045);
    stem(bench, HUSK, root, mid, 0.011, 4);
    stem(bench, HUSK, mid, p, 0.006, 4);
    for (let j = 0; j < 4; j++) {
      const node = mix(mid, p, j * 0.24),
        side = a + (j % 2 ? 1.09 : -1.01);
      const length = (blue ? 0.106 : 0.198) * (0.74 + 0.46 * wave(i + j));
      leaf(bench, (i + j) % 3 ? LEAF : LIGHT, node, side, length, blue ? 0.049 : 0.087, 0.033, blue ? 0.034 : 0.077);
      if (blue && j % 2 === 0) {
        const bloom = radial(node, side, 0.058, 0.072);
        stem(bench, HUSK, node, bloom, 0.004, 4);
        for (let k = 0; k < 5; k++) leaf(bench, BLUE, bloom, (k * turn) / 5 + a, 0.042, 0.024, 0.004, 0.018, 3);
        fruit(bench, CREAM, bloom, [0.012, 0.013, 0.012], i + j, 6);
      }
    }
    if (!blue && i % 2 === 0) {
      const centre = radial(mid, a + 0.93, 0.091, -0.016);
      const g = 0.07 + 0.028 * wave(i);
      fruit(bench, GOURD, [centre[0], g * 0.82, centre[2]], [g * 1.24, g * 0.79, g], i, 15);
      stem(bench, STEM, [centre[0], g * 1.53, centre[2]], radial([centre[0], g * 1.72, centre[2]], a, 0.03), 0.013);
    }
  }
  return bench.finish();
}

function tuft(archive, rosette, compact) {
  const bench = new PlantMesh(archive, compact);
  for (let i = 0; i < (rosette ? 29 : 38); i++) {
    const a = i * spiral,
      r = wave(i),
      origin = radial([0, 0.006, 0], a, (rosette ? 0.105 : 0.41) * Math.sqrt(r));
    const reach = rosette ? 0.24 + 0.52 * r : 0.085 + 0.18 * r;
    const rise = rosette ? 0.22 + 0.48 * (1 - r) : 0.21 + 0.29 * (1 - r);
    const leafPaint = rosette ? (i % 5 === 0 ? HUSK : i % 2 ? WAX : SHADE) : i % 5 === 0 ? LIGHT : i % 2 ? SAGE : LEAF;
    leaf(
      bench,
      leafPaint,
      origin,
      a,
      reach,
      rise,
      rosette ? Math.min(0.02 + r * 0.27, rise * 0.78) : 0.1,
      rosette ? 0.02 + 0.015 * r : 0.019,
      rosette ? 9 : 6,
    );
    if (!rosette && i % 3 !== 0) {
      const tip = radial(origin, a, 0.05, rise * 1.14);
      stem(bench, HUSK, origin, tip, 0.0055, 4);
      const ball = 0.012 + 0.006 * r;
      fruit(bench, CREAM, tip, [ball, ball * 1.05, ball], i, 6);
    }
  }
  return bench.finish();
}

function soilMound(archive, compact) {
  const bench = new PlantMesh(archive, compact);
  const rings = [
    [0.01, 0.174],
    [0.16, 0.163],
    [0.35, 0.119],
    [0.57, 0.065],
    [0.79, 0.024],
    [1, 0],
  ];
  const sides = compact ? 24 : 36;
  const point = (k, i) => {
    const [r, h] = rings[k],
      a = (i * turn) / sides;
    const uneven = 1 + 0.13 * Math.sin(a * 3 + 0.4) + 0.075 * Math.cos(a * 7);
    return [
      0.65 * r * uneven * Math.cos(a),
      h * (1 + 0.18 * Math.sin(a * 4 + r * 8)) + 0.017 * r * (1 - r) * Math.cos(a * 11),
      0.43 * r * uneven * Math.sin(a),
    ];
  };
  const uv = (p) => [0.5 + p[0] * 0.67, 0.5 + p[2] * 0.94];
  const normal = ([x, , z]) => [x * 0.83, 1, z * 1.57];
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < sides; i++) {
      const a = point(k, i),
        b = point(k + 1, i),
        c = point(k + 1, i + 1),
        d = point(k, i + 1);
      bench.tri(EARTH, a, b, c, uv(a), uv(b), uv(c), [0, 1, 0], [normal(a), normal(b), normal(c)]);
      bench.tri(EARTH, a, c, d, uv(a), uv(c), uv(d), [0, 1, 0], [normal(a), normal(c), normal(d)]);
    }
  for (let i = 0; i < 39; i++) {
    const a = i * spiral,
      t = 0.15 + 0.7 * wave(i);
    const y = 0.154 * Math.max(0, 1 - t ** 1.19);
    const p = [Math.cos(a) * t * 0.61, y - 0.015, Math.sin(a) * t * 0.4],
      r = 0.019 + 0.074 * wave(i + 5) ** 2;
    fruit(bench, i % 4 ? EARTH : GRIT, p, [r, r * 0.65, r * 0.74], i, 8);
  }
  return bench.finish();
}

const cropBuilders = new Map([
  [0, (a, c) => fieldStalks(a, 0, c)],
  [1, (a, c) => fieldStalks(a, 1, c)],
  [2, (a, c) => fieldStalks(a, 2, c)],
  [6, tiedSheaf],
  [5, (a, c) => shrub(a, 5, c)],
  [9, (a, c) => shrub(a, 9, c)],
  [11, (a, c) => shrub(a, 11, c)],
  [20, (a, c) => shrub(a, 20, c)],
  [10, (a, c) => runners(a, false, c)],
  [22, (a, c) => tuft(a, false, c)],
  [23, (a, c) => runners(a, true, c)],
  ['213:15', (a, c) => tuft(a, true, c)],
  ['253:21', soilMound],
]);
const families = [
  { atlas: 236, records: [0, 1, 2, 6], slots: [DRY, STRAW, HUSK, SAGE, TWINE] },
  { atlas: 237, records: [5, 9, 11, 20], slots: [LEAF, LIGHT, STEM, SHADE, BERRY, BRIGHT, WAX] },
  { atlas: 238, records: [10, 22, 23], slots: [LEAF, LIGHT, HUSK, SAGE, STEM, GOURD, BLUE, CREAM] },
  { atlas: 239, records: ['213:15', '253:21'], slots: [LEAF, LIGHT, HUSK, SHADE, WAX, EARTH, GRIT] },
];
const familyByRecord = new Map(families.flatMap((family) => family.records.map((record) => [record, family])));

export function remainingPlantRecord(archive, record) {
  const key = archive === 301 ? record : archive + ':' + record;
  return cropBuilders.has(key) ? key : null;
}

export function remainingPlantMesh(archive, record, compact = false) {
  return cropBuilders.get(record)(archive, compact);
}

export const remainingPlantPaints = paintFamily(
  families.map(({ atlas, slots }) => [atlas, () => gardenCropAtlas(slots, remainingSkin)]),
);

export function buildRemainingGardenCrop(archive, record, compact = typeof record === 'number') {
  const { atlas, slots } = familyByRecord.get(record);
  return fitGardenCrop(remainingPlantMesh(archive, record, compact), archive, atlas, slots);
}

const wildShrubSlots = [LEAF, LIGHT, STEM, SHADE, WAX, MAUVE, HUSK, CREAM];
export function floweringShrubAtlas() {
  return gardenCropAtlas(wildShrubSlots, remainingSkin);
}
export function floweringShrubGeometry(archive) {
  return fitGardenCrop(shrub(archive, 'hedge', true), archive, 0, wildShrubSlots);
}
export function shrubStudy(archive, record) {
  return shrub(archive, record, false);
}
export const earthSlot = EARTH;
