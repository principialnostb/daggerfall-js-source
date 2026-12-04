import { MeshBench, box, prism, norm, sub } from './ships/galleonMesh.js';
import { turnGardenSurface } from './approvedGardenProps.js';
import { outdoorProduceProps } from './outdoorProduceProps.js';
import { outdoorFishAndPipeGeometry, outdoorFishAndPipeSkin } from './outdoorFishAndPipes.js';
import { tableWoodPaint } from './timberTableFinish.js';
import { parseNif } from '../formats/morrowind/mwNifFile.js';
import { flattenNif } from '../formats/morrowind/mwNifMesh.js';
import { correctTexturePath, decodeTextureImage } from '../formats/morrowind/mwTexture.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';
import { furnishingSkin } from './marketMiscProps.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';

const roof = 810,
  lime = 811,
  boardFace = 812,
  blue = 814,
  silver = 815,
  honey = 816,
  gold = 817,
  timber = 818,
  slate = 820,
  roofEdge = 821,
  leather = 822;
const paints = new Map([
  [leather, [[49, 34, 27], [128, 93, 67]]],
  [
    roof,
    [
      [27, 38, 40],
      [76, 80, 72],
    ],
  ],
  [
    lime,
    [
      [116, 87, 56],
      [207, 176, 127],
    ],
  ],
  [
    blue,
    [
      [28, 95, 97],
      [124, 201, 202],
    ],
  ],
  [
    silver,
    [
      [71, 91, 94],
      [182, 191, 181],
    ],
  ],
  [
    honey,
    [
      [111, 76, 23],
      [217, 171, 75],
    ],
  ],
  [
    gold,
    [
      [132, 81, 19],
      [250, 203, 94],
    ],
  ],
  [
    slate,
    [
      [31, 40, 43],
      [100, 110, 108],
    ],
  ],
  [
    roofEdge,
    [
      [36, 44, 44],
      [112, 110, 91],
    ],
  ],
]);
const prepared = new Map();
const armor = 'steel_plate_helm';
const quadUv = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

function skin(slot) {
  if (slot === timber) return tableWoodPaint(8);
  if (slot === boardFace) return plaquePaint();
  if (prepared.has(slot)) return prepared.get(slot);
  if (!paints.has(slot)) return furnishingSkin(slot);
  const size = 96,
    tile = image(size, size);
  const metal = [gold, honey, silver, blue, slate].includes(slot);
  const fine = noiseField(slot, 30, size);
  const broad = noiseField(slot + 83, 4, size, size, 12);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const row = Math.floor(y / 16);
      const shingle = y % 16 < 2 || (x + (row % 2) * 12) % 24 === 0;
      const lay = slot === roof ? (shingle ? -0.29 : 0.08) : 0;
      let t = 0.54 + (fine(x, y) - 0.5) * (metal ? 0.14 : 0.45) + (broad(x, y) - 0.5) * (metal ? 0.18 : 0.39) + lay;
      if (metal && slot !== blue) t += 0.24 * Math.exp(-(((y + x * 0.32 - 56) / 22) ** 2)) - 0.09;
      putTexel(tile, x, y, blendRgb(...paints.get(slot), Math.max(0, Math.min(1, t))));
    }
  }
  prepared.set(slot, tile);
  return tile;
}

const at = (data, i, size) => Array.from(data.subarray(i * size, (i + 1) * size));
function reuse(bench, mesh, point, normal, material = (slot) => slot) {
  for (const [j, span] of mesh.subMeshes.entries()) {
    const slot = material(mesh.slots[j].record);
    if (slot == null) continue;
    for (let i = span.startIndex; i < span.startIndex + span.primitiveCount * 3; i += 3) {
      const ids = at(mesh.indices, i / 3, 3);
      const points = ids.map((id) => point(at(mesh.positions, id, 3)));
      const normals = ids.map((id) => normal(at(mesh.normals, id, 3)));
      const uv = ids.map((id) => at(mesh.uvs, id, 2));
      bench.tri(slot, ...points, ...uv, normals[0], normals);
    }
  }
}

function placed(bench, mesh, center, stretch, angle, material) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const rotate = ([x, y, z]) => [x * c - z * s, y, x * s + z * c];
  const point = (p) => rotate(p.map((n, i) => n * stretch[i])).map((n, i) => n + center[i]);
  reuse(bench, mesh, point, (n) => norm(rotate(n.map((v, i) => v / stretch[i]))), material);
}

function beam(b, slot, a, end, width, depth = width) {
  const dir = sub(end, a);
  const side = norm([-dir[1], dir[0], 0]);
  box(
    b,
    slot,
    a.map((v, i) => (v + end[i]) / 2),
    [Math.hypot(...dir) / 2, width, depth],
    { axes: [norm(dir), side, [0, 0, 1]] },
  );
}

function pipes(b) {
  const model = outdoorFishAndPipeGeometry(211, '211:24');
  for (const [x0, z0, angle, height, size] of [
    [-0.18, -0.082, 0.25, 0, 0.77],
    [-0.01, 0.13, -0.51, 0.018, 0.69],
  ]) {
    const remap = (x) => (x + 0.38 + Math.max(0, x + 0.22) * 0.95) * size;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const turn = ([x, y, z]) => [x * c - z * s, y, x * s + z * c];
    reuse(
      b,
      model,
      ([x, y, z]) => {
        const [u, v, w] = turn([remap(x), y * 0.38, z * size * 0.71]);
        return [u + x0, v + height, w + z0];
      },
      ([x, y, z]) => norm(turn([x / size, y / 0.38, z / (size * 0.71)])),
    );
  }
}

function cottage(b) {
  function wing(p, w, d, h, rise) {
    const [x, z] = p,
      face = z - d;
    box(b, lime, [x, h / 2 + 0.035, z], [w, h / 2, d]);
    box(b, roofEdge, [x, 0.032, z], [w + 0.009, 0.032, d + 0.008]);
    for (const sign of [-1, 1]) {
      const wall = z + sign * d;
      const wallSide = [0, 0, sign];
      const peak = [x, h + rise, wall],
        left = [x - w, h + 0.027, wall],
        right = [x + w, h + 0.027, wall];
      b.tri(lime, left, right, peak, [0, 1], [1, 1], [0.5, 0], wallSide);
      const f = wall + sign * 0.01;
      for (const edge of [-1, 1]) {
        box(b, timber, [x + edge * (w - 0.007), h / 2 + 0.035, f], [0.014, h / 2, 0.012]);
        beam(b, timber, [x + w * edge, h + 0.029, f], [x, h + rise, f], 0.013, 0.011);
      }
      box(b, timber, [x, h + 0.024, f], [w, 0.011, 0.012]);
      box(b, timber, [x, h * 0.53, f], [w, 0.011, 0.012]);
      box(b, timber, [x, h + rise * 0.48, f], [0.012, rise * 0.42, 0.01]);
    }
    for (const sign of [-1, 1]) {
      const eaveX = x + sign * (w + 0.027),
        eaveY = h + 0.014,
        ridgeY = h + rise + 0.022;
      const a = [eaveX, eaveY, z - d - 0.03],
        e = [eaveX, eaveY, z + d + 0.03];
      const c = [x, ridgeY, z + d + 0.031],
        j = [x, ridgeY, z - d - 0.031];
      b.quad(
        roof,
        a,
        e,
        c,
        j,
        [
          [0, 1],
          [1, 1],
          [1, 0],
          [0, 0],
        ],
        [sign, 1, 0],
      );
      const lower = (q) => [q[0], q[1] - 0.025, q[2]];
      b.quad(roofEdge, a, e, lower(e), lower(a), quadUv, [sign, 0, 0]);
      b.quad(roofEdge, a, j, lower(j), lower(a), quadUv, [0, 0, -1]);
      b.quad(roofEdge, c, e, lower(e), lower(c), quadUv, [0, 0, 1]);
      box(b, timber, [x + sign * (w + 0.01), h * 0.52, z], [0.012, 0.012, d]);
    }
    box(b, timber, [x, h * 0.25 + 0.039, face - 0.01], [0.043, h * 0.25, 0.014]);
    box(b, roof, [x, h * 0.75 + 0.017, face - 0.013], [0.043, 0.027, 0.011]);
    box(b, timber, [x, h * 0.75 + 0.017, face - 0.027], [0.007, 0.027, 0.005]);
  }
  wing([-0.215, -0.02], 0.21, 0.18, 0.38, 0.21);
  wing([0.194, 0.034], 0.215, 0.191, 0.31, 0.194);
  box(b, roofEdge, [-0.26, 0.565, 0.05], [0.039, 0.102, 0.035]);
  box(b, timber, [-0.26, 0.666, 0.05], [0.048, 0.011, 0.044]);
}

function plaquePaint() {
  const wood = tableWoodPaint(7);
  const stroke = (u, v, [x, y], [a, b]) => {
    const dx = a - x,
      dy = b - y;
    const t = Math.max(0, Math.min(1, ((u - x) * dx + (v - y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(u - x - dx * t, v - y - dy * t);
  };
  const border = [
    [
      [0.1, 0.14],
      [0.9, 0.14],
    ],
    [
      [0.9, 0.14],
      [0.9, 0.86],
    ],
    [
      [0.9, 0.86],
      [0.1, 0.86],
    ],
    [
      [0.1, 0.86],
      [0.1, 0.14],
    ],
  ];
  const marks = [
    [
      [0.23, 0.32],
      [0.27, 0.64],
    ],
    [
      [0.27, 0.64],
      [0.36, 0.45],
    ],
    [
      [0.26, 0.49],
      [0.36, 0.37],
    ],
    [
      [0.43, 0.34],
      [0.43, 0.65],
    ],
    [
      [0.43, 0.34],
      [0.54, 0.43],
    ],
    [
      [0.54, 0.43],
      [0.43, 0.54],
    ],
    [
      [0.49, 0.49],
      [0.56, 0.65],
    ],
    [
      [0.63, 0.65],
      [0.63, 0.35],
    ],
    [
      [0.63, 0.35],
      [0.75, 0.65],
    ],
    [
      [0.75, 0.65],
      [0.75, 0.34],
    ],
  ];
  for (let y = 0; y < wood.height; y++)
    for (let x = 0; x < wood.width; x++) {
      const u = x / (wood.width - 1),
        v = y / (wood.height - 1);
      const outer = border.some(([a, b]) => stroke(u, v, a, b) < 0.009);
      const cut = marks.some(([a, b]) => stroke(u, v, a, b) < 0.014);
      const rim = marks.some(([a, b]) => stroke(u, v - 0.017, a, b) < 0.014);
      const i = (y * wood.width + x) * 4;
      const shade = cut ? 0.48 : rim ? 1.18 : outer ? 0.6 : 0.91;
      const tint = Math.max(0, 0.16 - Math.min(u, v, 1 - u, 1 - v)) * 1.6;
      for (let k = 0; k < 3; k++) wood.colors[i + k] = wood.colors[i + k] * shade * (1 - tint) + [65, 79, 44][k] * tint;
    }
  return wood;
}

function plaque(b) {
  const outline = [
    [-0.42, -0.22],
    [-0.37, -0.26],
    [0.365, -0.26],
    [0.425, -0.213],
    [0.422, 0.21],
    [0.376, 0.25],
    [-0.363, 0.257],
    [-0.43, 0.212],
  ];
  const lower = outline.map(([x, z]) => [x * 0.99, 0, z * 0.985]);
  const shoulder = outline.map(([x, z], i) => [x, 0.055 + 0.003 * Math.cos(i * 2.33), z]);
  const face = outline.map(([x, z], i) => [x * 0.962, 0.075 + 0.002 * Math.sin(i), z * 0.94]);
  const uv = ([x, , z]) => [(x + 0.425) / 0.85, (z + 0.26) / 0.52];
  b.poly(boardFace, face, face.map(uv), [0, 1, 0]);
  b.poly(timber, lower, lower.map(uv), [0, -1, 0]);
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    const n = [outline[i][0] + outline[j][0], 0, outline[i][1] + outline[j][1]];
    b.quad(timber, lower[i], lower[j], shoulder[j], shoulder[i], quadUv, n);
    b.quad(timber, shoulder[i], shoulder[j], face[j], face[i], quadUv, [n[0], 0.5, n[2]]);
  }
}

function placeImported(b, shapes, width, offset, angle, axis = ([x, y, z]) => [x, z, -y]) {
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const shape of shapes) {
    for (let v = 0; v < shape.positions.length / 3; v++) {
      axis(at(shape.positions, v, 3)).forEach((value, k) => {
        min[k] = Math.min(min[k], value);
        max[k] = Math.max(max[k], value);
      });
    }
  }
  const span = max.map((v, k) => v - min[k]);
  const scale = width / Math.max(span[0], span[2]);
  const center = min.map((v, k) => v + (k === 1 ? 0 : span[k] / 2));
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const rotate = ([x, y, z]) => [x * c - z * s, y, x * s + z * c];
  const point = (p) => rotate(axis(p).map((v, k) => (v - center[k]) * scale)).map((v, k) => v + offset[k]);
  for (const shape of shapes) reuse(b, shape, point, (n) => rotate(axis(n)));
  return span[1] * scale;
}

function bStamp(b, slot, [x, y, z], w, d) {
  const points = [
    [x - w, y, z],
    [x, y, z - d],
    [x + w, y, z],
    [x, y, z + d],
  ];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      c = points[(i + 1) % points.length];
    prism(b, slot, a, c, 0.004, 0.004, 5);
  }
  prism(b, slot, [x, y - 0.003, z], [x, y + 0.006, z], 0.025, 0.016, 4);
}

function mace(b) {
  const y = 0.132;
  prism(b, timber, [-0.39, y, 0], [0.475, y, 0], 0.043, 0.03, 12, { smooth: true });
  prism(b, leather, [0.041, y, 0], [0.447, y, 0], 0.035, 0.037, 12, { smooth: true });
  for (let i = 0; i < 12; i++) {
    const x = 0.101 + i * 0.027;
    prism(b, 754, [x, y, 0], [x + 0.009, y, 0], 0.037, 0.037, 12, { smooth: true });
  }
  prism(b, slate, [-0.457, y, 0], [-0.207, y, 0], 0.084, 0.079, 9);
  for (const x of [-0.422, -0.333, -0.235]) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5 + (x === -0.333 ? 0.1 : 0)) * Math.PI * 2;
      const point = (r) => [x, y + Math.cos(a) * r, Math.sin(a) * r];
      prism(b, 755, point(0.063), point(0.151), 0.038, 0.004, 4);
    }
  }
  prism(b, slate, [0.448, y, 0], [0.483, y, 0], 0.044, 0.035, 10);
}

function ingot(b, metal) {
  const rings = [
    [0, 0.89, 0.88],
    [0.036, 1, 1],
    [0.154, 0.87, 0.82],
    [0.191, 0.78, 0.72],
  ];
  const corners = [
    [-0.43, -0.192],
    [-0.35, -0.27],
    [0.365, -0.27],
    [0.45, -0.184],
    [0.45, 0.186],
    [0.37, 0.26],
    [-0.35, 0.261],
    [-0.45, 0.18],
  ];
  const ring = ([y, sx, sz]) => corners.map(([x, z], i) => [x * sx, y + 0.005 * Math.sin(i * 2), z * sz]);
  const all = rings.map(ring);
  for (let j = 1; j < all.length; j++)
    for (let i = 0; i < corners.length; i++) {
      const k = (i + 1) % corners.length;
      const face = [all[j - 1][i], all[j - 1][k], all[j][k], all[j][i]];
      const [x, z] = corners[i].map((n, a) => n + corners[k][a]);
      b.quad(metal, ...face, quadUv, [x, 0.28, z]);
    }
  for (const [v, n] of [
    [all[0], [0, -1, 0]],
    [all.at(-1), [0, 1, 0]],
  ]) {
    b.poly(
      metal,
      v,
      v.map(([x, , z]) => [x + 0.5, z + 0.5]),
      n,
    );
  }
  bStamp(b, metal === gold ? honey : 758, [0.029, 0.197, 0.008], 0.115, 0.075);
}

function ring(b) {
  turnGardenSurface(
    b,
    honey,
    [
      [0.31, 0.047],
      [0.36, 0.051],
      [0.375, 0.075],
      [0.365, 0.211],
      [0.33, 0.247],
      [0.301, 0.246],
      [0.285, 0.217],
      [0.289, 0.079],
      [0.31, 0.047],
    ],
    38,
  );
  for (const y of [0.058, 0.226]) {
    turnGardenSurface(
      b,
      gold,
      [
        [0.352, y - 0.014],
        [0.379, y - 0.009],
        [0.386, y + 0.003],
        [0.379, y + 0.018],
        [0.354, y + 0.023],
      ],
      38,
    );
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const center = [0.364 * Math.cos(a), 0.144, 0.364 * Math.sin(a)];
    for (const y of [-0.032, 0.032]) {
      prism(
        b,
        gold,
        [center[0], center[1] + y, center[2]],
        [center[0] * 1.025, center[1] + y, center[2] * 1.025],
        0.014,
        0.011,
        6,
      );
    }
  }
}

function stone(b, [x, y, z], sx = 1, sy = 1, sz = 1, metal = true) {
  const outer = [
    [-0.27, -0.22],
    [-0.11, -0.39],
    [0.16, -0.35],
    [0.29, -0.12],
    [0.208, 0.24],
    [0.053, 0.32],
    [-0.16, 0.22],
    [-0.235, 0.02],
  ];
  const rim = (a, s, h) => [x + a[0] * sx * s, y + h * sy, z + a[1] * sz * s];
  const table = outer.map((p) => rim(p, 0.53, 0.22));
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    const a = rim(outer[i], 1, 0.111),
      c = rim(outer[j], 1, 0.111);
    const face = [a, c, table[j], table[i]];
    const facing = norm([outer[i][0] + outer[j][0], 0.29, outer[i][1] + outer[j][1]]);
    const uv = quadUv.map(([u, v]) => [(i + u) / outer.length, v * 0.75]);
    b.quad(i % 3 === 0 ? 757 : blue, ...face, uv, facing);
    b.quad(metal ? honey : blue, rim(outer[i], 0.83, 0.013), rim(outer[j], 0.83, 0.013), c, a, quadUv, [
      facing[0],
      0,
      facing[2],
    ]);
  }
  b.poly(
    blue,
    table,
    table.map(([u, , v]) => [0.5 + (u - x) / sx, 0.5 + (v - z) / sz]),
    [0, 1, 0],
  );
  if (metal) {
    b.poly(
      honey,
      outer.map((p) => rim(p, 0.83, 0.013)),
      outer.map(() => [0.4, 0.4]),
      [0, -1, 0],
    );
    prism(b, honey, [x, y + 0.054 * sy, z - 0.32 * sz], [x, y + 0.072 * sy, z - 0.47 * sz], 0.043 * sx, 0.036 * sx, 10);
    for (const p of [outer[0], outer[3], outer[5], outer[7]]) {
      prism(b, gold, rim(p, 0.95, 0.071), rim(p, 0.85, 0.166), 0.026 * sx, 0.018 * sx, 8);
    }
  }
}

function loot(b, books, coins) {
  let top = 0;
  for (const [i, book] of books.entries()) {
    const [length, x, z, angle] = [
      [0.66, -0.075, -0.04, -0.14],
      [0.55, -0.035, -0.015, 0.12],
      [0.45, 0.006, -0.021, -0.23],
    ][i];
    top += placeImported(b, book, length, [x, top, z], angle, ([x, y, z]) => [y, z, x]);
  }
  stone(b, [0.045, top, -0.041], 0.27, 0.34, 0.27, false);
  placed(b, coins, [0.19, 0.003, 0.156], [0.67, 0.23, 0.62], 0.19, (slot) => (slot === 4 ? 4 : null));
  const p = (a) => [-0.22 + 0.224 * Math.cos(a), 0.024, -0.012 + 0.29 * Math.sin(a)];
  for (let i = 0; i < 18; i++) {
    const a = 0.92 + (i / 18) * 1.98,
      z = 0.92 + ((i + 1) / 18) * 1.98;
    prism(b, 5, p(a), p(z), 0.012, 0.012, 8, { smooth: true, caps: [false, false] });
  }
}

function softenSack(mesh) {
  const sums = new Map(),
    slotIndex = mesh.slots.findIndex(({ record }) => record === 631);
  const { startIndex, primitiveCount } = mesh.subMeshes[slotIndex];
  const vertices = mesh.indices.subarray(startIndex, startIndex + primitiveCount * 3);
  const keyOf = (i) =>
    at(mesh.positions, i, 3)
      .map((v) => v.toFixed(5))
      .join(',');
  for (const i of vertices) {
    const key = keyOf(i),
      n = at(mesh.normals, i, 3);
    const group = sums.get(key) ?? [0, 0, 0];
    n.forEach((v, k) => (group[k] += v));
    sums.set(key, group);
  }
  for (const i of vertices) {
    const n = at(mesh.normals, i, 3),
      avg = norm(sums.get(keyOf(i)));
    mesh.normals.set(norm(n.map((v, k) => 0.3 * v + 0.7 * avg[k])), i * 3);
  }
  return mesh;
}

const grain = new Map(outdoorProduceProps).get('10024:2');
const sackSlots = grain.paint.slots.slice(-3);
const commonPaint = { record: 265, slots: [...paints.keys(), timber, boardFace, 754, 755, 757, 758], skin };
const pipePaint = {
  record: 266, slots: [20, 21, 22, 23], skin: slot => outdoorFishAndPipeSkin('211:24', slot),
};
const sackPaint = {
  record: 267, slots: sackSlots, skin(slot) {
    const base = grain.paint.skin(slot);
    const offsets = slot === sackSlots[1] ? [21, 12, 4, 0] : [55, 37, 24, 0];
    return { ...base, colors: Uint8ClampedArray.from(base.colors, (value, i) => value + offsets[i % 4]) };
  },
};

const meshOf = (model) => (archive) => {
  const b = new MeshBench(archive);
  model(b);
  return b.finish();
};

// Authored flat records are keyed independently of the dungeon's loot appearances.
export const marketRareProps = [
  ['205:18', {
    model: meshOf(b => placed(b, softenSack(grain.model(205)), [0,0,0], [1,0.79,1.04], 0)),
    paint: sackPaint, flat: true,
  }],
  ['211:23', {model: meshOf(pipes), paint: pipePaint, flat: true}],
  ['211:38', {model: meshOf(cottage), paint: commonPaint}],
  ['209:11', {model: meshOf(plaque), paint: commonPaint, flat: true}],
  ['207:6', {model: meshOf(mace), paint: commonPaint, flat: true}],
  ['216:4', {model: meshOf(b => ingot(b, gold)), paint: commonPaint, flat: true}],
  ['216:5', {model: meshOf(b => ingot(b, silver)), paint: commonPaint, flat: true}],
  ['216:16', {model: meshOf(b => stone(b, [0,0,0], 0.74, 0.98, 1.05)), paint: commonPaint, flat: true}],
  ['216:21', {model: meshOf(ring), paint: commonPaint, flat: true}],
];

const nifProps = new Map([
  ['207:12', { files: [armor + '_open'], bundled: true }],
  ['207:13', { files: ['a/a_steel_pauldron_gnd'], flat: true }],
  ['216:40', { files: ['m/text_quarto_04', 'm/text_quarto_02', 'm/text_quarto_01'], flat: true }],
]);
export const rareMarketNif = (id) => nifProps.get(id);

export async function buildRareMarketNif(archive, material, id, archives) {
  const { buildTreasureModel, TreasurePaintBank } = await import('./treasureModel.js');
  const { files, bundled, flat } = nifProps.get(id);
  const texturePaths = new Map(), textures = new Map(), bank = new TreasurePaintBank();
  async function load(path) {
    const source = archives.find((arc) => arc.has(path));
    const bytes = await source?.load(path);
    if (!bytes) throw new Error('Missing furnishing asset ' + path);
    return bytes;
  }
  async function texture(path) {
    const file = correctTexturePath(path, (key) => archives.some((arc) => arc.has(key)));
    if (!file) throw new Error('Missing furnishing texture ' + path);
    if (!texturePaths.has(file)) {
      const record = 830 + texturePaths.size;
      texturePaths.set(file, (async () => {
        const { width, height, rgba } = decodeTextureImage(file, await load(file), { levels: 1 }).mips[0];
        const colors = bundled ? rgba.map((value, i) => i % 4 === 3 ? value : 0.8 * value) : rgba;
        textures.set(record, { width, height, colors });
        return record;
      })());
    }
    return texturePaths.get(file);
  }
  const sources = await Promise.all(files.map(async (file) => {
    const shapes = flattenNif(parseNif(await load('meshes/' + file + '.nif')));
    return Promise.all(shapes.map(async (shape) => ({
      ...shape,
      slots: [{ record: await texture(shape.material.textureFile) }],
      subMeshes: [{ startIndex: 0, primitiveCount: shape.indices.length / 3 }],
    })));
  }));
  const b = new MeshBench(archive);
  if (id === '216:40') loot(b, sources, buildTreasureModel(0));
  else if (id === '207:13') placeImported(b, sources[0], 0.72, [0,0,0], -0.25);
  else for (const shape of sources[0]) {
    reuse(b, shape, ([x,y,z]) => [x,0.89*z,-y], ([x,y,z]) => norm([x,z/0.89,-y]));
  }
  const raw = b.finish();
  const slots = raw.slots.map(({ record }) => record);
  const options = { columns: Math.min(6, slots.length), widthForHeight: flat };
  const paint = gardenCropAtlas(slots, slot => textures.get(slot) ?? (slot < 10 ? bank.get(slot) : skin(slot)), options.columns);
  return { mesh: fitGardenCrop(raw, archive, material, slots, options), paint };
}

