import { MeshBench, prism, norm } from './ships/galleonMesh.js';
import { turnGardenSurface } from './approvedGardenProps.js';
import { grapeBunchGeometry, grapePaintSlots, produceSkin } from './outdoorProduceProps.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';

const BRASS = 710,
  RIM = 711,
  INK = 712,
  QUILL = 713,
  LIGHT_FEATHER = 714,
  DARK_FEATHER = 715;
const CHEESE_CREAM = 716,
  CHEESE_RIND = 717,
  WOOD = 718,
  WOOD_EDGE = 719,
  OATS = 720,
  OAT_GRAIN = 721;
const PLUM = 722,
  PEAR = 723,
  CHERRY = 724,
  CHERRY_DARK = 725,
  STEM = 726,
  PIT = 727;
const TAU = Math.PI * 2;
const wave = (key) => 0.5 + 0.5 * Math.sin(key * 78.233 + 1.947);
const clamp = (v) => Math.max(0, Math.min(1, v));
const colors = new Map([
  [
    BRASS,
    [
      [82, 53, 21],
      [172, 136, 68],
    ],
  ],
  [
    RIM,
    [
      [123, 89, 37],
      [221, 178, 84],
    ],
  ],
  [
    INK,
    [
      [19, 23, 26],
      [46, 58, 66],
    ],
  ],
  [
    QUILL,
    [
      [117, 100, 66],
      [210, 192, 145],
    ],
  ],
  [
    LIGHT_FEATHER,
    [
      [103, 112, 119],
      [183, 191, 193],
    ],
  ],
  [
    DARK_FEATHER,
    [
      [62, 71, 79],
      [143, 156, 169],
    ],
  ],
  [
    CHEESE_CREAM,
    [
      [170, 147, 104],
      [246, 231, 187],
    ],
  ],
  [
    CHEESE_RIND,
    [
      [143, 119, 79],
      [218, 205, 158],
    ],
  ],
  [
    WOOD,
    [
      [64, 38, 21],
      [147, 101, 58],
    ],
  ],
  [
    WOOD_EDGE,
    [
      [82, 53, 28],
      [167, 123, 75],
    ],
  ],
  [
    OATS,
    [
      [177, 154, 107],
      [233, 212, 159],
    ],
  ],
  [
    OAT_GRAIN,
    [
      [167, 134, 83],
      [237, 204, 147],
    ],
  ],
  [
    PLUM,
    [
      [60, 28, 66],
      [151, 77, 125],
    ],
  ],
  [
    PEAR,
    [
      [98, 98, 32],
      [205, 186, 93],
    ],
  ],
  [
    CHERRY,
    [
      [117, 24, 34],
      [211, 62, 54],
    ],
  ],
  [
    CHERRY_DARK,
    [
      [84, 20, 34],
      [168, 47, 51],
    ],
  ],
  [
    STEM,
    [
      [62, 53, 26],
      [144, 122, 55],
    ],
  ],
  [
    PIT,
    [
      [83, 58, 33],
      [134, 104, 53],
    ],
  ],
]);

function tabletopSkin(slot) {
  const size = 72,
    canvas = image(size);
  const broad = noiseField(810 + slot, 8, size),
    detail = noiseField(161 + slot, 29, size);
  const [lo, hi] = colors.get(slot);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1),
        v = y / (size - 1),
        c = broad(x, y),
        d = detail(x, y);
      let value = 0.19 + 0.52 * c + 0.18 * d;
      if (slot === PLUM) value += 0.16 * Math.sin(v * Math.PI) + 0.11 * Math.cos((u - 0.22) * TAU);
      if (slot === PEAR) value += 0.16 * Math.cos((u - 0.31) * TAU) * Math.sin(v * Math.PI) + (d > 0.77 ? -0.24 : 0);
      if (slot === CHERRY || slot === CHERRY_DARK) value += 0.21 * Math.sin(v * Math.PI) + 0.07 * Math.cos(u * TAU);
      if (slot === BRASS || slot === RIM) value += 0.13 * Math.sin(u * TAU * 5 + v * 0.9) + (d > 0.73 ? 0.12 : 0);
      if (slot === LIGHT_FEATHER || slot === DARK_FEATHER) {
        const rib = Math.max(0, 1 - Math.abs(u - 0.5) * 18);
        const barbs = Math.sin((v + Math.abs(u - 0.5) * 0.37) * TAU * 21);
        value += 0.19 * rib + 0.14 * barbs;
      }
      if (slot === CHEESE_CREAM || slot === CHEESE_RIND)
        value += 0.053 * Math.cos(u * 43 + c * 3) + 0.093 * Math.sin(v * 49 + c * 2) - (d > 0.77 ? 0.105 : 0);
      if (slot === WOOD || slot === WOOD_EDGE)
        value += 0.1 * Math.cos(y * 0.6 + c * 1.67) + 0.1 * Math.sin(x * 2.15 + v * 0.9);
      if (slot === OATS || slot === OAT_GRAIN)
        value += 0.082 * Math.cos(Math.hypot(u - 0.46, v - 0.48) * 44 + c) + 0.095 * (d > 0.6 ? 1 : 0);
      const color = blendRgb(lo, hi, clamp(value));
      const bloom = 0.31 * Math.max(0, c - 0.36) * Math.sin(v * Math.PI);
      putTexel(canvas, x, y, slot === PLUM ? blendRgb(color, [179, 163, 190], bloom) : color);
    }
  return canvas;
}

function shape(bench, slot, profile, sides = 36, { origin = [0, 0, 0], scale = [1, 1, 1], wobble = () => 1 } = {}) {
  const local = new MeshBench(bench.archive);
  turnGardenSurface(local, slot, profile, sides, wobble);
  const mesh = local.finish();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const ids = Array.from(mesh.indices.subarray(i, i + 3));
    const positions = ids.map((k) =>
      Array.from(mesh.positions.subarray(k * 3, k * 3 + 3), (v, j) => v * scale[j] + origin[j]),
    );
    const normals = ids.map((k) => norm(Array.from(mesh.normals.subarray(k * 3, k * 3 + 3), (v, j) => v / scale[j])));
    const uvs = ids.map((k) => mesh.uvs.subarray(k * 2, k * 2 + 2));
    bench.tri(slot, ...positions, ...uvs, normals[0], normals);
  }
}

function prismSmooth(b, slot, a, c, r1, r2, sides = 8) {
  prism(b, slot, a, c, r1, r2, sides, { smooth: true });
}

function quill(archive) {
  const b = new MeshBench(archive);
  shape(
    b,
    BRASS,
    [
      [0, 0],
      [0.151, 0],
      [0.167, 0.018],
      [0.171, 0.036],
      [0.153, 0.06],
      [0.131, 0.064],
      [0.122, 0.086],
      [0.115, 0.143],
      [0.088, 0.175],
      [0.053, 0.189],
      [0.052, 0.216],
      [0.061, 0.235],
      [0.055, 0.248],
    ],
    40,
  );
  shape(
    b,
    RIM,
    [
      [0.146, 0.035],
      [0.168, 0.039],
      [0.163, 0.057],
      [0.148, 0.067],
      [0.133, 0.065],
    ],
    36,
  );
  shape(
    b,
    RIM,
    [
      [0.052, 0.215],
      [0.064, 0.221],
      [0.067, 0.241],
      [0.06, 0.249],
      [0.04, 0.249],
      [0.034, 0.231],
      [0.032, 0.216],
    ],
    28,
  );
  shape(
    b,
    INK,
    [
      [0.032, 0.216],
      [0.031, 0.207],
      [0, 0.205],
    ],
    24,
  );
  const spine = (t) => [
    -0.038 - 0.47 * t + 0.18 * t * t,
    0.236 + 0.74 * t,
    -0.012 + 0.096 * Math.sin(1.7 * t) - 0.02 * t * t,
  ];
  for (let i = 0; i < 18; i++) {
    const t = i / 18,
      u = (i + 1) / 18;
    prismSmooth(b, QUILL, spine(t), spine(u), 0.012 * (1 - 0.83 * t), 0.012 * (1 - 0.88 * u), 6);
  }
  const feather = (t, s) => {
    const [x, y, z] = spine(t);
    const along = clamp((t - 0.22) / 0.78);
    const width = Math.sin(Math.PI * along) ** 0.8 * (0.079 + 0.025 * s) * (1 - 0.14 * along);
    const flare = s * (width * (1 + 0.07 * Math.sin(t * 82)));
    return [
      x + flare * 0.85,
      y + flare * 0.41,
      z + width * (s > 0 ? -0.53 : 0.21) + 0.026 * Math.sin(t * 7) * Math.abs(s),
    ];
  };
  for (let i = 0; i < 27; i++) {
    const a = 0.227 + (i / 27) * 0.773,
      c = 0.227 + ((i + 1) / 27) * 0.773;
    for (const side of [-1, 1]) {
      const root = spine(a),
        tip = spine(c),
        outer = feather(a, side),
        ahead = feather(c, side * (i % 9 === 4 ? 0.76 : 1));
      const uv = [
        [0.5, a],
        [0.5, c],
        [side === 1 ? 1 : 0, c],
        [side === 1 ? 1 : 0, a],
      ];
      const slot = i % 7 === 0 || side < 0 ? DARK_FEATHER : LIGHT_FEATHER;
      b.quad(slot, root, tip, ahead, outer, uv, [0, 0, 1]);
      b.quad(slot, outer, ahead, tip, root, uv.slice().reverse(), [0, 0, -1]);
    }
  }
  return b.finish();
}

export function projectTopTexture(mesh, slot) {
  const partIndex = mesh.slots.findIndex((material) => material.record === slot);
  const { startIndex, primitiveCount } = mesh.subMeshes[partIndex];
  const { center, extent } = mesh.aabb;
  for (let i = startIndex; i < startIndex + primitiveCount * 3; i++) {
    const j = mesh.indices[i],
      x = mesh.positions[j * 3],
      z = mesh.positions[j * 3 + 2];
    mesh.uvs[j * 2] = 0.5 + (x - center[0]) / (2 * extent[0]);
    mesh.uvs[j * 2 + 1] = 0.5 + (z - center[2]) / (2 * extent[2]);
  }
  return mesh;
}

function softCheese(archive) {
  const b = new MeshBench(archive);
  const edge = (a, i) =>
    1 + 0.022 * Math.sin(a * 11 + i * 0.32) + 0.018 * Math.cos(a * 3 + 1.2) + 0.012 * Math.sin(a * 23);
  shape(
    b,
    CHEESE_RIND,
    [
      [0, 0.013],
      [0.363, 0.013],
      [0.407, 0.026],
      [0.431, 0.065],
      [0.435, 0.128],
      [0.426, 0.172],
      [0.405, 0.193],
    ],
    42,
    { scale: [1, 1, 0.91], wobble: edge },
  );
  shape(
    b,
    CHEESE_CREAM,
    [
      [0.405, 0.193],
      [0.384, 0.201],
      [0.347, 0.208],
      [0.279, 0.22],
      [0.195, 0.221],
      [0.109, 0.222],
      [0, 0.224],
    ],
    42,
    { scale: [1, 1, 0.91], wobble: (a, i) => edge(a, i + 6) },
  );
  return projectTopTexture(b.finish(), CHEESE_CREAM);
}

function porridge(archive) {
  const b = new MeshBench(archive);
  shape(
    b,
    WOOD,
    [
      [0, 0],
      [0.206, 0],
      [0.26, 0.023],
      [0.31, 0.055],
      [0.386, 0.14],
      [0.428, 0.235],
      [0.445, 0.282],
    ],
    40,
  );
  shape(
    b,
    WOOD_EDGE,
    [
      [0.439, 0.259],
      [0.45, 0.273],
      [0.45, 0.292],
      [0.437, 0.303],
      [0.412, 0.3],
      [0.402, 0.289],
      [0.396, 0.271],
    ],
    40,
  );
  shape(
    b,
    WOOD,
    [
      [0.396, 0.271],
      [0.378, 0.223],
      [0.342, 0.169],
      [0.25, 0.127],
      [0, 0.112],
    ],
    40,
  );
  const grainSurface = (a, i) => 1 + 0.013 * Math.sin(a * 5 + i * 0.62) + 0.009 * Math.cos(a * 9);
  shape(
    b,
    OATS,
    [
      [0, 0.245],
      [0.089, 0.25],
      [0.162, 0.26],
      [0.236, 0.255],
      [0.287, 0.256],
      [0.325, 0.243],
      [0.37, 0.238],
      [0.384, 0.237],
    ].reverse(),
    40,
    { wobble: grainSurface },
  );
  for (let i = 0; i < 27; i++) {
    const a = i * 2.39996323,
      r = 0.335 * Math.sqrt((i + 0.53) / 27);
    const p = [Math.cos(a) * r, 0.251 + 0.009 * Math.sin(r * 12), Math.sin(a) * r];
    const thickness = 0.01 + 0.004 * wave(i * 3),
      w = 0.015 + 0.009 * wave(i + 4);
    prismSmooth(
      b,
      i % 4 ? OATS : OAT_GRAIN,
      [p[0] - 0.009 * Math.cos(a), p[1], p[2] - 0.009 * Math.sin(a)],
      [p[0] + w * Math.cos(a), p[1] + 0.003, p[2] + w * Math.sin(a)],
      thickness,
      thickness * 0.63,
      6,
    );
  }
  return projectTopTexture(b.finish(), OATS);
}

function pear(archive) {
  const b = new MeshBench(archive);
  const profile = [
    [0, 0.019],
    [0.1, 0.012],
    [0.183, 0.029],
    [0.264, 0.08],
    [0.312, 0.146],
    [0.327, 0.216],
    [0.312, 0.315],
    [0.274, 0.393],
    [0.224, 0.46],
    [0.174, 0.532],
    [0.136, 0.604],
    [0.125, 0.654],
    [0.093, 0.707],
    [0.052, 0.735],
    [0.019, 0.725],
    [0, 0.718],
  ];
  shape(b, PEAR, profile, 46, {
    scale: [1, 1, 0.95],
    wobble: (a, i) => 1 + 0.032 * Math.sin(a * 3 - i * 0.13) + 0.029 * Math.cos(a + 0.5) * (i / 15),
  });
  prismSmooth(b, STEM, [0, 0.721, 0], [0.018, 0.769, -0.016], 0.018, 0.015, 8);
  prismSmooth(b, STEM, [0.018, 0.769, -0.016], [0.053, 0.813, -0.027], 0.014, 0.011, 7);
  return b.finish();
}

function plum(archive) {
  const b = new MeshBench(archive);
  const skin = [
    [0, 0.027],
    [0.09, 0.01],
    [0.174, 0.023],
    [0.246, 0.064],
    [0.3, 0.119],
    [0.323, 0.198],
    [0.318, 0.275],
    [0.292, 0.357],
    [0.254, 0.427],
    [0.209, 0.482],
    [0.15, 0.515],
    [0.079, 0.514],
    [0.039, 0.502],
    [0, 0.492],
  ];
  shape(b, PLUM, skin, 46, {
    scale: [1, 1, 0.89],
    wobble: (a, i) => {
      const seamAngle = 1.07 + 0.22 * Math.sin(i * 0.22);
      const d = Math.atan2(Math.sin(a - seamAngle), Math.cos(a - seamAngle));
      return 1 + 0.028 * Math.sin(a * 2 + 0.73) - 0.046 * Math.exp(-((d / 0.134) ** 2)) * Math.sin((Math.PI * i) / 13);
    },
  });
  shape(
    b,
    PIT,
    [
      [0, 0.491],
      [0.026, 0.498],
      [0.042, 0.504],
    ],
    18,
  );
  prismSmooth(b, STEM, [0, 0.493, 0], [-0.008, 0.541, -0.019], 0.009, 0.006, 7);
  return b.finish();
}

function cherries(archive) {
  const b = new MeshBench(archive);
  const shapeProfile = [
    [0, 0.013],
    [0.065, 0.016],
    [0.13, 0.038],
    [0.182, 0.096],
    [0.209, 0.163],
    [0.218, 0.241],
    [0.2, 0.305],
    [0.163, 0.345],
    [0.113, 0.361],
    [0.059, 0.349],
    [0.019, 0.328],
    [0, 0.327],
  ];
  const first = [-0.174, 0, 0.08],
    second = [0.196, 0.017, -0.036],
    join = [0.048, 0.656, -0.041];
  for (const [i, center] of [first, second].entries()) {
    const s = i ? 1 : 0.94;
    shape(b, i ? CHERRY_DARK : CHERRY, shapeProfile, 33, {
      origin: center,
      scale: [s, s, s * 0.95],
      wobble: (a, k) => 1 + 0.026 * Math.cos(a * 2 + k * 0.24) + 0.034 * Math.sin(a + 0.73),
    });
    const start = [center[0], center[1] + 0.33 * s, center[2]];
    const middle = [(center[0] + join[0]) * 0.49, 0.505, center[2] * 0.49 - 0.03];
    prismSmooth(b, STEM, start, middle, 0.01, 0.008, 7);
    prismSmooth(b, STEM, middle, join, 0.008, 0.006, 7);
  }
  prismSmooth(b, STEM, join, [0.066, 0.695, -0.056], 0.009, 0.008, 7);
  return b.finish();
}

const greenGrapeTones = new Map([
  [grapePaintSlots.body, [142, 153, 76]],
  [grapePaintSlots.bloom, [175, 182, 104]],
  [grapePaintSlots.warm, [166, 143, 69]],
]);

function marketTableSkin(slot) {
  const tone = greenGrapeTones.get(slot);
  if (!tone) return slot === grapePaintSlots.stem ? produceSkin(slot) : tabletopSkin(slot);
  const { width, height, colors } = produceSkin(slot);
  const out = new Uint8ClampedArray(colors.length);
  for (let i = 0; i < colors.length; i += 4) {
    const gain = 0.53 + (colors[i] + colors[i + 1] + colors[i + 2]) / 600;
    out.set([...tone.map((channel) => channel * gain), 255], i);
  }
  return { width, height, colors: out };
}

const paint = {
  record: 263,
  slots: [...colors.keys(), ...Object.values(grapePaintSlots)],
  skin: marketTableSkin,
};

export const marketTableProps = [
  ['211:1', { model: quill, paint }],
  ['10021:15', { model: grapeBunchGeometry, paint }],
  ['10021:10', { model: softCheese, paint, flat: true }],
  ['10021:12', { model: porridge, paint, flat: true }],
  ['10021:2', { model: plum, paint }],
  ['10021:1', { model: pear, paint }],
  ['10021:0', { model: cherries, paint }],
];
