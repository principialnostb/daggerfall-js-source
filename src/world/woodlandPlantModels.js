import { MeshBench, prism, norm, cross, sub, add, scl } from './ships/galleonMesh.js';
import { addGardenLeaf, turnGardenSurface } from './approvedGardenProps.js';
import { shrubGeometry, shrubSurfaces } from '../render/villageShrubs.js';
import { buildTownYardProp } from './townYardProps.js';
import { wildNatureFamilies, wildNatureSkin } from './wildNatureModels.js';
import { TreasurePaintBank } from './treasureModel.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';

const palette = new Map([
  [
    700,
    [
      [38, 42, 26],
      [101, 116, 59],
    ],
  ],
  [
    701,
    [
      [45, 70, 30],
      [141, 173, 79],
    ],
  ],
  [
    702,
    [
      [34, 62, 47],
      [88, 139, 112],
    ],
  ],
  [
    703,
    [
      [32, 74, 63],
      [100, 156, 135],
    ],
  ],
  [
    704,
    [
      [38, 28, 21],
      [127, 98, 64],
    ],
  ],
  [
    705,
    [
      [58, 46, 29],
      [156, 126, 77],
    ],
  ],
  [
    706,
    [
      [59, 51, 32],
      [174, 152, 91],
    ],
  ],
  [
    707,
    [
      [39, 68, 34],
      [125, 145, 73],
    ],
  ],
  [
    708,
    [
      [45, 76, 45],
      [104, 141, 96],
    ],
  ],
  [
    709,
    [
      [59, 52, 80],
      [162, 139, 173],
    ],
  ],
  [
    710,
    [
      [127, 89, 20],
      [232, 195, 90],
    ],
  ],
  [
    711,
    [
      [54, 64, 62],
      [122, 133, 126],
    ],
  ],
  [
    712,
    [
      [55, 62, 34],
      [104, 114, 64],
    ],
  ],
  [
    713,
    [
      [87, 67, 30],
      [205, 155, 63],
    ],
  ],
  [
    714,
    [
      [51, 62, 59],
      [125, 131, 129],
    ],
  ],
  [
    715,
    [
      [99, 127, 128],
      [244, 246, 236],
    ],
  ],
  [
    716,
    [
      [98, 72, 93],
      [178, 132, 165],
    ],
  ],
  [
    717,
    [
      [53, 50, 37],
      [127, 111, 76],
    ],
  ],
  [
    718,
    [
      [53, 69, 32],
      [147, 160, 79],
    ],
  ],
  [
    719,
    [
      [31, 39, 39],
      [70, 92, 88],
    ],
  ],
]);
const G = 700,
  L = 701,
  C = 702,
  V = 703,
  B = 704,
  H = 705,
  D = 706,
  O = 707,
  S = 708,
  X = 709,
  Y = 710,
  R = 711,
  M = 712,
  A = 713,
  ASH = 714,
  SNOW = 715,
  ROSE = 716,
  SAND = 717,
  SAGE = 718,
  CHAR = 719;
const CACTUS = 720,
  AREOLE = 721,
  SLATE = 722,
  SLATE_FACE = 723;
palette.set(CACTUS, [
  [21, 43, 26],
  [116, 138, 62],
]);
palette.set(AREOLE, [
  [83, 71, 28],
  [196, 173, 86],
]);
palette.set(SLATE, [
  [25, 30, 34],
  [99, 106, 115],
]);
palette.set(SLATE_FACE, [
  [52, 58, 64],
  [145, 147, 147],
]);
const TAU = Math.PI * 2,
  PHI = 2.39996323;
const sample = (n) => 0.5 + 0.5 * Math.sin(n * 78.233 + 1.947);
const polar = ([x, y, z], a, r, h = 0) => [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const cached = new Map(),
  bank = new TreasurePaintBank();
let landscapeTiles;
export function woodlandPlantPaint(slot) {
  if (cached.has(slot)) return cached.get(slot);
  let out;
  if (slot >= 760 && slot < 768) {
    const source = (landscapeTiles ??= shrubSurfaces())[slot - 760];
    out = { width: source.width, height: source.height, colors: source.rgba };
  } else if (palette.has(slot)) {
    const [lo, hi] = palette.get(slot),
      size = 64;
    out = image(size);
    const a = noiseField(72 + slot, 6, size),
      b = noiseField(371 + slot, 24, size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = x / 63,
          v = y / 63;
        const streak = [B, H, D, ASH, CHAR].includes(slot)
          ? 0.18 * Math.sin(x * 1.93 + v * 5 + a(x, y)) + 0.1 * Math.sin(x * 0.49 + v * 9)
          : 0;
        const rib = [G, L, C, V, O, S, SAGE].includes(slot)
          ? 0.14 * Math.exp(-42 * Math.abs(u - 0.5)) + 0.09 * Math.sin(v * 44 + Math.abs(u - 0.5) * 8)
          : 0;
        const frost = slot === SNOW ? 0.13 * Math.sin(x * 5.7 + y * 12.7) : 0;
        const mottling = slot === CACTUS ? 0.35 * (b(x, y) - 0.5) + 0.055 * Math.sin(9 * x + 17 * y) : 0;
        const t = Math.max(0, Math.min(1, 0.17 + 0.55 * a(x, y) + 0.23 * b(x, y) + streak + rib + frost + mottling));
        putTexel(out, x, y, blendRgb(lo, hi, t));
      }
  } else out = bank.get(slot) ?? wildNatureSkin(slot);
  cached.set(slot, out);
  return out;
}
const v = (array, i, n) => Array.from(array.subarray(i * n, (i + 1) * n));
function addMesh(b, mesh, point = (p) => p, normal = (n) => n, map = (s) => s) {
  for (const [j, g] of mesh.subMeshes.entries()) {
    const slot = mesh.slots?.[j]?.record ?? g.textureRecord;
    for (let i = g.startIndex; i < g.startIndex + g.primitiveCount * 3; i += 3) {
      const ids = Array.from(mesh.indices.subarray(i, i + 3)),
        p = ids.map((k) => point(v(mesh.positions, k, 3))),
        n = ids.map((k) => normal(v(mesh.normals, k, 3)));
      const uv = ids.map((k) => v(mesh.uvs, k, 2));
      b.tri(map(slot, p, n), ...p, ...uv, n[0], n);
    }
  }
}
function branch(b, slot, a, c, r, tip = r * 0.58, sides = 8) {
  prism(b, slot, a, c, r, tip, sides, { smooth: true, caps: [false, false], tileV: 0.85 });
}
function stemPath(b, slot, points, r, tip = r * 0.12) {
  for (let i = 1; i < points.length; i++) {
    const t = (i - 1) / (points.length - 1),
      u = i / (points.length - 1);
    branch(b, slot, points[i - 1], points[i], r + (tip - r) * t, r + (tip - r) * u);
  }
}
function leaf(b, slot, start, a, length, rise, droop, w) {
  addGardenLeaf(b, slot, start, a, length, rise, droop, w, 0.027, 6);
}
function orb(b, slot, c, [sx, sy, sz], seed = 0) {
  const m = new MeshBench();
  turnGardenSurface(
    m,
    slot,
    Array.from({ length: 9 }, (_, i) => [Math.sin((i * Math.PI) / 8), -Math.cos((i * Math.PI) / 8)]),
    16,
    (a, i) => 1 + 0.1 * Math.sin(a * 3 + seed + i * 0.76) + 0.078 * Math.cos(a * 5 + i + seed),
  );
  addMesh(
    b,
    m.finish(),
    ([x, y, z]) => [c[0] + x * sx, c[1] + y * sy, c[2] + z * sz],
    ([x, y, z]) => norm([x / sx, y / sy, z / sz]),
  );
}
const finish = (build) => {
  const b = new MeshBench();
  build(b);
  return b.finish();
};

function meadow(form, kind) {
  return finish((b) => {
    const data = shrubGeometry(form, 0),
      point = (i) => [data[i + 3], data[i + 4], data[i + 5]],
      normal = (i) => [data[i + 6], data[i + 7], data[i + 8]],
      uv = (i) => [data[i], data[i + 1]];
    for (let i = 0; i < data.length; i += 27) {
      const p = point(i),
        n = normal(i),
        j = i + 9,
        k = i + 18;
      const source = 760 + data[i + 2] - 23;
      let material = source;
      if (kind === 'snow' && n[1] > 0.19 && p[1] > 0.19 && sample(i * 0.723) > 0.31) material = SNOW;
      if (kind === 'dry' && source >= 761) material = i % 3 ? SAGE : G;
      if (kind === 'blue' && source >= 761) material = i % 3 ? V : C;
      b.tri(material, p, point(j), point(k), uv(i), uv(j), uv(k), n, [n, normal(j), normal(k)]);
    }
  });
}
function existingStump(frost, ivy = false) {
  const donor = wildNatureFamilies.find((s) => s.temperate.includes(ivy ? '501_19' : '504_20')).geometry();
  return finish((b) => {
    addMesh(
      b,
      donor,
      ([x, y, z]) => [x, 1.08 * y, z],
      undefined,
      (s, p, n) => {
        const y = p.reduce((sum, v) => sum + v[1], 0) / 3;
        return frost && y > 0.2 && n.some((v) => v[1] > 0.62) ? SNOW : s;
      },
    );
    const ends = ivy
      ? [
          [-0.19, 0.47, 0.29],
          [0.21, 0.57, -0.2],
        ]
      : [
          [-0.18, 0.54, 0.11],
          [0.16, 0.65, -0.083],
        ];
    for (const [i, p] of ends.entries()) {
      const d = i % 2 ? 1 : -1;
      stemPath(b, ivy ? B : H, [[0.02, 0.16, 0], [d * 0.087, 0.32, p[2] * 0.74], p], 0.051, 0.012);
      if (frost) orb(b, SNOW, [p[0], p[1] - 0.01, p[2]], [0.05, 0.022, 0.038], i);
    }
  });
}
function fallen(frost) {
  const source = buildTownYardProp(38343, frost ? '213:12' : '213:11');
  return finish((b) =>
    addMesh(b, source, undefined, undefined, (slot, p, n) => {
      const y = p.reduce((sum, v) => sum + v[1], 0) / 3;
      return frost && n.some((v) => v[1] > 0.44) && y > 0.11 ? SNOW : slot;
    }),
  );
}
function youngPalm(fern) {
  return finish((b) => {
    const origin = [0.015, 0, 0.002],
      knot = [-0.029, fern ? 0.29 : 0.43, 0.026];
    stemPath(b, B, [origin, [-0.061, knot[1] * 0.45, 0.045], knot], fern ? 0.038 : 0.057, 0.029);
    for (let i = 0; i < 11; i++) {
      const a = i * PHI,
        ca = Math.cos(a),
        sa = Math.sin(a),
        reach = 0.26 + 0.26 * sample(i + 3),
        rise = 0.11 + 0.17 * sample(i + 25);
      const p = (t) => [
        knot[0] + reach * ca * t,
        knot[1] + rise * Math.sin(t * Math.PI * 0.85) - 0.127 * t * t,
        knot[2] + reach * sa * t,
      ];
      stemPath(b, L, [p(0), p(0.23), p(0.48), p(0.73), p(1)], 0.014, 0.003);
      for (let j = 1; j <= 7; j++) {
        const t = j / 8,
          v = p(t);
        for (const side of [-1, 1])
          leaf(
            b,
            j % 3 === 0 ? O : G,
            v,
            a + side * (fern ? 1.03 : 1.21),
            reach * (0.36 - 0.21 * t),
            0.035,
            0.059,
            fern ? 0.026 : 0.038,
          );
      }
      leaf(b, L, p(0.66), a, reach * 0.34, 0.02, 0.1, 0.041);
    }
    for (let i = 0; i < 4; i++) {
      const a = i * 1.65;
      branch(b, H, polar(origin, a, 0.085, 0.014), knot, 0.024, 0.009);
    }
  });
}
function broadTropical(mode) {
  return finish((b) => {
    const n = mode === 'twisted' ? 9 : 13;
    for (let i = 0; i < n; i++) {
      const a = i * PHI,
        r = 0.14 + 0.26 * sample(i + 6),
        root = polar([0, 0.021, 0], a, 0.034);
      const pivot = polar(root, a + 0.83, r * 0.71, 0.23 + 0.23 * sample(i + 14));
      const end = polar(pivot, a - 0.15, r * 0.56, 0.08 + 0.14 * sample(i + 49));
      stemPath(b, mode === 'twisted' ? H : O, [root, pivot, end], 0.024, 0.006);
      const mat = mode === 'blue' ? (i % 3 ? V : C) : i % 3 ? G : O;
      const reach = 0.26 + 0.21 * sample(i + 17);
      leaf(b, mat, end, a, reach, 0.18, 0.24, 0.14 + 0.05 * sample(i + 23));
      if (mode === 'twisted' || i % 3 === 0)
        leaf(b, L, mix(pivot, end, 0.87), a + 0.79, reach * 0.68, 0.12, 0.19, 0.085);
    }
    if (mode === 'flower')
      for (let i = 0; i < 6; i++) {
        const a = i * PHI,
          p = polar([0, 0.23, 0], a, 0.17, 0.22 + 0.18 * sample(i));
        stemPath(b, G, [[0, 0.03, 0], mix([0, 0.03, 0], p, 0.5), p], 0.013, 0.003);
        for (let j = 0; j < 5; j++) leaf(b, j % 2 ? ROSE : X, p, a + (j * TAU) / 5, 0.079, 0.06, 0.02, 0.045);
        orb(b, Y, p, [0.026, 0.018, 0.024], i);
      }
  });
}
function thornBrush(mode) {
  return finish((b) => {
    const dry = mode === 'dry';
    for (let i = 0; i < 13; i++) {
      const a = i * PHI,
        k = 0.66 + 0.38 * sample(i + 7),
        root = polar([0, 0.012, 0], a, 0.048);
      const joint = polar(root, a + 0.11, 0.15 * k, 0.15 * k),
        tip = polar(joint, a - 0.2, 0.32 * k, 0.24 * k + sample(i + 45) * 0.15);
      stemPath(b, dry ? D : H, [root, joint, mix(joint, tip, 0.62), tip], 0.025 * k, 0.003);
      for (let j = 0; j < 4; j++) {
        const h = (j + 1) / 6,
          p = mix(joint, tip, h),
          side = j % 2 ? 1 : -1,
          z = a + side * (0.42 + 0.41 * sample(i + j));
        const fork = polar(p, z, (0.15 + 0.09 * sample(j + i * 2)) * k, 0.055 + 0.073 * sample(j + 6));
        branch(b, dry ? D : B, p, fork, 0.01, 0.002, 6);
        if (!dry)
          for (let f = 0; f < 3; f++) {
            const base = mix(p, fork, 0.42 + 0.23 * f);
            leaf(
              b,
              mode === 'amber' ? A : i % 3 ? SAGE : O,
              base,
              z + (f - 1) * 0.52,
              0.095 + 0.065 * sample(f + i),
              0.05,
              0.033,
              0.031,
            );
          }
        if (dry && j % 2) branch(b, H, fork, polar(fork, z - 0.7, 0.065, 0.044), 0.006, 0.001, 5);
      }
    }
  });
}
function rosette(paletteName) {
  return finish((b) => {
    const cols =
      paletteName === 'purple'
        ? [X, ROSE, C]
        : paletteName === 'snow'
          ? [S, SNOW, V]
          : paletteName === 'blue'
            ? [C, V, S]
            : [G, SAGE, L];
    for (let i = 0; i < 22; i++) {
      const a = i * PHI,
        r = sample(i + 2),
        base = polar([0, 0.02, 0], a, 0.028 + 0.057 * r, 0.028 * (i % 4));
      const reach = 0.22 + 0.4 * r,
        rise = 0.08 + 0.27 * (1 - r) + 0.09 * (i % 3);
      leaf(b, cols[i % 3], base, a, reach, rise, 0.048 + 0.1 * r, 0.078 + 0.045 * r);
    }
    for (let i = 0; i < 5; i++) {
      const a = i * PHI;
      leaf(b, cols[1], [0, 0.057, 0], a, 0.18 + 0.07 * sample(i + 11), 0.46 + 0.085 * sample(i + 12), 0.11, 0.07);
    }
  });
}
function ivyTrunk(warm) {
  return finish((b) => {
    const p = (t) => [0.102 * Math.sin(t * 7.7) - 0.006 * t, t, 0.041 * Math.sin(t * 9.3) + 0.056 * t];
    stemPath(
      b,
      warm ? H : B,
      Array.from({ length: 9 }, (_, i) => p(i / 8)),
      0.109,
      0.034,
    );
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5,
        start = polar([0, 0, 0], a, 0.23, 0.015),
        top = p(0.14 + i * 0.018);
      stemPath(b, B, [start, mix(start, top, 0.47), top], 0.033, 0.026);
    }
    for (let i = 0; i < 15; i++) {
      const t = 0.1 + 0.061 * i,
        a = i * 0.89,
        a0 = polar(p(t), a, 0.063),
        a1 = polar(p(t + 0.049), a + 0.55, 0.097);
      stemPath(b, G, [a0, mix(a0, a1, 0.46), a1], 0.012, 0.008);
      for (let j = 0; j < 5; j++) {
        const v = j * 0.2,
          point = mix(a0, a1, v);
        leaf(b, j % 3 ? O : L, point, a + (j % 2 ? -0.48 : 0.59), 0.109 + 0.1 * sample(i + j), 0.04, 0.052, 0.059);
      }
    }
    for (let i = 0; i < 5; i++) {
      const a = i * PHI,
        p0 = p(0.64 + 0.055 * i),
        tip = polar(p0, a, 0.13 + 0.14 * sample(i), 0.12 + 0.14 * sample(i + 7));
      stemPath(b, H, [p0, mix(p0, tip, 0.44), tip], 0.035, 0.008);
    }
  });
}

function amberBrush(frost) {
  return finish((b) => {
    for (let i = 0; i < 16; i++) {
      const a = i * PHI,
        root = polar([-0.022, 0.022, 0], a, 0.027),
        j = polar(root, a, 0.08 + 0.11 * sample(i), 0.18 + 0.16 * sample(i + 5));
      const p = polar(j, a + 0.18, 0.07 + 0.22 * sample(i + 15), 0.17 + 0.28 * sample(i + 26));
      stemPath(b, ASH, [root, j, mix(j, p, 0.51), p], 0.019, 0.0031);
      for (let q = 1; q <= 5; q++) {
        const t = q * 0.16,
          point = mix(j, p, t);
        for (const s of [-1, 1]) {
          const snow = frost && sample(i * 13 + q * 7 + s) > 0.48;
          const mat = snow ? SNOW : frost ? O : i % 3 === 0 ? Y : A;
          const reach = 0.09 + 0.1 * (1 - t) * sample(i * 7 + q);
          leaf(b, mat, point, a + s * 0.83, reach, 0.052 * (1 - t) + 0.014, 0.028, 0.045 + 0.022 * sample(i + q));
          if (snow && q % 2 === 0) orb(b, SNOW, polar(point, a + s * 0.81, 0.055, 0.033), [0.046, 0.018, 0.036], q);
        }
      }
    }
  });
}
function swampWeeper() {
  return finish((b) => {
    const root = [-0.013, 0.003, 0],
      fork = [0.043, 0.7, 0.061];
    stemPath(b, CHAR, [root, [-0.032, 0.22, 0.022], [0.112, 0.438, 0.098], fork], 0.142, 0.052);
    for (let i = 0; i < 10; i++) {
      const a = i * PHI,
        q = polar(root, a, 0.22 + 0.18 * sample(i + 7), 0.007),
        j = polar(root, a + 0.26, 0.12, 0.15);
      stemPath(b, B, [q, j, [-0.044, 0.34, 0.06]], 0.022 + 0.02 * sample(i), 0.026);
    }
    for (let i = 0; i < 11; i++) {
      const a = i * PHI,
        r = 0.24 + 0.29 * sample(i + 5);
      const inner = polar(fork, a, 0.13, 0.033 + 0.12 * sample(i + 2)),
        end = polar(fork, a + 0.2, r, 0.04 + 0.18 * sample(i + 15));
      stemPath(b, CHAR, [fork, inner, mix(inner, end, 0.6), end], 0.046, 0.0061);
      for (let j = 0; j < 5; j++) {
        const edge = mix(inner, end, 0.3 + 0.163 * j),
          hang = 0.08 + 0.27 * sample(i * 13 + j);
        const v = polar(edge, a + (j % 2 ? 1 : -1) * 0.52, 0.083, 0.012);
        const down = [v[0] + 0.026 * Math.cos(a), v[1] - hang, v[2] + 0.025 * Math.sin(a)];
        stemPath(b, B, [edge, v, mix(v, down, 0.57), down], 0.008, 0.0015);
        for (let k = 0; k < 4; k++) {
          const q = mix(v, down, k / 4),
            angle = a + k * 0.83;
          leaf(b, k % 3 ? C : V, q, angle, 0.081 + 0.045 * sample(k + j), 0.027, 0.073, 0.021 + 0.021 * sample(i + j));
        }
      }
    }
  });
}
function amberBulb() {
  return finish((b) => {
    const center = [0.012, 0.285, -0.011];
    stemPath(b, H, [[0, 0.003, 0], [-0.016, 0.12, 0.028], center], 0.071, 0.058);
    orb(b, G, center, [0.187, 0.158, 0.146], 7);
    for (let i = 0; i < 14; i++) {
      const a = i * PHI,
        p = polar(center, a, 0.12, 0.03 + 0.09 * sample(i + 6));
      const end = polar(p, a + 0.21, 0.1 + 0.13 * sample(i + 11), 0.18 + 0.27 * sample(i + 17));
      branch(b, L, p, end, 0.014, 0.003);
      for (let j = 0; j < 4; j++) {
        const q = mix(p, end, 0.28 + j * 0.2);
        leaf(b, i % 3 ? O : L, q, a + j * 0.81, 0.09 + 0.06 * sample(i + j), 0.055, 0.047, 0.048);
      }
    }
    for (let i = 0; i < 4; i++) {
      const a = i * PHI;
      stemPath(b, B, [polar([0, 0.006, 0], a, 0.224), polar([0, 0.028, 0], a, 0.113), [0, 0.13, 0]], 0.04, 0.031);
    }
  });
}
function narrowAgave(snow = false) {
  return finish((b) => {
    for (let i = 0; i < 25; i++) {
      const a = i * PHI,
        r = sample(i + 21),
        p = polar([0, 0.014, 0], a, 0.015 + 0.027 * r, 0.021 * (i % 3));
      const reach = 0.18 + 0.49 * r,
        rise = 0.16 + 0.3 * (1 - r);
      leaf(b, snow && i % 4 !== 2 ? SNOW : i % 3 ? S : SAGE, p, a, reach, rise, 0.068 + 0.092 * r, 0.027 + 0.031 * r);
      if (i % 4 === 0) leaf(b, snow ? SNOW : C, p, a + 0.07, reach * 0.92, rise * 0.89, 0.13, 0.032);
    }
  });
}
function verticalReeds(tropical) {
  return finish((b) => {
    for (let i = 0; i < (tropical ? 7 : 4); i++) {
      const a = i * PHI,
        p0 = polar([0, 0.015, 0], a, 0.038 + 0.06 * sample(i + 3));
      const tip = polar(p0, a - 0.15, 0.051 + 0.11 * sample(i + 7), 0.52 + 0.47 * sample(i + 19));
      const mid = polar(mix(p0, tip, 0.61), a + 0.48, 0.082);
      stemPath(b, O, [p0, mid, tip], i ? 0.018 : 0.029, 0.0038);
      for (let j = 0; j < 5; j++) {
        const pos = mix(mid, tip, 0.26 + j * 0.141),
          angle = a + j * 1.7;
        leaf(
          b,
          j % 3 ? G : O,
          pos,
          angle,
          0.09 + 0.096 * (1 - j / 5),
          0.09,
          0.025,
          tropical ? 0.065 : 0.018 + 0.016 * sample(i + j),
        );
      }
      if (!tropical) orb(b, A, tip, [0.019, 0.031, 0.019], i);
    }
  });
}
function floweringScrub() {
  return finish((b) => {
    const donor = thornBrush('green');
    addMesh(b, donor);
    for (let i = 0; i < 9; i++) {
      const a = i * PHI,
        r = 0.14 + 0.25 * sample(i),
        p = polar([0, 0.24, 0], a, r, 0.162 + 0.09 * sample(i + 7));
      stemPath(b, O, [[0, 0.043, 0], mix([0, 0.05, 0], p, 0.47), p], 0.009, 0.003);
      for (let j = 0; j < 5; j++) leaf(b, Y, p, a + (j * TAU) / 5, 0.045, 0.02, 0.004, 0.023);
      orb(b, A, p, [0.023, 0.014, 0.022], i);
    }
  });
}

function crookedLeafCrown() {
  return finish((b) => {
    const root = [0, 0.006, 0.003],
      bend = [-0.123, 0.293, 0.051],
      top = [0.054, 0.653, 0.03];
    stemPath(b, H, [root, [-0.061, 0.135, 0.021], bend, [-0.072, 0.454, 0.058], top], 0.05, 0.019);
    for (let i = 0; i < 11; i++) {
      const a = i * PHI,
        start = polar(top, a, 0.018, 0.014 * (i % 3)),
        r = 0.27 + 0.24 * sample(i + 3);
      const p = polar(start, a + 0.07, r * 0.52, 0.06 + 0.18 * sample(i + 6));
      stemPath(b, C, [start, mix(start, p, 0.56), p], 0.013, 0.006);
      leaf(b, [V, C, O][i % 3], p, a, r * 0.63, 0.075, 0.19, 0.071 + 0.02 * sample(i + 12));
      if (i % 3 === 0) leaf(b, S, p, a + 0.3, r * 0.48, 0.037, 0.13, 0.044);
    }
    for (let i = 0; i < 3; i++) {
      const a = i * PHI;
      stemPath(b, B, [polar(root, a, 0.14, 0.012), polar(root, a, 0.063, 0.029), [-0.038, 0.105, 0.024]], 0.019, 0.008);
    }
  });
}
function rockyShrub(frost, tropical = false) {
  const rock = wildNatureFamilies.find((s) => s.temperate.includes('500_29')).geometry();
  return finish((b) => {
    addMesh(
      b,
      rock,
      ([x, y, z]) => [0.83 * x, 0.62 * y, 0.91 * z],
      ([x, y, z]) => norm([x / 0.83, y / 0.62, z / 0.91]),
      (slot, p, n) => (frost && p.some((v) => v[1] > 0.22) && n.some((v) => v[1] > 0.63) ? SNOW : slot),
    );
    const root = [-0.088, 0.018, 0.06],
      base = [0.043, 0.245, 0.067],
      joint = [-0.02, 0.37, 0.025],
      top = [-0.093, 0.522, -0.011];
    stemPath(b, H, [root, base, joint, top], 0.046, 0.009);
    for (let i = 0; i < (tropical ? 12 : 7); i++) {
      const a = i * PHI,
        p = polar(joint, a, 0.095 + 0.13 * sample(i + 3), 0.033 + 0.16 * sample(i + 12));
      branch(b, B, joint, p, 0.017, 0.0026);
      for (let j = 0; j < 4; j++) {
        const q = mix(joint, p, 0.27 + j * 0.202);
        leaf(
          b,
          frost && j % 3 === 0 ? SNOW : i % 3 === 0 ? L : O,
          q,
          a + j * 0.77,
          0.111 + 0.079 * sample(i + j),
          0.065,
          0.044,
          0.036,
        );
      }
    }
  });
}
function finishDesertModel(build) {
  const result = finish(build);
  const { positions, normals, indices } = result;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = -positions[i];
    normals[i] = -normals[i];
  }
  for (let i = 0; i < indices.length; i += 3) {
    const second = indices[i + 1];
    indices[i + 1] = indices[i + 2];
    indices[i + 2] = second;
  }
  const { center } = result.aabb;
  center[0] = -center[0];
  return result;
}

function slopedCactus() {
  const shape = (a, i) => 1 + 0.075 * Math.cos(7 * a + i * 0.13) + 0.045 * Math.sin(3 * a + 0.7);
  const main = [
    [0, 0],
    [0.062, 0.042],
    [0.109, 0.112],
    [0.128, 0.206],
    [0.14, 0.324],
    [0.154, 0.435],
    [0.151, 0.522],
    [0.124, 0.584],
    [0.075, 0.623],
    [0.002, 0.639],
    [0, 0.64],
  ];
  const shoot = [
    [0, 0],
    [0.053, 0.044],
    [0.083, 0.107],
    [0.087, 0.173],
    [0.074, 0.218],
    [0.049, 0.251],
    [0, 0.265],
  ];
  return finishDesertModel((b) => {
    const pads = [
      { profile: main, place: ([x, y, z]) => [x - 0.154 + 0.46 * y + 0.2 * y * y, y + 0.004, z * 0.87] },
      { profile: shoot, place: ([x, y, z]) => [x - 0.114 - 0.28 * y, y + 0.046, z * 0.84 + y * 0.42] },
      { profile: shoot, place: ([x, y, z]) => [x * 0.71 - 0.025 + 0.34 * y, y * 0.69 + 0.109, z * 0.67 - y * 0.45] },
    ];
    for (const [j, { profile, place }] of pads.entries()) {
      const section = new MeshBench();
      turnGardenSurface(section, CACTUS, profile, 42, shape);
      const base = place([0, 0, 0]);
      const ex = sub(place([1, 0, 0]), base);
      const ey = sub(place([0, 1, 0]), base);
      const ez = sub(place([0, 0, 1]), base);
      addMesh(b, section.finish(), place, ([x, y, z]) =>
        norm(add(add(scl(cross(ey, ez), x), scl(cross(ez, ex), y)), scl(cross(ex, ey), z))),
      );
      for (let i = 1; i < profile.length - 2; i++) {
        const [radius, y] = profile[i];
        const count = j === 0 ? 13 : 9;
        for (let k = 0; k < count; k++) {
          const a = ((k + (i % 2) * 0.5) * TAU) / count;
          const ridge = radius * shape(a, i);
          const surface = place([Math.cos(a) * ridge, y, Math.sin(a) * ridge]);
          const normal = norm(sub(surface, place([0, y, 0])));
          const tuft = add(surface, scl(normal, 0.007));
          const rad = 0.0065 + 0.002 * sample(k + 17 * i);
          branch(b, AREOLE, sub(surface, scl(normal, 0.003)), tuft, rad, rad * 0.48, 5);
          const side = norm(cross(normal, [0, 1, 0]));
          for (const spread of [-1, 1]) {
            const distance = 0.009 + 0.008 * sample(k * 13 + i);
            const tip = add(add(tuft, scl(normal, distance)), add(scl(side, 0.008 * spread), [0, 0.008, 0]));
            branch(b, (k + i) % 4 === 1 ? D : AREOLE, tuft, tip, 0.0022, 0.00055, 4);
          }
        }
      }
    }
  });
}

function dryRockShrub() {
  const stone = wildNatureFamilies.find((item) => item.temperate.includes('500_29')).geometry();
  return finishDesertModel((b) => {
    addMesh(
      b,
      stone,
      ([x, y, z]) => [0.322 * x + 0.033 - 0.035 * y, 0.38 * y, 0.42 * z - 0.029],
      ([x, y, z]) => norm([x / 0.322, (y + 0.109 * x) / 0.38, z / 0.42]),
      (_, p, n) => (n[0][1] > 0.42 && p[0][1] > 0.12 ? SLATE_FACE : SLATE),
    );
    const stems = [
      [
        [-0.075, 0.01, 0.145],
        [-0.194, 0.125, 0.17],
        [-0.212, 0.339, 0.123],
        [-0.179, 0.504, 0.08],
        [-0.209, 0.66, 0.056],
      ],
      [
        [0.08, 0.009, 0.16],
        [0.166, 0.172, 0.173],
        [0.243, 0.273, 0.101],
        [0.23, 0.408, 0.055],
        [0.267, 0.495, 0.028],
      ],
      [
        [-0.137, 0.004, -0.084],
        [-0.232, 0.133, -0.073],
        [-0.261, 0.278, -0.094],
        [-0.211, 0.395, -0.145],
      ],
      [
        [0.125, 0.004, -0.16],
        [0.211, 0.115, -0.14],
        [0.157, 0.291, -0.171],
        [0.184, 0.381, -0.143],
      ],
    ];
    stems.forEach((stem, i) => {
      stemPath(b, H, stem, i < 2 ? 0.027 : 0.017, 0.0045);
      stem.slice(1, -1).forEach((joint, k) => {
        const a = 0.32 + i * 1.53 + k * 2.45;
        const fork = polar(joint, a, 0.061 + 0.045 * sample(i * 6 + k), 0.047);
        const tip = polar(fork, a + 0.47, 0.044 + 0.045 * sample(i + k * 5), 0.077);
        const notch = polar(fork, a - 0.72, 0.045, 0.057 + 0.03 * sample(i * 12 + k));
        stemPath(b, k ? B : H, [joint, fork, tip], k ? 0.013 : 0.017, 0.0028);
        branch(b, B, fork, notch, 0.0085, 0.0026, 6);
      });
    });
    stemPath(
      b,
      H,
      [
        [-0.22, 0.104, 0.157],
        [-0.06, 0.021, 0.181],
        [0.105, 0.037, 0.226],
        [0.222, 0.024, 0.25],
      ],
      0.021,
      0.007,
    );
  });
}

export const woodlandPlantModels = {
  meadow,
  existingStump,
  fallen,
  youngPalm,
  broadTropical,
  thornBrush,
  rosette,
  ivyTrunk,
  amberBrush,
  swampWeeper,
  amberBulb,
  narrowAgave,
  verticalReeds,
  floweringScrub,
  crookedLeafCrown,
  rockyShrub,
  slopedCactus,
  dryRockShrub,
};
