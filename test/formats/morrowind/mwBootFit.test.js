import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AFFINE_IDENTITY } from '../../../src/formats/morrowind/mwAffine.js';
import { bakeSourceDisplacement, fitThighPlates, fitTrouserCalves, fitTrouserHips, fitTrousersUnderGreaves, tuckTrouserCuffs } from '../../../src/formats/morrowind/mwBootFit.js';
import { placeNormalsAtBone } from '../../../src/formats/morrowind/mwBonePlacement.js';
import { prepareEquipmentFit, preparedEquipmentSources } from '../../../src/formats/morrowind/mwPreparedEquipmentFit.js';
import { poseEquipmentMorph } from '../../../src/formats/morrowind/mwEquipmentFit.js';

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

test('a folded trouser leg tucks into its own plate and boot even when the other joint is closer', () => {
  for (const boot of [false, true]) {
    const shell = tube(boot ? 'left foot (steel)' : 'left upper leg (steel)', 0, 32, 5);
    const pants = tube('pants', 12, 24, 9);
    pants.batch = { skin: { bones: [{ name: 'bip01 l calf', indices: [0, 8], weights: [1, 1] }] } };
    const arm = rig(shell, pants);
    for (const [bone, x] of [['thigh', -32], ['calf', 0], ['foot', 36]]) {
      for (const [side, y] of [['l', 0], ['r', 12]]) {
        const ref = side + bone;
        arm.skeleton.byName.set('bip01 ' + side + ' ' + bone, ref);
        arm.mats.set(ref, { ...AFFINE_IDENTITY, t: [boot ? x : x + 32, y, 0] });
      }
    }
    const rows = [{ slot: shell.slot, partName: boot ? 'left foot' : 'left upper leg', legWear: boot ? 'footwear' : 'thighPlate' },
      { slot: 'pants', wholeTrousers: true, legWear: 'trousers' }];
    const fit = boot ? tuckTrouserCuffs : fitTrousersUnderGreaves;
    assert.ok(fit(arm, rows, { poseOnly: true }));
    assert.ok(pants.positions[1] > 0 && pants.positions[1] < 5);
  }
});

test('tassets tuck a whole trouser waist only where metal covers it', () => {
  const plate = tube('skirt (steel)', -6, 6, 6);
  const pants = tube('pants', -4, 9, 8);
  for (const p of [plate, pants]) {
    for (let i = 0; i < p.positions.length; i += 3) {
      const [h, x, y] = p.positions.slice(i, i + 3);
      p.positions.set([x, y, h], i);
    }
  }
  plate.indices = plate.indices.slice(0, 12);
  const arm = rig(plate, pants);
  arm.skeleton.byName.set('bip01 pelvis', 'calf');
  const rows = [{ piece: { kind: 'armor' }, partName: 'skirt', slot: plate.slot }, { slot: 'pants', wholeTrousers: true }];
  assert.ok(fitTrouserHips(arm, rows, { poseOnly: true }));
  assert.ok(pants.positions[0] < 6);
  assert.equal(pants.positions[12], -8, 'open side');
  assert.equal(pants.positions[24], 8, 'above the belt');
});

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

test('a calf triangle spanning the cuff stays covered across a continuous trouser and boot overlap', () => {
  const rows = [...worn, { slot: 'pants', wholeTrousers: true }];
  for (const style of ['overlap', 'gap', 'open', 'missing', 'one leg']) {
    // The last vertex can sit just beyond the foot joint at x=36.
    const calf = tube('ankle', 10, 38, 4);
    const original = calf.indices;
    const pants = tube('pants', 4, 24, 6);
    const boot = tube('boot', style === 'gap' ? 26 : 17, 40, 5);
    if (style === 'open') boot.indices = boot.indices.slice(6);
    if (style === 'one leg') {
      for (let i = 1; i < boot.positions.length; i += 3) boot.positions[i] += 18;
    }
    const arm = rig(boot, pants);
    if (style === 'missing') arm.pieces.shift();
    arm.pieces.push(calf);
    fitTrouserCalves(arm, rows);
    if (style === 'overlap') {
      assert.equal(calf.indices.length, 0);
      assert.equal(calf.calfFitIndices, original);
    } else assert.equal(calf.indices, original, style);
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

test('the exposed knee and boot share a fitted source across poses without applying width twice', () => {
  const boot = tube('boot', 12, 36, 5);
  const knee = tube('knee', 4, 17, 6);
  const arm = rig(boot, knee);
  const hip = tube('groin', -32, -25, 8);
  arm.pieces.push(hip);
  arm.legWear = [{ slot: boot.slot, legWear: 'footwear' }];
  arm.pose = new Map();
  arm.fns = { attachmentTransform: (mats, bone) => mats.get(bone) };
  prepareEquipmentFit(arm);
  const shape = { bodyWidth: 0.8, calfThickness: 0.75 };
  const sources = preparedEquipmentSources(arm, shape);
  assert.ok(sources.has(boot));
  assert.ok(sources.has(hip), 'an exposed thigh can meet the hip when only the boots are worn');
  assert.notDeepEqual(sources.get(knee).source, knee.source);
  knee.positions = sources.get(knee).source.map((v, i) => v + (i % 3 === 0 ? 12 : 0));
  const raised = knee.positions.slice();
  poseEquipmentMorph([knee], shape, { fittedSources: sources });
  assert.deepEqual(knee.positions, raised);
  assert.equal(preparedEquipmentSources(arm, shape), sources);
});

test('a welded skin normal survives the fitted source on a rotated mirrored limb', () => {
  const shin = { ...tube('ankle', 10, 28, 4), mirrored: true };
  const at = { a: [0, -2, 0, 2, 0, 0, 0, 0, 2], t: [0, 0, 0] };
  const normals = shin.positions.map((_, i) => [0, 0.6, 0.8][i % 3]);
  const source = bakeSourceDisplacement({ mats: new Map([['calf', at]]) }, shin, shin.positions, normals);
  const posed = placeNormalsAtBone(source.sourceNormals, at, true);
  for (const [i, value] of normals.entries()) assert.ok(Math.abs(value - posed[i]) < 1e-6);
  assert.equal(shin.sourceNormals, undefined, 'the original limb is shared with other bodies');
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
  assert.equal(plate.source[25].toFixed(2), '7.50');
  assert.equal(original[25], 4);
  assert.equal(knee.source[25], 6);
});

test('a poleyn tucks the shared skin seam only on its covered side', () => {
  const boot = tube('boot', 2, 35, 5);
  const cap = tube('boot', -7, 3, 5);
  cap.indices = cap.indices.slice(0, 12);
  const knee = tube('knee', -4, 20, 6);
  const thigh = tube('upperleg', -15, -4, 6);
  const arm = rig(boot, knee);
  arm.pieces.push(cap, thigh);
  assert.ok(tuckTrouserCuffs(arm, [worn[0]]));
  assert.ok(knee.source[1] < 5);
  assert.equal(knee.source[13], -6, 'skin at the open back remains at its original radius');
  assert.deepEqual(knee.source.slice(0, 24), thigh.source.slice(24), 'both sides of the skin seam meet');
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
  const open = { ...plate, indices: plate.indices.slice(0, 12) };
  const liner = { ...pants, source: original };
  assert.ok(fitTrousersUnderGreaves({ ...arm, pieces: [open, liner] }, rows));
  assert.equal(liner.source[37], -7, 'a front plate leaves the cloth at the back of the knee full width');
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
