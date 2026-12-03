import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { surfaceCells } from '../src/combat/blood/bloodSurface.js';
import { MeshBench, add, sub, scl, cross, norm, box, prism } from '../src/world/ships/galleonMesh.js';
import { addGardenLeaf, turnGardenSurface } from '../src/world/approvedGardenProps.js';
import { buildTreasureModel, TreasurePaintBank } from '../src/world/treasureModel.js';
import { buildPlacedRmbProp } from '../src/world/placedRmbMesh.js';
import { placedRmbProp } from '../src/world/placedRmbProps.js';
import { image, noiseField, putTexel, blendRgb } from '../src/world/superDungeon/sdPixelKit.js';

const TAU = Math.PI * 2,
  PHI = 2.39996323;
const sample = (n) => 0.5 + 0.5 * Math.sin(78.233 * n + 1.947);
const point = ([x, y, z], a, r, h = 0) => [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const UV = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const TRI = [
  [0, 0],
  [1, 0],
  [0.5, 1],
];
const G = 1100,
  GL = 1101,
  GD = 1102,
  S = 1103,
  SL = 1104,
  SD = 1105,
  STEEL = 1106,
  IRON = 1107,
  BRASS = 1108,
  WOOD = 1109,
  HIDE = 1110,
  BLOOD = 1111,
  SHAFT = 1112,
  FEATHER = 1113,
  OCHRE = 1114,
  LEAF = 1115,
  LEAF_LIGHT = 1116,
  STEM = 1117,
  GLAZE = 1118,
  GLASS_EDGE = 1119,
  LIQUID = 1120,
  CORK = 1121,
  RED = 1122,
  GREEN = 1123,
  BLUE = 1124,
  VIOLET = 1125,
  PALE = 1126,
  LINEN = 1127,
  PAPER = 1128,
  BOOK_GREEN = 1129,
  BOOK_RED = 1130,
  COAL = 1131,
  DARK_LEAF = 1132;
const tones = [
  [
    [87, 55, 12],
    [221, 166, 43],
  ],
  [
    [159, 111, 32],
    [251, 218, 122],
  ],
  [
    [58, 40, 16],
    [149, 102, 36],
  ],
  [
    [68, 74, 89],
    [183, 186, 192],
  ],
  [
    [128, 140, 151],
    [234, 232, 224],
  ],
  [
    [43, 48, 64],
    [122, 126, 133],
  ],
  [
    [68, 75, 79],
    [162, 171, 174],
  ],
  [
    [35, 39, 42],
    [91, 98, 105],
  ],
  [
    [82, 57, 23],
    [178, 136, 68],
  ],
  [
    [51, 30, 18],
    [136, 91, 55],
  ],
  [
    [45, 30, 23],
    [121, 83, 56],
  ],
  [
    [69, 27, 22],
    [151, 60, 43],
  ],
  [
    [83, 64, 35],
    [176, 143, 84],
  ],
  [
    [101, 94, 64],
    [203, 193, 140],
  ],
  [
    [97, 78, 27],
    [194, 155, 53],
  ],
  [
    [29, 48, 31],
    [95, 128, 63],
  ],
  [
    [52, 75, 43],
    [127, 155, 87],
  ],
  [
    [44, 43, 29],
    [102, 103, 63],
  ],
  [
    [39, 68, 65],
    [131, 168, 146],
  ],
  [
    [92, 130, 124],
    [204, 220, 199],
  ],
  [
    [40, 78, 52],
    [98, 146, 101],
  ],
  [
    [75, 42, 21],
    [172, 115, 66],
  ],
  [
    [101, 28, 21],
    [221, 81, 47],
  ],
  [
    [25, 84, 54],
    [114, 186, 116],
  ],
  [
    [33, 69, 123],
    [108, 160, 222],
  ],
  [
    [84, 49, 107],
    [192, 128, 206],
  ],
  [
    [100, 152, 158],
    [225, 244, 238],
  ],
  [
    [71, 61, 51],
    [157, 135, 102],
  ],
  [
    [113, 86, 52],
    [226, 196, 134],
  ],
  [
    [34, 57, 35],
    [112, 130, 63],
  ],
  [
    [78, 44, 31],
    [158, 112, 65],
  ],
  [
    [37, 42, 48],
    [99, 104, 106],
  ],
  [
    [24, 35, 27],
    [74, 94, 55],
  ],
];
const cache = new Map(),
  existing = new TreasurePaintBank();
function paint(slot) {
  if (cache.has(slot)) return cache.get(slot);
  if (slot === 7) return existing.get(slot);
  const tone = tones[slot - G];
  if (!tone) throw Error('Missing loot pigment ' + slot);
  const tile = image(64),
    coarse = noiseField(slot + 19, 7, 64),
    fine = noiseField(slot + 73, 31, 64);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      let detail = 0.06 * Math.sin(x * 1.1 + y * 0.18) + 0.035 * Math.cos(x * 0.74 - y * 0.81);
      if (slot === LEAF || slot === LEAF_LIGHT || slot === DARK_LEAF)
        detail += 0.15 * Math.exp(-0.16 * Math.abs(x - 31.5)) + 0.06 * Math.sin(y * 0.62 + Math.abs(x - 31.5) * 0.51);
      if (slot === WOOD || slot === SHAFT || slot === PAPER) detail += 0.075 * Math.sin(x * 2.15 + coarse(x, y) * 1.6);
      if (slot === GLAZE || slot === GLASS_EDGE)
        detail += 0.12 * Math.sin(x * 0.31) * Math.sin(y * 0.11) + 0.16 * Math.exp(-0.38 * Math.abs(x - 18));
      if (slot === PAPER || slot === LINEN) detail -= 0.09 * ((x % 3 === 0) + (y % 3 === 0));
      const t = Math.max(0, Math.min(1, 0.24 + 0.48 * coarse(x, y) + 0.2 * fine(x, y) + detail));
      putTexel(tile, x, y, blendRgb(...tone, t));
    }
  cache.set(slot, tile);
  return tile;
}
const finish = (build) => {
  const b = new MeshBench();
  build(b);
  return { mesh: b.finish(), paint };
};

function copyMesh(b, mesh, pointFn, normalFn, accept) {
  for (const [j, g] of mesh.subMeshes.entries()) {
    const tile = mesh.slots[j].record;
    if (!accept(tile)) continue;
    for (let i = g.startIndex; i < g.startIndex + g.primitiveCount * 3; i += 3) {
      const ids = Array.from(mesh.indices.subarray(i, i + 3));
      const p = ids.map((k) => pointFn(Array.from(mesh.positions.subarray(k * 3, k * 3 + 3))));
      const n = ids.map((k) => normalFn(Array.from(mesh.normals.subarray(k * 3, k * 3 + 3))));
      const uv = ids.map((k) => Array.from(mesh.uvs.subarray(k * 2, k * 2 + 2)));
      b.tri(tile, ...p, ...uv, n[0], n);
    }
  }
}

function coin(b, p, r, tilt, turn, silver = false) {
  const n = 16,
    yAxis = norm([Math.cos(turn) * tilt, 1, Math.sin(turn) * tilt]);
  const u = norm(cross([0, 0, 1], yAxis)),
    v = cross(yAxis, u);
  const center = add(p, scl([0, 1, 0], 0.014 + r * tilt * 0.73));
  const ring = (y, ratio, i) => {
    const a = turn + (i * TAU) / n;
    return add(center, add(scl(yAxis, y), add(scl(u, Math.cos(a) * r * ratio), scl(v, Math.sin(a) * r * ratio))));
  };
  const top = silver ? S : G,
    high = silver ? SL : GL,
    edge = silver ? SD : GD;
  const thickness = 0.014 + r * 0.07;
  const levels = [
    [-thickness, 0.91],
    [-thickness * 0.57, 1],
    [thickness * 0.57, 1],
    [thickness, 0.91],
  ];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) {
      const [y0, r0] = levels[j],
        [y1, r1] = levels[j + 1];
      b.quad(
        j === 1 ? edge : high,
        ring(y0, r0, i),
        ring(y0, r0, i + 1),
        ring(y1, r1, i + 1),
        ring(y1, r1, i),
        UV,
        sub(ring(0, 1, i), center),
      );
    }
    const a = ring(thickness, 0.91, i),
      c = ring(thickness, 0.91, i + 1);
    const mid = ring(thickness + 0.001, 0.7, i),
      next = ring(thickness + 0.001, 0.7, i + 1);
    const face = add(center, scl(yAxis, thickness + 0.001));
    b.quad(i % 3 ? high : top, a, c, next, mid, UV, yAxis);
    b.tri(top, face, mid, next, ...TRI, yAxis);
    b.tri(
      edge,
      add(center, scl(yAxis, -thickness)),
      ring(-thickness, 0.91, i + 1),
      ring(-thickness, 0.91, i),
      ...TRI,
      scl(yAxis, -1),
    );
  }
  const crest = Array.from({ length: 6 }, (_, i) => ring(thickness + 0.002, i % 2 === 0 ? 0.35 : 0.23, (i * n) / 6));
  b.poly(
    high,
    crest,
    crest.map((_, i) => [0.5 + 0.42 * Math.cos((i * TAU) / 6), 0.5 + 0.42 * Math.sin((i * TAU) / 6)]),
    yAxis,
  );
}

function coins(
  b,
  seed = 1,
  { count = 23, spread = 0.61, center = [0, 0.006, 0], silver = false, lift = 0, diam = 0.096 } = {},
) {
  for (let i = 0; i < count; i++) {
    const a = i * PHI + 0.39 * seed,
      r = Math.sqrt((i + 0.5) / count) * spread * (0.79 + 0.26 * sample(i * 13 + seed));
    const pos = point(center, a, r, (1 - r / spread) ** 1.4 * lift);
    pos[2] = center[2] + (pos[2] - center[2]) * 0.69;
    coin(b, pos, diam * (0.79 + 0.41 * sample(i + seed)), 0.05 + 0.19 * sample(i * 13 + seed), a, silver);
  }
}

function gem(b, p, axes, slot, turn = 0, table = 0.6, sides = 8) {
  const [sx, sy, sz] = axes;
  const tiers = [
    [0, 0.4],
    [0.38, 1],
    [0.74, 0.9],
    [1, table],
  ];
  const pos = (k, i) => {
    const a = (i * TAU) / sides + turn,
      [y, r] = tiers[k];
    return [p[0] + Math.cos(a) * r * sx, p[1] + y * sy, p[2] + Math.sin(a) * r * sz];
  };
  const face = slot === PALE ? SL : slot === GREEN ? LIQUID : slot === RED ? BLOOD : slot;
  const light = slot === PALE ? PALE : slot;
  for (let i = 0; i < sides; i++) {
    const out = [Math.cos(turn + ((i + 0.5) * TAU) / sides), 0.1, Math.sin(turn + ((i + 0.5) * TAU) / sides)];
    for (let k = 1; k < tiers.length; k++) {
      const material = (i + k) % 4 === 0 ? face : light;
      b.quad(material, pos(k - 1, i), pos(k - 1, i + 1), pos(k, i + 1), pos(k, i), UV, out);
    }
    b.tri(light, [p[0], p[1] + sy, p[2]], pos(3, i), pos(3, i + 1), ...TRI, [0, 1, 0]);
    b.tri(face, [p[0], p[1], p[2]], pos(0, i + 1), pos(0, i), ...TRI, [0, -1, 0]);
  }
}

function ingot(b) {
  const rings = [
    { y: 0, x: 0.36, z: 0.218, cut: 0.045 },
    { y: 0.043, x: 0.416, z: 0.248, cut: 0.065 },
    { y: 0.158, x: 0.364, z: 0.207, cut: 0.057 },
    { y: 0.197, x: 0.327, z: 0.177, cut: 0.057 },
  ];
  const section = ({ y, x, z, cut }) => [
    [-x + cut, y, -z],
    [x - cut, y, -z],
    [x, y, -z + cut],
    [x, y, z - cut],
    [x - cut, y, z],
    [-x + cut, y, z],
    [-x, y, z - cut],
    [-x, y, -z + cut],
  ];
  for (let j = 1; j < rings.length; j++) {
    const a = section(rings[j - 1]),
      c = section(rings[j]);
    for (let i = 0; i < a.length; i++) {
      const n = (i + 1) % a.length;
      b.quad(j === 3 ? GL : j === 1 ? GD : G, a[i], a[n], c[n], c[i], UV, [a[i][0] + a[n][0], 0.08, a[i][2] + a[n][2]]);
    }
  }
  b.poly(
    GL,
    section(rings.at(-1)),
    section(rings.at(-1)).map(([x, , z]) => [0.5 + x, 0.5 + z * 2]),
    [0, 1, 0],
  );
  b.poly(
    GD,
    section(rings[0]),
    section(rings[0]).map(([x, , z]) => [0.5 + x, 0.5 + z * 2]),
    [0, -1, 0],
  );
  for (let i = 0; i < 3; i++) {
    const z = (i - 1) * 0.056;
    const p = [-0.119, 0.198, z],
      a = [-0.026, 0.198, z + 0.021],
      c = [0.073, 0.198, z - 0.011];
    prism(b, G, p, a, 0.008, 0.006, 5);
    prism(b, G, a, c, 0.006, 0.003, 5);
  }
}

function crown(b, silver) {
  const base = silver ? S : G,
    trim = silver ? SL : GL,
    inner = silver ? SD : GD;
  const cut = silver ? [BLUE, VIOLET, GREEN] : [RED, GREEN, VIOLET];
  const n = 56,
    r = 0.37,
    thick = silver ? 0.028 : 0.034;
  const ring = (i, y, d = 0) => point([0, y, 0], (i * TAU) / n, r + d);
  const end = (i) =>
    0.209 +
    (silver ? 0.175 : 0.195) * Math.max(0, Math.cos((i * TAU) / 8)) ** (silver ? 4.2 : 2.5) +
    0.013 * Math.sin((i * TAU) / n);
  for (let i = 0; i < n; i++) {
    b.quad(base, ring(i, 0.044), ring(i + 1, 0.044), ring(i + 1, end(i + 1)), ring(i, end(i)), UV, ring(i, 0));
    b.quad(
      inner,
      ring(i, 0.044, -thick),
      ring(i, end(i), -thick),
      ring(i + 1, end(i + 1), -thick),
      ring(i + 1, 0.044, -thick),
      UV,
      scl(ring(i, 0), -1),
    );
    b.quad(
      trim,
      ring(i, end(i)),
      ring(i + 1, end(i + 1)),
      ring(i + 1, end(i + 1), -thick),
      ring(i, end(i), -thick),
      UV,
      [0, 1, 0],
    );
    for (const [y, height] of [
      [0.032, 0.046],
      [0.11, 0.019],
    ]) {
      b.quad(
        trim,
        ring(i, y, 0.009),
        ring(i + 1, y, 0.009),
        ring(i + 1, y + height, 0.009),
        ring(i, y + height, 0.009),
        UV,
        ring(i, 0),
      );
    }
    b.quad(
      trim,
      ring(i, 0.032, 0.009),
      ring(i, 0.044, -thick),
      ring(i + 1, 0.044, -thick),
      ring(i + 1, 0.032, 0.009),
      UV,
      [0, -1, 0],
    );
  }
  for (let i = 0; i < 7; i++) {
    const a = (i * TAU) / 7,
      x = Math.cos(a),
      z = Math.sin(a);
    const mount = point([0, 0.12, 0], a, r + 0.018),
      gemBase = point([0, 0.13, 0], a, r + 0.024);
    prism(b, trim, mount, add(mount, [x * 0.017, 0.038, z * 0.017]), 0.052, 0.038, 9, { caps: [true, false] });
    gem(b, gemBase, [0.047, 0.062, 0.047], cut[i % 3], a, 0.5, 6);
    prism(
      b,
      trim,
      point([0, 0.352, 0], a, r),
      point([0, silver ? 0.402 : 0.421, 0], a + 0.015, r + 0.023),
      0.021,
      silver ? 0.021 : 0.027,
      7,
      { smooth: true },
    );
  }
}

function band(b) {
  const n = 38;
  const rings = [
    [0, 0.205],
    [0.022, 0.239],
    [0.062, 0.236],
    [0.095, 0.223],
    [0.134, 0.221],
    [0.164, 0.242],
    [0.195, 0.221],
  ];
  const ring = ([h, r], i) => point([0, h, 0], (i * TAU) / n, r);
  for (let j = 1; j < rings.length; j++)
    for (let i = 0; i < n; i++) {
      const a = ring(rings[j - 1], i),
        c = ring(rings[j - 1], i + 1),
        d = ring(rings[j], i + 1),
        e = ring(rings[j], i);
      b.quad(j === 1 || j === 5 || j === 6 ? GL : G, a, c, d, e, UV, [a[0], 0, a[2]]);
    }
  for (let i = 0; i < n; i++) {
    b.quad(
      GD,
      ring([0, 0.184], i),
      ring([0.195, 0.187], i),
      ring([0.195, 0.187], i + 1),
      ring([0, 0.184], i + 1),
      UV,
      scl(ring([0, 1], i), -1),
    );
    b.quad(
      GL,
      ring(rings.at(-1), i),
      ring(rings.at(-1), i + 1),
      ring([0.195, 0.187], i + 1),
      ring([0.195, 0.187], i),
      UV,
      [0, 1, 0],
    );
    b.quad(GD, ring(rings[0], i), ring([0, 0.184], i), ring([0, 0.184], i + 1), ring(rings[0], i + 1), UV, [0, -1, 0]);
  }
  for (let i = 0; i < 11; i++) {
    const a = (i * TAU) / 11;
    const p = point([0, 0.107, 0], a, 0.222);
    const v = [Math.cos(a) * 0.009, 0.03, Math.sin(a) * 0.009];
    prism(b, GL, p, sub(p, v), 0.011, 0.005, 5);
    prism(b, GL, p, add(p, v), 0.011, 0.005, 5);
  }
}

function vessel(b, p, s = 1) {
  const form = new MeshBench();
  turnGardenSurface(
    form,
    GLAZE,
    [
      [0, 0],
      [0.22, 0.006],
      [0.266, 0.034],
      [0.284, 0.08],
      [0.27, 0.14],
      [0.226, 0.202],
      [0.15, 0.269],
      [0.073, 0.314],
      [0.058, 0.351],
      [0.059, 0.411],
      [0.081, 0.421],
      [0.082, 0.442],
      [0.058, 0.442],
      [0.048, 0.425],
    ],
    36,
  );
  copyMesh(
    b,
    form.finish(),
    (v) => add(p, scl(v, s)),
    (n) => n,
    () => true,
  );
  const ring = (a, r, y) => add(p, scl(point([0, y, 0], a, r), s));
  for (let i = 0; i < 24; i++) {
    const a = (i * TAU) / 24,
      c = ((i + 1) * TAU) / 24;
    b.quad(
      GLASS_EDGE,
      ring(a, 0.264, 0.039),
      ring(c, 0.264, 0.039),
      ring(c, 0.278, 0.068),
      ring(a, 0.278, 0.068),
      UV,
      point([0, 0, 0], a, 1),
    );
  }
  for (let i = 0; i < 3; i++) {
    const a = (i - 0.75) * 0.61 - 1.42;
    const start = ring(a, 0.269, 0.093),
      end = ring(a + 0.053, 0.155, 0.258);
    prism(b, i === 0 ? GLASS_EDGE : LIQUID, start, end, s * 0.015, s * 0.008, 6);
  }
  prism(b, CORK, add(p, [0, s * 0.439, 0]), add(p, [0, s * 0.494, 0]), s * 0.061, s * 0.055, 15, { smooth: true });
}

function sword(b, offset = [0, 0, 0], scale = 1, yaw = 0, old = false) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const at = ([x, y, z]) => add(offset, scl([x * c - z * s, y, x * s + z * c], scale));
  const sections = [
    [-0.12, 0.071, 0.02],
    [0.052, 0.063, 0.024],
    [0.35, 0.043, 0.013],
    [0.62, 0.029, 0.009],
    [0.81, 0, 0.001],
  ];
  const blade = ([x, wide, thick]) => [
    at([x, 0.054, wide]),
    at([x, 0.054 + thick, 0]),
    at([x, 0.054, -wide]),
    at([x, 0.054 - thick, 0]),
  ];
  for (let i = 1; i < sections.length; i++) {
    const p = blade(sections[i - 1]),
      q = blade(sections[i]);
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      b.quad(
        j === 0 || j === 3 ? STEEL : IRON,
        p[j],
        q[j],
        q[k],
        p[k],
        UV,
        sub(p[j], at([sections[i - 1][0], 0.054, 0])),
      );
    }
  }
  for (const sign of [-1, 1]) {
    const h = [
      [-0.147, 0.052, 0],
      [-0.17, 0.071, 0.08 * sign],
      [-0.173, 0.103, 0.119 * sign],
      [-0.111, 0.101, 0.153 * sign],
    ];
    for (let i = 1; i < h.length; i++)
      prism(b, i === 3 ? BRASS : STEEL, at(h[i - 1]), at(h[i]), 0.025 * scale, 0.019 * scale, 8);
  }
  prism(b, HIDE, at([-0.402, 0.058, 0]), at([-0.164, 0.056, 0]), 0.038 * scale, 0.041 * scale, 10, { smooth: true });
  for (let i = 0; i < 6; i++)
    prism(
      b,
      i % 2 ? WOOD : COAL,
      at([-0.396 + i * 0.037, 0.057, 0]),
      at([-0.388 + i * 0.037, 0.057, 0]),
      0.041 * scale,
      0.041 * scale,
      10,
    );
  prism(b, BRASS, at([-0.454, 0.056, 0]), at([-0.402, 0.056, 0]), 0.042 * scale, 0.05 * scale, 11, { smooth: true });
  if (old) {
    for (const [x, w, z] of [
      [0.39, 0.11, 0.015],
      [0.52, 0.083, 0.01],
      [0.648, 0.06, 0.008],
    ]) {
      b.tri(
        BLOOD,
        at([x, 0.067, z]),
        at([x + w, 0.062, z * 0.5]),
        at([x + 0.031, 0.066, z + 0.014]),
        ...TRI,
        [0, 1, 0],
      );
    }
  }
}

function arrow(b) {
  prism(b, SHAFT, [-0.62, 0.047, 0], [0.47, 0.049, 0.003], 0.014, 0.013, 9, { smooth: true });
  const base = [0.443, 0.05, 0.003];
  prism(b, IRON, base, [0.493, 0.051, 0.003], 0.025, 0.023, 8);
  const tip = [0.665, 0.05, 0.003],
    swept = [0.452, 0.051, 0.062],
    fold = [0.542, 0.077, 0.003],
    other = [0.452, 0.051, -0.055],
    bottom = [0.542, 0.026, 0.003];
  for (const [normal, peak] of [
    [[0, 1, 0], fold],
    [[0, -1, 0], bottom],
  ]) {
    b.tri(STEEL, tip, swept, peak, ...TRI, normal);
    b.tri(IRON, tip, peak, other, ...TRI, normal);
    b.tri(STEEL, swept, other, peak, ...TRI, normal);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3 + 0.21;
    const p = (x, r) => [x, 0.047 + Math.cos(a) * r, Math.sin(a) * r];
    const edge = [p(-0.61, 0.013), p(-0.553, 0.071), p(-0.463, 0.066), p(-0.391, 0.033), p(-0.377, 0.013)];
    const n = norm(cross(sub(edge[1], edge[0]), sub(edge[3], edge[0])));
    b.poly(
      i === 0 ? OCHRE : FEATHER,
      edge,
      [
        [0, 0],
        [0.22, 1],
        [0.55, 0.91],
        [0.91, 0.34],
        [1, 0],
      ],
      n,
    );
    b.poly(
      i === 0 ? OCHRE : FEATHER,
      edge,
      [
        [0, 0],
        [0.22, 1],
        [0.55, 0.91],
        [0.91, 0.34],
        [1, 0],
      ],
      scl(n, -1),
    );
    for (let j = 0; j < 4; j++) {
      const t = j / 4,
        a = mix(edge[0], edge[4], t + 0.12),
        c = mix(edge[1], edge[3], t);
      prism(b, i === 0 ? BRASS : LINEN, a, c, 0.0028, 0.0018, 4, { caps: [false, false] });
    }
  }
}

function greenery(b) {
  const roots = [
    [-0.045, 0.99, 0.011],
    [-0.016, 0.972, -0.012],
    [0.026, 0.94, 0.025],
    [0.057, 0.893, 0.021],
  ];
  for (let i = 0; i < roots.length; i++) {
    const start = roots[i],
      p = (t) => [
        start[0] + 0.037 * Math.sin(t * 5 + i) + 0.01 * t,
        start[1] - t * (0.8 + 0.091 * sample(i)),
        start[2] + 0.035 * Math.sin(t * 4.4 + i * 0.52),
      ];
    for (let k = 0; k < 8; k++) {
      const a = p(k / 8),
        c = p((k + 1) / 8),
        w = 0.015 - k * 0.00146;
      prism(b, STEM, a, c, w, w * 0.81, 6, { smooth: true, caps: [false, false] });
    }
    for (let k = 0; k < 8; k++) {
      const pos = p(0.08 + k * 0.108),
        a = i * PHI + k * 2.61;
      addGardenLeaf(
        b,
        k % 3 ? LEAF : DARK_LEAF,
        pos,
        a,
        0.039 + 0.026 * sample(k * 8 + i),
        0.008,
        0.126 + 0.041 * sample(k + i),
        0.013 + 0.006 * sample(i + k),
        0.012,
        8,
      );
      if (k % 3 === 1) addGardenLeaf(b, LEAF_LIGHT, pos, a + 0.65, 0.034, 0.012, 0.124, 0.012, 0.01, 7);
    }
  }
  prism(b, HIDE, [-0.047, 0.968, 0.022], [0.048, 0.952, 0.032], 0.012, 0.013, 7);
}
function fabric(b, offset, scale = 1, angle = 0, height = 0.15) {
  const base = buildTreasureModel(24),
    c = Math.cos(angle),
    s = Math.sin(angle);
  copyMesh(
    b,
    base,
    ([x, y, z]) => add(offset, [scale * (c * x - s * z), y * height, scale * (s * x + c * z)]),
    ([x, y, z]) => norm([(c * x - s * z) / scale, y / height, (s * x + c * z) / scale]),
    (slot) => slot === 7,
  );
}

function gear(b, coinsCount, flask) {
  fabric(b, [0.2, 0.005, 0.008], 1.22, 0.19, 0.15);
  const plate = new MeshBench();
  turnGardenSurface(
    plate,
    COAL,
    [
      [0, 0.013],
      [0.245, 0.018],
      [0.3, 0.041],
      [0.28, 0.074],
      [0.204, 0.105],
      [0.124, 0.143],
      [0.006, 0.152],
      [0, 0.152],
    ],
    26,
    (a, i) => 1 + 0.12 * Math.cos(2 * a) + 0.06 * Math.sin(5 * a + i),
  );
  copyMesh(
    b,
    plate.finish(),
    ([x, y, z]) => [-0.27 + x, y + 0.047, 0.1 + z * 0.87],
    ([x, y, z]) => norm([x, y, z / 0.87]),
    () => true,
  );
  for (let i = 0; i < 17; i++) {
    const a = (i * TAU) / 17;
    const start = point([-0.27, 0.096, 0.1], a, 0.265),
      end = point([-0.27, 0.096, 0.1], a + TAU / 17, 0.265);
    start[2] = 0.1 + (start[2] - 0.1) * 0.87;
    end[2] = 0.1 + (end[2] - 0.1) * 0.87;
    prism(b, i % 4 ? IRON : STEEL, start, end, 0.013, 0.012, 6, { caps: [false, false] });
  }
  sword(b, [-0.12, 0.038, -0.012], 0.67, -0.31);
  for (let i = 0; i < 3; i++) {
    const a = point([0.29, 0.04, 0.034], -0.55 + i * 0.43, 0.08);
    const c = point([0.29, 0.064, 0.034], -0.31 + i * 0.66, 0.23);
    prism(b, i === 2 ? HIDE : WOOD, a, c, 0.03, 0.018, 8, { smooth: true });
  }
  for (let i = 0; i < 5; i++) {
    const a = point([0.3, 0.029, -0.035], 1.31 + i * 0.39, 0.117 + i * 0.024, 0.004 * i);
    const c = point([0.3, 0.029, -0.035], 1.7 + i * 0.39, 0.142 + i * 0.024, 0.004 * i);
    prism(b, i === 3 ? BRASS : HIDE, a, c, 0.014, 0.013, 6, { smooth: true });
  }
  if (coinsCount) coins(b, 11, { count: coinsCount, center: [0.16, 0.009, -0.092], spread: 0.55, diam: 0.068 });
  if (flask) vessel(b, [-0.19, 0.01, -0.25], 0.57);
}

function jeweledCoins(b, broad) {
  const weights = broad
    ? [
        [-0.36, -0.045, 0.14, VIOLET],
        [0.0, -0.214, 0.135, BLUE],
        [0.23, 0.078, 0.164, RED],
        [0.25, -0.139, 0.092, GREEN],
        [0.32, 0.19, 0.112, BLUE],
      ]
    : [
        [-0.154, -0.118, 0.16, RED],
        [0.17, -0.135, 0.145, GREEN],
        [0.089, 0.154, 0.144, BLUE],
      ];
  coins(b, broad ? 8 : 6, {
    count: broad ? 33 : 23,
    spread: broad ? 0.67 : 0.56,
    diam: 0.082,
    lift: broad ? 0.074 : 0.039,
  });
  weights.forEach(([x, z, r, slot], i) =>
    gem(b, [x, 0.031 + (i % 3) * 0.008, z], [r, 0.12 + i * 0.009, r * 0.8], slot, i * 0.83, 0.63, i % 2 ? 7 : 4),
  );
}

function paperRoll(b, p, length, size, tilt) {
  const u = [Math.cos(tilt), 0, Math.sin(tilt)];
  const side = [-u[2], 0, u[0]];
  const end = add(p, scl(u, length));
  const n = 20;
  const round = (i, t) => {
    const a = (i * TAU) / n,
      r = size * (1 + 0.05 * Math.sin(i * 1.6));
    return add(t, add(scl([0, 1, 0], r * Math.cos(a)), scl(side, r * Math.sin(a))));
  };
  for (let i = 0; i < n; i++) {
    const a = round(i, p),
      c = round(i, end),
      d = round(i + 1, end),
      e = round(i + 1, p);
    b.quad(i % 5 ? PAPER : LINEN, a, c, d, e, UV, sub(a, p));
    b.tri(LINEN, p, e, a, ...TRI, scl(u, -1));
    b.tri(PAPER, end, c, d, ...TRI, u);
  }
  for (const [rel, mat] of [
    [0.28, HIDE],
    [0.66, BRASS],
  ]) {
    const t = add(p, scl(u, length * rel)),
      c = add(t, scl(u, 0.022));
    prism(b, mat, t, c, size * 1.035, size * 1.035, 15, { smooth: true });
  }
}

function bookStack(b) {
  for (const [x, y, z, w, d, a, cover] of [
    [0.04, 0.018, 0.02, 0.78, 0.49, -0.29, BOOK_GREEN],
    [-0.046, 0.137, 0.037, 0.643, 0.38, 0.15, BOOK_GREEN],
    [0.066, 0.242, 0.085, 0.51, 0.31, -0.27, BOOK_RED],
  ]) {
    const c = Math.cos(a),
      s = Math.sin(a);
    const at = ([u, v, t]) => [x + c * u - s * t, y + v, z + s * u + c * t];
    const rings = [
      { h: 0.007, dx: w / 2, dz: d / 2, mat: cover },
      { h: 0.023, dx: w / 2, dz: d / 2, mat: cover },
      { h: 0.033, dx: w * 0.463, dz: d * 0.46, mat: PAPER },
      { h: 0.072, dx: w * 0.463, dz: d * 0.46, mat: PAPER },
      { h: 0.083, dx: w / 2, dz: d / 2, mat: cover },
      { h: 0.102, dx: w / 2, dz: d / 2, mat: cover },
    ];
    const section = ({ h, dx, dz }) =>
      [
        [-dx, h, -dz],
        [dx, h, -dz],
        [dx, h, dz],
        [-dx, h, dz],
      ].map(at);
    for (let i = 1; i < rings.length; i++) {
      const low = section(rings[i - 1]),
        hi = section(rings[i]);
      for (let k = 0; k < 4; k++) {
        const q = (k + 1) % 4;
        b.quad(k === 3 ? cover : rings[i].mat, low[k], low[q], hi[q], hi[k], UV, sub(low[k], [x, y, z]));
      }
    }
    b.quad(cover, ...section(rings.at(-1)), UV, [0, 1, 0]);
    b.quad(LINEN, ...section(rings[0]), UV, [0, -1, 0]);
    for (let k = 0; k < 2; k++) {
      const x0 = -w * 0.4 + k * 0.044;
      prism(b, BRASS, at([x0, 0.105, -d * 0.37]), at([x0, 0.106, d * 0.37]), 0.007, 0.007, 5);
    }
  }
  paperRoll(b, [-0.26, 0.381, 0.048], 0.49, 0.045, -0.18);
  paperRoll(b, [-0.42, 0.067, -0.212], 0.55, 0.058, 0.22);
}

function reverseArrow(b) {
  const model = new MeshBench();
  arrow(model);
  copyMesh(
    b,
    model.finish(),
    ([x, y, z]) => [-x, y, z],
    ([x, y, z]) => [-x, y, z],
    () => true,
  );
}

const STAINED_SHAFT = 1134,
  STAINED_POINT = 1135,
  FLOOR_BLOOD = 1136;

function bloodTile(bytes, kind, variant) {
  const cell = surfaceCells.cells.filter((entry) => entry.kind === kind)[variant];
  // The colour half of the new surface sheet has 32-pixel cells in renderer row order.
  const sheetWidth = 512,
    size = 32;
  const x = Math.floor((cell.u0 * sheetWidth) / 2),
    y = Math.floor(cell.v0 * 160);
  const tile = image(size);
  for (let row = 0; row < size; row++) {
    const start = ((y + row) * sheetWidth + x) * 4;
    tile.colors.set(bytes.subarray(start, start + size * 4), row * size * 4);
  }
  return tile;
}

function stainedSurface(base, stain, strength) {
  const tile = image(base.width);
  for (let y = 0; y < base.height; y++) {
    for (let x = 0; x < base.width; x++) {
      const px = Math.floor((x * stain.width) / base.width),
        py = Math.floor((y * stain.height) / base.height);
      const i = (y * base.width + x) * 4,
        j = (py * stain.width + px) * 4;
      const amount = Math.min(1, (strength * stain.colors[j + 3]) / 255);
      putTexel(tile, x, y, blendRgb(base.colors.subarray(i, i + 3), stain.colors.subarray(j, j + 3), amount));
    }
  }
  return tile;
}

function bloodiedStake() {
  const bytes = gunzipSync(readFileSync(new URL('../src/assets/blood/surface-material.bin', import.meta.url)));
  if (bytes.length !== 512 * 224 * 4) throw new RangeError('Unexpected blood surface dimensions');
  const pool = bloodTile(bytes, 'pool', 2);
  const shaftStain = stainedSurface(paint(SHAFT), bloodTile(bytes, 'streak', 1), 1.4);
  const pointStain = stainedSurface(paint(IRON), bloodTile(bytes, 'drip', 2), 1.65);
  const b = new MeshBench();
  const base = [0.092, 0.01, 0.006],
    joint = [-0.027, 0.61, 0.016],
    neck = [-0.082, 0.875, 0.019];
  prism(b, SHAFT, base, joint, 0.012, 0.0093, 7, { smooth: true });
  prism(b, STAINED_SHAFT, joint, neck, 0.0093, 0.0076, 7, { smooth: true, tileV: 0.27 });
  prism(b, GD, [-0.077, 0.847, 0.018], [-0.082, 0.877, 0.019], 0.012, 0.011, 7);
  prism(b, STAINED_POINT, neck, [-0.103, 0.987, 0.02], 0.014, 0.0014, 5, { tileV: 0.12 });
  const a = [-0.18, 0.003, -0.108],
    c = [0.23, 0.002, -0.1],
    d = [0.225, 0.003, 0.138],
    e = [-0.19, 0.002, 0.123];
  // The world mesh pass uses clockwise faces. Keep the floor normal pointing up.
  const up = [0, 1, 0];
  b.tri(FLOOR_BLOOD, a, c, d, UV[0], UV[1], UV[2], null, [up, up, up]);
  b.tri(FLOOR_BLOOD, a, d, e, UV[0], UV[2], UV[3], null, [up, up, up]);
  const stains = new Map([
    [STAINED_SHAFT, shaftStain],
    [STAINED_POINT, pointStain],
    [FLOOR_BLOOD, pool],
  ]);
  return { mesh: b.finish(), paint: (slot) => stains.get(slot) ?? paint(slot), cutout: true, fitHeight: true };
}

export const dungeonModelBuilders = {
  '100:13': bloodiedStake,
  '207:3': () => finish((b) => sword(b, [0, 0, 0], 1, -0.04, true)),
  '207:16': () => finish(reverseArrow),
  '211:46': () => finish(greenery),
  '216:1': () => finish((b) => coins(b, 3, { count: 26, spread: 0.59, diam: 0.081, lift: 0.065 })),
  '216:3': () => finish(ingot),
  '216:6': () => finish((b) => crown(b, false)),
  '216:7': () => finish((b) => crown(b, true)),
  '216:8': () => finish((b) => vessel(b, [0, 0, 0])),
  '216:10': () =>
    finish((b) => {
      for (let i = 0; i < 12; i++) {
        const a = i * PHI,
          r = Math.sqrt((i + 0.5) / 12) * 0.27,
          p = point([0, 0.005, 0], a, r, (1 - r / 0.27) * 0.064);
        gem(
          b,
          p,
          [0.09 + 0.025 * sample(i), 0.05 + 0.037 * sample(i + 3), 0.084 + 0.023 * sample(i + 2)],
          PALE,
          a,
          0.61,
          i % 2 ? 6 : 8,
        );
      }
    }),
  '216:19': () =>
    finish((b) => {
      gem(b, [-0.154, 0, -0.04], [0.185, 0.14, 0.155], VIOLET, -0.32, 0.66, 4);
      gem(b, [0.035, 0, 0.104], [0.109, 0.19, 0.115], GREEN, 0.28, 0.53, 6);
      gem(b, [0.173, 0, -0.085], [0.14, 0.084, 0.093], BLUE, 0.63, 0.64, 4);
    }),
  '216:21': () => finish(band),
  '216:26': () => finish((b) => gear(b, 0, false)),
  '216:28': () => finish((b) => gear(b, 13, false)),
  '216:33': () => finish((b) => gear(b, 15, true)),
  '216:34': () => finish((b) => jeweledCoins(b, false)),
  '216:36': async () => {
    const donor = '209:15',
      slot = 1133;
    const source = await buildPlacedRmbProp(38343, slot, donor, placedRmbProp(donor), []);
    const mesh = { ...source.mesh, slots: [{ record: slot }] };
    const result = finish((b) => {
      copyMesh(
        b,
        mesh,
        ([x, y, z]) => [0.07 + 0.92 * x, 0.017 + 0.84 * y, 0.026 + 0.92 * z],
        ([x, y, z]) => norm([x / 0.92, y / 0.84, z / 0.92]),
        () => true,
      );
      for (let i = 0; i < 7; i++) {
        const a = i * PHI,
          p = point([-0.21, 0.003, -0.06], a, 0.13 + 0.12 * sample(i));
        gem(b, p, [0.047 + 0.017 * sample(i), 0.037 + 0.034 * sample(i + 5), 0.05], i % 3 ? PALE : VIOLET, a, 0.58, 6);
      }
      coins(b, 12, { count: 11, spread: 0.31, center: [0.24, 0.006, 0.053], diam: 0.074, lift: 0.015 });
    });
    return { ...result, paint: (id) => (id === slot ? source.paint : paint(id)) };
  },
  '216:39': () => finish((b) => jeweledCoins(b, true)),
  '216:40': () => finish(bookStack),
};
