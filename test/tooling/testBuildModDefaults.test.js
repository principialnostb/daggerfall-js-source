import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyMediumTextureDefaults } from '../../tools/testBuildModDefaults.mjs';

const settings = readFileSync(new URL('../../src/systems/modSettings.js', import.meta.url), 'utf8');
const name = 'WestlysFacesRefurbishedSource';
const declaration = new RegExp('(' + name + ': Object\\.freeze\\(\\{\\r?\\n[ \\t]+default: )[^,]+,');
const withValue = value => settings.replace(declaration, (_, prefix) => prefix + value + ',');

test('medium build accepts working defaults and already selected EMC defaults without changing other keys', () => {
  const target = applyMediumTextureDefaults(settings);
  assert.equal(applyMediumTextureDefaults(target), target);
  assert.equal(applyMediumTextureDefaults(withValue('1')), target);
  assert.equal(applyMediumTextureDefaults(withValue('2')), target);
  assert.ok(target.includes('HighResolutionBetterBodyFemaleTexturesSource: Object.freeze({'));
  assert.equal(target.match(/HighResolutionBetterBodyFemaleTexturesSource: Object\.freeze\(\{\r?\n\s+default: ([^,]+)/)[1],
    settings.match(/HighResolutionBetterBodyFemaleTexturesSource: Object\.freeze\(\{\r?\n\s+default: ([^,]+)/)[1]);
});

test('medium build rejects an unexpected value, duplicate, or missing declaration for that key', () => {
  assert.throws(() => applyMediumTextureDefaults(withValue('3')), /Unexpected build default for WestlysFacesRefurbishedSource/);
  assert.throws(() => applyMediumTextureDefaults(settings + '\n' + name + ': Object.freeze({\n default: 2,\n}),'), /Duplicate build default/);
  assert.throws(() => applyMediumTextureDefaults(settings.replace(declaration, 'Unrelated: Object.freeze({\n default: 2,')), /Build default missing: WestlysFacesRefurbishedSource/);
});
