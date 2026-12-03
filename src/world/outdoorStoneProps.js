import { MeshBench, norm } from './ships/galleonMesh.js';
import { landPropMesh } from './lands/landPropMesh.js';
import { turnGardenSurface } from './approvedGardenProps.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';
import { blendRgb, image, noiseField, putTexel } from './superDungeon/sdPixelKit.js';

const ROCK = 0,
  MOSS = 1,
  CHIP = 2,
  LIMESTONE = 4,
  DAMP_STONE = 5,
  RIM = 6,
  INSET = 7;
const turn = Math.PI * 2;
const stones = new Set(['212:17', '212:18']);
const STONE_ATLAS = 240,
  BASIN_ATLAS = 241;
const stoneSlots = [ROCK, MOSS, CHIP],
  basinSlots = [LIMESTONE, DAMP_STONE, RIM, INSET];
const stonePigments = [
  [
    [44, 49, 51],
    [155, 151, 134],
  ],
  [
    [45, 49, 47],
    [147, 140, 109],
  ],
  [
    [56, 58, 54],
    [155, 148, 133],
  ],
];
const basinPigments = new Map([
  [
    LIMESTONE,
    [
      [63, 64, 59],
      [159, 154, 134],
    ],
  ],
  [
    DAMP_STONE,
    [
      [56, 65, 58],
      [139, 144, 122],
    ],
  ],
  [
    RIM,
    [
      [76, 75, 66],
      [178, 171, 149],
    ],
  ],
  [
    INSET,
    [
      [51, 48, 37],
      [128, 115, 78],
    ],
  ],
]);

export const isOutdoorStoneProp = (record) => stones.has(record) || record === '212:10';

function stonePaint(record) {
  const size = 128,
    out = image(size),
    stone = record === MOSS || record === ROCK;
  const coarse = noiseField(171 + record, stone ? 16 : 6, size, size, 6);
  const medium = noiseField(719 + record, stone ? 36 : 17, size, size, 17);
  const grain = noiseField(312 + record, stone ? 67 : 39, size, size, 39);
  const [low, high] = stonePigments[record];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size;
      const stratum = Math.sin(v * 28 + coarse(x, y) * 1.6 + u * 3.1) * (stone ? 0.023 : 0.04);
      const aggregate = 0.12 + 0.33 * coarse(x, y) + 0.27 * medium(x, y) + 0.25 * grain(x, y) + stratum;
      let c = blendRgb(low, high, aggregate);
      if (stone) {
        const mottling = coarse(x, y) * 0.49 + medium(x, y) * 0.24 + grain(x, y) * 0.27;
        const damp = Math.max(0, Math.min(1, (mottling + (v - 0.37) * (record === MOSS ? 0.2 : -0.08) - 0.42) * 5.2));
        const growth =
          record === MOSS
            ? blendRgb([57, 62, 35], [154, 135, 69], 0.36 + grain(x, y) * 0.59)
            : blendRgb([46, 57, 44], [102, 108, 77], 0.32 + grain(x, y) * 0.47);
        c = blendRgb(c, growth, damp * (record === MOSS ? 0.9 : 0.28));
        if (Math.abs(Math.cos(v * 37 + coarse(x, y) * 1.8 + u * 3.13)) < 0.03 && medium(x, y) < 0.46)
          c = c.map((channel) => channel * 0.74);
      }
      putTexel(out, x, y, c);
    }
  return out;
}

function basinPaint(slot) {
  const [low, high] = basinPigments.get(slot),
    size = 112,
    out = image(size);
  const broad = noiseField(73 + slot, 7, size),
    grain = noiseField(125 + slot, 35, size),
    dents = noiseField(97 + slot, 17, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let tone = 0.27 + 0.34 * broad(x, y) + 0.17 * grain(x, y) + 0.09 * dents(x, y);
      if (slot === INSET) {
        tone -= Math.max(0, dents(x, y) - 0.6) * 0.46;
        tone += 0.033 * Math.sin(y * 0.76 - x * 0.061);
      } else {
        tone -= Math.max(0, grain(x, y) - 0.63) * 0.31;
        tone += 0.036 * Math.sin(y * 0.4 + broad(x, y) * 4.2);
      }
      let color = blendRgb(low, high, tone);
      if (slot === DAMP_STONE) {
        const oxidized = Math.max(0.31, Math.min(0.95, 0.36 + 0.65 * broad(x, y) + 0.48 * (dents(x, y) - 0.5)));
        color = blendRgb([128, 131, 109], color, oxidized);
      }
      putTexel(out, x, y, color);
    }
  return out;
}

export const outdoorStonePaints = paintFamily([
  [STONE_ATLAS, () => gardenCropAtlas(stoneSlots, stonePaint)],
  [BASIN_ATLAS, () => gardenCropAtlas(basinSlots, basinPaint)],
]);

function standingStone(archive, moss) {
  const bench = new MeshBench(archive),
    slab = landPropMesh('spire', 3, 0);
  const sides = 24,
    levels = [0, 0.1, 0.27, 0.54, 0.73, 0.85, 0.945, 1];
  const outline = [0.87, 0.98, 1, 0.97, 0.94, 0.85, 0.6, 0.19];
  const oldWidth =
    Math.max(...slab.positions.filter((_, i) => i % 3 === 0)) -
    Math.min(...slab.positions.filter((_, i) => i % 3 === 0));
  const oldDepth =
    Math.max(...slab.positions.filter((_, i) => i % 3 === 2)) -
    Math.min(...slab.positions.filter((_, i) => i % 3 === 2));
  const thickness = oldDepth / oldWidth;
  function p(j, i) {
    const a = (turn * i) / sides,
      t = levels[j],
      ca = Math.cos(a),
      sa = Math.sin(a);
    const superellipse = (v) => Math.sign(v) * Math.abs(v) ** 0.58;
    const rock = (1 + 0.045 * Math.cos(3 * a + j * 0.19) + 0.032 * Math.sin(7 * a + j * 0.78)) * outline[j];
    const width = moss ? 0.329 : 0.342;
    const slope = (moss ? 0.064 : -0.031) * t + 0.019 * Math.sin(t * 7.7);
    return [
      slope + superellipse(ca) * width * rock,
      t * 0.995 + Math.min(t, 1 - t) * 0.04 * Math.sin(3 * a),
      superellipse(sa) * width * (thickness + 0.16) * rock,
    ];
  }
  function n(j, i) {
    const a = (turn * i) / sides,
      left = Math.max(0, j - 1),
      right = Math.min(levels.length - 1, j + 1);
    const face = (v) => Math.sign(v) * Math.abs(v) ** 1.39;
    const slope = (0.31 * (outline[left] - outline[right])) / (levels[right] - levels[left]);
    return norm([face(Math.cos(a)), 0.03 + slope, face(Math.sin(a)) / (thickness + 0.16)]);
  }
  const slot = moss ? MOSS : ROCK;
  for (let j = 0; j < levels.length - 1; j++)
    for (let i = 0; i < sides; i++) {
      const a = p(j, i),
        b = p(j + 1, i),
        c = p(j + 1, i + 1),
        d = p(j, i + 1);
      const s = i / sides,
        t = (i + 1) / sides,
        v = levels[j],
        w = levels[j + 1];
      const normal = norm([
        Math.cos((turn * (i + 0.5)) / sides),
        j > 4 ? (j - 4) * 0.5 : 0.02,
        Math.sin((turn * (i + 0.5)) / sides),
      ]);
      bench.tri(slot, a, b, c, [s, v], [s, w], [t, w], normal, [n(j, i), n(j + 1, i), n(j + 1, i + 1)]);
      bench.tri(slot, a, c, d, [s, v], [t, w], [t, v], normal, [n(j, i), n(j + 1, i + 1), n(j, i + 1)]);
    }
  for (let i = 0; i < sides; i++) {
    const a = p(levels.length - 1, i),
      b = p(levels.length - 1, i + 1);
    bench.tri(
      slot,
      a,
      b,
      [moss ? 0.061 : -0.034, 1.008, 0],
      [0.5 + a[0], 0.4 + a[2]],
      [0.5 + b[0], 0.4 + b[2]],
      [0.52, 0.47],
      [0, 1, 0],
    );
  }
  const x = 0.345,
    z = 0.09,
    layers = [
      [0.126, 0.003],
      [0.13, 0.038],
      [0.099, 0.103],
      [0.049, 0.135],
      [0, 0.143],
    ];
  turnGardenSurface(bench, CHIP, layers, 11, (a, j) => 1 + 0.17 * Math.sin(a * 3 + j * 0.24) + 0.11 * Math.cos(a * 4));
  const foot = bench.group(CHIP);
  for (let i = 0; i < foot.p.length; i += 3) {
    foot.p[i] = x + 0.81 * foot.p[i] + 0.14 * foot.p[i + 1];
    foot.p[i + 2] = z + 0.72 * foot.p[i + 2];
  }
  return bench.finish();
}

function stoneBasin(archive) {
  const bench = new MeshBench(archive);
  const scallop = (a) => 1 + 0.02 * Math.cos(a * 8) + 0.004 * Math.sin(a * 11);
  const fluting = (a, i) => 1 - 0.085 * (0.5 + 0.5 * Math.cos(a * 8)) ** 3 * (0.72 + 0.28 * Math.sin(i * 0.68));
  const depth = [0, 0.015, 0.038, 0.049, 0.043, 0.018, 0];
  const relief = (a, i) => scallop(a) - depth[i] * (0.5 + 0.5 * Math.cos(a * 8)) ** 3;
  // The shaped base broadens at the foot. The shallow bowl has a scalloped
  // outer shoulder and a continuous inside to hold water.
  turnGardenSurface(
    bench,
    LIMESTONE,
    [
      [0, 0],
      [0.212, 0],
      [0.239, 0.026],
      [0.239, 0.056],
      [0.221, 0.082],
      [0.189, 0.094],
      [0.18, 0.113],
      [0.175, 0.124],
    ],
    8,
  );
  turnGardenSurface(
    bench,
    RIM,
    [
      [0.175, 0.124],
      [0.181, 0.136],
      [0.174, 0.151],
      [0.153, 0.163],
    ],
    16,
  );
  turnGardenSurface(
    bench,
    LIMESTONE,
    [
      [0.153, 0.154],
      [0.136, 0.196],
      [0.124, 0.244],
      [0.119, 0.311],
      [0.119, 0.372],
      [0.124, 0.429],
      [0.137, 0.477],
      [0.163, 0.517],
      [0.186, 0.541],
      [0.196, 0.553],
    ],
    48,
    fluting,
  );
  turnGardenSurface(
    bench,
    RIM,
    [
      [0.184, 0.527],
      [0.195, 0.542],
      [0.203, 0.557],
      [0.205, 0.579],
      [0.192, 0.601],
    ],
    24,
  );
  turnGardenSurface(
    bench,
    LIMESTONE,
    [
      [0.181, 0.58],
      [0.207, 0.603],
      [0.247, 0.622],
      [0.294, 0.655],
      [0.331, 0.687],
      [0.354, 0.717],
      [0.366, 0.747],
    ],
    80,
    relief,
  );
  turnGardenSurface(
    bench,
    RIM,
    [
      [0.362, 0.736],
      [0.379, 0.752],
      [0.387, 0.771],
      [0.382, 0.788],
      [0.372, 0.8],
      [0.348, 0.8],
      [0.333, 0.791],
      [0.329, 0.771],
    ],
    56,
    scallop,
  );
  turnGardenSurface(
    bench,
    DAMP_STONE,
    [
      [0.329, 0.771],
      [0.323, 0.751],
      [0.305, 0.729],
      [0.275, 0.708],
      [0.235, 0.692],
      [0.186, 0.678],
      [0.13, 0.67],
      [0.058, 0.666],
      [0, 0.666],
    ],
    56,
    scallop,
  );
  // A small recessed drain.
  turnGardenSurface(
    bench,
    INSET,
    [
      [0.052, 0.665],
      [0.052, 0.67],
      [0.042, 0.674],
      [0.038, 0.671],
      [0.029, 0.666],
      [0, 0.666],
    ],
    20,
  );
  return bench.finish();
}

export function buildOutdoorStoneProp(archive, record) {
  if (stones.has(record))
    return fitGardenCrop(standingStone(archive, record === '212:17'), archive, STONE_ATLAS, stoneSlots);
  return fitGardenCrop(stoneBasin(archive), archive, BASIN_ATLAS, basinSlots);
}
