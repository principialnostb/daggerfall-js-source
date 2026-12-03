import { MeshBench, prism, norm } from './ships/galleonMesh.js';
import { turnGardenSurface } from './approvedGardenProps.js';
import { cabbageMesh, cabbageSkin } from './gardenCabbage.js';
import { buildDungeonFurnishing } from './dungeonFurnishings.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';

const PEACH = 620,
  STEM = 621,
  GRAPE = 622,
  GRAPE_BLOOM = 623,
  GRAPE_WARM = 624;
const OLIVE = 625,
  OLIVE_GREEN = 626,
  OLIVE_DARK = 627,
  DISH = 628,
  DISH_RIM = 629,
  DISH_FOOT = 630;
const HEMP = 631,
  ROPE = 632,
  WEAVE_SHADOW = 633;
const turn = Math.PI * 2;
const wave = (n) => 0.5 + 0.5 * Math.sin(n * 78.233 + 1.947);
const clamp = (v) => Math.min(1, Math.max(0, v));
const colors = new Map([
  [
    STEM,
    [
      [49, 43, 27],
      [130, 119, 70],
    ],
  ],
  [
    GRAPE,
    [
      [44, 26, 56],
      [113, 66, 119],
    ],
  ],
  [
    GRAPE_BLOOM,
    [
      [55, 41, 73],
      [137, 112, 162],
    ],
  ],
  [
    GRAPE_WARM,
    [
      [63, 28, 49],
      [138, 78, 107],
    ],
  ],
  [
    OLIVE,
    [
      [39, 49, 26],
      [111, 120, 67],
    ],
  ],
  [
    OLIVE_GREEN,
    [
      [49, 64, 32],
      [130, 148, 80],
    ],
  ],
  [
    OLIVE_DARK,
    [
      [37, 42, 24],
      [92, 93, 59],
    ],
  ],
  [
    DISH,
    [
      [93, 94, 83],
      [183, 181, 155],
    ],
  ],
  [
    DISH_RIM,
    [
      [73, 70, 62],
      [166, 160, 132],
    ],
  ],
  [
    DISH_FOOT,
    [
      [70, 53, 34],
      [135, 115, 81],
    ],
  ],
  [
    HEMP,
    [
      [89, 69, 45],
      [185, 157, 111],
    ],
  ],
  [
    ROPE,
    [
      [88, 61, 33],
      [157, 124, 75],
    ],
  ],
  [
    WEAVE_SHADOW,
    [
      [48, 38, 26],
      [94, 75, 47],
    ],
  ],
]);

export function produceSkin(slot) {
  if (slot === 215 || slot === 217) {
    const { width, height, colors } = cabbageSkin(slot);
    const gains = [0.95, 1.1, 0.89, 1];
    return { width, height, colors: colors.map((value, i) => value * gains[i % 4]) };
  }
  const size = 80,
    out = image(size);
  const cloud = noiseField(303 + slot, 7, size),
    fine = noiseField(772 + slot, 31, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1),
        v = y / (size - 1),
        c = cloud(x, y),
        f = fine(x, y);
      let rgb;
      if (slot === PEACH) {
        const cheek = Math.pow(Math.max(0, Math.cos((u - 0.35) * turn)), 1.54);
        const blush = clamp(0.17 + 0.71 * cheek + 0.27 * (c - 0.43) - 0.14 * v);
        rgb = blendRgb([238, 181, 111], [185, 66, 51], blush);
        const shadow = 0.97 + 0.12 * c + 0.1 * f - (f > 0.7 ? 0.029 : 0);
        rgb = rgb.map((k) => k * shadow);
      } else {
        const [dark, light] = colors.get(slot);
        let value = 0.16 + 0.55 * c + 0.18 * f;
        if (slot >= GRAPE && slot <= GRAPE_WARM) {
          const bloom = Math.max(0, 0.13 * Math.sin(u * turn + 0.7) + 0.21 * Math.sin(v * Math.PI));
          value += bloom + (f > 0.76 ? 0.068 : 0);
        } else if (slot >= DISH && slot <= DISH_FOOT) {
          value += 0.064 * Math.sin(y * 0.75 + c * 2) + 0.052 * Math.sin(y * 2.52) - (f > 0.75 ? 0.09 : 0);
        } else if (slot >= HEMP) {
          const warp = Math.cos(x * Math.PI),
            weft = Math.cos(y * Math.PI);
          value +=
            0.046 * warp * (y % 2 ? 1 : -1) + 0.039 * weft * (x % 2 ? 1 : -1) + 0.045 * Math.sin(x * 1.73 + c * 2.3);
          if (slot === HEMP) {
            const line = Math.abs(u - 0.43 - 0.005 * Math.sin(v * 18));
            if (line < 0.013) value += Math.sin(y * 2.37) > 0 ? 0.17 : -0.115;
            else if (line < 0.025) value -= 0.075;
          }
        }
        rgb = blendRgb(dark, light, clamp(value));
      }
      putTexel(
        out,
        x,
        y,
        rgb.map((value) => Math.max(0, Math.min(255, value))),
      );
    }
  return out;
}

function readCorner(array, index, dimension) {
  return Array.from(array.subarray(index * dimension, (index + 1) * dimension));
}

function copyShape(bench, mesh, point, normal, material) {
  for (const [part, { startIndex, primitiveCount }] of mesh.subMeshes.entries()) {
    const slot = material(mesh.slots[part].record);
    for (let i = startIndex; i < startIndex + primitiveCount * 3; i += 3) {
      const ids = Array.from(mesh.indices.subarray(i, i + 3)),
        p = ids.map((k) => readCorner(mesh.positions, k, 3));
      const n = ids.map((k, j) => normal(readCorner(mesh.normals, k, 3), p[j]));
      bench.tri(slot, ...p.map(point), ...ids.map((k) => readCorner(mesh.uvs, k, 2)), n[0], n);
    }
  }
}

function peach(archive) {
  const b = new MeshBench(archive);
  const profile = [
    [0, 0.04],
    [0.071, 0.025],
    [0.153, 0.016],
    [0.236, 0.03],
    [0.318, 0.078],
    [0.382, 0.144],
    [0.424, 0.237],
    [0.443, 0.329],
    [0.43, 0.431],
    [0.393, 0.526],
    [0.33, 0.602],
    [0.254, 0.65],
    [0.176, 0.675],
    [0.103, 0.663],
    [0.049, 0.637],
    [0, 0.625],
  ];
  turnGardenSurface(b, PEACH, profile, 64, (a, i) => {
    const y = profile[i][1],
      seamAngle = 0.87 + 0.23 * Math.cos(y * 4.4);
    const seamDistance = Math.atan2(Math.sin(a - seamAngle), Math.cos(a - seamAngle));
    const groove = 0.094 * Math.sin((Math.PI * y) / 0.75) ** 0.67 * Math.exp(-((seamDistance / 0.131) ** 2));
    return 1 + 0.028 * Math.sin(a * 2 - 0.55) + 0.016 * Math.sin(a * 3 + 1.04) - groove;
  });
  prism(b, STEM, [0.003, 0.632, 0], [0.021, 0.68, -0.018], 0.014, 0.009, 9, { smooth: true });
  return b.finish();
}

function ellipsoid(b, slot, center, radii, rotate = 0, steps = 17, phase = 0) {
  const [rx, ry, rz] = radii,
    ca = Math.cos(rotate),
    sa = Math.sin(rotate);
  const bands = 12;
  const point = (j, i) => {
    const angle = (i / steps) * turn,
      p = (j / bands) * Math.PI,
      s = Math.sin(p),
      c = Math.cos(p);
    const bulge = 1 + 0.025 * Math.sin(angle * 3 + phase) * s * s;
    const x = rx * bulge * s * Math.cos(angle),
      z = rz * bulge * s * Math.sin(angle);
    const n = norm([(s * Math.cos(angle)) / rx, c / ry, (s * Math.sin(angle)) / rz]);
    return {
      point: [center[0] + x * ca - z * sa, center[1] + ry * c, center[2] + x * sa + z * ca],
      n: [n[0] * ca - n[2] * sa, n[1], n[0] * sa + n[2] * ca],
      uv: [i / steps, 1 - j / bands],
    };
  };
  const tri = (a, d, c) => b.tri(slot, a.point, d.point, c.point, a.uv, d.uv, c.uv, a.n, [a.n, d.n, c.n]);
  for (let j = 0; j < bands; j++)
    for (let i = 0; i < steps; i++) {
      const a = point(j, i),
        d = point(j, i + 1),
        c = point(j + 1, i + 1),
        e = point(j + 1, i);
      tri(a, d, c);
      tri(a, c, e);
    }
}

export const grapePaintSlots = { stem: STEM, body: GRAPE, bloom: GRAPE_BLOOM, warm: GRAPE_WARM };

export function grapeBunchGeometry(archive) {
  const b = new MeshBench(archive);
  const roots = [
    [0.08, 0.55, -0.15],
    [0.026, 0.42, -0.104],
    [0.012, 0.27, -0.015],
    [-0.016, 0.115, 0.16],
  ];
  prism(b, STEM, [0.17, 0.72, -0.26], roots[0], 0.024, 0.018, 8, { smooth: true });
  for (let i = 0; i < roots.length - 1; i++)
    prism(b, STEM, roots[i], roots[i + 1], 0.017 - i * 0.003, 0.013 - i * 0.003, 7, {
      smooth: true,
      caps: [false, false],
    });
  const tiers = [
    { center: roots[0], count: 5, ring: 0.159, size: 0.084 },
    { center: roots[1], count: 7, ring: 0.22, size: 0.098 },
    { center: roots[2], count: 7, ring: 0.198, size: 0.097 },
    { center: [-0.014, 0.151, 0.093], count: 5, ring: 0.142, size: 0.087 },
    { center: [-0.014, 0.087, 0.208], count: 3, ring: 0.066, size: 0.074 },
  ];
  const skins = [GRAPE, GRAPE_BLOOM, GRAPE, GRAPE_WARM, GRAPE_BLOOM];
  for (const [j, { center, count, ring, size }] of tiers.entries())
    for (let i = 0; i < count; i++) {
      const seed = j * 23 + i * 5,
        a = (i / count) * turn + j * 1.27 + 0.12 * (wave(seed) - 0.5);
      const reach = ring * (0.86 + 0.25 * wave(seed + 1));
      const berry = [
        center[0] + Math.cos(a) * reach,
        center[1] + 0.068 * (wave(seed + 5) - 0.5) * Math.min(1, center[1] * 6),
        center[2] + Math.sin(a) * reach * 0.78,
      ];
      const rad = size * (0.87 + 0.22 * wave(seed + 14));
      const start = [center[0], center[1] + 0.045, center[2]];
      const point = start.map((v, k) => v + (berry[k] - v) * 0.72);
      prism(b, STEM, start, point, 0.007, 0.004, 5, { smooth: true, caps: [false, false] });
      ellipsoid(
        b,
        skins[(i + j * 3) % skins.length],
        berry,
        [rad, rad * (1.04 + 0.08 * wave(seed + 31)), rad * 0.94],
        a,
        18,
        seed,
      );
    }
  return b.finish();
}

function olives(archive) {
  const b = new MeshBench(archive),
    dish = new MeshBench(archive);
  const surface = (slot, profile) =>
    turnGardenSurface(dish, slot, profile, 44, (a) => 1 + 0.012 * Math.sin(a * 3) + 0.008 * Math.cos(a * 7));
  surface(DISH_FOOT, [
    [0, 0.013],
    [0.252, 0.013],
    [0.292, 0.028],
    [0.288, 0.057],
    [0.281, 0.065],
  ]);
  surface(DISH_RIM, [
    [0.281, 0.065],
    [0.347, 0.081],
    [0.405, 0.108],
    [0.438, 0.141],
    [0.455, 0.168],
    [0.455, 0.186],
    [0.442, 0.196],
  ]);
  surface(DISH, [
    [0.442, 0.196],
    [0.425, 0.197],
    [0.41, 0.185],
    [0.385, 0.155],
    [0.359, 0.129],
    [0.326, 0.115],
    [0.27, 0.105],
    [0.14, 0.102],
    [0, 0.101],
  ]);
  copyShape(
    b,
    dish.finish(),
    ([x, y, z]) => [x, y, z * 0.76],
    ([x, y, z]) => norm([x, y, z / 0.76]),
    (x) => x,
  );
  const points = [
    [-0.184, -0.055],
    [-0.067, -0.12],
    [0.077, -0.122],
    [0.199, -0.043],
    [0.137, 0.079],
    [-0.009, 0.095],
    [-0.154, 0.093],
    [0.073, 0.003],
    [-0.062, -0.01],
  ];
  for (const [i, [x, z]] of points.entries()) {
    const radius = 0.058 + 0.011 * wave(i * 3),
      y = 0.106 + radius * 0.71 + (i === 8 ? 0.045 : 0);
    ellipsoid(
      b,
      [OLIVE, OLIVE_GREEN, OLIVE_DARK][i % 3],
      [x, y, z],
      [radius * 1.42, radius * 0.79, radius * 0.9],
      i * 2.39,
      17,
      i,
    );
    const a = i * 2.39,
      tip = [x + Math.cos(a) * radius * 1.39, y + 0.002, z + Math.sin(a) * radius * 1.39];
    ellipsoid(b, OLIVE_DARK, tip, [0.009, 0.009, 0.009], a, 9, i);
  }
  return b.finish();
}

function pickedCabbage(archive) {
  const b = new MeshBench(archive),
    source = cabbageMesh(archive);
  // Fold the wide lower leaves in around the detached head.
  copyShape(
    b,
    source,
    ([x, y, z]) => {
      const radial = 0.7 + 0.49 * y;
      return [radial * x, y * 1.14, z * radial];
    },
    ([x, y, z], [px, h, pz]) => {
      const radial = 0.7 + 0.49 * h;
      return norm([x / radial, (y - (0.49 * (px * x + pz * z)) / radial) / 1.14, z / radial]);
    },
    (slot) => slot,
  );
  return b.finish();
}

function grainSack(archive) {
  const b = new MeshBench(archive),
    source = buildDungeonFurnishing(archive, '205:17');
  copyShape(
    b,
    source,
    ([x, y, z]) => [x, y * 0.68, z * 0.84],
    ([x, y, z]) => norm([x, y / 0.68, z / 0.84]),
    (slot) => (slot === 5 ? ROPE : slot === 11 ? WEAVE_SHADOW : HEMP),
  );
  const tie = (a, offset) => [
    0.347 + offset + 0.009 * Math.sin(a),
    0.288 + 0.074 * Math.cos(a),
    0.036 + 0.09 * Math.sin(a),
  ];
  for (const offset of [-0.013, 0.003])
    for (let i = 0; i < 20; i++) {
      prism(b, ROPE, tie((i / 20) * turn, offset), tie(((i + 1) / 20) * turn, offset), 0.006, 0.006, 6, {
        smooth: true,
        caps: [false, false],
      });
    }
  return b.finish();
}

const paint = {
  record: 262,
  slots: [
    PEACH,
    STEM,
    GRAPE,
    GRAPE_BLOOM,
    GRAPE_WARM,
    OLIVE,
    OLIVE_GREEN,
    OLIVE_DARK,
    DISH,
    DISH_RIM,
    DISH_FOOT,
    215,
    217,
    HEMP,
    ROPE,
    WEAVE_SHADOW,
  ],
  skin: produceSkin,
};

export const outdoorProduceProps = [
  ['10021:3', { model: peach, paint }],
  ['10021:14', { model: grapeBunchGeometry, paint }],
  ['10021:4', { model: olives, paint, flat: true }],
  ['10021:16', { model: pickedCabbage, paint }],
  ['10024:2', { model: grainSack, paint, flat: true }],
];
