import { CLOTHING_DYES, DYE_COLORS, DYE_NAMES, clothSourceBand, dyeIndexRemap } from '../characters/dyes.js';

export const APPEARANCE_BLACK = 10;
export const APPEARANCE_CLOTH_DYES = Object.freeze(CLOTHING_DYES.flatMap(dye =>
  dye === DYE_COLORS.Grey ? [dye, APPEARANCE_BLACK] : [dye]));
const RGB = Object.freeze([
  [72, 103, 145], [110, 110, 110], [147, 61, 44], [94, 63, 45], [111, 75, 118],
  [154, 116, 76], [222, 222, 215], [57, 119, 120], [163, 133, 44], [76, 113, 68], [0, 0, 0],
].map(rgb => Object.freeze(rgb)));

export const appearanceDyeRgb = dye => RGB[dye];
export const appearanceDyeName = dye => dye === null ? 'Исходный цвет' :
  dye === APPEARANCE_BLACK ? 'Чёрный' : DYE_NAMES[dye];

// Custom grey has a neutral midtone and room for both the folds and highlights.
const greyClothTone = light => Math.round(55 + light * 0.67);

/** Custom neutrals use the cloth band's own shading and leave every other index alone. */
export function indexedAppearancePaint(bitmap, palette, dye, target) {
  const grey = dye === DYE_COLORS.Grey;
  const special = target === 2 && (grey || dye === APPEARANCE_BLACK || dye === DYE_COLORS.White);
  const band = special ? clothSourceBand(bitmap) : -16;
  const remap = !special && target != null && dye != null && dye !== '' ? dyeIndexRemap(bitmap, dye, target) : index => index;
  return index => {
    const color = palette.get(remap(index));
    if (!special || index <= 0 || index >= 255 || index < band || index >= band + 16) return color;
    const light = 0.21 * color.r + 0.72 * color.g + 0.07 * color.b;
    const value = grey ? greyClothTone(light) : dye === APPEARANCE_BLACK ? Math.round(8 + light * 0.2) : Math.round(94 + light * 0.6);
    return { r: value, g: value, b: dye === DYE_COLORS.White ? value - 5 : value };
  };
}

/** The native inventory's upload uses bottom-up RGBA, with its original cutout. */
export function indexedAppearanceColor32(texture, bitmap, dye, alphaIndex) {
  const image = texture.getColor32(bitmap, alphaIndex);
  const { colors, width, height } = image;
  const paint = indexedAppearancePaint(bitmap, texture.palette, dye, 2);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dst = ((height - 1 - y) * width + x) * 4;
    if (!colors[dst + 3]) continue;
    const color = paint(bitmap.data[y * width + x]);
    colors[dst] = color.r;
    colors[dst + 1] = color.g;
    colors[dst + 2] = color.b;
  }
  return image;
}
