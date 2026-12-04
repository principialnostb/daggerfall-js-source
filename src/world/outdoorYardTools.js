import { MeshBench, prism, rope } from './ships/galleonMesh.js';
import { turnGardenSurface } from './approvedGardenProps.js';
import { WORKSHOP_WOOD, workshopWoodPaints } from './dungeonWorkshopWood.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';
import { blendRgb, image, noiseField, putTexel, rng } from './superDungeon/sdPixelKit.js';

const WOOD = 0,
  WORN_WOOD = 1,
  DARK_WOOD = 2,
  END_GRAIN = 3,
  IRON = 4,
  WORN_IRON = 5,
  STRAW = 6,
  STRAW_DARK = 7,
  CORD = 8,
  CLOTH = 9;
const turn = Math.PI * 2,
  golden = 2.39996323;
const { beam, endGrain } = WORKSHOP_WOOD;
const wood = new Map(workshopWoodPaints.recipes);
const palette = new Map([
  [
    IRON,
    [
      [36, 39, 39],
      [102, 111, 113],
    ],
  ],
  [
    WORN_IRON,
    [
      [43, 53, 56],
      [139, 145, 143],
    ],
  ],
  [
    STRAW,
    [
      [86, 59, 26],
      [207, 168, 96],
    ],
  ],
  [
    STRAW_DARK,
    [
      [65, 47, 26],
      [160, 128, 66],
    ],
  ],
  [
    CORD,
    [
      [66, 47, 24],
      [140, 108, 58],
    ],
  ],
  [
    CLOTH,
    [
      [24, 26, 26],
      [69, 69, 62],
    ],
  ],
]);
const interpolate = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);

export function outdoorYardToolSkin(slot) {
  if (slot <= END_GRAIN) {
    const source = wood.get(slot === END_GRAIN ? endGrain : beam)();
    const colors = source.colors.slice();
    const tint = [
      [0.98, 1.02, 1],
      [1.08, 1.08, 0.97],
      [0.77, 0.81, 0.81],
      [1, 0.99, 0.92],
    ][slot];
    for (let y = 0; y < source.height; y++)
      for (let x = 0; x < source.width; x++) {
        const to = (y * source.width + x) * 4;
        const from = slot === END_GRAIN ? to : (x * source.width + y) * 4;
        for (let j = 0; j < 3; j++) colors[to + j] = source.colors[from + j] * tint[j];
      }
    const out = { ...source, colors };
    return out;
  }
  const [low, high] = palette.get(slot),
    size = 96,
    out = image(size);
  const broad = noiseField(73 + slot, 7, size),
    fine = noiseField(425 + slot, 25, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let b = 0.26 + 0.36 * broad(x, y) + 0.26 * fine(x, y);
      if (slot === STRAW || slot === STRAW_DARK) b += 0.11 * Math.cos(1.7 * x + 0.24 * Math.sin(y * 0.37));
      if (slot === CORD) b += 0.16 * Math.sin(x * 1.8 - y * 0.59) + 0.06 * Math.cos(y * 2.35);
      if (slot === IRON || slot === WORN_IRON) b += 0.092 * Math.sin(x * 0.45 + y * 0.063) + 0.07 * Math.cos(y * 0.65);
      if (slot === CLOTH) b += 0.08 * Math.sin(x * 2.4) * Math.cos(y * 2.12);
      putTexel(out, x, y, blendRgb(low, high, Math.max(0, Math.min(1, b))));
    }
  return out;
}

function binding(bench, middle, rx, rz, loops, spacing, r) {
  const points = Array.from({ length: Math.round(loops * 24) + 1 }, (_, i) => {
    const a = (turn * i) / 24;
    return [middle[0] + rx * Math.cos(a), middle[1] + (spacing * i) / 24, middle[2] + rz * Math.sin(a)];
  });
  rope(bench, CORD, points, r, { sides: 5, tileV: 0.8 });
}

function broom(archive) {
  const bench = new MeshBench(archive),
    random = rng(21410);
  const crown = [-0.106, 0.371, 0.008];
  const handle = [
    [-0.124, 0.32, 0.011],
    [-0.103, 0.464, 0.009],
    [0.008, 0.866, -0.006],
    [0.12, 1.278, -0.029],
    [0.173, 1.574, -0.052],
  ];
  const radii = [0.017, 0.02, 0.019, 0.016, 0.014];
  for (let i = 0; i < handle.length - 1; i++)
    prism(bench, WORN_WOOD, handle[i], handle[i + 1], radii[i], radii[i + 1], 9, {
      smooth: true,
      caps: [i === 0, i === handle.length - 2],
      capRec: END_GRAIN,
    });
  for (let i = 0; i < 70; i++) {
    const a = i * golden,
      r = Math.sqrt((i + 0.4) / 70),
      ca = Math.cos(a),
      sa = Math.sin(a);
    const neck = [crown[0] + ca * r * 0.044, 0.401 + random() * 0.049, crown[2] + sa * r * 0.037];
    const mid = [-0.143 + ca * r * 0.075, 0.239 + random() * 0.037, sa * r * 0.049];
    const end = [
      -0.194 + ca * r * (0.086 + random() * 0.045),
      i === 0 ? 0 : 0.011 + random() * 0.082,
      sa * r * (0.062 + random() * 0.025),
    ];
    const rad = 0.004 + random() * 0.0033,
      slot = i % 4 ? STRAW : STRAW_DARK;
    prism(bench, slot, neck, mid, rad * 0.81, rad, 4, { smooth: true, caps: [false, false] });
    prism(bench, slot, mid, end, rad, rad * 0.34, 4, { smooth: true, caps: [false, true] });
  }
  binding(bench, [-0.115, 0.383, 0.007], 0.057, 0.045, 2.4, 0.013, 0.008);
  binding(bench, [-0.131, 0.343, 0.003], 0.065, 0.05, 1.45, 0.013, 0.006);
  return bench.finish();
}

function appendYardVessel(bench, { radius, height, sides, baseRatio, tall = false }) {
  const edge = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
  const sections = tall
    ? [
        [0, 0.86],
        [0.07, 0.882],
        [0.44, 0.992],
        [0.6, 1],
        [0.93, 0.941],
        [1, 0.929],
      ]
    : [
        [0, baseRatio],
        [0.07, baseRatio + 0.025],
        [0.54, 0.929],
        [0.91, 1],
        [1, 0.995],
      ];
  const thickness = tall ? 0.02 : 0.029;
  for (let i = 0; i < sides; i++) {
    const a = ((i - 0.477) * turn) / sides,
      b = ((i + 0.477) * turn) / sides,
      mid = (i * turn) / sides;
    const normal = [Math.cos(mid), 0, Math.sin(mid)];
    const slot = i % 7 === 1 ? WORN_WOOD : i % 5 === 1 ? DARK_WOOD : WOOD;
    for (let j = 0; j < sections.length - 1; j++) {
      const [y0, r0] = sections[j],
        [y1, r1] = sections[j + 1];
      const y = y0 * height,
        h = y1 * height,
        r = r0 * radius,
        s = r1 * radius;
      bench.quad(
        slot,
        edge(a, r, y),
        edge(b, r, y),
        edge(b, s, h),
        edge(a, s, h),
        [
          [0.16, y0],
          [0.82, y0],
          [0.82, y1],
          [0.16, y1],
        ],
        normal,
      );
      bench.quad(
        slot,
        edge(a, r - thickness, y),
        edge(a, s - thickness, h),
        edge(b, s - thickness, h),
        edge(b, r - thickness, y),
        [
          [0.16, y0],
          [0.16, y1],
          [0.82, y1],
          [0.82, y0],
        ],
        normal.map((x) => -x),
      );
    }
    const rim = sections.at(-1)[1] * radius;
    bench.quad(
      END_GRAIN,
      edge(a, rim - thickness, height),
      edge(a, rim, height),
      edge(b, rim, height),
      edge(b, rim - thickness, height),
      [
        [0.24, 0.22],
        [0.69, 0.22],
        [0.69, 0.71],
        [0.24, 0.71],
      ],
      [0, 1, 0],
    );
  }
  const bottomRadius = radius * baseRatio;
  turnGardenSurface(
    bench,
    DARK_WOOD,
    [
      [0, 0.003],
      [bottomRadius, 0.003],
      [bottomRadius, 0.017],
      [0, 0.017],
    ],
    sides * 2,
  );
}

function appendYardBand(bench, y, r, h, light = false) {
  const slot = light ? WORN_IRON : IRON;
  turnGardenSurface(
    bench,
    slot,
    [
      [r - 0.004, y],
      [r + 0.003, y + 0.006],
      [r + 0.004, y + h - 0.006],
      [r, y + h],
    ],
    32,
    (a) => 1 + 0.004 * Math.sin(a * 7),
  );
}

function bucketEar(bench, a, r, y) {
  const ca = Math.cos(a),
    sa = Math.sin(a),
    sides = 18;
  const point = (i, outer, back) => {
    const t = (i * turn) / sides;
    const w = Math.cos(t) * (outer ? 0.061 : 0.027),
      lift = Math.sin(t) * (outer ? 0.063 : 0.027);
    const liftDown = outer ? Math.max(0, -Math.sin(t)) * 0.082 : 0;
    const depth = r + (back ? -0.021 : 0.014);
    return [ca * depth - sa * w, y + lift - liftDown, sa * depth + ca * w];
  };
  for (let i = 0; i < sides; i++) {
    const a0 = point(i, true, false),
      a1 = point(i + 1, true, false);
    const b0 = point(i, false, false),
      b1 = point(i + 1, false, false);
    const c0 = point(i, true, true),
      c1 = point(i + 1, true, true);
    const d0 = point(i, false, true),
      d1 = point(i + 1, false, true);
    const t = (i * turn) / sides;
    const uv = [
      [0.12, 0.88],
      [0.86, 0.88],
      [0.86, 0.18],
      [0.12, 0.18],
    ];
    bench.quad(WORN_WOOD, a0, a1, b1, b0, uv, [ca, 0, sa]);
    bench.quad(DARK_WOOD, c0, c1, d1, d0, uv, [-ca, 0, -sa]);
    bench.quad(END_GRAIN, a0, a1, c1, c0, uv, [-sa * Math.cos(t), Math.sin(t), ca * Math.cos(t)]);
    bench.quad(DARK_WOOD, b0, b1, d1, d0, uv, [sa * Math.cos(t), -Math.sin(t), -ca * Math.cos(t)]);
  }
}

function bucket(archive) {
  const bench = new MeshBench(archive);
  const radius = 0.299,
    height = 0.53,
    earY = 0.606;
  appendYardVessel(bench, { radius, height, sides: 16, baseRatio: 0.757 });
  appendYardBand(bench, 0.074, 0.25, 0.036);
  appendYardBand(bench, 0.43, 0.301, 0.039);
  const a = 0.31,
    ca = Math.cos(a),
    sa = Math.sin(a);
  for (const angle of [a, a + Math.PI]) bucketEar(bench, angle, radius, earY);
  const bail = Array.from({ length: 39 }, (_, i) => {
    const angle = (Math.PI * i) / 38,
      r = 0.304 * Math.cos(angle),
      dr = 0.322 * Math.sin(angle);
    return [ca * r + sa * dr, earY - 0.261 * Math.sin(angle), sa * r - ca * dr];
  });
  rope(bench, WORN_IRON, bail, 0.014, { sides: 8, tileV: 0.72 });
  return bench.finish();
}

function tripod(archive) {
  const bench = new MeshBench(archive);
  const legs = [
    [
      [-0.276, 0.002, -0.145],
      [-0.155, 0.635, -0.086],
      [-0.039, 1.305, 0.026],
      [0.041, 1.683, 0.08],
    ],
    [
      [0.28, 0, -0.106],
      [0.153, 0.615, -0.052],
      [0.036, 1.316, 0.015],
      [-0.056, 1.614, 0.025],
    ],
    [
      [-0.023, 0.019, 0.317],
      [-0.001, 0.593, 0.201],
      [0.012, 1.296, 0.057],
      [0.033, 1.65, -0.073],
    ],
  ];
  for (const [i, leg] of legs.entries()) {
    const radii = [0.017, 0.023, 0.021, 0.014];
    for (let k = 0; k < leg.length - 1; k++) {
      prism(bench, i === 2 ? DARK_WOOD : WOOD, leg[k], leg[k + 1], radii[k], radii[k + 1], 7, {
        smooth: true,
        caps: [k === 0, k === leg.length - 2],
        capRec: END_GRAIN,
      });
    }
  }
  binding(bench, [0.006, 1.279, 0.024], 0.066, 0.057, 3.2, 0.015, 0.008);
  const edges = [
    [0.005, 1.26, 0.025],
    [0.025, 1.037, 0.032],
    [0.052, 0.762, 0.048],
    [0.096, 0.454, 0.047],
  ];
  for (let j = 0; j < edges.length - 1; j++) {
    const p0 = edges[j],
      p1 = edges[j + 1],
      w0 = 0.022 + j * 0.035,
      w1 = w0 + 0.036;
    const left = (p, w) => [p[0] - w, p[1], p[2] - 0.019];
    const right = (p, w) => [p[0] + w, p[1] + 0.026, p[2] + 0.012];
    const a = left(p0, w0),
      b = right(p0, w0),
      c = right(p1, w1),
      d = left(p1, w1);
    const ridge0 = interpolate(a, b, 0.55),
      ridge1 = interpolate(d, c, 0.55);
    ridge0[2] -= 0.021 + j * 0.017;
    ridge1[2] -= 0.037 + j * 0.015;
    for (const sign of [-1, 1]) {
      bench.quad(
        CLOTH,
        a,
        ridge0,
        ridge1,
        d,
        [
          [0.1, 0.19],
          [0.59, 0.19],
          [0.59, 0.81],
          [0.1, 0.81],
        ],
        [-0.37, 0, sign],
      );
      bench.quad(
        CLOTH,
        ridge0,
        b,
        c,
        ridge1,
        [
          [0.59, 0.19],
          [0.94, 0.19],
          [0.94, 0.81],
          [0.59, 0.81],
        ],
        [0.44, 0, sign],
      );
    }
  }
  return bench.finish();
}

function broomHolder(archive) {
  const bench = new MeshBench(archive),
    radius = 0.149,
    height = 0.638;
  appendYardVessel(bench, { radius, height, sides: 15, baseRatio: 0.866, tall: true });
  appendYardBand(bench, 0.174, 0.144, 0.034);
  appendYardBand(bench, 0.493, 0.152, 0.036, true);
  appendYardBand(bench, 0.61, 0.141, 0.029);

  const brush = broom(archive);
  const brushTop = 0.452,
    chamberFloor = 0.023,
    brushEnd = 0.624,
    handleEnd = 1.077;
  const k0 = (brushEnd - chamberFloor) / brushTop;
  const k1 = (handleEnd - brushEnd) / (brush.aabb.center[1] + brush.aabb.extent[1] - brushTop);
  const sx = 0.55,
    sz = 0.74;
  function uprightPosition(i) {
    const [x, y, z] = brush.positions.subarray(i * 3, i * 3 + 3);
    const h = y <= brushTop ? chamberFloor + y * k0 : brushEnd + (y - brushTop) * k1;
    return [(x + 0.113 - 0.19 * (y - 0.37)) * sx, h, z * sz];
  }
  const upright = Array.from({ length: brush.positions.length / 3 }, (_, i) => uprightPosition(i));
  let shaftEdge = -Infinity;
  for (let i = 0; i < brush.indices.length; i += 3) {
    const [a, b, c] = brush.indices.subarray(i, i + 3);
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const p = upright[u],
        q = upright[v];
      if (p[1] < height === q[1] < height) continue;
      shaftEdge = Math.max(shaftEdge, p[0] + ((q[0] - p[0]) * (height - p[1])) / (q[1] - p[1]));
    }
  }
  const insideRim = (radius * 0.929 - 0.02) * Math.cos((0.954 * Math.PI) / 15);
  // Place the shaft's outside edge against the inner face of the straight stave at the rim.
  const contactOffset = insideRim - shaftEdge,
    baseOffset = -0.02;
  const lean = (contactOffset - baseOffset) / (height - chamberFloor);
  function position(i) {
    const [x, h, z] = upright[i];
    return [x + baseOffset + lean * (h - chamberFloor), h, z];
  }
  function normal(i) {
    const [x, y, z] = brush.normals.subarray(i * 3, i * 3 + 3);
    const k = brush.positions[i * 3 + 1] <= brushTop ? k0 : k1;
    return [x / sx, (y + 0.19 * x) / k - (lean * x) / sx, z / sz];
  }
  const uv = (i) => [brush.uvs[i * 2], brush.uvs[i * 2 + 1]];
  for (const [j, part] of brush.subMeshes.entries()) {
    for (let i = part.startIndex; i < part.startIndex + part.primitiveCount * 3; i += 3) {
      const [a, b, c] = brush.indices.subarray(i, i + 3),
        normals = [normal(a), normal(b), normal(c)];
      bench.tri(brush.slots[j].record, position(a), position(b), position(c), uv(a), uv(b), uv(c), normals[0], normals);
    }
  }
  return bench.finish();
}

const props = new Map([
  [
    '214:5',
    {
      model: broomHolder,
      atlas: 254,
      slots: [WOOD, WORN_WOOD, DARK_WOOD, END_GRAIN, IRON, WORN_IRON, STRAW, STRAW_DARK, CORD],
    },
  ],
  ['214:10', { model: broom, atlas: 251, slots: [WORN_WOOD, END_GRAIN, STRAW, STRAW_DARK, CORD] }],
  ['200:19', { model: bucket, atlas: 252, slots: [WOOD, WORN_WOOD, DARK_WOOD, END_GRAIN, IRON, WORN_IRON] }],
  ['211:13', { model: tripod, atlas: 253, slots: [WOOD, DARK_WOOD, END_GRAIN, CLOTH, CORD] }],
]);

export const isOutdoorYardTool = (record) => props.has(record);
export const outdoorYardToolPaints = paintFamily(
  [...props.values()].map(({ atlas, slots }) => [atlas, () => gardenCropAtlas(slots, outdoorYardToolSkin)]),
);

export function outdoorYardToolGeometry(archive, record) {
  return props.get(record).model(archive);
}

export function buildOutdoorYardTool(archive, record) {
  const { atlas, slots } = props.get(record);
  return fitGardenCrop(outdoorYardToolGeometry(archive, record), archive, atlas, slots);
}
