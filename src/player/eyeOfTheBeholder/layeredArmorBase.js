/** Extract the worn pieces before a decoded strip leaves the image worker. */
export function prepareArmorBase(strip, recipe, owned = false) {
  const { width: sw, height: h, data: src } = strip;
  const tiled = recipe.metal.some(Boolean) && sw % recipe.tiles === 0;
  const w = tiled ? sw / recipe.tiles : sw;
  const out = owned && !tiled ? src : new Uint8Array(w * h * 4);
  if (out !== src) {
    for (let y = 0; y < h; y++) out.set(src.subarray(y * sw * 4, (y * sw + w) * 4), y * w * 4);
  }
  const res = { width: w, height: h, data: out };
  if (recipe.clean) dropLoneArt(res);
  if (!tiled) return res;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const rowPixel = (y * sw + x) * 4;
      const mask = rowPixel + w * 4;
      if (!src[mask + 3]) continue;
      const color = (src[mask] << 16) | (src[mask + 1] << 8) | src[mask + 2];
      const slot = color === 0xff0000 ? 0 : color === 0x00ff00 ? 1 : color === 0x0000ff ? 2 : -1;
      const metal = recipe.metal[slot];
      if (!metal) continue;
      let source = rowPixel + recipe.trim[slot] * w * 4;
      if (!src[source + 3]) source = rowPixel + metal * w * 4;
      if (!src[source + 3]) continue;
      const dest = (y * w + x) * 4;
      out[dest] = src[source];
      out[dest + 1] = src[source + 1];
      out[dest + 2] = src[source + 2];
      out[dest + 3] = src[source + 3];
    }
  }
  return res;
}

function dropLoneArt(img) {
  const { width: w, height: h, data: d } = img,
    lone = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!d[(y * w + x) * 4 + 3]) continue;
      let near = false;
      for (let dy = -2; dy <= 2 && !near; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const X = x + dx,
            Y = y + dy;
          if ((dx || dy) && X >= 0 && Y >= 0 && X < w && Y < h && d[(Y * w + X) * 4 + 3]) {
            near = true;
            break;
          }
        }
      if (!near) lone.push((y * w + x) * 4);
    }
  for (const k of lone) d.fill(0, k, k + 4);
}
