import { MeshBench, prism, norm, cross, sub } from './ships/galleonMesh.js';
import { turnGardenSurface, addGardenLeaf } from './approvedGardenProps.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';

const paint = {
  wood: 750,
  woodEdge: 751,
  brass: 752,
  gold: 753,
  iron: 754,
  ironEdge: 755,
  sand: 756,
  glass: 757,
  silver: 758,
  mirror: 759,
  mirrorBlue: 760,
  bristles: 762,
  bristlesLight: 763,
  vase: 764,
  vaseLip: 765,
  flower: 766,
  flowerCenter: 767,
  leaf: 768,
  cushionGrey: 769,
  cushionPink: 770,
  seam: 771,
  braid: 772,
  fabric: 773,
  clothBlue: 774,
  clothGreen: 775,
  ochreClay: 776,
  ochreRim: 777,
  greenClay: 778,
  greenRim: 779,
  inside: 780,
  castIron: 781,
  clothRose: 782,
};
const palette = {
  castIron: [
    [32, 34, 32],
    [86, 88, 81],
  ],
  clothRose: [
    [88, 54, 67],
    [151, 111, 135],
  ],
  wood: [
    [38, 26, 19],
    [121, 83, 50],
  ],
  woodEdge: [
    [75, 49, 26],
    [160, 116, 70],
  ],
  brass: [
    [72, 43, 20],
    [182, 132, 62],
  ],
  gold: [
    [105, 77, 32],
    [224, 182, 89],
  ],
  iron: [
    [31, 35, 34],
    [104, 111, 105],
  ],
  ironEdge: [
    [58, 61, 57],
    [133, 138, 125],
  ],
  sand: [
    [153, 116, 60],
    [223, 188, 115],
  ],
  glass: [
    [102, 145, 133],
    [170, 205, 185],
  ],
  silver: [
    [83, 95, 101],
    [174, 187, 190],
  ],
  mirror: [
    [93, 126, 133],
    [188, 222, 221],
  ],
  mirrorBlue: [
    [65, 105, 107],
    [173, 213, 205],
  ],
  bristles: [
    [37, 28, 21],
    [114, 89, 58],
  ],
  bristlesLight: [
    [56, 42, 27],
    [142, 117, 78],
  ],
  vase: [
    [31, 51, 79],
    [82, 132, 174],
  ],
  vaseLip: [
    [54, 77, 99],
    [117, 161, 185],
  ],
  flower: [
    [172, 113, 28],
    [251, 223, 105],
  ],
  flowerCenter: [
    [95, 62, 20],
    [187, 131, 43],
  ],
  leaf: [
    [39, 68, 33],
    [103, 137, 69],
  ],
  cushionGrey: [
    [96, 103, 103],
    [194, 202, 198],
  ],
  cushionPink: [
    [103, 58, 77],
    [202, 145, 164],
  ],
  seam: [
    [68, 56, 52],
    [139, 116, 100],
  ],
  braid: [
    [109, 76, 38],
    [197, 153, 80],
  ],
  fabric: [
    [93, 100, 85],
    [190, 196, 171],
  ],
  clothBlue: [
    [38, 76, 92],
    [106, 154, 163],
  ],
  clothGreen: [
    [44, 77, 54],
    [114, 155, 96],
  ],
  ochreClay: [
    [65, 49, 30],
    [153, 110, 58],
  ],
  ochreRim: [
    [87, 64, 35],
    [173, 128, 70],
  ],
  greenClay: [
    [43, 70, 53],
    [107, 149, 104],
  ],
  greenRim: [
    [54, 78, 56],
    [139, 166, 110],
  ],
  inside: [
    [34, 34, 25],
    [74, 71, 53],
  ],
};
const slotNames = new Map(Object.entries(paint).map(([name, value]) => [value, name]));
const TAU = Math.PI * 2;
const wave = (id) => 0.5 + 0.5 * Math.sin(id * 78.233 + 1.947);
const clamp = (v) => Math.min(1, Math.max(0, v));
const uv = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const blend = (a, b, t) => a.map((v, k) => v * (1 - t) + b[k] * t);
const polar = (p, r, a) => [p[0] + r * Math.cos(a), p[1], p[2] + r * Math.sin(a)];

export function furnishingSkin(slot) {
  const name = slotNames.get(slot),
    [lo, hi] = palette[name];
  const size = 96,
    out = image(size),
    cloud = noiseField(1710 + slot, 8, size),
    speck = noiseField(2121 + slot, 34, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1),
        v = y / (size - 1),
        a = cloud(x, y),
        b = speck(x, y);
      let value = 0.18 + 0.54 * a + 0.17 * b;
      if (name === 'wood' || name === 'woodEdge')
        value += 0.13 * Math.sin(y * 0.62 + a * 1.72) + 0.089 * Math.sin(y * 2.7 + u * 5);
      if (['brass', 'gold', 'iron', 'ironEdge', 'silver'].includes(name)) {
        let stroke = 0.15 * Math.cos(u * TAU * 7 + 0.25 * Math.sin(v * TAU));
        if (name === 'silver') stroke *= 0.73;
        value += stroke + (b > 0.77 ? 0.11 : 0) - (a < 0.27 ? 0.16 : 0);
      }
      if (name === 'mirror' || name === 'mirrorBlue' || name === 'glass') {
        const sweep = Math.exp(-(((u + v * 0.48 - 0.58) * 7.5) ** 2));
        value = 0.18 + 0.51 * sweep + 0.13 * v + 0.15 * a + 0.02 * b;
      }
      if (
        ['cushionGrey', 'cushionPink', 'fabric', 'clothBlue', 'clothGreen', 'clothRose', 'braid', 'seam'].includes(name)
      ) {
        const weave =
          0.071 * Math.cos((x * Math.PI) / 2) * Math.cos((y * Math.PI) / 2) +
          0.052 * Math.cos((x * Math.PI) / 3 + (y * Math.PI) / 3);
        value += weave;
        if (name.startsWith('cushion')) {
          const peak = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5));
          const lines = peak > 0.345 && peak < 0.385;
          const diamond = Math.abs(Math.abs(u - 0.5) + Math.abs(v - 0.5) - 0.28) < 0.018;
          if (lines || diamond) {
            const key = name === 'cushionPink' ? [176, 131, 80] : [158, 164, 151];
            putTexel(out, x, y, blendRgb(blendRgb(lo, hi, clamp(value)), key, 0.61 + weave));
            continue;
          }
        }
      }
      if (['vase', 'vaseLip', 'ochreClay', 'ochreRim', 'greenClay', 'greenRim', 'inside'].includes(name))
        value += 0.09 * Math.sin(y * 2.5 + a * 2.7) + 0.09 * Math.cos(y * 0.56) + (b > 0.82 ? -0.12 : 0);
      putTexel(out, x, y, blendRgb(lo, hi, clamp(value)));
    }
  return out;
}

function rod(b, slot, a, end, r0, r1 = r0, sides = 9) {
  prism(b, slot, a, end, r0, r1, sides, { smooth: true, caps: [true, true] });
}

function append(b, m, material, p = (v) => v, n = (v) => v, mapUv = (v) => v) {
  const at = (a, k, width) => Array.from(a.subarray(k * width, (k + 1) * width));
  for (const [j, { startIndex, primitiveCount }] of m.subMeshes.entries()) {
    const slot = material(m.slots[j].record);
    for (let i = startIndex; i < startIndex + primitiveCount * 3; i += 3) {
      const ids = Array.from(m.indices.subarray(i, i + 3)),
        pts = ids.map((k) => p(at(m.positions, k, 3))),
        ns = ids.map((k) => n(at(m.normals, k, 3)));
      b.tri(slot, ...pts, ...ids.map((k, i) => mapUv(at(m.uvs, k, 2), pts[i])), ns[0], ns);
    }
  }
}

function surface(
  b,
  slot,
  profile,
  { origin = [0, 0, 0], scale = [1, 1, 1], segments = 36, vary = () => 1, project = false } = {},
) {
  const local = new MeshBench(b.archive);
  turnGardenSurface(local, slot, profile, segments, vary);
  const mesh = local.finish(),
    radius = Math.max(...profile.map(([r]) => r));
  append(
    b,
    mesh,
    (v) => v,
    (p) => p.map((v, k) => v * scale[k] + origin[k]),
    (p) => norm(p.map((v, k) => v / scale[k])),
    (uv, [x, , z]) =>
      project ? [0.5 + (x - origin[0]) / (radius * 2 * scale[0]), 0.5 + (z - origin[2]) / (radius * 2 * scale[2])] : uv,
  );
}

function hourglass(archive) {
  const b = new MeshBench(archive),
    glass = new MeshBench(archive);
  surface(b, paint.wood, [
    [0, 0],
    [0.227, 0],
    [0.242, 0.013],
    [0.245, 0.034],
    [0.232, 0.057],
    [0.216, 0.066],
    [0, 0.068],
  ]);
  surface(
    b,
    paint.wood,
    [
      [0, 0.735],
      [0.211, 0.735],
      [0.237, 0.748],
      [0.244, 0.766],
      [0.231, 0.785],
      [0.221, 0.795],
      [0, 0.797],
    ],
    { project: true },
  );
  for (const y of [0.042, 0.751])
    surface(
      b,
      paint.gold,
      [
        [0.238, y],
        [0.246, y + 0.005],
        [0.246, y + 0.011],
        [0.237, y + 0.015],
      ],
      { segments: 36 },
    );
  for (let i = 0; i < 3; i++) {
    const a = (TAU * i) / 3 + 0.38,
      root = polar([0, 0.058, 0], 0.204, a),
      tip = polar([0, 0.735, 0], 0.204, a);
    rod(b, paint.brass, root, tip, 0.016, 0.018, 10);
    for (const y of [0.067, 0.122, 0.673, 0.726]) {
      const mid = [root[0], y, root[2]];
      rod(b, paint.gold, mid, [mid[0], y + 0.022, mid[2]], 0.025, 0.023, 10);
    }
  }
  const profile = [
    [0.098, 0.08],
    [0.146, 0.117],
    [0.161, 0.175],
    [0.15, 0.236],
    [0.108, 0.288],
    [0.061, 0.34],
    [0.031, 0.383],
    [0.027, 0.4],
    [0.039, 0.435],
    [0.086, 0.486],
    [0.133, 0.551],
    [0.15, 0.607],
    [0.144, 0.661],
    [0.104, 0.73],
  ];
  surface(glass, paint.glass, profile, { segments: 46 });
  surface(
    b,
    paint.sand,
    [
      [0, 0.094],
      [0.096, 0.094],
      [0.142, 0.131],
      [0.141, 0.163],
      [0.122, 0.185],
      [0.089, 0.202],
      [0.054, 0.225],
      [0, 0.257],
    ],
    { segments: 32, vary: (a, i) => 1 + 0.037 * Math.sin(a * 4 + i), project: true },
  );
  surface(
    b,
    paint.sand,
    [
      [0, 0.41],
      [0.039, 0.442],
      [0.081, 0.481],
      [0.118, 0.538],
      [0.136, 0.579],
      [0.124, 0.594],
      [0.08, 0.584],
      [0, 0.567],
    ],
    { segments: 32, vary: (a, i) => 1 + 0.025 * Math.cos(a * 4 + i), project: true },
  );
  rod(b, paint.sand, [0.001, 0.239, -0.002], [0, 0.414, 0], 0.004, 0.003, 6);
  append(b, glass.finish(), (slot) => slot);
  const mesh = b.finish();
  mesh.glassRange = mesh.subMeshes[mesh.slots.findIndex((slot) => slot.record === paint.glass)];
  return mesh;
}

function cup(b, origin, radius, slot, rim) {
  const scale = [radius, radius, radius];
  surface(
    b,
    slot,
    [
      [0, 0],
      [0.4, 0],
      [0.55, 0.046],
      [0.78, 0.114],
      [0.95, 0.28],
      [1, 0.325],
    ],
    { origin, scale, segments: 34 },
  );
  surface(
    b,
    rim,
    [
      [1, 0.316],
      [1.018, 0.332],
      [0.987, 0.35],
      [0.938, 0.347],
      [0.911, 0.316],
    ],
    { origin, scale, segments: 34 },
  );
  surface(
    b,
    slot,
    [
      [0.911, 0.316],
      [0.807, 0.241],
      [0.637, 0.168],
      [0.333, 0.107],
      [0, 0.096],
    ],
    { origin, scale, segments: 34, project: true },
  );
}

function balance(archive) {
  const b = new MeshBench(archive);
  surface(b, paint.brass, [
    [0, 0],
    [0.221, 0],
    [0.244, 0.018],
    [0.236, 0.042],
    [0.202, 0.059],
    [0.173, 0.067],
    [0.149, 0.093],
    [0.119, 0.1],
    [0.07, 0.116],
  ]);
  surface(b, paint.gold, [
    [0.212, 0.036],
    [0.242, 0.044],
    [0.237, 0.055],
    [0.206, 0.061],
  ]);
  rod(b, paint.brass, [0, 0.108, 0], [0, 0.68, 0], 0.036, 0.025, 12);
  for (const y of [0.152, 0.622, 0.664])
    surface(
      b,
      paint.gold,
      [
        [0.039, y],
        [0.05, y + 0.013],
        [0.047, y + 0.031],
        [0.025, y + 0.043],
      ],
      { segments: 16 },
    );
  const ends = [
      [-0.424, 0.608, 0.011],
      [0.424, 0.636, -0.011],
    ],
    crown = [0, 0.689, 0];
  const bar = [
    ends[0],
    [-0.348, 0.669, 0.006],
    [-0.217, 0.674, 0.004],
    [-0.092, 0.633, 0.002],
    crown,
    [0.092, 0.644, -0.002],
    [0.217, 0.686, -0.004],
    [0.348, 0.686, -0.006],
    ends[1],
  ];
  for (let i = 1; i < bar.length; i++)
    rod(b, paint.brass, bar[i - 1], bar[i], i === 1 || i === 8 ? 0.019 : 0.025, i === 1 || i === 8 ? 0.016 : 0.024, 10);
  rod(b, paint.gold, [0, 0.657, -0.04], [0, 0.657, 0.041], 0.036, 0.032, 12);
  rod(b, paint.gold, [0.009, 0.678, 0.041], [0.035, 0.788, 0.044], 0.013, 0.0035, 7);
  for (const [i, [x, y, z]] of ends.entries()) {
    const center = [x, i ? 0.169 : 0.141, z],
      r = 0.16;
    cup(b, center, r, paint.brass, paint.gold);
    for (let side = 0; side < 3; side++) {
      const target = polar([x, center[1] + r * 0.35, z], r * 0.95, (side * TAU) / 3 + 0.31);
      const above = [x, y - 0.025, z];
      rod(b, paint.iron, above, target, 0.0044, 0.0037, 6);
      rod(b, paint.gold, target, [target[0], target[1] + 0.021, target[2]], 0.009, 0.007, 7);
    }
  }
  return b.finish();
}

function mirror(archive, gold) {
  const b = new MeshBench(archive),
    edge = gold ? paint.gold : paint.silver,
    back = gold ? paint.brass : paint.iron;
  const depth = gold ? 1 : 0.76,
    r = 0.25,
    center = [-0.135, 0.057, 0.006];
  const opt = { origin: center, scale: [1, 1, depth] };
  surface(
    b,
    back,
    [
      [0, 0.006],
      [r - 0.018, 0.006],
      [r, 0.021],
      [r + 0.008, 0.048],
      [r, 0.081],
    ],
    opt,
  );
  surface(
    b,
    edge,
    [
      [r, 0.072],
      [r + 0.009, 0.081],
      [r + 0.004, 0.097],
      [r - 0.023, 0.101],
      [r - 0.039, 0.086],
    ],
    opt,
  );
  surface(
    b,
    gold ? paint.mirrorBlue : paint.mirror,
    [
      [r - 0.039, 0.086],
      [r - 0.064, 0.086],
      [r * 0.6, 0.089],
      [r * 0.25, 0.09],
      [0, 0.09],
    ],
    { ...opt, project: true },
  );
  const handle = [
    [0.071, 0.105, 0.006],
    [0.192, 0.101, 0.006],
    [gold ? 0.324 : 0.427, 0.096, 0.001],
    [gold ? 0.413 : 0.487, 0.099, -0.003],
  ];
  for (let i = 1; i < handle.length; i++)
    rod(
      b,
      i === 2 && !gold ? paint.iron : edge,
      handle[i - 1],
      handle[i],
      i === 3 ? 0.036 : 0.041,
      i === 3 ? 0.029 : 0.036,
      13,
    );
  for (const x of gold ? [0.14, 0.28, 0.395] : [0.154, 0.438]) {
    const a = [x - 0.01, 0.101, 0.005],
      end = [x + 0.009, 0.101, 0.005];
    rod(b, edge, a, end, 0.048, 0.045, 12);
  }
  if (gold)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU,
        p = [center[0] + 0.245 * Math.cos(a), 0.154, center[2] + 0.245 * Math.sin(a)];
      rod(b, paint.brass, p, [p[0], p[1] + 0.008, p[2]], 0.01, 0.007, 6);
    }
  return b.finish();
}

function brush(archive) {
  const b = new MeshBench(archive);
  const handle = [
    [-0.153, 0.143, 0.005],
    [0.16, 0.145, 0.012],
    [0.345, 0.131, 0.02],
    [0.505, 0.139, 0.032],
  ];
  for (let i = 1; i < handle.length; i++)
    rod(b, paint.wood, handle[i - 1], handle[i], i === 1 ? 0.051 : 0.04, i === 3 ? 0.022 : 0.033, 12);
  surface(
    b,
    paint.woodEdge,
    [
      [0, 0.105],
      [0.174, 0.105],
      [0.199, 0.122],
      [0.181, 0.168],
      [0.153, 0.176],
      [0, 0.179],
    ],
    { origin: [-0.223, 0, 0.001], scale: [1.24, 1, 0.62], segments: 34, project: true },
  );
  for (let x = -5; x <= 5; x++)
    for (let z = -3; z <= 3; z++) {
      if ((x / 5.6) ** 2 + (z / 3.6) ** 2 > 1) continue;
      const seed = x * 11 + z * 13,
        root = [-0.223 + x * 0.037, 0.112, 0.006 + z * 0.026];
      const end = [
        root[0] + 0.011 * (wave(seed + 1) - 0.5),
        0.016 + 0.015 * wave(seed + 7),
        root[2] + 0.023 * (wave(seed + 2) - 0.5),
      ];
      rod(b, (x + z) % 4 === 0 ? paint.bristlesLight : paint.bristles, root, end, 0.008, 0.006, 5);
    }
  return b.finish();
}

function vase(archive) {
  const b = new MeshBench(archive);
  surface(b, paint.vase, [
    [0, 0],
    [0.179, 0],
    [0.214, 0.032],
    [0.247, 0.097],
    [0.254, 0.166],
    [0.225, 0.237],
    [0.161, 0.294],
    [0.111, 0.33],
    [0.112, 0.365],
  ]);
  surface(b, paint.vaseLip, [
    [0.111, 0.35],
    [0.124, 0.367],
    [0.123, 0.387],
    [0.095, 0.394],
    [0.081, 0.377],
    [0.08, 0.353],
  ]);
  surface(b, paint.inside, [
    [0.08, 0.353],
    [0.076, 0.318],
    [0, 0.301],
  ]);
  const stems = [
    [
      [-0.024, 0.358, 0.012],
      [-0.056, 0.535, 0.026],
      [-0.16, 0.688, 0.022],
    ],
    [
      [0.02, 0.359, -0.006],
      [0.027, 0.57, -0.05],
      [0.031, 0.804, -0.068],
    ],
    [
      [0.041, 0.355, 0.021],
      [0.129, 0.509, 0.024],
      [0.184, 0.658, 0.053],
    ],
  ];
  for (const [i, [start, middle, end]] of stems.entries()) {
    rod(b, paint.leaf, start, middle, 0.013, 0.008, 7);
    rod(b, paint.leaf, middle, end, 0.009, 0.006, 7);
    addGardenLeaf(b, paint.leaf, blend(start, middle, 0.72), i * 1.92 + 0.19, 0.134, 0.09, 0.013, 0.032, 0.009, 5);
    addGardenLeaf(b, paint.leaf, middle, i * 2.1 - 1.42, 0.135, 0.12, 0.02, 0.03, 0.008, 5);
    for (let p = 0; p < 6; p++)
      addGardenLeaf(
        b,
        paint.flower,
        end,
        (p * TAU) / 6 + i * 0.34,
        0.076 + 0.008 * wave(p * 4 + i),
        0.033,
        0.013,
        0.033,
        0.004,
        5,
      );
    rod(b, paint.flowerCenter, end, [end[0], end[1] + 0.022, end[2]], 0.023, 0.02, 12);
  }
  return b.finish();
}

function cushionShell(b, topSlot, { width, depth, base, h, turn = 0, center = [0, 0, 0], tuft = false }) {
  const n = 19,
    dx = width * 0.5,
    dz = depth * 0.5;
  const cb = Math.cos(turn),
    sb = Math.sin(turn);
  const point = (u, v, sign) => {
    const dome = Math.max(0, (1 - u * u) * (1 - v * v));
    const ux = u * dx * (1 - 0.15 * v * v),
      vz = v * dz * (1 - 0.15 * u * u);
    const wrink = 0.012 * Math.sin(u * 19 + v * 5) * Math.cos(v * 10 + u * 7) * (1 - dome);
    const dent = tuft ? 0.023 * Math.exp(-(u * u + v * v) * 8) : 0;
    return [
      center[0] + ux * cb - vz * sb,
      center[1] + base + sign * (0.014 + h * dome ** 0.61) + wrink - (sign === 1 ? dent : 0),
      center[2] + ux * sb + vz * cb,
    ];
  };
  const nrm = (u, v, sign) => {
    const a = sub(point(Math.min(1, u + 0.015), v, sign), point(Math.max(-1, u - 0.015), v, sign));
    const c = sub(point(u, Math.min(1, v + 0.015), sign), point(u, Math.max(-1, v - 0.015), sign));
    return norm(sign === 1 ? cross(c, a) : cross(a, c));
  };
  const tri = (a, d, c, sign) => {
    const corners = [a, d, c],
      pts = corners.map(([u, v]) => point(u, v, sign)),
      ns = corners.map(([u, v]) => nrm(u, v, sign));
    const coords = corners.map(([u, v]) => [(u + 1) / 2, (v + 1) / 2]);
    b.tri(topSlot, ...pts, ...coords, ns[0], ns);
  };
  for (const sign of [-1, 1])
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = [(2 * x) / n - 1, (2 * (x + 1)) / n - 1],
          v = [(2 * y) / n - 1, (2 * (y + 1)) / n - 1];
        const p = [u[0], v[0]],
          q = [u[1], v[0]],
          r = [u[1], v[1]],
          s = [u[0], v[1]];
        tri(p, q, r, sign);
        tri(p, r, s, sign);
      }
  const sides = [(t) => [-1, t], (t) => [t, 1], (t) => [1, -t], (t) => [-t, -1]];
  for (const side of sides)
    for (let i = 0; i < 18; i++) {
      const a = side(-1 + (2 * i) / 18),
        c = side(-1 + (2 * (i + 1)) / 18);
      const d = point(...a, -1),
        e = point(...c, -1),
        f = point(...c, 1),
        g = point(...a, 1);
      const outward = norm([d[0] - center[0], 0, d[2] - center[2]]);
      b.quad(topSlot, d, e, f, g, uv, outward);
      rod(b, paint.seam, blend(d, g, 0.5), blend(e, f, 0.5), 0.006, 0.006, 5);
    }
  return point;
}

function pillow(archive, pink) {
  const b = new MeshBench(archive),
    slot = pink ? paint.cushionPink : paint.cushionGrey;
  const corners = cushionShell(b, slot, { width: 0.87, depth: 0.74, base: 0.118, h: 0.09, turn: 0.05, tuft: pink });
  for (const u of [-1, 1])
    for (const v of [-1, 1]) {
      const p = corners(u, v, 1),
        q = [p[0] * 1.085, p[1] - 0.04, p[2] * 1.086],
        end = [p[0] * 1.125, p[1] - 0.065, p[2] * 1.1];
      rod(b, pink ? paint.braid : paint.seam, p, q, 0.012, 0.008, 6);
      rod(b, pink ? paint.braid : paint.seam, q, end, 0.013, 0.008, 6);
    }
  return b.finish();
}

function foldedCloth(archive) {
  const b = new MeshBench(archive);
  cushionShell(b, paint.fabric, {
    width: 0.83,
    depth: 0.67,
    base: 0.051,
    h: 0.041,
    turn: -0.17,
    center: [0.03, 0, 0.024],
  });
  cushionShell(b, paint.clothGreen, {
    width: 0.6,
    depth: 0.51,
    base: 0.146,
    h: 0.043,
    turn: 0.23,
    center: [-0.059, 0, 0.035],
  });
  cushionShell(b, paint.clothRose, {
    width: 0.5,
    depth: 0.27,
    base: 0.186,
    h: 0.024,
    turn: 0.63,
    center: [0.091, 0, 0.061],
  });
  const shape = cushionShell(b, paint.clothBlue, {
    width: 0.43,
    depth: 0.45,
    base: 0.225,
    h: 0.032,
    turn: -0.25,
    center: [-0.092, 0, -0.076],
  });
  for (let i = 0; i < 11; i++) {
    const a = shape(i / 5 - 1, 0.98, 1),
      end = [a[0] + 0.006 * Math.sin(i), a[1] - 0.017, a[2] + 0.029 + 0.01 * Math.sin(i * 3)];
    rod(b, paint.braid, a, end, 0.004, 0.0028, 5);
  }
  return b.finish();
}

function skillet(archive) {
  const b = new MeshBench(archive),
    origin = [-0.141, 0, 0];
  surface(
    b,
    paint.iron,
    [
      [0, 0],
      [0.22, 0],
      [0.253, 0.011],
      [0.29, 0.042],
      [0.32, 0.094],
      [0.324, 0.115],
    ],
    { origin, segments: 46 },
  );
  surface(
    b,
    paint.ironEdge,
    [
      [0.321, 0.109],
      [0.332, 0.115],
      [0.329, 0.13],
      [0.315, 0.138],
      [0.304, 0.128],
    ],
    { origin, segments: 46 },
  );
  surface(
    b,
    paint.castIron,
    [
      [0.304, 0.128],
      [0.291, 0.103],
      [0.268, 0.065],
      [0.217, 0.045],
      [0.132, 0.04],
      [0, 0.04],
    ],
    { origin, segments: 46, project: true },
  );
  const a = [0.152, 0.09, 0.004],
    c = [0.306, 0.103, 0.005],
    d = [0.524, 0.13, -0.018],
    e = [0.566, 0.137, -0.021];
  rod(b, paint.iron, a, c, 0.046, 0.039, 12);
  rod(b, paint.iron, c, d, 0.037, 0.027, 12);
  rod(b, paint.ironEdge, d, e, 0.03, 0.022, 10);
  for (const z of [-0.028, 0.028]) rod(b, paint.ironEdge, [0.17, 0.094, z], [0.17, 0.108, z], 0.009, 0.008, 6);
  return b.finish();
}

function openPot(archive, source, green) {
  const b = new MeshBench(archive);
  append(
    b,
    source,
    (slot) =>
      slot === 433
        ? paint.inside
        : slot === 432 || slot === 451
          ? green
            ? paint.greenRim
            : paint.ochreRim
          : green
            ? paint.greenClay
            : paint.ochreClay,
    ([x, y, z]) => [x * (green ? 1.04 : 0.95), y * (green ? 0.91 : 1.04), z * (green ? 1.04 : 0.95)],
    ([x, y, z]) => norm([x / (green ? 1.04 : 0.95), y / (green ? 0.91 : 1.04), z / (green ? 1.04 : 0.95)]),
  );
  return b.finish();
}

const atlas = { record: 264, slots: Object.values(paint), skin: furnishingSkin };

export function marketMiscProps(pot) {
  return [
    ['208:6', { model: hourglass, paint: atlas }],
    ['208:3', { model: balance, paint: atlas }],
    ['208:5', { model: (archive) => mirror(archive, false), paint: atlas, flat: true }],
    ['208:1', { model: (archive) => mirror(archive, true), paint: atlas, flat: true }],
    ['214:12', { model: brush, paint: atlas, flat: true }],
    ['213:6', { model: vase, paint: atlas }],
    ['200:11', { model: (archive) => pillow(archive, false), paint: atlas, flat: true }],
    ['200:13', { model: (archive) => pillow(archive, true), paint: atlas, flat: true }],
    ['204:0', { model: foldedCloth, paint: atlas, flat: true }],
    ['218:4', { model: skillet, paint: atlas, flat: true }],
    ['218:2', { model: (archive) => openPot(archive, pot(archive, 0), false), paint: atlas }],
    ['218:3', { model: (archive) => openPot(archive, pot(archive, 1), true), paint: atlas }],
  ];
}
