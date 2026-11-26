import { extraAppearanceEnabled } from '../../systems/extraAppearance.js';
import { OWN_MW_URLS } from '../../systems/ownMwAssets.js';
// Fitted wolf pelts share the ordinary cloak items and their statistics.
export const CLOAK_TEMPLATES = Object.freeze([154, 155, 191, 192]);
export const WOLF_CLOAK_LOOKS = Object.freeze(['wolf-brown', 'wolf-white', 'wolf-black']);
export const CLOAK_LOOKS_PREF = 'mwCloakLooks';
const availableModels = new Map();
for (const look of WOLF_CLOAK_LOOKS) {
  const model = `wolf_pelt_${look.slice(5)}.nif`;
  if (typeof window === 'undefined' || `meshes/${model}` in OWN_MW_URLS) availableModels.set(look, model);
}
export const wolfCloaksAvailable = availableModels.size > 0;
export function wolfCloakModel(look) {
  const model = availableModels.get(look === 'wolf-grey' ? 'wolf-brown' : look);
  return model && extraAppearanceEnabled('cloak') ? model : null;
}
export const isWolfCloakSlot = (slot) => slot === 'cloak (wolf_pelt_cloak)';
