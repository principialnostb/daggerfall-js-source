import { MeshBench, box, prism, norm } from './ships/galleonMesh.js';
import { turnGardenSurface, addGardenLeaf } from './approvedGardenProps.js';
import { buildDungeonFurnishing } from './dungeonFurnishings.js';
import { buildRemainingGardenCrop } from './gardenRemainingPlants.js';
import { buildOutdoorFishOrPipe } from './outdoorFishAndPipes.js';
import { outdoorProduceProps } from './outdoorProduceProps.js';
import { marketTableProps, projectTopTexture } from './marketTableProps.js';
import { marketMiscProps } from './marketMiscProps.js';
import { marketRareProps } from './marketRareProps.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';

const turn = 2 * Math.PI;
const paint = {
  rug: 410,
  roll: 411,
  hem: 412,
  cord: 413,
  leather: 415,
  band: 416,
  feather: 417,
  quill: 418,
  rind: 419,
  cheese: 420,
  hole: 421,
  orange: 422,
  navel: 423,
  ham: 424,
  cure: 425,
  fat: 426,
  bone: 427,
  green: 428,
  deepGreen: 429,
  blueClay: 430,
  ochreClay: 431,
  clayLip: 432,
  inside: 433,
  brass: 434,
  wood: 435,
  iron: 436,
  edge: 437,
  stone: 438,
  stoneEdge: 439,
  moss: 440,
  frame: 443,
  frameEdge: 444,
  picture: 445,
  wax: 446,
  wick: 447,
  flame: 448,
  hatTan: 449,
  hatDark: 450,
  blueRim: 451,
  leaf: 452,
};
const colors = {
  cord: [
    [73, 54, 34],
    [154, 123, 75],
  ],
  hem: [
    [79, 52, 29],
    [198, 152, 79],
  ],
  leather: [
    [47, 32, 24],
    [128, 88, 49],
  ],
  band: [
    [29, 24, 19],
    [91, 68, 41],
  ],
  feather: [
    [45, 65, 57],
    [111, 147, 111],
  ],
  quill: [
    [125, 91, 47],
    [209, 169, 96],
  ],
  rind: [
    [125, 69, 27],
    [208, 137, 51],
  ],
  cheese: [
    [171, 118, 49],
    [241, 211, 129],
  ],
  hole: [
    [86, 52, 20],
    [159, 110, 51],
  ],
  orange: [
    [178, 69, 8],
    [255, 166, 43],
  ],
  navel: [
    [74, 43, 14],
    [131, 81, 35],
  ],
  ham: [
    [112, 34, 32],
    [172, 71, 55],
  ],
  cure: [
    [67, 37, 22],
    [166, 104, 62],
  ],
  fat: [
    [158, 103, 54],
    [230, 197, 135],
  ],
  bone: [
    [134, 116, 82],
    [220, 208, 169],
  ],
  green: [
    [29, 55, 36],
    [94, 135, 81],
  ],
  deepGreen: [
    [38, 60, 44],
    [112, 145, 86],
  ],
  blueClay: [
    [35, 53, 61],
    [91, 120, 128],
  ],
  ochreClay: [
    [63, 47, 32],
    [166, 117, 63],
  ],
  clayLip: [
    [69, 50, 31],
    [156, 113, 73],
  ],
  inside: [
    [23, 22, 18],
    [64, 52, 39],
  ],
  brass: [
    [88, 59, 23],
    [213, 170, 70],
  ],
  wood: [
    [53, 36, 22],
    [143, 101, 55],
  ],
  iron: [
    [39, 42, 37],
    [98, 105, 95],
  ],
  edge: [
    [65, 71, 63],
    [151, 158, 142],
  ],
  stone: [
    [53, 55, 49],
    [124, 127, 107],
  ],
  stoneEdge: [
    [65, 65, 56],
    [145, 143, 125],
  ],
  moss: [
    [35, 47, 25],
    [95, 105, 60],
  ],
  frame: [
    [66, 40, 22],
    [163, 106, 46],
  ],
  frameEdge: [
    [101, 66, 23],
    [218, 168, 75],
  ],
  picture: [
    [36, 46, 43],
    [132, 115, 74],
  ],
  wax: [
    [151, 119, 68],
    [232, 216, 157],
  ],
  wick: [
    [39, 30, 18],
    [78, 60, 35],
  ],
  flame: [
    [212, 106, 22],
    [255, 225, 124],
  ],
  hatTan: [
    [68, 51, 29],
    [156, 126, 77],
  ],
  hatDark: [
    [39, 39, 34],
    [97, 103, 84],
  ],
  blueRim: [
    [41, 57, 62],
    [109, 139, 145],
  ],
  leaf: [
    [49, 68, 34],
    [119, 147, 73],
  ],
};
const paintNames = new Map(Object.entries(paint).map(([name, value]) => [value, name]));
const hues = {
  '204:6': [
    [65, 35, 60],
    [156, 98, 145],
  ],
  '204:7': [
    [77, 53, 24],
    [177, 132, 49],
  ],
  '204:8': [
    [33, 63, 62],
    [76, 137, 133],
  ],
};
const fixed = (n, a, b) => Math.max(a, Math.min(b, n));
const wobble = (a, i) => 1 + 0.017 * Math.sin(a * 3 + i * 0.46) + 0.012 * Math.cos(a * 7 - i * 0.35);
const ball = [
  [0, 0],
  [0.45, 0.05],
  [0.8, 0.2],
  [0.98, 0.39],
  [1, 0.52],
  [0.93, 0.68],
  [0.73, 0.85],
  [0.46, 0.95],
  [0, 1],
];

function marketSkin(slot, id) {
  const name = paintNames.get(slot);
  const [lo, hi] = hues[id] && (name === 'rug' || name === 'roll') ? hues[id] : colors[name];
  const size = 80,
    out = image(size);
  const large = noiseField(6234 + slot, 7, size),
    fine = noiseField(251 + slot, 31, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size,
        a = large(x, y),
        b = fine(x, y);
      let value = 0.16 + 0.55 * a + 0.18 * b;
      if (name === 'rug' || name === 'roll' || name === 'hem') {
        const weave = 0.09 * Math.sin(x * 2.7) + 0.09 * Math.sin(y * 2.83);
        const braid = Math.abs(Math.sin(u * turn * 6) + Math.sin(v * turn * 3)) > 1.44;
        const stripes = v < 0.12 || v > 0.88 || Math.abs(v - 0.5) < 0.065;
        value += weave;
        if (name === 'rug' && (braid || stripes)) {
          const accent = blendRgb([148, 101, 47], [203, 163, 97], fixed(0.28 + 0.33 * a + weave, 0.06, 0.89));
          putTexel(out, x, y, blendRgb(blendRgb(lo, hi, fixed(value, 0.04, 0.95)), accent, stripes ? 0.66 : 0.43));
        } else if (name === 'roll') {
          const r = Math.hypot(u - 0.5, v - 0.5),
            angle = Math.atan2(v - 0.5, u - 0.5);
          const seam = Math.sin(r * 115 - angle * 1.6);
          value += 0.13 * seam - (seam < -0.91 ? 0.16 : 0);
          putTexel(out, x, y, blendRgb(lo, hi, fixed(value, 0.04, 0.95)));
        } else putTexel(out, x, y, blendRgb(lo, hi, fixed(value, 0.04, 0.95)));
        continue;
      }
      if (name === 'orange') value += 0.18 * (v - 0.4) + 0.09 * Math.sin(x * 2.7 + y * 2.1) - (b > 0.76 ? 0.14 : 0);
      if (['wood', 'frame', 'quill'].includes(name))
        value += 0.15 * Math.sin(x * 2.4 + a * 1.4) + 0.1 * Math.sin(x * 0.45 + v * 5);
      if (['green', 'deepGreen', 'blueClay', 'ochreClay', 'clayLip'].includes(name))
        value += 0.06 * Math.sin(y * 1.23 + a * 3) + 0.09 * Math.cos(y * 0.25) + (b > 0.78 ? -0.12 : 0);
      if (['stone', 'stoneEdge', 'brass', 'iron', 'edge'].includes(name))
        value += 0.13 * Math.sin(u * 19 + v * 13 + a * 2) + (b > 0.73 ? 0.12 : 0);
      if (name === 'picture') {
        const sky = blendRgb([43, 54, 63], [111, 104, 75], a),
          ground = blendRgb([46, 53, 42], [113, 85, 54], b);
        const hill = 0.61 + 0.1 * Math.sin(u * 8) + 0.04 * Math.sin(u * 19);
        const tower = Math.abs(u - 0.57) < 0.06 && v > 0.33 && v < 0.66;
        putTexel(out, x, y, tower ? [134, 117, 81] : v > hill ? ground : sky);
        continue;
      }
      putTexel(out, x, y, blendRgb(lo, hi, fixed(value, 0.03, 0.98)));
    }
  return out;
}

function append(b, m, material, p = (v) => v, n = (v) => v, uv = (v) => v) {
  const v = (a, i, k) => Array.from(a.subarray(i * k, (i + 1) * k));
  for (const [j, { startIndex, primitiveCount }] of m.subMeshes.entries()) {
    const slot = material(m.slots[j].record);
    for (let i = startIndex; i < startIndex + primitiveCount * 3; i += 3) {
      const ids = Array.from(m.indices.subarray(i, i + 3)),
        pts = ids.map((k) => p(v(m.positions, k, 3))),
        ns = ids.map((k) => n(v(m.normals, k, 3))),
        ts = ids.map((k) => uv(v(m.uvs, k, 2), slot));
      b.tri(slot, ...pts, ...ts, ns[0], ns);
    }
  }
}

function sculpt(b, slot, profile, n = 32, where = [0, 0, 0], scale = [1, 1, 1], shape = wobble) {
  const local = new MeshBench(b.archive);
  turnGardenSurface(local, slot, profile, n, shape);
  append(
    b,
    local.finish(),
    (s) => s,
    (p) => p.map((v, k) => v * scale[k] + where[k]),
    (p) => norm(p.map((v, k) => v / scale[k])),
  );
}
function pear(b, slot, center, radii) {
  sculpt(b, slot, ball, 24, [center[0], center[1] - radii[1], center[2]], [radii[0], 2 * radii[1], radii[2]], () => 1);
}
function pole(b, s, a, c, r, r1 = r, n = 12) {
  prism(b, s, a, c, r, r1, n, { smooth: true, caps: [true, true] });
}
function turf(b, slot, x, y, z, sx, sy, sz) {
  box(b, slot, [x, y, z], [sx, sy, sz]);
}

function clothRoll(archive) {
  const b = new MeshBench(archive),
    source = buildDungeonFurnishing(archive, '204:6');
  // The dungeon roll supplies its core and curled end. Refinish the exterior as woven fabric.
  append(
    b,
    source,
    (s) => (s === 0 ? paint.roll : s === 5 ? paint.cord : paint.rug),
    ([x, y, z]) => [x, y - 0.006, z],
    (v) => v,
    ([u, v], s) => (s === paint.roll ? [u, v] : [fixed(u, 0, 1), fixed(v, 0, 1)]),
  );
  const edge = [
    [-0.42, 0.022, 0.365],
    [0.42, 0.022, 0.365],
  ];
  for (let i = 0; i < 37; i++) {
    const t = i / 36,
      x = edge[0][0] + t * (edge[1][0] - edge[0][0]),
      len = 0.02 + 0.014 * Math.sin(i * 2.4) ** 2;
    pole(b, paint.hem, [x, 0.025, 0.366], [x + 0.004 * Math.sin(i * 2), 0.016, 0.366 + len], 0.004, 0.003, 5);
  }
  return b.finish();
}

function hat(archive, record) {
  const b = new MeshBench(archive),
    style = record === 2 ? 0 : record - 2;
  const r = [0.4, 0.43, 0.47, 0.43][style],
    crown = [0.193, 0.213, 0.183, 0.179][style],
    height = [0.4, 0.304, 0.277, 0.28][style];
  const wave = (a, i) => 1 + 0.071 * Math.sin(a * 2 + 0.6) + 0.025 * Math.cos(a * 5 + i * 0.12);
  sculpt(
    b,
    [paint.leather, paint.hatDark, paint.hatTan, paint.hatDark][style],
    [
      [0, 0.047],
      [crown, 0.054],
      [r * 0.89, 0.034],
      [r, 0.051],
      [r * 0.99, 0.074],
      [r * 0.86, 0.081],
      [crown, 0.079],
      [crown * 0.97, 0.12],
      [crown * 0.91, height * 0.74],
      [crown * 0.76, height * 0.92],
      [crown * 0.45, height],
      [0.012, height * 0.97],
      [0, height * 0.96],
    ],
    38,
    [0, 0, 0],
    [1, 1, 0.9],
    wave,
  );
  sculpt(
    b,
    paint.band,
    [
      [crown * 1.018, 0.086],
      [crown * 1.018, 0.125],
      [crown, 0.135],
    ],
    36,
    [0, 0, 0],
    [1, 1, 0.9],
    wave,
  );
  if (style === 1 || style === 3) {
    const base = [0.12, 0.111, 0.157],
      end = [0.28, 0.56, 0.1],
      mid = [0.22, 0.373, 0.122];
    pole(b, paint.quill, base, mid, 0.007, 0.005, 7);
    pole(b, paint.quill, mid, end, 0.005, 0.002, 7);
    for (let i = 0; i < 15; i++) {
      const t = i / 15,
        y = 0.192 + t * 0.345,
        x = 0.149 + t * 0.128,
        z = 0.145 - t * 0.041;
      const spread = 0.052 * Math.sin(Math.PI * (t * 0.89 + 0.07));
      for (const s of [-1, 1]) {
        const p = [x, y, z],
          q = [x + 0.009, y + 0.041, z - 0.004],
          r = [x + s * spread, y + 0.072, z + s * 0.014];
        b.tri(paint.feather, p, q, r, [0.5, 0], [0.5, 1], [s < 0 ? 0 : 1, 1], [0, 0, 1]);
        b.tri(paint.feather, p, r, q, [0.5, 0], [s < 0 ? 0 : 1, 1], [0.5, 1], [0, 0, -1]);
      }
    }
  }
  if (style === 3) {
    const a = hat(archive, 4);
    append(
      b,
      a,
      (s) => s,
      ([x, y, z]) => [0.46 + x * 0.54, y * 0.61, 0.13 + z * 0.55],
    );
  }
  const source = b.finish(),
    shape = new MeshBench(archive);
  append(
    shape,
    source,
    (s) => s,
    ([x, y, z]) => [
      x + 0.045 * (y / height) ** 2,
      y + (style === 0 ? 0.135 : 0.073) * x + (style === 0 ? 0.4 : 0.21) * z * z,
      z,
    ],
  );
  return shape.finish();
}

function fruit(archive) {
  const b = new MeshBench(archive);
  sculpt(
    b,
    paint.orange,
    [
      [0, 0.023],
      [0.13, 0.027],
      [0.24, 0.05],
      [0.36, 0.136],
      [0.425, 0.265],
      [0.45, 0.396],
      [0.448, 0.49],
      [0.405, 0.593],
      [0.32, 0.668],
      [0.21, 0.714],
      [0.09, 0.727],
      [0.042, 0.711],
      [0, 0.705],
    ],
    40,
  );
  sculpt(
    b,
    paint.navel,
    [
      [0, 0.707],
      [0.028, 0.71],
      [0.054, 0.72],
      [0.066, 0.716],
    ],
    20,
  );
  pole(b, paint.wood, [0, 0.706, 0], [0.026, 0.755, 0.012], 0.014, 0.011, 7);
  addGardenLeaf(b, paint.leaf, [0.014, 0.73, 0.013], 1.46, 0.126, 0.041, 0.035, 0.038, 0.004, 5);
  return b.finish();
}

function ham(archive) {
  const b = new MeshBench(archive),
    s = new MeshBench(archive);
  const profile = [
    [0, 0],
    [0.14, 0.005],
    [0.21, 0.035],
    [0.257, 0.118],
    [0.249, 0.243],
    [0.224, 0.36],
    [0.167, 0.495],
    [0.1, 0.618],
    [0.071, 0.727],
    [0.058, 0.768],
    [0, 0.788],
  ];
  sculpt(s, paint.cure, profile, 32);
  sculpt(
    s,
    paint.ham,
    [
      [0, -0.013],
      [0.098, -0.012],
      [0.139, -0.004],
      [0.149, 0.004],
    ],
    29,
  );
  sculpt(
    s,
    paint.fat,
    [
      [0.132, -0.01],
      [0.161, -0.006],
      [0.184, 0.011],
    ],
    29,
  );
  sculpt(
    s,
    paint.bone,
    [
      [0, -0.017],
      [0.038, -0.014],
      [0.05, -0.009],
      [0.058, -0.003],
    ],
    19,
  );
  pole(s, paint.bone, [0, 0.715, 0], [0.012, 0.924, -0.012], 0.06, 0.047, 12);
  const a = 0.31;
  append(
    b,
    s.finish(),
    (v) => v,
    ([x, y, z]) => [y - 0.39, 0.249 + x * Math.cos(a) + y * 0.105, z * 0.89],
    ([x, y, z]) => norm([y - 0.11 * x, x, z / 0.89]),
  );
  return b.finish();
}

function cheese(archive, record) {
  const b = new MeshBench(archive),
    max = record === 6 ? (turn * 5) / 6 : record === 7 ? 1.0 : 1.04;
  const r = 0.42,
    h = record === 6 ? 0.21 : 0.128,
    n = record === 6 ? 32 : 16,
    angle = -0.5 * max + 0.36;
  const point = (a, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
  for (let i = 0; i < n; i++) {
    const a = angle + (i / n) * max,
      c = angle + ((i + 1) / n) * max,
      p = point(a, 0),
      q = point(c, 0),
      f = point(a, h),
      g = point(c, h);
    b.quad(
      paint.rind,
      p,
      q,
      g,
      f,
      [
        [i / n, 0],
        [(i + 1) / n, 0],
        [(i + 1) / n, 1],
        [i / n, 1],
      ],
      norm([p[0] + q[0], 0, p[2] + q[2]]),
    );
    const u = ([x, , z]) => [0.5 + x, 0.5 + z];
    b.tri(paint.cheese, [0, h, 0], f, g, [0.5, 0.5], u(f), u(g), [0, 1, 0]);
    b.tri(paint.rind, [0, 0, 0], q, p, [0.5, 0.5], u(q), u(p), [0, -1, 0]);
  }
  for (const [a, side] of [
    [angle, 1],
    [angle + max, -1],
  ]) {
    const p = point(a, 0),
      q = point(a, h);
    b.quad(
      paint.cheese,
      [0, 0, 0],
      p,
      q,
      [0, h, 0],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [-Math.sin(a) * -side, 0, Math.cos(a) * -side],
    );
  }
  if (record !== 7)
    for (let i = 0; i < (record === 6 ? 15 : 9); i++) {
      const a = angle + 0.13 + ((i * 0.618) % 1) * (max - 0.26),
        d = 0.076 + 0.302 * ((i * 0.423 + 0.3) % 1);
      const x = Math.cos(a) * d,
        z = Math.sin(a) * d,
        r0 = 0.01 + 0.013 * ((i * 0.733) % 1);
      pole(b, paint.hole, [x, h + 0.0005, z], [x, h + 0.0017, z], r0, r0 * 0.85, 10);
    }
  return b.finish();
}

function wholeCheese(archive) {
  const b = new MeshBench(archive),
    radius = 0.42;
  sculpt(
    b,
    paint.rind,
    [
      [0, 0],
      [radius - 0.025, 0],
      [radius - 0.008, 0.01],
      [radius, 0.024],
      [radius, 0.186],
      [radius - 0.006, 0.198],
      [radius - 0.019, 0.206],
    ],
    44,
  );
  sculpt(
    b,
    paint.cheese,
    [
      [radius - 0.019, 0.206],
      [radius - 0.066, 0.212],
      [radius - 0.15, 0.214],
      [radius - 0.25, 0.213],
      [0, 0.214],
    ],
    44,
    [0, 0, 0],
    [1, 1, 1],
    (a, i) => wobble(a, i + 6),
  );
  return projectTopTexture(b.finish(), paint.cheese);
}

function pot(archive, record) {
  const jar = record === 2 || record === 41,
    green = record === 41 ? paint.deepGreen : paint.green,
    clay = record === 1 ? paint.blueClay : paint.ochreClay;
  const b = new MeshBench(archive);
  const profile = jar
    ? [
        [0, 0],
        [0.2, 0],
        [0.226, 0.022],
        [0.298, 0.062],
        [0.326, 0.154],
        [0.324, 0.257],
        [0.29, 0.349],
        [0.204, 0.413],
        [0.177, 0.456],
        [0.185, 0.49],
        [0.201, 0.51],
      ]
    : [
        [0, 0],
        [0.205, 0],
        [0.256, 0.032],
        [0.328, 0.105],
        [0.356, 0.22],
        [0.35, 0.321],
        [0.294, 0.414],
        [0.267, 0.45],
        [0.289, 0.486],
      ];
  const [r, h] = profile.at(-1),
    skin = jar ? green : clay;
  sculpt(b, skin, profile, 40);
  sculpt(
    b,
    jar ? green : record === 1 ? paint.blueRim : paint.clayLip,
    [
      [r, h - 0.02],
      [r + 0.008, h],
      [r + 0.005, h + 0.024],
      [r - 0.025, h + 0.025],
      [r - 0.039, h + 0.013],
      [r - 0.045, h - 0.012],
    ],
    40,
  );
  sculpt(
    b,
    paint.inside,
    [
      [r - 0.045, h - 0.012],
      [r - 0.038, h - 0.067],
      [r - 0.01, h - 0.15],
      [r - 0.069, 0.085],
      [0, 0.078],
    ],
    40,
  );
  if (jar) {
    sculpt(
      b,
      green,
      [
        [r - 0.042, h + 0.013],
        [r - 0.05, h + 0.034],
        [r - 0.091, h + 0.08],
        [0.077, h + 0.104],
        [0.06, h + 0.112],
        [0.052, h + 0.138],
        [0, h + 0.14],
      ],
      38,
    );
  } else {
    for (const y of [0.14, 0.181, 0.364])
      sculpt(
        b,
        clay,
        [
          [0.34 - (y > 0.3 ? 0.025 : 0), y],
          [0.347 - (y > 0.3 ? 0.025 : 0), y + 0.008],
        ],
        40,
      );
  }
  return b.finish();
}

function brassBottle(archive) {
  const b = new MeshBench(archive);
  sculpt(
    b,
    paint.brass,
    [
      [0, 0],
      [0.102, 0.008],
      [0.136, 0.032],
      [0.138, 0.102],
      [0.11, 0.161],
      [0.079, 0.217],
      [0.054, 0.304],
      [0.035, 0.441],
      [0.029, 0.69],
      [0.035, 0.782],
      [0.048, 0.803],
      [0.046, 0.826],
      [0.029, 0.827],
      [0.021, 0.8],
      [0.019, 0.765],
      [0, 0.762],
    ],
    34,
  );
  sculpt(
    b,
    paint.frameEdge,
    [
      [0.129, 0.035],
      [0.144, 0.049],
      [0.142, 0.067],
      [0.135, 0.07],
    ],
    32,
  );
  return b.finish();
}

function tool(archive) {
  const b = new MeshBench(archive);
  pole(b, paint.wood, [-0.33, 0.047, 0], [0.71, 0.033, 0.055], 0.035, 0.028, 10);
  pole(b, paint.iron, [-0.38, 0.055, -0.002], [-0.256, 0.047, 0.005], 0.048, 0.041, 12);
  pole(b, paint.wood, [0.22, 0.05, 0.025], [0.263, 0.223, 0.06], 0.026, 0.023, 10);
  pole(b, paint.iron, [0.218, 0.045, 0.02], [0.224, 0.073, 0.024], 0.041, 0.039, 10);
  const blade = [
    [-0.3, -0.024],
    [-0.35, 0.015],
    [-0.51, 0.018],
    [-0.64, 0.055],
    [-0.72, 0.121],
    [-0.707, 0.228],
    [-0.593, 0.299],
  ];
  const cutting = [
    [-0.34, 0.06],
    [-0.44, 0.061],
    [-0.551, 0.063],
    [-0.63, 0.105],
    [-0.669, 0.171],
    [-0.642, 0.244],
    [-0.593, 0.299],
  ];
  for (let i = 0; i < blade.length - 1; i++) {
    const map = ([x, z], y) => [x, y, z];
    const a = blade[i],
      d = blade[i + 1],
      e = cutting[i + 1],
      c = cutting[i];
    b.quad(
      paint.iron,
      map(a, 0.066),
      map(d, 0.066),
      map(e, 0.057),
      map(c, 0.057),
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [0, 1, 0],
    );
    b.quad(
      paint.iron,
      map(c, 0.035),
      map(e, 0.035),
      map(d, 0.036),
      map(a, 0.036),
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [0, -1, 0],
    );
    b.quad(
      paint.edge,
      map(c, 0.057),
      map(e, 0.057),
      map(e, 0.035),
      map(c, 0.035),
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [0, 0, 1],
    );
    b.quad(
      paint.iron,
      map(a, 0.036),
      map(d, 0.036),
      map(d, 0.066),
      map(a, 0.066),
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [0, 0, -1],
    );
  }
  return b.finish();
}

function ruinBase(archive, record) {
  const b = new MeshBench(archive),
    moss = record === 2;
  sculpt(
    b,
    paint.stoneEdge,
    [
      [0, 0],
      [0.435, 0],
      [0.453, 0.02],
      [0.453, 0.064],
      [0.423, 0.081],
      [0.405, 0.081],
      [0.404, 0.125],
      [0.365, 0.143],
      [0.352, 0.176],
    ],
    32,
  );
  const n = 48;
  const point = (j, top) => {
    const a = (j / n) * turn,
      r = 0.335 - 0.046 * Math.sin(a * 12) ** 2;
    return [
      r * Math.cos(a),
      top ? 0.73 + 0.029 * Math.sin(a * 2 + 0.91) + 0.017 * Math.cos(a * 5 + 0.9) + 0.013 * Math.sin(a * 17) : 0.155,
      r * Math.sin(a),
    ];
  };
  for (let j = 0; j < n; j++) {
    const a = ((j + 0.5) / n) * turn,
      p = point(j, false),
      q = point(j + 1, false),
      f = point(j, true),
      g = point(j + 1, true);
    const mat = moss && j % 9 < 2 ? paint.moss : paint.stone;
    b.quad(
      mat,
      p,
      q,
      g,
      f,
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [Math.cos(a), 0, Math.sin(a)],
    );
    const uv = ([x, , z]) => [0.5 + x, 0.5 + z];
    const center = [0.015, 0.731, -0.04];
    b.tri(paint.stoneEdge, center, f, g, uv(center), uv(f), uv(g), [0, 1, 0]);
  }
  return b.finish();
}

function frame(archive) {
  const b = new MeshBench(archive);
  turf(b, paint.frame, 0, 0.044, 0, 0.365, 0.044, 0.126);
  turf(b, paint.frameEdge, 0, 0.088, 0.006, 0.341, 0.015, 0.118);
  turf(b, paint.frame, 0, 0.351, 0, 0.232, 0.258, 0.041);
  turf(b, paint.picture, 0, 0.365, 0.044, 0.18, 0.196, 0.007);
  for (const x of [-0.208, 0.208]) {
    turf(b, paint.frameEdge, x, 0.363, 0.052, 0.021, 0.229, 0.025);
    pear(b, paint.frameEdge, [x, 0.585, 0.075], [0.029, 0.021, 0.022]);
  }
  for (const y of [0.144, 0.58]) turf(b, paint.frameEdge, 0, y, 0.054, 0.21, 0.019, 0.027);
  for (const x of [-0.307, 0.307]) {
    pole(b, paint.brass, [x, 0.102, 0.069], [x, 0.13, 0.069], 0.061, 0.049, 19);
    pole(b, paint.wax, [x, 0.13, 0.069], [x, 0.255, 0.069], 0.023, 0.022, 18);
    pole(b, paint.wick, [x, 0.255, 0.069], [x, 0.27, 0.069], 0.003, 0.003, 6);
    pear(b, paint.flame, [x, 0.289, 0.069], [0.01, 0.018, 0.009]);
  }
  return b.finish();
}

const atlas = (record, slots, id) => ({ record, slots, skin: (slot) => marketSkin(slot, id) });
const hats = atlas(258, [paint.leather, paint.band, paint.feather, paint.quill, paint.hatTan, paint.hatDark]);
const food = atlas(259, [
  paint.rind,
  paint.cheese,
  paint.hole,
  paint.orange,
  paint.navel,
  paint.ham,
  paint.cure,
  paint.fat,
  paint.bone,
  paint.wood,
  paint.leaf,
]);
const vessels = atlas(260, [
  paint.green,
  paint.deepGreen,
  paint.blueClay,
  paint.ochreClay,
  paint.clayLip,
  paint.inside,
  paint.brass,
  paint.wood,
  paint.iron,
  paint.edge,
  paint.frameEdge,
  paint.blueRim,
]);
const decor = atlas(261, [
  paint.stone,
  paint.stoneEdge,
  paint.moss,
  paint.brass,
  paint.frame,
  paint.frameEdge,
  paint.picture,
  paint.wax,
  paint.wick,
  paint.flame,
]);
const carpet = (record, id) => atlas(record, [paint.rug, paint.roll, paint.hem, paint.cord], id);
const sheetColumns = 6;
const prefix = 'outdoor-market:';
const props = new Map(
  [
    ...[6, 7, 8].map((record, i) => ['204:' + record, { model: clothRoll, paint: carpet(255 + i, '204:' + record) }]),
    ...[2, 3, 4, 5].map((record) => ['204:' + record, { model: hat, paint: hats }]),
    ...[6, 7, 8].map((record) => ['10021:' + record, { model: cheese, paint: food }]),
    ['10021:9', { model: wholeCheese, paint: food, flat: true }],
    ['211:40', { model: ham, paint: food }],
    ['213:0', { model: fruit, paint: food }],
    ['10024:0', { build: (archive) => buildRemainingGardenCrop(archive, 6, false) }],
    ['211:9', { build: (archive) => buildOutdoorFishOrPipe(archive, '211:10', '211:8'), flat: true }],
    ['205:41', { model: pot, paint: vessels }],
    ['211:2', { model: pot, paint: vessels }],
    ['218:0', { model: pot, paint: vessels }],
    ['218:1', { model: pot, paint: vessels }],
    ['211:47', { model: brassBottle, paint: vessels }],
    ['214:7', { model: tool, paint: vessels, flat: true }],
    ['203:2', { model: ruinBase, paint: decor }],
    ['203:3', { model: ruinBase, paint: decor }],
    ['211:51', { model: frame, paint: decor }],
    ...outdoorProduceProps,
    ...marketTableProps,
    ...marketMiscProps(pot),
    ...marketRareProps,
  ].map(([id, spec]) => [prefix + id, spec]),
);

export function outdoorMarketPropId(archive, record) {
  const id = prefix + archive + ':' + record;
  return props.has(id) ? id : null;
}

export const isOutdoorMarketProp = (id) => props.has(id);
export const isFlatOutdoorMarketProp = (id) => props.get(id)?.flat === true;

export const outdoorMarketPaints = paintFamily(
  [...new Set([...props.values()].map(({ paint }) => paint).filter(Boolean))].map(({ record, slots, skin }) => [
    record,
    () => gardenCropAtlas(slots, skin, Math.min(sheetColumns, slots.length)),
  ]),
);

export function buildOutdoorMarketProp(archive, id) {
  const { build, model, paint, flat } = props.get(id);
  if (build) return build(archive);
  const record = Number(id.slice(id.lastIndexOf(':') + 1));
  const geometry = model(archive, record);
  const fitted = fitGardenCrop(geometry, archive, paint.record, paint.slots, {
    columns: Math.min(sheetColumns, paint.slots.length),
    widthForHeight: flat,
  });
  if (geometry.glassRange) {
    const glass = geometry.glassRange;
    const solid = fitted.subMeshes[0];
    fitted.subMeshes = [
      { ...solid, primitiveCount: glass.startIndex / 3 },
      { ...solid, ...glass },
    ];
  }
  return fitted;
}
