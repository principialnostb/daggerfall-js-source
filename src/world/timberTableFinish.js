import { WATERSIDE_ARCHIVE } from './townWatersideArt.js';
import { blendRgb, image, noiseField, putTexel } from './superDungeon/sdPixelKit.js';

const tableIds = new Set([41108, 41109, 41112, 41121]);
const TOP = 7,
  FRAME = 8;
const width = 256,
  height = 128;
const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));

export const isTimberTable = (id) => tableIds.has(id);

export function tableWoodPaint(record) {
  const top = record === TOP,
    tile = image(width, height);
  const fibers = noiseField(4417, 9, width, height, 45);
  const clouds = noiseField(4421, 7, width, height, 12);
  const wear = noiseField(4426, 25, width, height, 32);
  const [dark, light] = top
    ? [
        [84, 55, 33],
        [190, 143, 92],
      ]
    : [
        [62, 40, 25],
        [155, 113, 71],
      ];
  const knots = [
    [0.24, 9],
    [0.69, 24],
    [0.43, 13],
    [0.82, 20],
  ];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = x / width,
        v = y / height;
      const board = y >> 5,
        row = y & 31;
      const [ku, ky] = knots[board],
        dx = (u - ku) * width,
        dy = row - ky;
      const knot = Math.exp(-((dx * dx) / 420 + (dy * dy) / 55));
      const bend =
        1.9 * Math.sin(u * 7.3 + board * 1.7) + 1.1 * Math.sin(u * 19.8 + board) + 6.4 * knot * Math.tanh(dy / 5);
      const longGrain = 0.075 * Math.sin((y + bend) * 2.45) + 0.055 * Math.sin((y + bend) * 0.79 + u * 4);
      const knotGrain = 0.19 * knot * Math.cos(Math.hypot(dx * 0.33, dy) * 1.55);
      const boardTone = top ? [0.027, -0.04, 0.068, -0.015][board] : 0;
      let value =
        0.46 +
        0.25 * (clouds(x, y) - 0.5) +
        0.33 * (fibers(x, y) - 0.5) +
        0.105 * (wear(x, y) - 0.5) +
        longGrain +
        knotGrain +
        boardTone -
        0.35 * knot;
      if (top) {
        if (row === 0) value *= 0.53 + 0.22 * wear(x, y);
        if (row === 1 || row === 31) value += row === 1 ? 0.13 : -0.095;
        const rub = Math.min(u, 1 - u, v, 1 - v);
        if (rub < 0.025) value += 0.15 * (1 - rub / 0.025);
      }
      putTexel(tile, x, y, blendRgb(dark, light, clamp(value)));
    }
  return tile;
}

export const tableWoodEntries = () =>
  [TOP, FRAME].map((record) => ({
    archive: WATERSIDE_ARCHIVE,
    record,
    standIn: true,
    fileName: 'table-wood-' + record,
    build: () => {
      const { width, height, colors } = tableWoodPaint(record);
      return { width, height, data: colors };
    },
  }));

export function refinishTimberTable(id, model) {
  if (!isTimberTable(id)) return model;
  const { positions: p, normals: n, indices, subMeshes } = model;
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const axis = i % 3;
    low[axis] = Math.min(low[axis], p[i]);
    high[axis] = Math.max(high[axis], p[i]);
  }
  const span = high.map((value, i) => value - low[i]),
    uvs = model.uvs.slice();
  const fitted = subMeshes.map((sub) => {
    const group = indices.subarray(sub.startIndex, sub.startIndex + 3 * sub.primitiveCount);
    const top = group.length > 0 && n[group[0] * 3 + 1] > 0.8;
    for (let i = 0; i < group.length; i += 3) {
      const corners = group.subarray(i, i + 3);
      const ys = Array.from(corners, (j) => p[j * 3 + 1]);
      const leg = Math.max(...ys) - Math.min(...ys) > 0.3 * span[1];
      for (const j of corners) {
        const ax = j * 3,
          nx = n[ax],
          x = (p[ax] - low[0]) / span[0],
          y = (p[ax + 1] - low[1]) / span[1],
          z = (p[ax + 2] - low[2]) / span[2];
        const horizontal = Math.abs(nx) > 0.6 ? z : x;
        uvs[2 * j] = top ? x : leg ? y : horizontal;
        uvs[2 * j + 1] = top ? z : leg ? horizontal * 3.4 : y;
      }
    }
    return { ...sub, textureArchive: WATERSIDE_ARCHIVE, textureRecord: top ? TOP : FRAME };
  });
  return { ...model, uvs, subMeshes: fitted };
}
