import { hash32 } from '../blockHash.js';
import { isStonefallsMasonryFence, stonefallsMasonryFence } from './stonefallsBoundaryWall.js';
import { isStonefallsTimberFence, stonefallsTimberFence } from './stonefallsTimberFence.js';

const shapes = new WeakMap();
export const isStonefallsFence = (id) => isStonefallsTimberFence(id) || isStonefallsMasonryFence(id);

// Use the original block placement for the finish. Streaming and the world's
// floating origin can move the drawing matrix while this fence is on screen.
export function stonefallsFence(placed, native, px, py) {
  const id = placed.modelIdNum;
  const pose = placed.matrix;
  const timber = isStonefallsTimberFence(id);
  // Neighbouring rubble pieces use the same local stone even across a block
  // boundary. Separate timber lengths can expose different grain and knots.
  const variation = timber
    ? hash32(px, py, id, Math.round(pose[12] * 100), Math.round(pose[14] * 100)) % 4
    : hash32(px, py) % 3;
  let variants = shapes.get(native);
  if (!variants) {
    variants = new Map();
    shapes.set(native, variants);
  }
  if (!variants.has(variation)) {
    const model = timber
      ? stonefallsTimberFence(id, native, variation)
      : stonefallsMasonryFence(id, native, variation);
    variants.set(variation, model && { id: 9_400_000 + id * 4 + variation, model });
  }
  return variants.get(variation);
}
