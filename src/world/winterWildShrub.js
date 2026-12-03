import { remainingSkin, shrubStudy } from './gardenRemainingPlants.js';
import { MeshBench } from './ships/galleonMesh.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';

const LEAF = 201, LIGHT = 202, STEM = 204, HUSK = 303, SHADE = 304, CREAM = 309, WAX = 314, MAUVE = 315;
export const SHRUB_FROST = 700;
const foliage = [LEAF, LIGHT, SHADE, WAX];
export const winterShrubSlots = [
  ...foliage, STEM, HUSK,
  ...[1, 2, 3].flatMap(level => foliage.map(slot => slot + level * SHRUB_FROST)),
];

export function winterShrubSkin(slot, [red, green, blue] = [-15, -4, 0]) {
  if (slot < SHRUB_FROST) return remainingSkin(slot);
  const strength = Math.floor(slot / SHRUB_FROST), base = remainingSkin(slot % SHRUB_FROST);
  const out = image(base.width), coarse = noiseField(446 + slot, 5, base.width);
  for (let y = 0; y < base.height; y++) {
    for (let x = 0; x < base.width; x++) {
      const offset = (y * base.width + x) * 4;
      const patch = coarse(x, y), edge = Math.sin(x * Math.PI / base.width);
      const amount = Math.max(0, Math.min(.94, [0, .36, .57, .72][strength] + .69 * (patch - .45) + .11 * edge));
      const snow = 213 + 10 * Math.sin(x * 5.2 + y * .93);
      putTexel(out, x, y, blendRgb(base.colors.subarray(offset, offset + 4), [snow + red, snow + green, snow + blue], amount));
    }
  }
  return out;
}

function winterMaterial(slot, points, normals, height) {
  if (slot === MAUVE || slot === CREAM) return WAX + SHRUB_FROST;
  if (!foliage.includes(slot)) return slot;
  const [x, y, z] = points[0].map((value, axis) => (value + points[1][axis] + points[2][axis]) / 3);
  const up = normals.reduce((sum, normal) => sum + normal[1] / Math.hypot(...normal), 0) / 3;
  const patch = .16 * Math.sin(x * 11 + z * 4) + .11 * Math.cos(z * 17 - x * 6);
  const snow = .73 * y / height + .24 * Math.max(0, up) + patch;
  const level = snow > .75 ? 3 : snow > .57 ? 2 : snow > .41 ? 1 : 0;
  return slot + level * SHRUB_FROST;
}

export function winterShrubGeometry(archive, { w, h }) {
  const shrub = shrubStudy(archive, 'hedge');
  const snowReferenceHeight = shrub.aabb.center[1] + shrub.aabb.extent[1];
  return standingShrubGeometry(shrub, archive, { w, h },
    (slot, points, normals) => winterMaterial(slot, points, normals, snowReferenceHeight));
}

export function standingShrubGeometry(shrub, archive, { w, h }, materialFor) {
  const bench = new MeshBench(archive);
  const { center, extent } = shrub.aabb;
  const base = center[1] - extent[1];
  const reach = Math.max(Math.abs(center[0]) + extent[0], Math.abs(center[2]) + extent[2]);
  const sx = w / (2 * reach), sy = h / (2 * extent[1]);
  const point = index => {
    const [x, y, z] = shrub.positions.subarray(index * 3, index * 3 + 3);
    return [x * sx, y * sy - base * sy, z * sx];
  };
  const normal = index => {
    const [x, y, z] = shrub.normals.subarray(index * 3, index * 3 + 3);
    return [x / sx, y / sy, z / sx];
  };
  const uv = index => shrub.uvs.subarray(index * 2, index * 2 + 2);
  for (const [part, { startIndex, primitiveCount }] of shrub.subMeshes.entries()) {
    const material = shrub.slots[part].record;
    for (let i = startIndex; i < startIndex + primitiveCount * 3; i += 3) {
      const [a, b, c] = shrub.indices.subarray(i, i + 3);
      const points = [point(a), point(b), point(c)], normals = [normal(a), normal(b), normal(c)];
      const slot = materialFor(material, points, normals);
      bench.tri(slot, ...points, uv(a), uv(b), uv(c), normals[0], normals);
    }
  }
  return bench.finish();
}
