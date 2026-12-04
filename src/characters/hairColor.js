export const HAIR_SWATCHES = [
  [null, 'Исходный'], ['#161319', 'Чёрный'], ['#332018', 'Эспрессо'], ['#503124', 'Тёмный каштан'], ['#704633', 'Каштан'], ['#9a6b4d', 'Светлый каштан'],
  ['#823923', 'Тёмно-рыжий'], ['#ad522c', 'Медный'], ['#cb7845', 'Рыжий'], ['#bc9058', 'Медовый'], ['#d7ae68', 'Золотистый'], ['#b8a27b', 'Светло-русый'],
  ['#645740', 'Тёмно-русый'], ['#706762', 'Пепельный'], ['#a2a4a5', 'Серебристый'], ['#c8c2b7', 'Седой белый'],
];

export const normalizeHairColor = value =>
  typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value.toLowerCase() : null;

const previousSwatches = new Map([['#e5cb96', '#b8a27b'], ['#e4ded5', '#c8c2b7'], ['#eee8d7', '#c8c2b7']]);
const naturalColors = new Set(HAIR_SWATCHES.map(([color]) => color));
export function normalizeSavedHairColor(value) {
  const hex = normalizeHairColor(value);
  const color = previousSwatches.get(hex) ?? hex;
  return naturalColors.has(color) ? color : null;
}

const cache = new WeakMap();

// Retail heads face +Y. Ear batches stay in the side band of the head.
export function hairEarBatch(batch) {
  if (/\bears?\b/i.test(batch.name ?? '')) return true;
  const file = batch.material?.textureFile ?? '';
  if (/(?:^|[_ -])(?:ears?|skin|head|h\d+)(?:[_. -]|$)/i.test(file)
      || /\b(?:ear|skin|head)s?\b/i.test(batch.material?.name ?? '')) return true;
  const p = batch.positions;
  if (!p?.length) return false;
  let minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] < -2.8 || p[i + 1] > 6.5 || p[i + 2] < -4.8 || p[i + 2] > 7.2) return false;
    minX = Math.min(minX, p[i]);
    maxX = Math.max(maxX, p[i]);
  }
  return minX < -4.7 && maxX > 4.7;
}

function hairTriangleKeys(batch) {
  const points = [];
  for (let i = 0; i < batch.positions.length; i += 3) {
    const p = batch.positions;
    points.push([Math.round(p[i] * 1000), Math.round(p[i + 1] * 1000), Math.round(p[i + 2] * 1000)].join(','));
  }
  const keys = [];
  for (let i = 0; i < batch.indices.length; i += 3) {
    keys.push([points[batch.indices[i]], points[batch.indices[i + 1]], points[batch.indices[i + 2]]].sort().join(';'));
  }
  return keys;
}

export function hairGeometryKey(batches, selected = selectHairBatches(batches, 'hair')) {
  return [...new Set(selected.flatMap(hairTriangleKeys))].sort().join('|');
}

export function selectHairBatches(batches, mode) {
  if (!mode) return batches;
  const selected = batches.flatMap(batch => {
    if (!hairEarBatch(batch)) return mode === 'hair' ? [batch] : [];
    if (!batch.indices?.length) return mode === 'ears' ? [batch] : [];
    const explicitSkin = !hairMaterialCanTint(batch.material);
    if (mode === 'hair' && explicitSkin) return [];
    const indices = [];
    for (let i = 0; i < batch.indices.length; i += 3) {
      const triangle = batch.indices.slice(i, i + 3);
      const xs = Array.from(triangle, index => batch.positions[index * 3]);
      // A donor batch can include the nape and sideburns. Keep the lateral
      // ear surface only, so its original texture cannot cover the new hair.
      const ear = xs.every(x => x >= 3.6) || xs.every(x => x <= -3.6);
      if (ear === (mode === 'ears')) indices.push(...triangle);
    }
    if (!indices.length) return [];
    return indices.length === batch.indices.length ? [batch] : [{ ...batch, indices: new batch.indices.constructor(indices) }];
  });
  // Only surfaces from earlier batches can cover this batch's triangles.
  if (mode === 'ears' || selected.length < 2) return selected;

  // Coincident triangles from repeated shells compete for the same depth.
  // Keep the first surface, including its original material and UVs.
  const seen = new Set();
  return selected.flatMap(batch => {
    if (!batch.indices?.length) return [batch];
    const keys = hairTriangleKeys(batch);
    const indices = [];
    for (const [triangle, key] of keys.entries()) {
      if (seen.has(key)) continue;
      indices.push(...batch.indices.slice(triangle * 3, triangle * 3 + 3));
    }
    for (const key of keys) seen.add(key);
    if (!indices.length) return [];
    return indices.length === batch.indices.length ? [batch] : [{ ...batch, indices: new batch.indices.constructor(indices) }];
  });
}

export function hairMaterialCanTint(material) {
  const file = String(material?.textureFile ?? '').split(/[\\/]/).pop() ?? '';
  return !/(?:\b(?:ear|skin|head)s?\b)/i.test(material?.name ?? '')
    && !/(?:^|[_ -])(?:ears?|skin|head|h\d+)(?:[_. -]|$)|hair(?:pin|wrap|band)/i.test(file);
}

const luminance = (rgba, i) => (rgba[i] * .2126 + rgba[i + 1] * .7152 + rgba[i + 2] * .0722) / 255;

function hairReferenceLight(rgba) {
  let weighted = 0, coverage = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    weighted += luminance(rgba, i) * rgba[i + 3];
    coverage += rgba[i + 3];
  }
  return coverage ? weighted / coverage : .5;
}

// Byte textures have exact integer luminance weights (the coefficients above, scaled by 10000).
// Keep the five-row column totals and slide across them. The two extra columns on each side are zero.
function strandSampler(rgba, width, height) {

  const weights = new Float64Array(width + 4), alphas = new Int32Array(width + 4);
  function updateRow(y, sign) {
    if (y < 0 || y >= height) return;
    let i = y * width * 4;
    for (let x = 2; x < width + 2; x++, i += 4) {
      const alpha = rgba[i + 3];
      if (alpha < 128) continue;
      const weight = sign * alpha;
      weights[x] += weight * (2126 * rgba[i] + 7152 * rgba[i + 1] + 722 * rgba[i + 2]);
      alphas[x] += weight;
    }
  }

  updateRow(0, 1);
  updateRow(1, 1);
  let x = 0, y = 0, sum = 0, coverage = 0;
  return (offset, light) => {
    if (x === 0) {
      updateRow(y - 3, -1);
      updateRow(y + 2, 1);
      sum = weights[2] + weights[3] + weights[4];
      coverage = alphas[2] + alphas[3] + alphas[4];
    } else {
      sum += weights[x + 4] - weights[x - 1];
      coverage += alphas[x + 4] - alphas[x - 1];
    }
    if (++x === width) { x = 0; y++; }
    if (rgba[offset + 3] < 128) return 0;
    const delta = light - sum / (2550000 * coverage);
    return .09 * delta / (.09 + Math.abs(delta));
  };
}

// Preserve the original summation order at a byte-rounding boundary and for non-byte inputs.
function exactStrandDetail(rgba, width, height, offset, light) {
  if (rgba[offset + 3] < 128) return 0;
  const pixel = offset / 4, x = pixel % width, y = Math.floor(pixel / width);
  let sum = 0, coverage = 0;
  for (let row = Math.max(0, y - 2); row <= Math.min(height - 1, y + 2); row++) {
    for (let col = Math.max(0, x - 2); col <= Math.min(width - 1, x + 2); col++) {
      const i = (row * width + col) * 4, alpha = rgba[i + 3];
      if (alpha < 128) continue;
      sum += luminance(rgba, i) * alpha;
      coverage += alpha;
    }
  }
  const delta = light - sum / coverage;
  return .09 * delta / (.09 + Math.abs(delta));
}

// Anchor every texture to the chosen swatch while retaining local highlights and alpha.
export function hairColorMips(mips, slot, value, material = null) {
  const color = normalizeSavedHairColor(value) ?? normalizeHairColor(value);
  if (slot !== 'hair' || !color || !hairMaterialCanTint(material)) return mips;
  const cached = cache.get(mips);
  if (cached?.color === color) return cached.mips;
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const tone = luminance(rgb, 0);
  const lightSwatch = Math.max(0, Math.min(1, (tone - .45) / .35));
  const sheenStrength = .38 - .10 * lightSwatch;
  const reference = mips[0]?.rgba ? hairReferenceLight(mips[0].rgba) : .5;
  const tinted = mips.map(mip => {
    if (!mip.rgba) return mip;
    const rgba = new Uint8ClampedArray(mip.rgba);
    const { width, height } = mip;
    const sized = Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0
      && width * height * 4 === rgba.length;
    const byteWindow = sized && (mip.rgba instanceof Uint8Array || mip.rgba instanceof Uint8ClampedArray);
    const detail = byteWindow ? strandSampler(mip.rgba, width, height)
      : (offset, light) => sized ? exactStrandDetail(mip.rgba, width, height, offset, light) : 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const light = luminance(mip.rgba, i);
      let delta = light - reference + detail(i, light);
      let shade = delta / (.32 + Math.abs(delta));
      let shadow = 1 + Math.min(0, shade) * .74;
      let sheen = Math.max(0, shade) * sheenStrength;
      let exact = false;
      for (let c = 0; c < 3; c++) {
        const base = rgb[c];
        let value = base * shadow + (255 - base) * sheen;
        // With 25 nonnegative byte terms, the two evaluation orders differ by less
        // than 1e-10 in an output channel. Resolve ties with the original arithmetic.
        if (byteWindow && !exact && mip.rgba[i + 3] >= 128 && Math.abs(value - Math.floor(value) - .5) < 1e-9) {
          delta = light - reference + exactStrandDetail(mip.rgba, mip.width, mip.height, i, light);
          shade = delta / (.32 + Math.abs(delta));
          shadow = 1 + Math.min(0, shade) * .74;
          sheen = Math.max(0, shade) * sheenStrength;
          value = base * shadow + (255 - base) * sheen;
          exact = true;
        }
        rgba[i + c] = value;
      }
    }
    return { ...mip, rgba };
  });
  cache.set(mips, { color, mips: tinted });
  return tinted;
}
