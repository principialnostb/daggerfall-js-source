import { decodedTexture, preloadTextureRecord } from './textureReplacement.js';
import { APPEARANCE_BLACK, appearanceDyeRgb } from './appearanceDyes.js';
import { DYE_COLORS } from '../characters/dyes.js';
import { dyeModelClothMips } from './modelClothDye.js';

const bySource = new WeakMap();
function dyedCopy(image, dye) {
  const ink = appearanceDyeRgb(dye);
  if (!ink || !image?.colors) return image;
  let colorsByDye = bySource.get(image.colors);
  if (!colorsByDye) { colorsByDye = new Map(); bySource.set(image.colors, colorsByDye); }
  if (!colorsByDye.has(dye)) {
    const black = dye === APPEARANCE_BLACK;
    const [dyed] = dyeModelClothMips([{ width: image.width, height: image.height, rgba: image.colors }],
      black ? [23, 23, 23] : ink, { black, plainCloth: false });
    colorsByDye.set(dye, new Uint8ClampedArray(dyed.rgba));
  }
  return { ...image, colors: colorsByDye.get(dye) };
}

const greyFromWhite = new WeakMap(), greyFromBlue = new WeakMap();
function greyReplacement(image, reference, whiteReference) {
  const grey = image.colors, base = reference.colors;
  const greyBySource = whiteReference ? greyFromWhite : greyFromBlue;
  let variants = greyBySource.get(grey);
  if (!variants) { variants = new WeakMap(); greyBySource.set(grey, variants); }
  if (variants.has(base)) return variants.get(base);
  let result = image;
  if (grey.every((v, i) => v === base[i])) result = dyedCopy(image, DYE_COLORS.Grey);
  else {
    // Paired dye variants identify the cloth independently of the colour of the trim.
    // Some enhanced grey sprites crush the folds to one near-black shade.
    const mask = new Uint8Array(grey.length / 4);
    let total = 0, dark = 0, shadeSum = 0;
    for (let i = 0; i < grey.length; i += 4) {
      if (!grey[i + 3] || !base[i + 3]) continue;
      const r = grey[i], g = grey[i + 1], b = grey[i + 2];
      if (Math.max(r, g, b) - Math.min(r, g, b) > 30) continue;
      const change = Math.max(Math.abs(r - base[i]), Math.abs(g - base[i + 1]), Math.abs(b - base[i + 2]));
      const weight = Math.min(16, Math.max(0, change - 3));
      mask[i / 4] = weight;
      total += weight;
      shadeSum += weight * (0.21 * base[i] + 0.72 * base[i + 1] + 0.07 * base[i + 2]);
      if (g < 75) dark += weight;
    }
    if (total && dark > total / 2) {
      const colors = grey.slice();
      const mid = shadeSum / total;
      const ink = appearanceDyeRgb(DYE_COLORS.Grey)[0];
      const middleGrey = whiteReference ? Math.min(ink, mid * 0.78) : ink;
      for (let p = 0; p < mask.length; p++) {
        if (!mask[p]) continue;
        const i = p * 4;
        const light = 0.21 * base[i] + 0.72 * base[i + 1] + 0.07 * base[i + 2];
        const tone = Math.max(24, Math.min(210, middleGrey + 0.78 * (light - mid)));
        for (let c = i; c < i + 3; c++) colors[c] = Math.round(grey[c] + (tone - grey[c]) * mask[p] / 16);
      }
      result = { ...image, colors };
    }
  }
  variants.set(base, result);
  return result;
}

export function clothReplacementPixels(image, reference, dye, target, whiteReference = false) {
  if (target !== 2 || !image?.colors || !reference?.colors || image.width !== reference.width || image.height !== reference.height) return image;
  const colors = image.colors, other = reference.colors;
  if (dye === DYE_COLORS.Grey && colors.length === other.length) return greyReplacement(image, reference, whiteReference);
  if (colors.length !== other.length || !colors.every((value, i) => value === other[i])) return image;
  return dyedCopy(image, dye);
}
export async function preloadClothReplacement(archive, record, frame, map, dye, target) {
  const image = await preloadTextureRecord(archive, record, frame, map, dye);
  if (target !== 2) return image;
  if (!image) {
    for (const sourceDye of [null, 0, 1]) {
      if (sourceDye === dye) continue;
      const base = await preloadTextureRecord(archive, record, frame, map, sourceDye);
      if (base) return { ...dyedCopy(base, dye), clothSourceDye: sourceDye };
    }
    return null;
  }
  const white = dye === DYE_COLORS.Grey && await preloadTextureRecord(archive, record, frame, map, DYE_COLORS.White);
  const reference = white || await preloadTextureRecord(archive, record, frame, map, dye === 0 ? 9 : 0);
  return clothReplacementPixels(image, reference, dye, target, !!white);
}
export function clothReplacementNow(archive, record, frame, map, dye, target) {
  const image = decodedTexture(archive, record, frame, map, dye);
  if (target !== 2) return image;
  if (image) {
    const white = dye === DYE_COLORS.Grey && decodedTexture(archive, record, frame, map, DYE_COLORS.White);
    return clothReplacementPixels(image, white || decodedTexture(archive, record, frame, map, dye === 0 ? 9 : 0), dye, target, !!white);
  }
  for (const sourceDye of [null, 0, 1]) {
    if (sourceDye === dye) continue;
    const base = decodedTexture(archive, record, frame, map, sourceDye);
    if (base) return { ...dyedCopy(base, dye), clothSourceDye: sourceDye };
  }
  return null;
}
