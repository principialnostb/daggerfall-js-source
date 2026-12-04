import { OWN_MW_URLS } from '../../systems/ownMwAssets.js';
import { getPref } from '../../systems/uiPrefs.js';

export const BARBARIAN_LOOK = 'barbarian';

// Each NIF is authored on the retail Bip01 skeleton. Paired boots are a single
// skin with bones from both legs; the first foot owns it exactly once.
const part = (name, mesh, coverage = {}) => ({ part: name, model: mesh, ...coverage });
const helm = { id: 'barbarian_helm', label: 'Варварский рогатый шлем', parts: [
  part('hair', 'barbarian_helm.nif'),
] };
const bracers = { id: 'barbarian_bracers', label: 'Варварские наручи', parts: [
  part('left forearm', 'barbarian_bracer_left.nif', { showsSkin: true }),
  part('right forearm', 'barbarian_bracer_right.nif', { showsSkin: true }),
] };
const pauldron = (side, label) => ({
  id: 'barbarian_pauldron_' + side, label,
  parts: [part(side + ' pauldron', 'barbarian_pauldron_' + side + '.nif')],
});
const boots = { id: 'barbarian_boots', label: 'Варварские меховые сапоги', parts: [
  part('right foot', 'barbarian_boots.nif', { hides: ['left foot', 'left ankle', 'right ankle'] }),
] };
const breeches = { id: 'barbarian_breeches', label: 'Варварские кожаные штаны', parts: [
  part('groin', 'barbarian_breeches.nif', { hides: ['left upper leg', 'right upper leg'] }),
] };
const belt = { id: 'barbarian_trophy_belt', label: 'Варварский трофейный пояс', parts: [
  part('skirt', 'barbarian_trophy_belt.nif'),
] };

// Daggerfall has no separate waist slot. Sash and Eodoric are chest clothing
// and can be worn alongside pants, a cuirass, gauntlets, boots and a cloak.
const equipment = new Map([
  [107, helm], [103, bracers], [108, boots],
  [105, pauldron('left', 'Варварский левый наплечник')], [106, pauldron('right', 'Варварский правый наплечник')],
  [148, boots], [149, boots], [187, boots], [188, boots],
  [151, breeches], [152, breeches], [190, breeches],
  [145, belt], [146, belt], [185, belt],
]);

export function barbarianArmorFor(item, hasMesh = null) {
  const armor = equipment.get(item?.templateIndex);
  if (!armor || !getPref('modelCustomization') || getPref('extraArmorLooks') === false) return null;
  const available = hasMesh ?? ((path) => typeof window === 'undefined' || path in OWN_MW_URLS);
  return armor.parts.every((p) => available('meshes/' + p.model)) ? armor : null;
}
