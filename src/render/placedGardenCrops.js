import { isGardenCabbage, buildGardenCabbage } from '../world/gardenCabbage.js';
import { isGardenCereal, buildGardenCereal } from '../world/gardenCereal.js';
import { isFloweringCrop, buildFloweringCrop } from '../world/gardenFloweringCrops.js';
import { herbCropRecord, buildHerbCrop } from '../world/gardenHerbCrops.js';
import { templeCropRecord, buildTempleCrop } from '../world/gardenTempleCrops.js';
import { remainingPlantRecord, buildRemainingGardenCrop } from '../world/gardenRemainingPlants.js';
import { TREASURE_ART } from '../world/treasureModel.js';
import { StaticBatchBuilder } from './staticBatch.js';
import { trs } from '../world/mat4.js';
import { sphereInPlanes } from './bounds.js';

const CELL = 8, NEAR = 22, RELEASE = 34;
const MAX_RESIDENT_CELLS = 128;
export const MAX_CROP_UPLOADS_PER_PASS = 6;
const templates = new Map();
const templateBuilders = new Map([
  [3, buildFloweringCrop], [4, buildFloweringCrop], [7, buildFloweringCrop], [8, buildFloweringCrop],
  [12, buildHerbCrop], [15, buildHerbCrop], [18, buildGardenCabbage], [19, buildGardenCereal], [21, buildGardenCereal],
  [13, buildTempleCrop], [14, buildTempleCrop], [16, buildTempleCrop], [17, buildTempleCrop],
]);
const residentCells = new WeakMap();
const materialKey = (archive, record) => `${archive}_${record}`;

function cropRecord(archive, record) {
  if (isGardenCabbage(archive, record)) return 18;
  if (isGardenCereal(archive, record) || isFloweringCrop(archive, record)) return record;
  return herbCropRecord(archive, record) ?? templeCropRecord(archive, record) ?? remainingPlantRecord(archive, record);
}

/** Close crop meshes share the same small spatial groups as their fallback flats. */
export function cropFlatKey(archive, record, x, z, key = materialKey(archive, record)) {
  return cropRecord(archive, record) === null ? key : `${key}_${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`;
}

export function gardenCropAt(archive, record, centers) {
  const crop = cropRecord(archive, record);
  if (crop === null || !centers.length) return null;
  const [x, y, z] = centers[0];
  let minX = x, maxX = x, minY = y, maxY = y, minZ = z, maxZ = z;
  for (const [px, py, pz] of centers) {
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    minZ = Math.min(minZ, pz); maxZ = Math.max(maxZ, pz);
  }
  // Large unsplit groups from callers outside the exterior pipeline keep their flat.
  if (maxX - minX > CELL || maxZ - minZ > CELL) return null;
  return { crop, centers, x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2,
    radius: Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2, mesh: null };
}

function templateFor(record) {
  if (templates.has(record)) return templates.get(record);
  const build = templateBuilders.get(record) ?? buildRemainingGardenCrop;
  const template = build(TREASURE_ART, record);
  templates.set(record, template);
  return template;
}

function cropCellMesh(patch, { w, h }) {
  const template = templateFor(patch.crop);
  const builder = new StaticBatchBuilder();
  for (const [x, y, z] of patch.centers) {
    const seed = (Math.imul(Math.round(x * 29), 73856093) ^ Math.imul(Math.round(z * 29), 19349663)) >>> 0;
    const gain = .91 + (seed >>> 24) / 255 * .18;
    builder.add(template, trs(x - patch.x, y - patch.y, z - patch.z, 0, seed % 360, 0, w * gain, h * gain, w * gain), materialKey);
  }
  return { ...builder.finish(), pixelKind: 'landscape', pixelBlockScale: 1 };
}

export function releaseGardenCrop(renderer, patch, releaseModel) {
  if (!patch.mesh) return;
  residentCells.get(renderer)?.delete(patch);
  releaseModel(renderer, patch);
  patch.mesh = null;
}

export function drawGardenCrop(renderer, batch, patch, planes, acquireModel, releaseModel, allowUpload) {
  const [ox, oy, oz] = batch.origin ?? [0, 0, 0];
  const x = ox + patch.x, y = oy + patch.y, z = oz + patch.z;
  const [cx, cy, cz] = renderer._camPos ?? [x, y, z];
  const { w, h } = batch.size;
  const distance = Math.hypot(x - cx, y - cy, z - cz);
  if (distance > RELEASE + patch.radius) releaseGardenCrop(renderer, patch, releaseModel);
  if (distance > NEAR + patch.radius) return false;
  if (planes && !sphereInPlanes(planes, x, y, z, patch.radius + Math.hypot(w, h))) return true;
  if (!patch.mesh && !allowUpload()) return false;
  let resident = residentCells.get(renderer);
  if (!resident) residentCells.set(renderer, resident = new Set());
  if (patch.mesh) resident.delete(patch);
  else if (resident.size >= MAX_RESIDENT_CELLS) releaseGardenCrop(renderer, resident.values().next().value, releaseModel);
  patch.mesh ??= acquireModel(renderer, patch, null, cropCellMesh(patch, batch.size));
  resident.add(patch);
  renderer.drawMesh(patch.mesh, trs(x, y, z, 0, 0, 0, 1, 1, 1));
  return true;
}
