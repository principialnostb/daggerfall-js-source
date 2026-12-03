const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const spread = (x, lo, hi) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const HUES = 36;

function hueBin(r, g, b, max, chroma) {
  if (!chroma) return 0;
  const sector = (max === r ? g - b : max === g ? b - r : r - g) / chroma;
  return (((max === r ? 0 : max === g ? 12 : 24) + Math.round(sector * 6)) + HUES) % HUES;
}

function clothMask({ rgba, width, height }, plainCloth, deepClothShadows) {
  const size = width * height;
  const hues = new Uint8Array(size);
  const chroma = new Uint8Array(size);
  const shades = new Uint8Array(size);
  const colors = new Uint32Array(HUES);
  let visible = 0, neutral = 0;
  for (let p = 0, i = 0; p < size; p++, i += 4) {
    if (rgba[i + 3] <= 16) continue;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], max = Math.max(r, g, b);
    const c = max - Math.min(r, g, b);
    chroma[p] = c;
    hues[p] = hueBin(r, g, b, max, c);
    shades[p] = Math.round(luma(r, g, b));
    if (rgba[i + 3] < 128) continue;
    visible++;
    if (c <= 12) neutral++;
    if (c >= 16) colors[hues[p]]++;
  }
  const mask = new Uint8Array(size);
  let main = 0, most = 0;
  for (let h = 0; h < HUES; h++) {
    const count = colors[h] + colors[(h + 1) % HUES] + colors[(h + HUES - 1) % HUES];
    if (count > most) { main = h; most = count; }
  }
  const solid = neutral >= 0.56 * visible || most < 0.15 * visible;
  for (let p = 0; p < size; p++) {
    if (rgba[p * 4 + 3] <= 16) continue;
    const distance = Math.abs(hues[p] - main);
    const hueMatch = 1 - spread(Math.min(distance, HUES - distance), 2, 5);
    const amount = plainCloth ? 1 : solid ? 1 - spread(chroma[p], 10, 25) :
      hueMatch * spread(chroma[p], 6, 18);
    // Some clothing atlases paint opaque, nearly black folds into the
    // main fabric. Include those folds without taking the brown trim with them.
    const fold = deepClothShadows ? (1 - spread(shades[p], 16, 44)) * (1 - spread(chroma[p], 9, 20)) : 0;
    mask[p] = Math.round(Math.max(amount, fold) * 255);
  }
  if (plainCloth && visible < size) {
    // The linen cape atlas has white RGB at its transparent cutout. Use
    // nearby cloth to keep that matte out of the lit edge of the garment.
    const sourceShades = shades.slice();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!mask[p] || shades[p] < 175 || chroma[p] > 24) continue;
      let cutout = false, nearby = 0, sum = 0;
      for (let sy = Math.max(0, y - 1); sy <= Math.min(height - 1, y + 1); sy++) {
        for (let sx = Math.max(0, x - 1); sx <= Math.min(width - 1, x + 1); sx++) {
          const q = sy * width + sx;
          if (rgba[q * 4 + 3] < 128) cutout = true;
          else if (sourceShades[q] < 175) { sum += sourceShades[q]; nearby++; }
        }
      }
      if (cutout && nearby) shades[p] = Math.round(sum / nearby);
    }
  }
  if (!plainCloth && !solid) {
    const core = mask.slice();
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (chroma[p] >= 18 || core[p] >= 240 || rgba[p * 4 + 3] <= 16) continue;
      let support = 0;
      for (let row = -width; row <= width; row += width) for (let col = -1; col <= 1; col++) {
        const q = p + row + col;
        if (core[q] >= 128 && Math.abs(shades[p] - shades[q]) <= 35) support++;
      }
      // Neutral folds can belong to a colored panel. Keep light trim beyond it.
      mask[p] = Math.max(core[p], Math.round(255 * spread(support, 2, 6) * (1 - spread(chroma[p], 10, 18))));
    }
  }
  return { mask, shades };
}

const profiles = new WeakMap();

function clothProfile(mip, plainCloth, deepClothShadows) {
  const mode = deepClothShadows ? 2 : Number(plainCloth);
  const cached = profiles.get(mip)?.[mode];
  if (cached) return cached;
  const { rgba } = mip;
  const { mask, shades } = clothMask(mip, plainCloth, deepClothShadows);
  const tones = new Uint32Array(256);
  let weight = 0;
  for (let p = 0; p < mask.length; p++) if (rgba[p * 4 + 3] >= 128) {
    tones[shades[p]] += mask[p];
    weight += mask[p];
  }
  let median = 0;
  for (let half = weight / 2; half > tones[median]; median++) half -= tones[median];
  const profile = { mask, shades, mid: clamp(median, 28, 205), weight };
  const slots = profiles.get(mip) ?? [];
  slots[mode] = profile;
  profiles.set(mip, slots);
  return profile;
}

function dyeBase(mip, ink, black, plainCloth, deepClothShadows) {
  const { rgba } = mip;
  const { mask, shades, mid, weight } = clothProfile(mip, plainCloth, deepClothShadows);
  if (!weight) return mip;
  const out = rgba.slice();
  const shadowSlope = ink.map(channel => Math.min(1.7, channel * (deepClothShadows && !black ? 0.55 : 1) / mid));
  const highlightRange = ink.map(channel => black ? 66 - channel : 0.72 * (250 - channel));
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    if (!mask[p]) continue;
    const delta = shades[p] - mid;
    const amount = mask[p] / 255;
    for (let c = 0; c < 3; c++) {
      const target = ink[c] + delta * (delta <= 0 ? shadowSlope[c] : highlightRange[c] / (255 - mid));
      out[i + c] = Math.round(rgba[i + c] + amount * (target - rgba[i + c]));
    }
  }
  return { ...mip, rgba: out };
}

function dyeMip(mip, previous, dyed) {
  if (!mip.rgba || !previous?.rgba || !dyed?.rgba) return mip;
  const out = mip.rgba.slice();
  for (let y = 0; y < mip.height; y++) for (let x = 0; x < mip.width; x++) {
    const dst = (y * mip.width + x) * 4;
    if (out[dst + 3] <= 16) continue;
    const x0 = Math.floor(x * previous.width / mip.width), x1 = Math.floor((x + 1) * previous.width / mip.width);
    const y0 = Math.floor(y * previous.height / mip.height), y1 = Math.floor((y + 1) * previous.height / mip.height);
    let alpha = 0, r = 0, g = 0, b = 0;
    for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) {
      const src = (sy * previous.width + sx) * 4, a = previous.rgba[src + 3];
      alpha += a;
      r += a * (dyed.rgba[src] - previous.rgba[src]);
      g += a * (dyed.rgba[src + 1] - previous.rgba[src + 1]);
      b += a * (dyed.rgba[src + 2] - previous.rgba[src + 2]);
    }
    if (!alpha) continue;
    out[dst] = clamp(Math.round(mip.rgba[dst] + r / alpha), 0, 255);
    out[dst + 1] = clamp(Math.round(mip.rgba[dst + 1] + g / alpha), 0, 255);
    out[dst + 2] = clamp(Math.round(mip.rgba[dst + 2] + b / alpha), 0, 255);
  }
  return { ...mip, rgba: out };
}

// Keep the authored mip detail and alpha. Sharing the base level's color change
// prevents a distant mip from choosing a different fabric or revealing bright specks.
export function dyeModelClothMips(mips, ink, { black, plainCloth, deepClothShadows = false }) {
  if (!mips[0]?.rgba) return mips;
  const base = dyeBase(mips[0], ink, black, plainCloth, deepClothShadows);
  if (base === mips[0]) return mips;
  const out = [base];
  for (let i = 1; i < mips.length; i++) out.push(dyeMip(mips[i], mips[i - 1], out[i - 1]));
  return out;
}
