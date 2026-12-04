import test from 'node:test';
import assert from 'node:assert/strict';
import { ARMOR_ENUM } from '../../src/combat/enemyEquipment.js';
import { EQUIP_SLOTS } from '../../src/characters/paperdoll/paperdoll.js';
import { ARMOR_MATERIAL } from '../../src/systems/armorMaterials.js';
import { setPref, _resetForTests } from '../../src/systems/uiPrefs.js';
import { lookChoices, setLookVariant } from '../../src/systems/lookVariants.js';
import { modelLookChoices, setModelLook } from '../../src/systems/modelLooks.js';
import { composeWornArmor, dfWornEquipment } from '../../src/formats/morrowind/mwItemMap.js';
import { BARBARIAN_SET, barbarianSetArmor, setColours } from '../../src/characters/ownModels/barbarianSet.js';

test('Barbarian models only come from the complete set', t => {
  t.after(_resetForTests);
  setPref('modelCustomization', true);
  const items = [...barbarianSetArmor.keys(), 145, 148, 151, 154, 185, 187, 190, 191];
  for (const templateIndex of items) {
    const item = { templateIndex, material: ARMOR_MATERIAL.Steel, ownStyle: 'barbarian' };
    assert.ok(!(lookChoices(item) ?? []).some(c => c.value === 'barbarian' || setColours.includes(c.value)));
    assert.equal(setLookVariant(item, 'barbarian'), false);
  }
  const slots = [];
  slots[EQUIP_SLOTS.LegsClothes] = { templateIndex: 152, ownStyle: 'barbarian' };
  const draws = selection => composeWornArmor({
    pieces: dfWornEquipment(slots, EQUIP_SLOTS, ARMOR_ENUM, selection),
    armors: [], clothes: [], bodyPool: [],
  }).adds.map(a => a.model);
  assert.deepEqual(draws(null), []);
  assert.ok(draws(BARBARIAN_SET).includes('pixal_barbarian_breeches.nif'));
  assert.ok(draws(BARBARIAN_SET).includes('pixal_wolf_cloak.nif'));

  const item = { group: 'MensClothing', templateIndex: 152 };
  const parts = [{ part: 4, male: 'legs' }];
  const catalog = { clothes: [
    { id: 'plain', type: 0, model: 'plain.nif', parts },
    { id: 'pixal_barbarian_breeches', type: 0, model: 'other.nif', parts },
    { id: 'imported_set', type: 0, model: 'clothes/pixal_barbarian_breeches_brown.nif', parts },
  ] };
  assert.deepEqual(modelLookChoices(item, catalog), []);
  assert.equal(setModelLook(item, 'pixal_barbarian_breeches'), false);
});
