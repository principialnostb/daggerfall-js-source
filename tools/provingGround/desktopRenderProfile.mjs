import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// An isolated route only inherits rendering and mod selection. Desktop saves, controls, addresses
// and account storage are unrelated to that profile and are never copied into the browser.
const visualPref = /^(?:_rev$|dfmodShipped$|mw|inventoryFaces$|paperdoll|helmetPaperdoll|modelCustomization|simplyAnimatedCloaks|enhancedBattleaxes|morrowind|charPixel|worldPixel|landView|ground|cloud|vegetation|flora|tree|grass|weather|terrain|water|sky|proceduralSky|fog|retro|enhancedLight|dynamicLight|shadow|light|ambient|render|viewDistance|fov|fieldOfView|texture|showFps$)/i;
const appearanceKeys = ['mw-character-appearance-identity-v1', 'mw-character-underwear-v1', 'mw-character-body-hair-v1'];

export function buildDesktopRenderSeed(directory) {
  const dir = resolve(directory, '..', 'Prefs');
  function read(name, required = true) {
    const file = join(dir, name);
    if (!required && !existsSync(file)) return null;
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  }
  const ui = read('dagger.ui.v1'), settings = read('dagger.settings.v1');
  const prefs = Object.fromEntries(Object.entries(ui).filter(([key]) => visualPref.test(key)));
  const video = settings.Video ?? {};
  const groups = read('enhanced-mod-groups-v1', false) ?? {};
  const selected = read('enhanced-mod-profile-v1', false) ?? {};
  const stored = {
    'dagger.ui.v1': prefs,
    'dagger.settings.v1': { Video: video, Experimental: settings.Experimental ?? {} },
    'dfjs-mod-settings': read('dfjs-mod-settings', false) ?? {},
    'enhanced-mod-groups-v1': groups, 'enhanced-mod-profile-v1': selected,
  };
  const clearKeys = [];
  for (const name of appearanceKeys) {
    const value = read(name, false);
    if (value === null) clearKeys.push(name);
    else stored[name] = value;
  }
  const seed = Object.fromEntries(Object.entries(stored).map(([key,value]) => [key,JSON.stringify(value)]));
  const sha256 = createHash('sha256').update(JSON.stringify({seed, clearKeys})).digest('hex');
  // 3D inventory flags are derived by getPref() from morrowindThirdPersonOnly. Raw values can be stale.
  const storedPrefs = Object.fromEntries(Object.entries(prefs).filter(([key,v]) => !['_rev','dfmodShipped','morrowind3dInventoryIcons','morrowind3dPaperDoll'].includes(key) && v !== null && typeof v !== 'object'));
  return { seed, clearKeys, reference: { storedPrefs, video, modGroups: groups, modProfile: selected,
    landViewDistance: prefs.landViewDistance ?? null, experimentalTerrainDistance: settings.Experimental?.TerrainDistance ?? null, sha256 } };
}
