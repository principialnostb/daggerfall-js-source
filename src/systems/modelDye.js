import { itemAppearanceKey } from './item/itemAppearanceKey.js';
import { equipTableOf } from './equip.js';
import { getPref, setPref } from './uiPrefs.js';
import { DYE_COLORS } from '../characters/dyes.js';
import { CLOAK_TEMPLATES } from '../characters/ownModels/wolfCloak.js';
import { DF_CLOTHING_DYE_RGB } from '../formats/morrowind/mwItemMap.js';
import { dyeModelClothMips } from './modelClothDye.js';
import { APPEARANCE_BLACK, APPEARANCE_CLOTH_DYES, appearanceDyeRgb } from './appearanceDyes.js';

export const MODEL_DYES_PREF = 'mwItemDyes';
export const MODEL_BLACK_DYE = APPEARANCE_BLACK;
export const MODEL_CLOTHING_DYES = APPEARANCE_CLOTH_DYES;
export const modelDyeRgb = appearanceDyeRgb;
let player = null;
const bindings = new Map();
export function noteModelDyePlayer(entity) { player = entity; }
const dyeValue = (entry) => typeof entry === 'number' ? entry : entry?.d ?? null;
export function modelDyeOf(key) {
  if (getPref('modelCustomization') !== true) return null;
  const dyes = getPref(MODEL_DYES_PREF) ?? {};
  if (Object.hasOwn(dyes, key)) return dyeValue(dyes[key]);
  if (player) for (const item of equipTableOf(player).filter(Boolean)) {
    const entry = dyes[itemAppearanceKey(item)];
    if (entry?.record === key) return dyeValue(entry);
  }
  return null;
}
export function setModelDye(key, dye) {
  if (!key || (dye !== null && !MODEL_CLOTHING_DYES.includes(dye))) return false;
  if (modelDyeOf(key) === dye) return false;
  const next = { ...(getPref(MODEL_DYES_PREF) ?? {}) };
  const binding = bindings.get(key);
  if (binding) {
    const models = { ...next[key]?.models };
    if (dye === null) delete models[binding.look];
    else models[binding.look] = dye;
    if (Object.keys(models).length) next[key] = { ...binding, d: dye, models };
    else delete next[key];
  } else if (dye === null) delete next[key];
  else next[key] = { d: dye, record: key };
  setPref(MODEL_DYES_PREF, next);
  return true;
}
function dyeBinding(item, active) {
  const record = CLOAK_TEMPLATES.includes(item?.templateIndex)
    ? active?.value?.startsWith('wolf-') ? 'wolf_pelt_cloak' : 'daggerfall_cloak'
    : active?.records?.[0]?.id ?? null;
  return record ? { record, look: active?.key ?? active?.value ?? record } : null;
}

export function modelDyeForLook(item, look) {
  const binding = dyeBinding(item, look);
  if (!binding || getPref('modelCustomization') !== true) return null;
  const entry = getPref(MODEL_DYES_PREF)?.[itemAppearanceKey(item)];
  if (entry?.models) return entry.models[binding.look] ?? null;
  return !entry?.record || entry.record === binding.record ? dyeValue(entry) : null;
}

export function modelDyeKey(item, active) {
  const binding = dyeBinding(item, active);
  if (!binding) return null;
  const key = itemAppearanceKey(item, true);
  bindings.set(key, binding);
  const dyes = getPref(MODEL_DYES_PREF) ?? {}, entry = dyes[key];
  if (entry != null && (entry.look !== binding.look || entry.record !== binding.record)) {
    // Keep an old item-wide colour on the model it was last bound to.
    const previousLook = !entry.record || entry.record === binding.record ? binding.look : `rec:${entry.record}`;
    const models = entry.models ?? { [previousLook]: dyeValue(entry) };
    setPref(MODEL_DYES_PREF, { ...dyes, [key]: { ...binding, d: models[binding.look] ?? null, models } });
  }
  return key;
}
export const clothTextureCanDye = (file) => !/(?:^|[\\/ _-])skin(?:[\\/_.-]|$)|buckle|button|belt|metal|(?:^|[\\/])(?:tx_)?b_[nk]_|(?:_n|_normal|_spec|_glow)\.[^.]+$/i.test(file);
const hue = (r, g, b) => {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  return (((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6) + 1) % 1;
};
const distance = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));

// Replace the main cloth hue. Other hues, alpha and the shading stay authored.
export function dyeClothPixels(data, dye, anchor = undefined) {
  const rgb = dye === MODEL_BLACK_DYE ? modelDyeRgb(dye) : dye === DYE_COLORS.White ? [238, 238, 238] : DF_CLOTHING_DYE_RGB[dye];
  if (!rgb) return data;
  const bins = new Float64Array(24);
  for (let i = 0; i < data.length; i += 4) {
    const max = Math.max(data[i], data[i + 1], data[i + 2]), min = Math.min(data[i], data[i + 1], data[i + 2]);
    if (data[i + 3] > 16 && max - min > 20) bins[Math.floor(hue(data[i], data[i + 1], data[i + 2]) * 24) % 24] += max - min;
  }
  const dominant = anchor ?? (bins.some((n) => n > 0) ? (bins.indexOf(Math.max(...bins)) + .5) / 24 : null);
  const targetHue = hue(...rgb), targetMax = Math.max(...rgb), targetMin = Math.min(...rgb);
  const targetSat = targetMax ? (targetMax - targetMin) / targetMax : 0;
  const out = new Uint8Array(data);
  for (let i = 0; i < out.length; i += 4) {
    if (data[i + 3] <= 16) continue;
    const max = Math.max(data[i], data[i + 1], data[i + 2]), min = Math.min(data[i], data[i + 1], data[i + 2]);
    const oldHue = hue(data[i], data[i + 1], data[i + 2]);
    if (dominant !== null && (max - min < 20 || distance(oldHue, dominant) > .12)) continue;
    const h = (targetHue + (dominant === null ? 0 : oldHue - dominant) + 1) % 1;
    const sat = targetSat * (dominant === null ? .75 : .6 + .4 * (max ? (max - min) / max : 0));
    const value = max * (dye === MODEL_BLACK_DYE ? 0.18 : .55 + targetMax / 255 * .65), chroma = value * sat;
    const x = chroma * (1 - Math.abs((h * 6) % 2 - 1)), m = value - chroma;
    const channels = h < 1/6 ? [chroma,x,0] : h < 2/6 ? [x,chroma,0] : h < 3/6 ? [0,chroma,x] : h < 4/6 ? [0,x,chroma] : h < 5/6 ? [x,0,chroma] : [chroma,0,x];
    for (let c = 0; c < 3; c++) out[i + c] = Math.max(0, Math.min(255, Math.round(channels[c] + m)));
  }
  return out;
}
const cache = new WeakMap();
export function modelDyeMips(mips, slot, file = '', override = undefined) {
  const id = /\(([^()]+)\)/.exec(slot ?? '')?.[1];
  const dye = override !== undefined ? override : id ? modelDyeOf(id) : null;
  const rgb = modelDyeRgb(dye);
  if (!rgb || !Array.isArray(mips) || !clothTextureCanDye(file)) return mips;
  const plainCloth = /(?:^|[\\/])(?:common_linen_cloak(?:_[a-z]+)?|cloak_(?:blue|grey|red|dark_brown|purple|light_brown|white|green))\.[^.]+$/i.test(file);
  const deepClothShadows = /(?:^|[\\/])war_blksmth_01[fm][a-e]?_shirt(?:_slv)?\.[^.]+$/i.test(file)
    || /(?:^|[\\/])tx_c_(?:g|ul|k)_pantsindoril\.[^.]+$/i.test(file);
  const key = `${dye}:${plainCloth}:${deepClothShadows}`;
  let byDye = cache.get(mips);
  if (!byDye) { byDye = new Map(); cache.set(mips, byDye); }
  if (!byDye.has(key)) {
    const black = dye === MODEL_BLACK_DYE;
    byDye.set(key, dyeModelClothMips(mips, black ? [23, 23, 23] : rgb, { black, plainCloth, deepClothShadows }));
  }
  return byDye.get(key);
}
