// @ts-check
// A block covers adjacent ranges in the depth index buffer. Keeping centre and radius
// extrema separately bounds the same signed-distance expression used for every leaf.
export const SHADOW_CELL_BLOCK = 8;

export function indexShadowCells(spheres, cells, reuse = null) {
  if (cells.length < 4 * SHADOW_CELL_BLOCK) return null;
  const blocks = Math.ceil(cells.length / SHADOW_CELL_BLOCK);
  const bounds = reuse?.length === (blocks + 1) * 8 ? reuse : new Float32Array((blocks + 1) * 8);
  let previousEnd = cells[0].startIndex;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (cell.startIndex !== previousEnd) return null;
    previousEnd = cell.startIndex + cell.primitiveCount * 3;
    const group = Math.floor(i / SHADOW_CELL_BLOCK) * 8;
    for (let axis = 0; axis < 4; axis++) {
      const value = spheres[i * 4 + axis];
      if (!Number.isFinite(value)) return null;
      if (i % SHADOW_CELL_BLOCK === 0) bounds[group + axis] = bounds[group + 4 + axis] = value;
      else {
        bounds[group + axis] = Math.min(bounds[group + axis], value);
        bounds[group + 4 + axis] = Math.max(bounds[group + 4 + axis], value);
      }
    }
  }
  const root = blocks * 8;
  bounds.set(bounds.subarray(0, 8), root);
  for (let o = 8; o < root; o += 8) for (let a = 0; a < 4; a++) {
    bounds[root + a] = Math.min(bounds[root + a], bounds[o + a]);
    bounds[root + a + 4] = Math.max(bounds[root + a + 4], bounds[o + a + 4]);
  }
  return bounds;
}

// -1: every cell fails one plane. 1: every cell passes all planes. 0: test each cell.
export function shadowCellBlockSide(planes, bounds, block) {
  const mask = blockPlanes(planes, bounds, block);
  return mask < 0 ? -1 : mask === 0 ? 1 : 0;
}

function blockPlanes(planes, bounds, block) {
  const o = block * 8;
  let mask = 0;
  for (let p = 0; p < 24; p += 4) {
    const x = planes[p], y = planes[p + 1], z = planes[p + 2], d = planes[p + 3];
    const loX = x >= 0 ? o : o + 4, loY = y >= 0 ? o + 1 : o + 5, loZ = z >= 0 ? o + 2 : o + 6;
    const hiX = x >= 0 ? o + 4 : o, hiY = y >= 0 ? o + 5 : o + 1, hiZ = z >= 0 ? o + 6 : o + 2;
    if (x * bounds[hiX] + y * bounds[hiY] + z * bounds[hiZ] + d < -bounds[o + 7]) return -1;
    if (x * bounds[loX] + y * bounds[loY] + z * bounds[loZ] + d < -bounds[o + 3]) mask |= 1 << (p / 4);
  }
  return mask;
}

export function visibleShadowRuns(planes, cells, spheres, bounds, out) {
  let pairs = 0, culled = 0, lastEnd = -1;
  const rootMask = blockPlanes(planes, bounds, bounds.length / 8 - 1);
  const scan = rootMask <= 0 || (rootMask & (rootMask - 1)) === 0;
  const stride = scan ? cells.length : SHADOW_CELL_BLOCK;
  for (let begin = 0; begin < cells.length; begin += stride) {
    const end = Math.min(begin + stride, cells.length);
    const mask = scan ? rootMask : blockPlanes(planes, bounds, begin / SHADOW_CELL_BLOCK);
    if (mask < 0) { culled += end - begin; continue; }
    if (mask === 0) {
      const first = cells[begin].startIndex, last = cells[end - 1];
      if (first !== lastEnd) { out.ranges[pairs] = first; pairs += 2; }
      lastEnd = last.startIndex + last.primitiveCount * 3;
      out.ranges[pairs - 1] = lastEnd;
      continue;
    }
    const p = (31 - Math.clz32(mask & -mask)) * 4;
    const x = planes[p], y = planes[p + 1], z = planes[p + 2], d = planes[p + 3];
    const rest = mask & (mask - 1);
    for (let i = begin; i < end; i++) {
      const j = i * 4;
      const cx = spheres[j], cy = spheres[j + 1], cz = spheres[j + 2], r = spheres[j + 3];
      if (x * cx + y * cy + z * cz + d < -r || (rest && outsideAny(planes, rest, cx, cy, cz, r))) { culled++; continue; }
      const cell = cells[i], first = cell.startIndex;
      if (first !== lastEnd) { out.ranges[pairs] = first; pairs += 2; }
      lastEnd = first + cell.primitiveCount * 3;
      out.ranges[pairs - 1] = lastEnd;
    }
  }
  out.length = pairs;
  out.culled = culled;
}

function outsideAny(planes, mask, x, y, z, r) {
  for (let bits = mask; bits; bits &= bits - 1) {
    const p = (31 - Math.clz32(bits & -bits)) * 4;
    if (planes[p] * x + planes[p + 1] * y + planes[p + 2] * z + planes[p + 3] < -r) return true;
  }
  return false;
}
