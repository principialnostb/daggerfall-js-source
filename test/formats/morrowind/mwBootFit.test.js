import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AFFINE_IDENTITY } from '../../../src/formats/morrowind/mwAffine.js';
import { fitThighPlates, fitTrouserCalves, fitTrousersUnderGreaves, tuckTrouserCuffs } from '../../../src/formats/morrowind/mwBootFit.js';
import { prepareEquipmentFit, preparedEquipmentSources } from '../../../src/formats/morrowind/mwPreparedEquipmentFit.js';

function tube(slot, top, bottom, radius) {
  const positions = Float32Array.from([top, bottom].flatMap((x) => Array.from({ length: 8 }, (_, i) => {
    const angle = i * Math.PI / 4;
    return [x, radius * Math.cos(angle), radius * Math.sin(angle)];
  }).flat()));
  const indices = Uint16Array.from(Array.from({ length: 8 }, (_, i) => {
    const next = (i + 1) % 8;
    return [i, next, next + 8, i, next + 8, i + 8];
  }).flat());
  return { slot, kind: 'rigid', attachRef: 'calf', source: positions, positions, indices };
}

function rig(boot, pants) {
  return {
    pieces: [boot, pants],
    skeleton: { byName: new Map([['bip01 l calf', 'calf'], ['bip01 l foot', 'foot']]) },
    mats: new Map([['calf', AFFINE_IDENTITY], ['foot', { ...AFFINE_IDENTITY, t: [36, 0, 0] }]]),
  };
}

const worn = [{ slot: 'boot', legWear: 'footwear' }, { slot: 'pants', legWear: 'trousers' }];

test('whole trousers clear the skin between their cuff vertices without changing the knee', () => {
  const calf = tube('ankle', 10, 28, 5);
  const pants = tube('pants', 4, 30, 4);
  const arm = rig(calf, pants);
  const rows = [{ slot: 'pants', legWear: 'trousers', wholeTrousers: true }];
  const knee = pants.source.slice(0, 24);
  assert.equal(fitTrouserCalves(arm, rows), true);
  assert.deepEqual(pants.source.slice(0, 24), knee);
  assert.ok(pants.source[25] > 4, 'nearby sections reach the cuff vertex even beyond the body triangles');
  calf.slot = 'boot';
  assert.equal(fitTrouserCalves(arm, rows), false, 'a boot does not act as a skin surface');
});

test('only closed full-length fabric hides the calf triangles it encloses', () => {
  const rows = [{ slot: 'pants', legWear: 'trousers', wholeTrousers: true }];
  for (const cut of ['long', 'short', 'slit']) {
    const calf = tube('ankle', 10, 28, 4);
    const original = calf.indices;
    const pants = tube('pants', 4, cut === 'short' ? 18 : 30, 6);
    if (cut === 'slit') pants.indices = pants.indices.slice(6);
    fitTrouserCalves(rig(calf, pants), rows);
    if (cut === 'long') {
      assert.equal(calf.indices.length, 0);
      assert.equal(calf.calfFitIndices, original);
    } else assert.equal(calf.indices, original);
  }
});

test('whole trousers reuse their fitted source across live poses and refit only when proportions change', () => {
  const calf = tube('ankle', 10, 28, 5);
  const trousers = { ...tube('pants', 6, 24, 4), morphSlot: 'groin' };
  const arm = rig(calf, trousers);
  arm.legWear = [{ slot: trousers.slot, legWear: 'trousers', wholeTrousers: true }];
  arm.pose = new Map();
  arm.fns = { attachmentTransform: (mats, bone) => mats.get(bone) };
  const original = trousers.source.slice();
  prepareEquipmentFit(arm);

  const fitted = preparedEquipmentSources(arm, { bodyWidth: 0.25 });
  assert.notDeepEqual(fitted.get(trousers).source, original);
  arm.mats = new Map([['calf', { ...AFFINE_IDENTITY, t: [12, 0, 0] }], ['foot', AFFINE_IDENTITY]]);
  assert.equal(preparedEquipmentSources(arm, { bodyWidth: 0.25, headScale: 0.4 }), fitted);
  assert.notDeepEqual(preparedEquipmentSources(arm, { bodyWidth: 0.75 }).get(trousers).source, fitted.get(trousers).source);
  assert.equal(preparedEquipmentSources(arm, {}), null);
  assert.deepEqual(trousers.source, original);
});

test('trouser cuffs tuck into the shaft in the source mesh and keep their silhouette above it', () => {
  const boot = tube('boot', 12, 36, 5);
  const pants = tube('pants', 4, 30, 6);
  const original = pants.source;
  assert.equal(tuckTrouserCuffs(rig(boot, pants), worn), true);
  assert.deepEqual(pants.source.slice(0, 24), original.slice(0, 24));
  assert.deepEqual([...pants.source.slice(24, 27)].map((x) => +x.toFixed(2)), [30, 3.2, 0]);
  assert.equal(original[25], 6, 'shared NIF source remains intact');
});

test('low shoes and missing boots do not tuck trousers', () => {
  const pants = tube('pants', 4, 30, 6);
  assert.equal(tuckTrouserCuffs(rig(tube('boot', 31, 36, 5), pants), worn), false);
  assert.equal(tuckTrouserCuffs({ pieces: [pants] }, worn), false);
});

test('pose-only cuff fitting follows the current shaft without editing shared source vertices', () => {
  const boot = tube('boot', 12, 36, 5);
  const pants = tube('pants', 4, 30, 6);
  pants.positions = pants.source.slice();
  boot.positions = boot.source.map((value, i) => i % 3 === 0 ? value : value * 0.8);
  assert.equal(tuckTrouserCuffs(rig(boot, pants), worn, { poseOnly: true }), true);
  assert.equal(pants.positions[25].toFixed(2), '2.56');
  assert.equal(pants.source[25], 6);
  assert.equal(pants.positions[1], 6);
});

test('the rim of an open thigh plate clears the knee and leaves its upper edge in place', () => {
  const plate = tube('right upper leg (plate)', 4, 28, 4);
  const knee = tube('knee', 18, 34, 6);
  const arm = {
    pieces: [plate, knee],
    skeleton: { byName: new Map([['bip01 r thigh', 'thigh'], ['bip01 r calf', 'calf']]) },
    mats: new Map([['thigh', AFFINE_IDENTITY], ['calf', { ...AFFINE_IDENTITY, t: [36, 0, 0] }]]),
  };
  plate.attachRef = 'thigh';
  const original = plate.source;
  assert.equal(fitThighPlates(arm, [{ slot: plate.slot, legWear: 'thighPlate' }]), true);
  assert.deepEqual(plate.source.slice(0, 24), original.slice(0, 24));
  assert.equal(plate.source[25].toFixed(2), '6.90');
  assert.equal(original[25], 4);
  assert.equal(knee.source[25], 6);
});

test('a single trouser mesh fits beneath a bound greave while its uncovered waist stays in place', () => {
  const plate = tube('right upper leg (steel)', 9, 28, 5);
  const pants = tube('groin (whole trousers)', 0, 24, 7);
  plate.attachRef = pants.attachRef = 'thigh';
  const arm = {
    pieces: [plate, pants],
    skeleton: { byName: new Map([['bip01 r thigh', 'thigh'], ['bip01 r calf', 'calf']]) },
    mats: new Map([['thigh', AFFINE_IDENTITY], ['calf', { ...AFFINE_IDENTITY, t: [36, 0, 0] }]]),
  };
  const rows = [
    { slot: plate.slot, partName: 'right upper leg', piece: { kind: 'armor' } },
    { slot: pants.slot, legWear: 'trousers', wholeTrousers: true },
  ];
  const original = pants.source;
  assert.equal(fitTrousersUnderGreaves(arm, [rows[0], { ...rows[1], wholeTrousers: false }]), false,
    'a separate knee panel keeps the same width when the greave replaces its thigh');
  assert.equal(fitTrousersUnderGreaves(arm, rows), true);
  assert.deepEqual(pants.source.slice(0, 24), original.slice(0, 24));
  assert.ok(pants.source[25] > 4 && pants.source[25] <= 4.35, 'the cloth fits inside the plate with clearance');
  assert.equal(original[25], 7);
  assert.equal(plate.source[25], 5);
  plate.slot = 'right upper leg (imperial_chain_greaves)';
  pants.source = original;
  const chainRows = [{ ...rows[0], slot: plate.slot }, rows[1]];
  assert.equal(fitTrousersUnderGreaves(arm, chainRows), true);
  assert.deepEqual(plate.source.slice(0, 24), plate.positions.slice(0, 24), 'the top of the mail keeps its cut');
  assert.ok(plate.source[25] > 6, 'the mail opens over the knee');
  assert.ok(pants.source[25] >= 6, 'the knee stays close to the authored width');
  const exposed = tube(pants.slot, 28, 36, 7);
  exposed.attachRef = 'thigh';
  arm.pieces[1] = exposed;
  assert.equal(fitTrousersUnderGreaves(arm, chainRows), true, 'the mail can still open at the contact line');
  assert.ok(exposed.source[1] > 6 && exposed.source[1] < 7, 'the cloth tapers gently at the hem');
  assert.equal(exposed.source[25], 7, 'the cloth beyond the hem transition keeps its width');
  arm.pieces.shift();
  assert.equal(fitTrousersUnderGreaves(arm, rows), false, 'an unresolved plate leaves clothing intact');
});
