import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyAppearanceSet, setColours } from '../../src/characters/ownModels/barbarianSet.js';
import { wornEquipKeyOf } from '../../src/combat/fpArm.js';
import { composeWornArmor } from '../../src/formats/morrowind/mwItemMap.js';
import { parseNif } from '../../src/formats/morrowind/mwNifFile.js';

test('each inventory set colour composes the complete outfit and references its shipped textures', () => {
  const meshes = new Set();
  const textures = new Set();
  const keys = new Set();
  for (const selection of setColours) {
    const pieces = applyAppearanceSet([], selection);
    keys.add(wornEquipKeyOf(pieces));
    const { adds, notes } = composeWornArmor({ pieces, armors: [], clothes: [], bodyPool: [] });
    assert.deepEqual(notes, []);
    assert.equal(adds.length, 9);
    const suffix = selection.slice(setColours[0].length).replace('-', '_');
    assert.ok(adds.some(part => part.model === `pixal_wolf_cloak${suffix}.nif`));
    const maps = new Set();
    for (const { model } of adds) {
      meshes.add(model);
      const bytes = readFileSync(new URL(`../../src/assets/mw/meshes/${model}`, import.meta.url));
      for (const record of parseNif(bytes).records) {
        if (record.type === 'NiSourceTexture' && record.external) maps.add(record.fileName);
      }
    }
    assert.deepEqual(maps, new Set([`pixal_barbarian${suffix}.dds`, 'pixal_barbarian_helmet.dds',
      `pixal_wolf_hide${suffix}.dds`, `pixal_wolf_clumps${suffix}.dds`]));
    for (const file of maps) {
      if (!textures.has(file)) {
        const bytes = readFileSync(new URL(`../../src/assets/mw/textures/${file}`, import.meta.url));
        assert.equal(bytes.toString('ascii', 0, 4), 'DDS ');
        textures.add(file);
      }
    }
  }
  assert.equal(keys.size, 3, 'a colour change must invalidate the worn mesh');
  assert.equal(meshes.size, 25);
  assert.equal(textures.size, 10);
});

test('the cosmetic recipe preserves the shield and clearing restores the real outfit', () => {
  const shield = { kind: 'armor', templateIndex: 109 };
  const cuirass = { kind: 'armor', templateIndex: 102, material: 3 };
  const worn = [shield, cuirass];
  const dressed = applyAppearanceSet(worn, setColours[0]);
  assert.ok(dressed.includes(shield));
  assert.ok(!dressed.includes(cuirass));
  assert.deepEqual(worn, [shield, cuirass]);
  assert.equal(applyAppearanceSet(worn, null), worn);
});
