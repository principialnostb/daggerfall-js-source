import { localAabb } from './frustum.js';

export function meshPixelFootprint(positions, { area = .035, minScale = .2, maxScale = 1 } = {}) {
  const box = localAabb(positions);
  return {
    bounds: {
      center: box.slice(0, 3).map((lo, i) => (lo + box[i + 3]) / 2),
      extent: box.slice(0, 3).map((lo, i) => (box[i + 3] - lo) / 2),
    },
    area, minScale, maxScale,
  };
}
