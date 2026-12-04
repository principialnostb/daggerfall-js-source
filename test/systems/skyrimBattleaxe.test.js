import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../../src/characters/weapons.js';
import { ownWeaponModelFor } from '../../src/characters/ownModels/ownWeaponModels.js';
import { lookChoices } from '../../src/systems/lookVariants.js';

test('a saved Skyrim look keeps the standard War Axe model resolution', () => {
  const item = { templateIndex: WEAPONS.War_Axe, ownStyle: 'skyrim-steel-battleaxe' };
  assert.equal(ownWeaponModelFor(item), null);
  assert.equal(lookChoices(item), null);
});
