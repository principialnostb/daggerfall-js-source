// LOOK-THUMBS (2026-10-27, the owner: "что б не текстовое название было а превьюшка предмета"): a worn piece's looks
// as the card offers them - each with its name and picture slot, the worn one marked - and a pick puts the piece in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { lookChoices, setLookVariant, lookVariantsOf } from '../../src/systems/lookVariants.js';
import { CLASSIC_ARMOR_TEMPLATE, STEEL_HELM_STYLES } from '../../src/characters/ownModels/ownArmorModels.js';
import { ARMOR_MATERIAL } from '../../src/systems/armorMaterials.js';
import { allLooks } from '../../tools/lookThumbs.mjs';

const helm = { templateIndex: CLASSIC_ARMOR_TEMPLATE.Helm, material: ARMOR_MATERIAL.Steel };

test('LOOK-THUMBS: the steel helm offers every look, the worn one on; a pick wears it, the worn one is no change', () => {
  setLookVariant(helm, 'closed');
  const c = lookChoices(helm);
  assert.deepEqual(c.map((x) => x.value), [...STEEL_HELM_STYLES]);
  assert.deepEqual(c.filter((x) => x.on).map((x) => x.value), [lookVariantsOf(helm).current]);
  assert.ok(c.every((x) => typeof x.label === 'string' && x.thumb === null), 'in node no picture is served - the card names the look');
  assert.equal(setLookVariant(helm, 'open'), true);
  assert.equal(lookVariantsOf(helm).current, 'open');
  assert.equal(setLookVariant(helm, 'open'), false, 'already worn');
  assert.equal(setLookVariant(helm, 'nonsense'), false);
  setLookVariant(helm, 'closed');
  assert.equal(lookChoices({ templateIndex: CLASSIC_ARMOR_TEMPLATE.Cuirass, material: ARMOR_MATERIAL.Ebony }), null, 'one look, no row');
});

test('LOOK-THUMBS: every look of Mac\'s pieces has its committed picture', () => {
  for (const l of allLooks()) {
    assert.ok(existsSync(l.file), `${l.piece} ${l.look}: ${l.file} - run node tools/lookThumbs.mjs`);
  }
});

test('saved Skyrim armor looks fall back to regular steel', () => {
  const m = ARMOR_MATERIAL.Steel;
  assert.equal(setLookVariant(helm, 'horned'), false);
  assert.equal(lookVariantsOf({ ...helm, ownStyle: 'horned' }).current, 'closed');
  assert.equal(lookChoices({ templateIndex: CLASSIC_ARMOR_TEMPLATE.Cuirass, material: m, ownStyle: 'iron' }), null);
});
