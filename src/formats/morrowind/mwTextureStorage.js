// A fully opaque texture samples alpha 1 with either RGB8 or RGBA8. Keep all
// levels in the same format to preserve WebGL mipmap completeness.
function packOpaqueMipLevels(image) {
  const levels = image.mips;
  if (!levels?.length || levels[0].width * levels[0].height < 1024) return image;
  for (const level of levels) {
    const rgba = level.rgba;
    if (!(rgba instanceof Uint8Array) || rgba.length !== level.width * level.height * 4) return image;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return image;
  }
  for (const level of levels) {
    const rgba = level.rgba, rgb = new Uint8Array(level.width * level.height * 3);
    for (let src = 0, dest = 0; src < rgba.length; src += 4) {
      rgb[dest++] = rgba[src];
      rgb[dest++] = rgba[src + 1];
      rgb[dest++] = rgba[src + 2];
    }
    level.rgb = rgb;
    delete level.rgba;
  }
  return image;
}

function replaceWithRgba(rgba) {
  delete this.rgb;
  Object.defineProperty(this, 'rgba', { value: rgba, writable: true, configurable: true, enumerable: true });
}

let expandedLevels = 0, expandedBytes = 0;
export function opaqueTextureStorageActivity() {
  return { packedCpuExpansions: expandedLevels, packedCpuExpandedBytes: expandedBytes };
}

function readRgba() {
  const rgb = this.rgb, rgba = new Uint8Array(this.width * this.height * 4);
  for (let src = 0, dest = 0; src < rgb.length; src += 3) {
    rgba[dest++] = rgb[src];
    rgba[dest++] = rgb[src + 1];
    rgba[dest++] = rgb[src + 2];
    rgba[dest++] = 255;
  }
  expandedLevels++;
  expandedBytes += rgba.byteLength;
  replaceWithRgba.call(this, rgba);
  return rgba;
}

const rgbaAccess = { get: readRgba, set: replaceWithRgba, configurable: true, enumerable: true };

// Pixel editing still gets one stable, writable RGBA array. Retire the RGB
// representation on first CPU access so later uploads see every edit.
export function adoptOpaqueMipLevels(image) {
  for (const level of image.mips ?? []) {
    if (!level.rgb) continue;
    Object.defineProperty(level, 'rgb', { value: level.rgb, configurable: true, enumerable: false });
    Object.defineProperty(level, 'rgba', rgbaAccess);
  }
  return image;
}

export function compactOpaqueMipLevels(image, transfer = false) {
  packOpaqueMipLevels(image);
  return transfer ? image : adoptOpaqueMipLevels(image);
}

