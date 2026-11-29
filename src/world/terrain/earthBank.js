const FINISH_REACH = 5.5; // detail fades across the dry approach to the bank
const SOLID_REACH = 2;
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Locate sub-cell intersections with the level sheet. Only the dry strip
// between the two fade limits needs the exact distance to the nearest crossing.
export function bankFinishWeights(depth, width, height, step, waterline, distance = new Float32Array(depth.length)) {
  distance.fill(FINISH_REACH);
  const radius = FINISH_REACH / step;
  const stepSquared = step * step;
  function mark(x, z, dx, dz, a, b) {
    if ((a < waterline) === (b < waterline)) return;
    const t = (waterline - a) / (b - a);
    const cx = x + dx * t, cz = z + dz * t;
    const left = Math.max(0, Math.ceil(cx - radius)), right = Math.min(width - 1, Math.floor(cx + radius));
    const top = Math.max(0, Math.ceil(cz - radius)), bottom = Math.min(height - 1, Math.floor(cz + radius));
    for (let j = top; j <= bottom; j++) {
      const offsetZ = j - cz;
      const zSquared = offsetZ * offsetZ;
      for (let i = left; i <= right; i++) {
        const k = j * width + i;
        const previous = distance[k];
        if (depth[k] > waterline || previous <= SOLID_REACH) continue;
        const offsetX = i - cx;
        const squared = (offsetX * offsetX + zSquared) * stepSquared;
        if (squared >= previous * previous) continue;
        distance[k] = squared <= SOLID_REACH * SOLID_REACH ? SOLID_REACH : step * Math.hypot(offsetX, offsetZ);
      }
    }
  }
  for (let z = 0; z < height; z++) for (let x = 0; x < width; x++) {
    const i = z * width + x;
    if (x + 1 < width) mark(x, z, 1, 0, depth[i], depth[i + 1]);
    if (z + 1 < height) mark(x, z, 0, 1, depth[i], depth[i + width]);
  }
  for (let z = 0; z < height; z++) for (let x = 0; x < width; x++) {
    const i = z * width + x;
    const border = step * Math.min(x, z, width - 1 - x, height - 1 - z);
    distance[i] = smooth(0, 1.0, border) * (depth[i] > waterline ? 1 : 1 - smooth(SOLID_REACH, FINISH_REACH, distance[i]));
  }
  return distance;
}
