import { decodedTexture, preloadTextureRecord } from './textureReplacement.js';
import { APPEARANCE_BLACK, appearanceDyeRgb } from './appearanceDyes.js';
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

// A mod can publish the same painted outfit under every dye name. Keep genuine
// authored colour variants; recolour only copies that equal another dye exactly.
export function clothReplacementPixels(image, reference, dye, target) {
  if (target !== 2 || !image?.colors || !reference?.colors || image.width !== reference.width || image.height !== reference.height) return image;
  const colors = image.colors, other = reference.colors;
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
  const reference = await preloadTextureRecord(archive, record, frame, map, dye === 0 ? 9 : 0);
  return clothReplacementPixels(image, reference, dye, target);
}
export function clothReplacementNow(archive, record, frame, map, dye, target) {
  const image = decodedTexture(archive, record, frame, map, dye);
  if (target !== 2) return image;
  if (image) return clothReplacementPixels(image, decodedTexture(archive, record, frame, map, dye === 0 ? 9 : 0), dye, target);
  for (const sourceDye of [null, 0, 1]) {
    if (sourceDye === dye) continue;
    const base = decodedTexture(archive, record, frame, map, sourceDye);
    if (base) return { ...dyedCopy(base, dye), clothSourceDye: sourceDye };
  }
  return null;
}
