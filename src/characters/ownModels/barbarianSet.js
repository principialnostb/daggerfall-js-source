import { isShieldTemplate } from './shieldLooks.js';
import { OWN_MW_URLS } from '../../systems/ownMwAssets.js';
import { getPref, setPref } from '../../systems/uiPrefs.js';

import { BARBARIAN_SET, setColours } from '../../../app/lib/appearanceSets.mjs';

export { BARBARIAN_SET, setColours };
export const BARBARIAN_PELT = 'pixal_wolf_cloak.nif';
export const isBarbarianSetModel = (value) => /(?:^|[\\/])(?:pixal[_-]barbarian|pixal[_-]wolf[_-]cloak|barbarian)(?:[_ .-]|$)/i.test(value ?? '');
export const isBarbarianSetRecord = (record) => isBarbarianSetModel(record.id) || isBarbarianSetModel(record.model);
const mesh = name => 'pixal_barbarian_' + name + '.nif';
const part = (part, name, coverage = {}) => ({ part, model: mesh(name), ...coverage });
const armor = (name, ...parts) => ({ id: 'pixal_barbarian_' + name, parts });

export const barbarianSetArmor = new Map([
  [102, armor('cuirass', part('cuirass', 'cuirass'))],
  [103, armor('bracers',
    part('left forearm', 'bracer_left', { showsSkin: true }),
    part('right forearm', 'bracer_right', { showsSkin: true }))],
  [105, armor('pauldron_left', part('left pauldron', 'pauldron_left'))],
  [106, armor('pauldron_right', part('right pauldron', 'pauldron_right'))],
  [107, armor('helm', part('hair', 'helm'))],
  [108, armor('boots', part('right foot', 'boots', { hides: ['left foot', 'left ankle', 'right ankle'] }))],
  [152, armor('breeches', part('groin', 'breeches', { hides: ['left upper leg', 'right upper leg', 'left knee', 'right knee'] }))],
]);

const hasBundledMesh = path => typeof window === 'undefined' || path in OWN_MW_URLS;
export function barbarianSetAvailable(has = hasBundledMesh) {
  return has('meshes/' + BARBARIAN_PELT) &&
    [...barbarianSetArmor.values()].every(armor => armor.parts.every(p => has('meshes/' + p.model)));
}

export function colourModel(model, selection) {
  if (model.endsWith('_helm.nif') || selection === BARBARIAN_SET) return model;
  return model.replace('.nif', '_'+selection.slice(BARBARIAN_SET.length+1)+'.nif');
}
export function setArmorFor(piece) {
  if (!setColours.includes(piece.ownStyle)) return null;
  const armor = barbarianSetArmor.get(piece.templateIndex);
  return armor && { ...armor, parts: armor.parts.map(p => ({...p, model:colourModel(p.model,piece.ownStyle)})) };
}

const bundled = barbarianSetAvailable();

export function appearanceSetFor(entity) {
  return entity?.isPlayer === true && !entity.isPeer && setColours.includes(getPref('mwAppearanceSet')) &&
    bundled ? getPref('mwAppearanceSet') : null;
}

export function selectAppearanceSet(value) {
  setPref('mwAppearanceSet', setColours.includes(value) && bundled ? value : null);
}

// A cosmetic set replaces the worn body recipe. Shields keep their hand slot.
export function applyAppearanceSet(worn, selection) {
  if (!setColours.includes(selection) || !bundled) return worn;
  const pieces = [...barbarianSetArmor.keys()]
    .map(templateIndex => ({ templateIndex, kind: templateIndex === 152 ? 'clothing' : 'armor', ownStyle: selection }));
  return [
    ...worn.filter(piece => piece.kind === 'armor' && isShieldTemplate(piece.templateIndex)),
    ...pieces,
    { templateIndex: 154, kind: 'clothing', ownStyle: selection, dye: 3 },
  ];
}

