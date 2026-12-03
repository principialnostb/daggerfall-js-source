import { MeshBench, norm } from './ships/galleonMesh.js';
import { turnGardenSurface } from './approvedGardenProps.js';
import { appendStorageFish, outdoorStorageSkin, STORAGE_FISH_PAINT } from './outdoorStorageProps.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';
import { blendRgb, image, noiseField, putTexel } from './superDungeon/sdPixelKit.js';

const { body, fin, eye, pupil } = STORAGE_FISH_PAINT;
const BOWL = 20,
  LIP = 21,
  STEM = 22,
  EMBER_DARK = 23;
const turn = Math.PI * 2;
const materials = new Map([
  [
    BOWL,
    [
      [48, 33, 22],
      [133, 102, 64],
    ],
  ],
  [
    LIP,
    [
      [65, 47, 30],
      [160, 126, 83],
    ],
  ],
  [
    STEM,
    [
      [35, 29, 25],
      [109, 87, 62],
    ],
  ],
  [
    EMBER_DARK,
    [
      [19, 15, 12],
      [66, 51, 33],
    ],
  ],
]);

function pipeSkin(slot) {
  const [low, high] = materials.get(slot),
    size = 96,
    out = image(size);
  const broad = noiseField(674 + slot, 8, size),
    grit = noiseField(266 + slot, 28, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const fibre = 0.102 * Math.sin(x * 0.81 + y * 0.044 + 2 * broad(x, y));
      const rim = slot === LIP ? 0.07 * Math.sin((Math.PI * y) / size) : 0;
      const wear = grit(x, y) > 0.8 ? -0.08 : 0;
      const value = 0.28 + 0.38 * broad(x, y) + 0.19 * grit(x, y) + fibre + rim + wear;
      putTexel(out, x, y, blendRgb(low, high, value));
    }
  return out;
}

function fishSkin(kind, slot) {
  const original = outdoorStorageSkin(slot);
  if (slot === eye || slot === pupil) return original;
  const colors = original.colors.slice();
  const [low, high] =
    kind === 'blue'
      ? [
          [23, 61, 73],
          [137, 188, 183],
        ]
      : [
          [43, 52, 47],
          [176, 174, 134],
        ];
  const { width, height } = original,
    patches = noiseField(kind === 'blue' ? 902 : 906, 8, width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const luminance = (colors[at] + colors[at + 1] + colors[at + 2]) / 3;
      const u = x / width,
        v = 1 - y / height,
        m = patches(x, y);
      const belly = slot === body ? 0.13 * Math.sin(Math.PI * u) ** 4 : 0;
      const value = 0.1 + luminance / 192 + 0.18 * (m - 0.5) + belly;
      let c = blendRgb(low, high, Math.min(0.99, Math.max(0, value)));
      if (slot === body) {
        const flank = Math.abs(Math.sin(u * turn));
        const gill = Math.abs(v - 0.158 + (flank - 0.53) ** 2 * 0.069);
        if (gill < 0.016 && flank > 0.33) c = c.map((channel) => channel * (0.66 + (0.32 * gill) / 0.016));
        if (kind === 'olive') {
          const olive = Math.max(0, (m - 0.43) * 0.64) * flank;
          c = blendRgb(c, [114, 111, 59], olive);
        }
      }
      colors.set(c, at);
    }
  return { width, height, colors };
}

function append(bench, source, pose) {
  const { x = 0, y = 0, z = 0, angle = 0, standing = true, roll = 0.03, length = 0, depth = 1 } = pose;
  const ca = Math.cos(angle),
    sa = Math.sin(angle),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  const turnPoint = ([px, py, pz]) => [px * ca - pz * sa, py, px * sa + pz * ca];
  const flatten = ([px, py, pz], isNormal) => {
    const u = px * cr - pz * sr,
      v = px * sr + pz * cr;
    return [py - (isNormal ? 0 : length * 0.615), v * (isNormal ? 1 / depth : depth), u];
  };
  const convert = (array, i, isNormal) => {
    const xyz = [array[i * 3], array[i * 3 + 1], array[i * 3 + 2]];
    const rotated = turnPoint(standing ? xyz : flatten(xyz, isNormal));
    return isNormal ? norm(rotated) : [x + rotated[0], y + rotated[1], z + rotated[2]];
  };
  const positions = Array.from({ length: source.positions.length / 3 }, (_, i) => convert(source.positions, i, false));
  const normals = Array.from({ length: source.normals.length / 3 }, (_, i) => convert(source.normals, i, true));
  const lowest = standing ? y : Math.min(...positions.map((p) => p[1]));
  const point = (i) => [positions[i][0], positions[i][1] - lowest + y, positions[i][2]];
  const uv = (i) => [source.uvs[i * 2], source.uvs[i * 2 + 1]];
  for (const [k, part] of source.subMeshes.entries()) {
    const slot = source.slots[k].record;
    for (let i = part.startIndex; i < part.startIndex + part.primitiveCount * 3; i += 3) {
      const [a, b, c] = source.indices.subarray(i, i + 3);
      bench.tri(slot, point(a), point(b), point(c), uv(a), uv(b), uv(c), normals[a], [
        normals[a],
        normals[b],
        normals[c],
      ]);
    }
  }
}

function laidFish(bench, x, y, z, length, width, angle, roll, variant) {
  const source = new MeshBench(bench.archive);
  appendStorageFish(source, [0, 0, 0], [0, length, 0], width, 0, variant);
  append(bench, source.finish(), { x, y, z, angle, standing: false, roll, length, depth: 0.78 });
}

function fishPile(archive) {
  const bench = new MeshBench(archive);
  const individuals = [
    [-0.18, 0, 0.03, 0.69, 0.106, 0.23, 0.17, 0],
    [0.12, 0.004, -0.15, 0.66, 0.095, 2.52, -0.13, 1],
    [0.25, 0.016, 0.15, 0.57, 0.087, -0.42, -0.15, 2],
    [-0.16, 0.038, 0.15, 0.59, 0.094, 2.62, 0.37, 4],
    [0.05, 0.067, -0.052, 0.61, 0.089, 0.46, -0.31, 5],
    [-0.035, 0.103, 0.065, 0.63, 0.096, -0.85, 0.37, 6],
  ];
  for (const spec of individuals) laidFish(bench, ...spec);
  return bench.finish();
}

function singleFish(archive) {
  const bench = new MeshBench(archive);
  laidFish(bench, 0, 0, 0, 0.83, 0.116, 0.01, -0.14, 3);
  return bench.finish();
}

function pipeStem(bench) {
  const controls = [
    [-0.237, 0.172, 0],
    [-0.031, 0.127, 0],
    [0.041, 0.553, 0.01],
    [0.454, 0.533, 0.015],
  ];
  const count = 21,
    sides = 14;
  const centre = (t) => {
    const s = 1 - t,
      w = [s ** 3, 3 * t * s * s, 3 * t * t * s, t ** 3];
    return controls[0].map((_, k) => controls.reduce((v, p, i) => v + p[k] * w[i], 0));
  };
  const axis = (t) => {
    const a = centre(Math.max(0, t - 0.005)),
      b = centre(Math.min(1, t + 0.005));
    return norm([b[0] - a[0], b[1] - a[1], 0]);
  };
  const radial = (t, a) => {
    const d = axis(t);
    return [-d[1] * Math.cos(a), d[0] * Math.cos(a), Math.sin(a)];
  };
  function ring(t, i) {
    const a = (i * turn) / sides,
      p = centre(t),
      n = radial(t, a);
    const radius = 0.052 * (1 - t) + 0.029 * t + 0.007 * Math.exp(-(((t - 0.97) * 33) ** 2));
    const vertical = 0.94 - 0.43 * t ** 3;
    return p.map((v, k) => v + radius * n[k] * (k === 2 ? 1 : vertical));
  }
  for (let j = 0; j < count; j++)
    for (let i = 0; i < sides; i++) {
      const a = j / count,
        b = (j + 1) / count,
        s = i / sides,
        t = (i + 1) / sides;
      const p = ring(a, i),
        q = ring(a, i + 1),
        r = ring(b, i + 1),
        v = ring(b, i);
      const n0 = radial(a, (i * turn) / sides),
        n1 = radial(a, ((i + 1) * turn) / sides);
      const n2 = radial(b, ((i + 1) * turn) / sides),
        n3 = radial(b, (i * turn) / sides);
      bench.tri(STEM, p, q, r, [s, a], [t, a], [t, b], n0, [n0, n1, n2]);
      bench.tri(STEM, p, r, v, [s, a], [t, b], [s, b], n0, [n0, n2, n3]);
    }
  const end = centre(1),
    facing = axis(1);
  const at = (i, t) => {
    const p = ring(1, i);
    return p.map((v, k) => v * t + end[k] * (1 - t));
  };
  for (let i = 0; i < sides; i++) {
    const a = at(i, 1),
      b = at(i + 1, 1),
      c = at(i + 1, 0.49),
      d = at(i, 0.49);
    bench.quad(
      STEM,
      a,
      b,
      c,
      d,
      [
        [0.15, 0],
        [0.82, 0],
        [0.82, 1],
        [0.15, 1],
      ],
      facing,
    );
    const recess = end.map((v, k) => v - facing[k] * 0.006);
    bench.tri(EMBER_DARK, recess, d, c, [0.5, 0.5], [0.12, 0.7], [0.81, 0.7], facing);
  }
}

function pipe(archive) {
  const bowl = new MeshBench(archive),
    rough = (a, j) => 1 + 0.01 * Math.sin(a * 3 + j * 0.24) + 0.008 * Math.cos(a * 5);
  turnGardenSurface(
    bowl,
    BOWL,
    [
      [0, 0],
      [0.082, 0],
      [0.116, 0.016],
      [0.143, 0.055],
      [0.159, 0.103],
      [0.17, 0.165],
      [0.167, 0.229],
      [0.171, 0.283],
      [0.173, 0.322],
    ],
    30,
    rough,
  );
  turnGardenSurface(
    bowl,
    LIP,
    [
      [0.173, 0.322],
      [0.174, 0.338],
      [0.169, 0.349],
      [0.148, 0.354],
      [0.132, 0.347],
      [0.128, 0.332],
    ],
    30,
    rough,
  );
  turnGardenSurface(
    bowl,
    EMBER_DARK,
    [
      [0.128, 0.332],
      [0.128, 0.302],
      [0.117, 0.235],
      [0.103, 0.181],
      [0.073, 0.155],
      [0, 0.149],
    ],
    30,
    rough,
  );
  const bench = new MeshBench(archive);
  append(bench, bowl.finish(), { x: -0.33 });
  pipeStem(bench);
  return bench.finish();
}

function pipePair(archive) {
  const model = pipe(archive),
    bench = new MeshBench(archive);
  append(bench, model, { x: -0.13, z: -0.174, angle: -0.13 });
  append(bench, model, { x: 0.086, z: 0.164, angle: 0.16 });
  return bench.finish();
}

const fishSlots = [body, fin, eye, pupil],
  pipeSlots = [BOWL, LIP, STEM, EMBER_DARK];
const blueFish = { atlas: 248, slots: fishSlots, skin: (slot) => fishSkin('blue', slot) };
const oliveFish = { atlas: 249, slots: fishSlots, skin: (slot) => fishSkin('olive', slot) };
const woodPipe = { atlas: 250, slots: pipeSlots, skin: pipeSkin };
const props = new Map([
  ['211:8', { model: fishPile, paint: blueFish, flat: true }],
  ['211:10', { model: singleFish, paint: oliveFish, flat: true }],
  ['211:24', { model: pipe, paint: woodPipe }],
  ['211:25', { model: pipePair, paint: woodPipe }],
]);

export const isOutdoorFishOrPipe = (record) => props.has(record);
export const isGroundFish = (record) => props.get(record)?.flat === true;
export const outdoorFishAndPipePaints = paintFamily(
  [blueFish, oliveFish, woodPipe].map(({ atlas, slots, skin }) => [atlas, () => gardenCropAtlas(slots, skin)]),
);

export function outdoorFishAndPipeGeometry(archive, record) {
  return props.get(record).model(archive);
}

export function outdoorFishAndPipeSkin(record, slot) {
  return props.get(record).paint.skin(slot);
}

export function buildOutdoorFishOrPipe(archive, record, paintRecord = record) {
  const { flat } = props.get(record);
  const { paint } = props.get(paintRecord);
  return fitGardenCrop(outdoorFishAndPipeGeometry(archive, record), archive, paint.atlas, paint.slots, {
    widthForHeight: flat,
  });
}
