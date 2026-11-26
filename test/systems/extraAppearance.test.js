import { MOD_PACKS } from '../../src/systems/enhancedModCatalog.js';
import { modResourceGlob } from '../../src/systems/enhancedModResources.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getPref, setPref, _resetForTests } from '../../src/systems/uiPrefs.js';
import { extraAppearanceEnabled } from '../../src/systems/extraAppearance.js';
import { ownArmorParts } from '../../src/characters/ownModels/ownArmorModels.js';
for(const pack of MOD_PACKS.filter(p=>p.group==='bodies')) { const path='../../Mods/'+pack.folder+'/test.nif'; modResourceGlob('../../Mods/**/*',{[path]:'test-url'}); }

test('extra armor falls back when disabled and restores the saved variant when enabled',()=>{
 const saved={'test':'iron'},base=[{model:'plate.nif'}],iron=[{model:'iron.nif'}];
 const own={id:'test',parts:base,styles:{iron}};
 setPref('modelCustomization',true);setPref('extraArmorLooks',true);
 assert.equal(ownArmorParts(own,{looks:saved,hasModel:()=>true}),iron);
 setPref('extraArmorLooks',false);
 assert.equal(ownArmorParts(own,{looks:saved,hasModel:()=>true}),base);
 assert.equal(saved.test,'iron');
 setPref('extraArmorLooks',true);
 assert.equal(ownArmorParts(own,{looks:saved,hasModel:()=>true}),iron);
 setPref('modelCustomization',false);
 assert.equal(ownArmorParts(own,{looks:saved,hasModel:()=>true}),base);
 _resetForTests();
});
test('turning off extra cloak looks preserves the saved style and other equipment switches', (t) => {
  t.after(_resetForTests);
  setPref('modelCustomization',true);
  setPref('mwCloakLooks',{154:'wolf-white'});
  setPref('extraCloakLooks',true);
  assert.equal(extraAppearanceEnabled('cloak'),true);
  setPref('extraCloakLooks',false);
  assert.equal(extraAppearanceEnabled('cloak'),false);
  assert.equal(extraAppearanceEnabled('armor'),true);
  assert.equal(extraAppearanceEnabled('weapon'),true);
  setPref('extraCloakLooks',true);
  assert.equal(extraAppearanceEnabled('cloak'),true);
  assert.deepEqual(getPref('mwCloakLooks'),{154:'wolf-white'});
});
