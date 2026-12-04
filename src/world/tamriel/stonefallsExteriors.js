import { hash32 } from '../blockHash.js';
import { buildStonefallsExterior, buildStonefallsPaintExterior } from './stonefallsGeometry.js';
import { installStonefallsMaterials, STONEFALLS_ARCHIVE, STONEFALLS_FINISH_COUNT } from './stonefallsMaterials.js';

const BASE = 9_200_000;
const NATIVE_LIMIT = 10_000;

/** Repeated copies of an ARCH3D house cycle through every finish before repeating.
 * RMB coordinates and placement order keep a lot's finish stable across streamed visits. */
export function stonefallsFinishPlan(px, py, blocks) {
  const plan = new Map(), counts = new Map();
  for (const block of [...blocks].sort((a, b) => a.y - b.y || a.x - b.x)) {
    for (const placed of block.layout.models) {
      const id = placed.modelIdNum;
      if (!Number.isInteger(placed.recordIndex) || !Number.isInteger(id) || id < 0 || id >= NATIVE_LIMIT) continue;
      const n = counts.get(id) ?? 0;
      const seed = hash32(px, py, id);
      const step = seed & 1 ? 1 : STONEFALLS_FINISH_COUNT - 1;
      plan.set(placed, (seed % STONEFALLS_FINISH_COUNT + n * step) % STONEFALLS_FINISH_COUNT);
      counts.set(id, n + 1);
    }
  }
  return plan;
}

// The static batch keeps its CPU inputs for season changes. Bound the extra
// cache across visits and never reuse a shape from a different ARENA2 source.
const shapes = new Map();
const paintShapes = new WeakMap();
export function stonefallsPaintExterior(native) {
  if (!paintShapes.has(native)) {
    const model = buildStonefallsPaintExterior(native);
    paintShapes.set(native, model && { id: 9_300_000 + native.modelIdNum, model });
  }
  return paintShapes.get(native);
}

export function stonefallsExterior(native, variant) {
  const id = BASE + native.modelIdNum * STONEFALLS_FINISH_COUNT + variant;
  const last = shapes.get(id);
  const value = last?.native === native ? last : { id, native, model: buildStonefallsExterior(native, { variant }) };
  shapes.delete(id);
  shapes.set(id, value);
  if (shapes.size > 24) shapes.delete(shapes.keys().next().value);
  return value;
}

/** Keep the family's pictures on the pixel for its static batch and the
 * individually drawn facades that the home painter can change. */
export async function holdStonefallsPictures(model, held, getTexture, uploadRecord) {
  if (!held.size) {
    installStonefallsMaterials();
    await getTexture(STONEFALLS_ARCHIVE);
  }
  for (const sm of model.subMeshes) {
    if (sm.textureArchive !== STONEFALLS_ARCHIVE || held.has(sm.textureRecord)) continue;
    uploadRecord(STONEFALLS_ARCHIVE, sm.textureRecord, { opaque: true });
    held.add(sm.textureRecord);
  }
}
