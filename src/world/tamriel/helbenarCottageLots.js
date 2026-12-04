import { transformPoint } from '../mat4.js';
import { NAV_CELL } from '../city/cityNavigation.js';

export function isHelbenarCottage(placed, block) {
  return (
    placed.modelIdNum === 205 &&
    block.blockName === 'RESIAS06.RMB' &&
    (placed.recordIndex === 4 || placed.recordIndex === 5)
  );
}

// The door and the paired street windows share the 205's inset south wall.
// In the native mesh the door's left jamb is x=-6.85, the last window ends
// at x=-1.00 and both stand at z=-.80. Keep that landing accessible from
// the lane, including on the other, slightly rotated placement.
const landing = [
  [-7.6, -3.1],
  [-0.7, -3.1],
  [-0.7, -0.7],
  [-7.6, -0.7],
];

export function cottageLandingCells(blocks, width) {
  const cells = new Set();
  for (const block of blocks) {
    for (const placed of block.layout?.models ?? []) {
      if (!isHelbenarCottage(placed, block)) continue;
      const points = landing.map(([x, z]) => transformPoint(placed.matrix, x, 0, z));
      const xs = points.map((p) => Math.floor((block.originX + p[0]) / NAV_CELL));
      const zs = points.map((p) => Math.floor((block.originZ + p[2]) / NAV_CELL));
      for (let z = Math.min(...zs); z <= Math.max(...zs); z++)
        for (let x = Math.min(...xs); x <= Math.max(...xs); x++) cells.add(z * width + x);
    }
  }
  return cells;
}
