import { MeshBench, prism, rope, norm } from './ships/galleonMesh.js';
import { turnGardenSurface } from './approvedGardenProps.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';
import { blendRgb, image, noiseField, putTexel, rng } from './superDungeon/sdPixelKit.js';

const REED = 0,
  DARK_REED = 1,
  CORD = 2,
  CORD_LIGHT = 3,
  FISH = 4,
  FIN = 5,
  EYE = 6,
  PUPIL = 7;
const COAL = 8,
  COAL_LIGHT = 9,
  COAL_DUST = 10,
  WHEAT = 11,
  WHEAT_DARK = 12,
  WHEAT_LIGHT = 13;
const turn = Math.PI * 2,
  golden = 2.39996323;
const blend = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const weave = [
  [
    [35, 43, 43],
    [85, 106, 96],
  ],
  [
    [26, 33, 35],
    [62, 84, 82],
  ],
  [
    [64, 45, 24],
    [134, 103, 57],
  ],
  [
    [73, 56, 31],
    [153, 121, 70],
  ],
  [
    [30, 49, 61],
    [172, 175, 149],
  ],
  [
    [36, 56, 63],
    [119, 144, 134],
  ],
  [
    [97, 96, 66],
    [162, 155, 104],
  ],
  [
    [12, 18, 18],
    [49, 47, 37],
  ],
  [
    [15, 17, 18],
    [63, 66, 65],
  ],
  [
    [22, 25, 26],
    [86, 88, 84],
  ],
  [
    [11, 13, 13],
    [36, 38, 36],
  ],
  [
    [105, 73, 34],
    [204, 165, 83],
  ],
  [
    [83, 55, 26],
    [168, 128, 62],
  ],
  [
    [123, 87, 43],
    [230, 188, 107],
  ],
];

export const STORAGE_FISH_PAINT = Object.freeze({ body: FISH, fin: FIN, eye: EYE, pupil: PUPIL });

export function outdoorStorageSkin(slot) {
  const [low, high] = weave[slot],
    size = 96,
    out = image(size);
  const broad = noiseField(100 + slot, 7, size),
    fine = noiseField(172 + slot, 22, size),
    grit = noiseField(299 + slot, 39, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let value = 0.19 + 0.36 * broad(x, y) + 0.21 * fine(x, y) + 0.13 * grit(x, y);
      if (slot <= DARK_REED) value += 0.105 * Math.sin(x * 1.7 + 0.3 * Math.sin(y * 0.3)) + 0.046 * Math.sin(y * 0.41);
      if (slot === CORD || slot === CORD_LIGHT)
        value += 0.145 * Math.cos(x * 1.77 + y * 0.53) + 0.07 * Math.cos(x * 2.9 - y * 0.35);
      if (slot === FISH) {
        const flank = Math.sin((x / size) * Math.PI) ** 2;
        const row = (y % 8) / 8,
          col = ((x + (Math.floor(y / 8) % 2) * 4) % 8) / 8;
        const scale = Math.hypot((col - 0.5) * 1.3, row - 0.43);
        value =
          0.21 + 0.38 * flank + 0.19 * broad(x, y) + 0.09 * fine(x, y) + (scale > 0.51 && scale < 0.64 ? -0.12 : 0.018);
      }
      if (slot === FIN) value += 0.09 * Math.cos(x * 0.92 + y * 0.09);
      if (slot >= COAL && slot <= COAL_DUST) value += grit(x, y) > 0.82 ? 0.2 : -0.04;
      if (slot >= WHEAT)
        value += 0.15 * Math.sin(x * 1.94 + (y % 5) * 0.81) * Math.cos(y * 2.22) + 0.04 * Math.sin(x * 7 + y * 6);
      let c = blendRgb(low, high, Math.max(0, Math.min(1, value)));
      if (slot === FISH) {
        const back = Math.max(0, Math.sin((x / size) * turn) * 0.86);
        c = blendRgb(c, [43, 68, 67], back * (0.29 + 0.17 * grit(x, y)));
      }
      putTexel(out, x, y, c);
    }
  return out;
}

function coil(bench, { x = 0, y, z = 0, rx, rz, r, loops, spacing, phase = 0 }) {
  const points = Array.from({ length: Math.round(loops * 32) + 1 }, (_, i) => {
    const theta = (i / 32) * turn + phase;
    return [x + rx * Math.cos(theta), y + (i * spacing) / 32, z + rz * Math.sin(theta)];
  });
  rope(bench, CORD, points, r, { sides: 6, tileV: 0.8 });
}

function uprightBundle(archive) {
  const bench = new MeshBench(archive),
    random = rng(21130);
  const rings = [
    [0, 0.061],
    [0.032, 0.087],
    [0.15, 0.096],
    [0.42, 0.089],
    [0.74, 0.068],
    [0.91, 0.035],
    [1, 0.029],
    [1.12, 0.038],
    [1.23, 0.071],
    [1.47, 0.095],
    [1.78, 0.094],
    [1.92, 0.078],
  ];
  for (let i = 0; i < 13; i++) {
    const a = golden * i,
      spread = Math.sqrt((i + 0.25) / 13) * 0.82,
      dx = Math.cos(a) * spread,
      dz = Math.sin(a) * spread;
    const radius = 0.01 + 0.01 * random(),
      drift = (random() - 0.5) * 0.02;
    const bark = i % 4 ? REED : DARK_REED;
    const points = rings.map(([y, w], j) => [
      w * dx + drift * y * 0.44,
      y + (j === 0 ? random() * 0.048 : j === rings.length - 1 ? (random() - 0.5) * 0.095 : 0),
      w * dz * (0.87 + 0.04 * Math.sin(i)),
    ]);
    for (let j = 0; j < points.length - 1; j++) {
      const mid = j >= 5 && j <= 7;
      prism(bench, bark, points[j], points[j + 1], radius * (mid ? 0.79 : 1), radius * (mid ? 0.77 : 0.95), 6, {
        smooth: true,
        caps: [j === 0, j === points.length - 2],
      });
    }
  }
  const binding = (a, i) => 1 + 0.05 * Math.sin(3 * a + i * 0.2);
  turnGardenSurface(
    bench,
    CORD,
    [
      [0.048, 0.823],
      [0.043, 0.862],
      [0.038, 0.911],
      [0.036, 0.97],
      [0.037, 1.05],
      [0.046, 1.113],
      [0.051, 1.155],
    ],
    24,
    binding,
  );
  for (const [y, low, high] of [
    [0.8, 0.057, 0.045],
    [1.13, 0.043, 0.063],
  ]) {
    turnGardenSurface(
      bench,
      CORD,
      [
        [low, y],
        [low + 0.002, y + 0.012],
        [high, y + 0.048],
        [high - 0.002, y + 0.057],
      ],
      20,
      binding,
    );
    coil(bench, {
      y: y + 0.011,
      rx: Math.max(low, high),
      rz: Math.max(low, high) * 0.9,
      r: 0.007,
      loops: 1.55,
      spacing: 0.018,
      phase: 0.42,
    });
  }
  coil(bench, { y: 0.947, rx: 0.044, rz: 0.041, r: 0.01, loops: 3.1, spacing: 0.024, phase: -0.8 });
  const knot = [
    [0.043, 0.992, 0.005],
    [0.065, 1.008, 0.015],
    [0.064, 0.981, 0.037],
    [0.039, 0.966, 0.04],
    [0.041, 0.991, 0.009],
  ];
  rope(bench, CORD_LIGHT, knot, 0.009, { sides: 6 });
  for (const group of bench.groups.values())
    for (let i = 0; i < group.p.length; i += 3) {
      group.p[i] *= 1.27;
      group.p[i + 2] *= 1.18;
      group.n[i] /= 1.27;
      group.n[i + 2] /= 1.18;
    }
  return bench.finish();
}

export function appendStorageFish(bench, root, tail, width, bodyTurn, variant) {
  const axis = norm(tail.map((x, i) => x - root[i]));
  const right = norm([Math.cos(bodyTurn), 0, Math.sin(bodyTurn)]);
  const forward = norm([right[2], 0, -right[0]]);
  const length = Math.hypot(...tail.map((x, i) => x - root[i]));
  const profile = [
    [0, 0.25, 0.24],
    [0.055, 0.46, 0.39],
    [0.16, 0.83, 0.62],
    [0.28, 1, 0.7],
    [0.45, 0.89, 0.58],
    [0.62, 0.67, 0.4],
    [0.78, 0.4, 0.25],
    [0.92, 0.16, 0.13],
    [1, 0.12, 0.1],
  ];
  const p = (j, i) => {
    const [t, w, d] = profile[j],
      a = (i * turn) / 14,
      c = blend(root, tail, t);
    const swim = Math.sin(t * Math.PI) * 0.035 * Math.sin(variant * 5);
    return c.map((v, k) => v + right[k] * width * (Math.cos(a) * w + swim) + forward[k] * width * Math.sin(a) * d);
  };
  const n = (i) => norm(right.map((v, k) => v * Math.cos((i * turn) / 14) + forward[k] * Math.sin((i * turn) / 14)));
  for (let j = 0; j < profile.length - 1; j++)
    for (let i = 0; i < 14; i++) {
      const a = p(j, i),
        b = p(j, i + 1),
        c = p(j + 1, i + 1),
        d = p(j + 1, i);
      const u = i / 14,
        v = (i + 1) / 14,
        t = profile[j][0],
        s = profile[j + 1][0];
      bench.tri(FISH, a, b, c, [u, t], [v, t], [v, s], n(i + 0.5), [n(i), n(i + 1), n(i + 1)]);
      bench.tri(FISH, a, c, d, [u, t], [v, s], [u, s], n(i + 0.5), [n(i), n(i + 1), n(i)]);
    }
  for (let i = 0; i < 14; i++)
    bench.tri(
      FIN,
      root,
      p(0, i),
      p(0, i + 1),
      [0.5, 0.5],
      [0, 0.2],
      [1, 0.2],
      axis.map((v) => -v),
    );
  const vector = (p0, r, s) => p0.map((v, k) => v + r * right[k] + s * axis[k]);
  const offset = (p0, side) => p0.map((v, k) => v + side * forward[k]);
  const tailShape = [
    tail,
    vector(tail, -width * 1.08, length * 0.233),
    vector(tail, 0, length * 0.118),
    vector(tail, width * 1.08, length * 0.23),
  ];
  for (const side of [-1, 1]) {
    const facing = forward.map((v) => v * side);
    bench.quad(
      FIN,
      ...tailShape.map((p0) => offset(p0, 0.002 * side)),
      [
        [0.5, 0],
        [0.07, 1],
        [0.51, 0.64],
        [0.96, 1],
      ],
      facing,
    );
  }
  const dorsal = blend(root, tail, 0.5);
  for (const d of [-1, 1]) {
    const f = forward.map((p) => p * d),
      start = vector(dorsal, width * 0.69, 0);
    bench.tri(
      FIN,
      offset(start, d * 0.002),
      offset(vector(start, width * 0.44, -length * 0.12), d * 0.002),
      offset(vector(start, -width * 0.23, length * 0.17), d * 0.002),
      [0, 0],
      [0.5, 1],
      [1, 0.1],
      f,
    );
    const eye = offset(vector(blend(root, tail, 0.11), width * 0.27, 0), d * width * 0.49);
    const pushed = offset(eye, 0.006 * d);
    prism(bench, EYE, eye, pushed, width * 0.17, width * 0.16, 8, { smooth: true, caps: [false, true] });
    prism(bench, PUPIL, pushed, offset(pushed, 0.003 * d), width * 0.084, width * 0.08, 8, {
      smooth: true,
      caps: [false, true],
    });
  }
}

function hangingFish(archive) {
  const bench = new MeshBench(archive);
  appendStorageFish(bench, [-0.124, 0.092, 0.032], [-0.038, 0.681, 0.035], 0.092, 0.22, 0);
  appendStorageFish(bench, [0.018, 0.021, 0.082], [0.032, 0.697, 0.013], 0.101, -0.48, 1);
  appendStorageFish(bench, [0.167, 0.061, -0.062], [0.074, 0.678, -0.028], 0.083, 1.11, 2);
  const join = [0.019, 0.765, 0.015];
  for (const tail of [
    [-0.038, 0.694, 0.035],
    [0.032, 0.706, 0.013],
    [0.074, 0.684, -0.028],
  ]) {
    rope(bench, CORD, [tail, blend(tail, join, 0.48), join], 0.007, { sides: 6 });
  }
  coil(bench, {
    x: 0.022,
    y: 0.707,
    z: 0.013,
    rx: 0.065,
    rz: 0.042,
    r: 0.0085,
    loops: 2.6,
    spacing: 0.016,
    phase: 1.35,
  });
  rope(
    bench,
    CORD,
    [[0.033, 0.737, 0.049], join, [0.003, 0.838, 0.016], [-0.007, 0.989, 0.018], [0, 1.245, 0]],
    0.009,
    { sides: 7, tileV: 0.22 },
  );
  return bench.finish();
}

function heapSurface(bench, slot, coal) {
  const rx = coal ? 0.7 : 0.47,
    rz = coal ? 0.46 : 0.34,
    peak = coal ? 0.29 : 0.166;
  const outline = (a) => 1 + 0.075 * Math.sin(3 * a + 0.3) + 0.052 * Math.cos(5 * a - 0.8);
  const ground = (x, z) => {
    const a = Math.atan2(z / rz, x / rx),
      rad = Math.hypot(x / rx, z / rz) / outline(a);
    const h = peak * Math.max(0, 1 - rad ** 1.25) ** 1.11;
    return h * (1 + 0.11 * Math.sin(x * 20 + z * 13) + 0.085 * Math.cos(x * 30 - z * 14));
  };
  const rings = [0, 0.17, 0.34, 0.52, 0.7, 0.85, 1],
    sides = 34;
  const p = (j, i) => {
    const a = (i * turn) / sides,
      r = rings[j] * outline(a),
      x = Math.cos(a) * rx * r,
      z = Math.sin(a) * rz * r;
    return [x, ground(x, z), z];
  };
  const n = ([x, , z]) =>
    norm([ground(x - 0.008, z) - ground(x + 0.008, z), 0.016, ground(x, z - 0.008) - ground(x, z + 0.008)]);
  const uv = ([x, , z]) => [0.5 + x / (rx * 2.3), 0.5 + z / (rz * 2.3)];
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < sides; i++) {
      const a = p(j, i),
        b = p(j + 1, i),
        c = p(j + 1, i + 1),
        d = p(j, i + 1);
      bench.tri(slot, a, b, c, uv(a), uv(b), uv(c), [0, 1, 0], [n(a), n(b), n(c)]);
      bench.tri(slot, a, c, d, uv(a), uv(c), uv(d), [0, 1, 0], [n(a), n(c), n(d)]);
    }
  return { rx, rz, ground };
}

function lump(bench, slot, c, radii, twist, rand) {
  const sides = 5,
    rings = [
      [0.65, -0.48],
      [1, 0.1],
      [0.73, 0.63],
      [0.28, 1],
    ];
  const perturb = Array.from({ length: sides }, () => 0.77 + 0.45 * rand());
  const p = (j, i) => {
    const [r, h] = rings[j],
      k = i % sides,
      a = (k * turn) / sides + twist;
    const x = Math.cos(a) * r * radii[0] * perturb[k],
      z = Math.sin(a) * r * radii[2] * perturb[k];
    return [c[0] + x, Math.max(0, c[1] + h * radii[1] * (0.88 + 0.12 * perturb[k])), c[2] + z];
  };
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < sides; i++) {
      const a = p(j, i),
        b = p(j, i + 1),
        d = p(j + 1, i),
        e = p(j + 1, i + 1),
        q = ((i + 0.5) * turn) / sides + twist;
      const n = [Math.cos(q), 0.48, Math.sin(q)];
      bench.quad(
        slot,
        a,
        b,
        e,
        d,
        [
          [0.14, j / 5],
          [0.86, j / 5],
          [0.86, (j + 1) / 5],
          [0.14, (j + 1) / 5],
        ],
        n,
      );
    }
  for (let i = 1; i < sides - 1; i++) {
    bench.tri(slot, p(3, 0), p(3, i), p(3, i + 1), [0.49, 0.5], [0.08, 0.1], [0.91, 0.76], [0, 1, 0]);
  }
}

function kernel(bench, slot, c, r, a) {
  const length = r * 1.67,
    width = r * 0.54,
    height = r * 0.44,
    ca = Math.cos(a),
    sa = Math.sin(a);
  const point = ([x, y, z]) => [
    c[0] + x * length * ca - z * width * sa,
    Math.max(0, c[1] + y * height),
    c[2] + x * length * sa + z * width * ca,
  ];
  const core = [
    [-1, 0, 0],
    [-0.44, 0.35, 0.92],
    [0.48, 0.29, 1],
    [1, 0.03, 0],
    [0.54, 0.22, -0.91],
    [-0.42, 0.26, -0.98],
  ].map(point);
  const crease = point([0, 0.66, 0]),
    peak = point([-0.2, 1, -0.28]),
    belly = point([0.06, -0.55, 0]);
  const uv = ([x, , z]) => [
    ((x - c[0]) / (length * 2)) * ca + ((z - c[2]) / (length * 2)) * sa + 0.5,
    (-(x - c[0]) * sa + (z - c[2]) * ca) / (width * 2) + 0.5,
  ];
  for (let i = 0; i < core.length; i++) {
    const p = core[i],
      q = core[(i + 1) % core.length],
      top = i < 3 ? crease : peak;
    bench.tri(slot, top, p, q, uv(top), uv(p), uv(q), [0, 1, 0]);
    bench.tri(slot, belly, q, p, uv(belly), uv(q), uv(p), [0, -1, 0]);
  }
  bench.tri(slot, crease, core[0], peak, uv(crease), uv(core[0]), uv(peak), [0, 1, 0]);
  bench.tri(slot, crease, peak, core[3], uv(crease), uv(peak), uv(core[3]), [0, 1, 0]);
}

function heap(archive, coal) {
  const bench = new MeshBench(archive),
    random = rng(coal ? 20017 : 100241);
  const { rx, rz, ground } = heapSurface(bench, coal ? COAL_DUST : WHEAT, coal);
  const count = coal ? 144 : 325;
  for (let i = 0; i < count; i++) {
    const a = i * golden + random() * 0.46,
      r = Math.sqrt((i + 0.4) / count);
    const x = Math.cos(a) * r * rx * 0.91,
      z = Math.sin(a) * r * rz * 0.92;
    const scale = coal ? 0.016 + (0.032 + 0.037 * (1 - r)) * random() ** 1.3 : 0.0085 + random() * 0.006;
    const y = ground(x, z);
    const slot = coal
      ? i % 11 === 0
        ? COAL_LIGHT
        : COAL
      : i % 5 === 0
        ? WHEAT_LIGHT
        : i % 4 === 0
          ? WHEAT_DARK
          : WHEAT;
    if (coal)
      lump(
        bench,
        slot,
        [x, Math.max(0.001, y - scale * 0.31), z],
        [scale, scale * (0.48 + random() * 0.38), scale * (0.74 + random() * 0.42)],
        random() * turn,
        random,
      );
    else kernel(bench, slot, [x, y + scale * 0.08, z], scale, random() * turn);
  }
  return bench.finish();
}

const props = new Map([
  ['211:30', { mesh: uprightBundle, atlas: 244, slots: [REED, DARK_REED, CORD, CORD_LIGHT] }],
  ['211:11', { mesh: hangingFish, atlas: 245, slots: [FISH, FIN, EYE, PUPIL, CORD] }],
  [
    '200:17',
    { mesh: (archive) => heap(archive, true), atlas: 246, slots: [COAL, COAL_LIGHT, COAL_DUST], horizontal: true },
  ],
  [
    '10024:1',
    { mesh: (archive) => heap(archive, false), atlas: 247, slots: [WHEAT, WHEAT_DARK, WHEAT_LIGHT], horizontal: true },
  ],
]);

export const isOutdoorStorageProp = (record) => props.has(record);
export const isStorageHeap = (record) => props.get(record)?.horizontal === true;
export const outdoorStoragePaints = paintFamily(
  [...props.values()].map(({ atlas, slots }) => [atlas, () => gardenCropAtlas(slots, outdoorStorageSkin)]),
);

export function outdoorStorageGeometry(archive, record) {
  return props.get(record).mesh(archive);
}

export function buildOutdoorStorageProp(archive, record) {
  const { atlas, slots, horizontal } = props.get(record);
  return fitGardenCrop(outdoorStorageGeometry(archive, record), archive, atlas, slots, { widthForHeight: horizontal });
}
