// Nature placements arrive in map-row order. Keep that original EBO order:
// consecutive groups may be removed from either end with one indexed draw.
const GROUP_SIZE = 16;
const BOUNDS_STRIDE = 6;

export function farTreeRanges(vertices, count) {
  if (count < GROUP_SIZE * 2) return null;
  const groups = Math.ceil(count / GROUP_SIZE);
  const bounds = new Float32Array(groups * BOUNDS_STRIDE);
  let scale = 0, extent = 0;
  for (let group = 0; group < groups; group++) {
    const first = group * GROUP_SIZE, end = Math.min(first + GROUP_SIZE, count);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let tree = first; tree < end; tree++) {
      // Read the uploaded Float32 values, including per-tree corner scale.
      const base = tree * 20;
      const x = vertices[base], y = vertices[base + 1], z = vertices[base + 2];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      scale = Math.max(scale, 2 * Math.abs(vertices[base + 3]));
    }
    const b = group * BOUNDS_STRIDE;
    bounds[b] = minX; bounds[b + 1] = minY; bounds[b + 2] = minZ;
    bounds[b + 3] = maxX; bounds[b + 4] = maxY; bounds[b + 5] = maxZ;
    extent = Math.max(extent, -minX, -minY, -minZ, maxX, maxY, maxZ);
  }
  return Number.isFinite(extent + scale) ? { bounds, groups, count, extent, scale } : null;
}

// BB_VS bottom-anchors the quad. Bound its width, height and both wind laws
// for the supplied (possibly non-unit) camera axes and any shader phase.
export function farTreeFrame(right, up, wind, windfall, view, out) {
  const rightLength = Math.max(1, Math.hypot(right[0], right[1], right[2]));
  const classic = 0.00195 * Math.hypot(wind?.[0] ?? 0, wind?.[1] ?? 0);
  const heading = Math.hypot(windfall?.[4] ?? 0, windfall?.[5] ?? 0);
  const amplitudes = Math.abs(windfall?.[0] ?? 0) + Math.abs(windfall?.[1] ?? 0);
  out[0] = rightLength * 0.5;
  out[1] = Math.hypot(up[0], up[1], up[2]);
  out[2] = Math.max(classic, heading * (0.15 + 0.85 * rightLength ** 2) * amplitudes * 1.200001);
  out[3] = Math.abs(view[12]) + Math.abs(view[13]) + Math.abs(view[14]);
  return out;
}

function outside(bounds, offset, planes, origin, radius) {
  for (let p = 0; p < 16; p += 4) {
    // Furthest point of all the group's roots along this side plane.
    const nx = planes[p], ny = planes[p + 1], nz = planes[p + 2];
    const x = bounds[offset + (nx < 0 ? 0 : 3)] + origin[0];
    const y = bounds[offset + (ny < 0 ? 1 : 4)] + origin[1];
    const z = bounds[offset + (nz < 0 ? 2 : 5)] + origin[2];
    if (nx * x + ny * y + nz * z + planes[p + 3] < -radius) return true;
  }
  return false;
}

// out is [first quad, exclusive end], reused by the caller. An interior hole
// deliberately stays in the range, preserving both ordering and draw count.
export function farTreeSpan(ranges, planes, origin, width, height, sway, frame, out) {
  let lo = 0, hi = ranges.groups;
  const reach = ranges.scale * (Math.abs(width) * frame[0]
    + Math.abs(height) * (frame[1] + Math.max(0, sway) * frame[2]));
  // Guard the Float32 world, matrix and normalized plane operations even
  // when large local positions and the floating origin nearly cancel.
  const magnitude = ranges.extent + frame[3] + Math.abs(origin[0]) + Math.abs(origin[1]) + Math.abs(origin[2]);
  const radius = reach + 0.01 + (reach + magnitude) * 0.00002;
  if (Number.isFinite(radius)) {
    while (lo < hi && outside(ranges.bounds, lo * BOUNDS_STRIDE, planes, origin, radius)) lo++;
    while (hi > lo && outside(ranges.bounds, (hi - 1) * BOUNDS_STRIDE, planes, origin, radius)) hi--;
  }
  out[0] = Math.min(lo * GROUP_SIZE, ranges.count);
  out[1] = Math.min(hi * GROUP_SIZE, ranges.count);
  return out;
}
