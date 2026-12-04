import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyFrameFromBounds, deformPlayerBodyGeometry, measureBodyFrame } from '../../../src/characters/bodyShape.js';
import { garmentFitSurfaces, fitGarmentToSurfaces } from '../../../src/formats/morrowind/mwSkinTransfer.js';
import { configureEquipmentFit, fitMorphedEquipment, poseEquipmentMorph } from '../../../src/formats/morrowind/mwEquipmentFit.js';
import { assembleFirstPersonArm, poseAssembly } from '../../../src/formats/morrowind/mwFirstPerson.js';
import { prepareEquipmentFit } from '../../../src/formats/morrowind/mwPreparedEquipmentFit.js';
import { AFFINE_IDENTITY } from '../../../src/formats/morrowind/mwAffine.js';
import { ARMO_PART, composeWornArmor } from '../../../src/formats/morrowind/mwItemMap.js';
import { skinnedMeshesToNif } from '../../../tools/nifWrite.mjs';
import { retailSkeleton } from '../../fixtures/mw/retailRig.mjs';

test('leg gap separates both feet along the posed hip axis for skin and rigid trousers', () => {
  for (const [dx, dy] of [[-1, 0], [0, 1]]) {
    const mats = new Map(), byName = new Map();
    for (const [side, sign] of [['l', 1], ['r', -1]]) {
      for (const [name, z] of [['thigh', 60], ['calf', 32], ['foot', 5]]) {
        const key = 'bip01 ' + side + ' ' + name;
        byName.set(key, key);
        mats.set(key, { t: [dx * sign * 5, dy * sign * 5, z] });
      }
    }
    const frame = measureBodyFrame([{ slot: 'chest', positions: [-10,-10,0,10,10,100] }], { byName }, mats);
    for (const [side, sign] of [['L', 1], ['R', -1]]) for (const kind of ['rigid','skinned','unweighted']) {
      const positions = Float32Array.of(5 * dx * sign, 5 * dy * sign, 5);
      const bone = 'Bip01 ' + side + ' Foot';
      const piece = { slot: 'foot', kind, positions, bone,
        ...(kind === 'skinned' ? { batch: { skin: { bones: [{ name: bone, weights: [1], indices: [0] }] } } } : {}) };
      deformPlayerBodyGeometry(piece, { legGap: 1 }, frame);
      assert.ok((positions[0] * dx + positions[1] * dy) * sign > 5, kind + ' ' + side);
      if (kind === 'rigid') {
        const covered = { ...piece, positions: Float32Array.of(5 * dx * sign, 5 * dy * sign, 5) };
        deformPlayerBodyGeometry(covered, { legGap: 1 }, { ...frame, torsoHalfX: 40 });
        assert.deepEqual(covered.positions, positions, 'hiding the torso cannot change the leg spread');
      }
    }
  }
});

test('Expensive Pants 6 keeps the authored panel regardless of display label', () => {
  const options = id => ({
    pieces: [{ kind: 'clothing', name: 'Casual Pants', mwRecord: id }],
    clothes: [{ id, name: 'Expensive Pants', type: 0, model: 'ground.nif',
      parts: [{ part: ARMO_PART.findIndex(p => p.name === 'left knee'), male: 'knee' }] }],
    bodyPool: [{ id: 'knee', model: 'c/c_m_pants_expensive_k.nif' }],
  });
  assert.equal(composeWornArmor(options('expensive_pants_02')).adds[0].fitMode, 'posedClearance');
  assert.equal(composeWornArmor(options('expensive_pants_03')).adds[0].fitMode, 'trousers');
});

test('one Westly footwear record binds the pair and keeps skin under open straps', async () => {
  const left = ARMO_PART.findIndex(p => p.name === 'left foot');
  const right = ARMO_PART.findIndex(p => p.name === 'right foot');
  const twoFeet = [{ part: left, male: 'slippers' }, { part: right }];
  const model = 'cmsc/sh/war_misc_slp02a.nif';
  const id = 'war_misc_slppr_02a';
  const options = {
    pieces: [{ kind: 'clothing', name: 'Shoes', mwRecord: id }],
    clothes: [{ id, type: 1, model: 'ground.nif', parts: twoFeet }],
    bodyPool: [{ id: 'slippers', model }],
  };
  const equipped = composeWornArmor(options);
  assert.deepEqual(equipped.shadows, []);
  const [shoes] = equipped.adds;
  assert.equal(equipped.adds.length, 1);
  assert.equal(shoes.showsSkin, true);
  const closed = { ...options, bodyPool: [{ id: 'slippers', model: 'cmsc/sh/war_misc_sho02a.nif' }] };
  const covered = composeWornArmor(closed);
  assert.deepEqual(covered.shadows, ['foot:right', 'foot:left']);
  assert.equal(covered.adds[0].pairedFootwearShadow, 'foot:right');
  assert.deepEqual(composeWornArmor({ ...closed, hasMesh: () => false }).shadows, []);
  assert.deepEqual(composeWornArmor({ ...options, hasMesh: () => false }).shadows, []);
  assert.deepEqual(composeWornArmor({ ...options, beast: true, beastWear: { feet: 'shafts', helm: 'worn' } }).shadows, []);

  const mesh = { positions: [-6, 0, 0, -4, 0, 0, -6, 2, 0, 4, 0, 0, 6, 0, 0, 4, 2, 0], indices: [0, 1, 2, 3, 4, 5] };
  const feet = ['Bip01 L Foot', 'Bip01 R Foot'];
  const bytes = skinnedMeshesToNif([{
    mesh, name: 'Tri Left Foot', texture: 'shoe.dds', weights: mesh.indices.map(i => [[feet[i < 3 ? 0 : 1], 1]]),
  }], { bones: feet.map(name => ({ name, bind: AFFINE_IDENTITY })) });
  const arm = await assembleFirstPersonArm({ skeletonBytes: retailSkeleton(), parts: [{ ...shoes, bytes }] });
  assert.ok(arm.ok, arm.error);
  assert.equal(arm.pieces.length, 1);
  assert.deepEqual(Array.from(arm.pieces[0].indices), mesh.indices);
});

test('a hidden Better Bodies section supplies fitting geometry without a retail BODY record', async () => {
  const bone = 'Bip01 Spine2';
  const mesh = { positions: [5, -2, 100, 5, 2, 100, 5, 0, 105], indices: [0, 1, 2] };
  const nif = (name) => skinnedMeshesToNif([
    { name, mesh, texture: 't.dds', weights: mesh.indices.map(() => [[bone, 1]]) },
  ], { bones: [{ name: bone, bind: AFFINE_IDENTITY }] });
  const arm = await assembleFirstPersonArm({
    skeletonBytes: retailSkeleton(),
    parts: [
      { slot: 'betterBodies', bones: [], bytes: nif('Tri Chest'), hideSlots: ['chest'] },
      { slot: 'shirt', partName: 'cuirass', bones: [], bytes: nif('Tri Shirt'), morphSlot: 'chest', fitMode: 'shirt', fitBodySlots: ['chest'], fitSources: [] },
    ],
  });
  assert.ok(arm.ok, arm.error);
  assert.deepEqual(arm.pieces.map(p => [p.slot, p.bodyClearance?.sources.map(s => s.fitSlot)]), [['shirt', ['chest']]]);
  const [shirt] = arm.pieces;
  const [donor] = shirt.bodyClearance.sources;
  const { skinBatch } = arm.fns;
  let donorPasses = 0;
  arm.fns = {
    ...arm.fns,
    skinBatch(batch, ...args) {
      if (batch === donor) donorPasses++;
      return skinBatch(batch, ...args);
    },
  };
  arm.legWear = [];
  const original = shirt.batch.positions.slice();
  prepareEquipmentFit(arm);
  assert.notDeepEqual(shirt.batch.positions, original, 'a shirt on a neutral NPC is fitted at bind');
  poseAssembly(arm, { bodyProportions: { bodyWidth: 0.3 } });
  assert.ok(donorPasses > 0);
  const prepared = arm.preparedEquipmentFit.sources.get(shirt).batch;
  assert.notDeepEqual(prepared.positions, shirt.batch.positions);
  donorPasses = 0;
  poseAssembly(arm, { time: 1, bodyProportions: { bodyWidth: 0.3 } });
  assert.equal(arm.preparedEquipmentFit.sources.get(shirt).batch, prepared);
  assert.equal(donorPasses, 0);
});

test('a bound whole shirt masks covered skin and keeps the collar and cuffs', () => {
  const sleeveBones = ['l upperarm', 'r upperarm', 'l forearm', 'r forearm', 'pelvis', 'spine2']
    .map((name, ref) => ({ name: `bip01 ${name}`, ref }));
  const shirt = { slot: 'shirt', prepareClearance: 'wholeShirt', batch: { skin: { bones: sleeveBones } } };
  const bare = ['upperarm:left', 'upperarm:right', 'forearm:right', 'wrist:right', 'hand:right']
    .map(bodySection => ({ slot: 'betterBodies', bodySection }));
  const chestIndices = Uint16Array.of(0, 1, 2, 3, 4, 5);
  const chest = {
    slot: 'betterBodies', bodySection: 'chest', indices: chestIndices,
    batch: { indices: chestIndices },
    positions: Float32Array.of(8, 0, 101, 9, 0, 101, 9, 0, 105, -1, 0, 109, 1, 0, 109, 0, 0, 111),
  };
  const skeleton = { byName: new Map([['bip01 pelvis', 0], ['bip01 spine2', 1], ['bip01 neck', 2]]) };
  const mats = new Map([[0, { t: [0, 0, 76] }], [1, { t: [0, 0, 104] }], [2, { t: [0, 0, 114] }]]);
  const arm = { legWear: [], skeleton, mats, pieces: [shirt, ...bare, chest] };
  prepareEquipmentFit(arm);
  assert.deepEqual(arm.pieces, [shirt, ...bare.slice(3), chest]);
  assert.deepEqual(chest.indices, Uint16Array.of(3, 4, 5));
  assert.deepEqual(chest.batch.indices, Uint16Array.of(0, 1, 2, 3, 4, 5), 'the fitting donor keeps the full surface');

  const partial = { ...shirt, batch: { skin: { bones: sleeveBones.slice(0, 3) } } };
  const uncovered = { ...chest, indices: chestIndices };
  const missingSleeve = { legWear: [], skeleton, mats, pieces: [partial, ...bare, uncovered] };
  prepareEquipmentFit(missingSleeve);
  assert.deepEqual(missingSleeve.pieces, [partial, ...bare, uncovered]);
  assert.equal(uncovered.indices, chestIndices);
});

test('trouser clearance follows the morphed pose of a covered thigh', () => {
  const source = {
    fitSlot: 'upperleg',
    fitBone: 'left upper leg',
    positions: Float32Array.of(5, -2, 3, 5, 2, 3, 5, 0, 7),
    indices: Uint16Array.of(0, 1, 2),
  };
  const frame = bodyFrameFromBounds({ minX: -5, maxX: 5, minY: -2, maxY: 2, minZ: 0, maxZ: 20 });
  const piece = {
    positions: Float32Array.of(5.3, 0, 5),
    bodyClearance: { sources: [source], side: 'left', clearance: 0.24 },
  };
  const ctx = {
    pose: 0,
    skinBatch(batch, _skeleton, pose, _mats, out) {
      out.set(batch.positions);
      for (let i = 0; i < out.length; i += 3) out[i] += pose;
    },
  };
  fitMorphedEquipment([piece], {}, frame, ctx);
  assert.ok(Math.abs(piece.positions[0] - 5.3) < 1e-5);
  ctx.pose = 0.5;
  fitMorphedEquipment([piece], { bodyWidth: 1 }, frame, ctx);
  assert.ok(Math.abs(piece.positions[0] - (5.5 * 1.15 + 0.24)) < 1e-5);
  assert.deepEqual(source.positions, Float32Array.of(5, -2, 3, 5, 2, 3, 5, 0, 7));
});

test('whole trousers take up excess room at the thigh and keep their knee profile', () => {
  const frame = bodyFrameFromBounds({ minX: -5, maxX: 5, minY: -2, maxY: 2, minZ: 0, maxZ: 40 });
  const { pelvis, knee } = frame.z;
  const donor = {
    fitSlot: 'upperleg',
    positions: Float32Array.of(5, -4, knee - 1, 5, 4, knee - 1, 5, 0, pelvis + 4),
    indices: Uint16Array.of(0, 1, 2),
  };
  const piece = { positions: Float32Array.of(8, 0, pelvis, 8, 0, knee), indices: Uint16Array.of(0, 1, 0) };
  configureEquipmentFit([piece], { fitMode: 'wholeTrousers', morphSlot: 'groin' }, [donor]);
  fitMorphedEquipment([piece], {}, frame, { skinBatch: (batch, _skeleton, _pose, _mats, out) => out.set(batch.positions) });
  assert.deepEqual(piece.positions, Float32Array.of(7.2, 0, pelvis, 8, 0, knee));
});

test('reflected trouser panels keep outward normals after the morph and clearance passes', () => {
  const indices = Uint16Array.of(0, 1, 2);
  const source = {
    fitSlot: 'upperleg',
    fitBone: 'left upper leg',
    positions: Float32Array.of(-5, -2, 3, -5, 2, 3, -5, 0, 7),
    indices: Uint16Array.of(0, 2, 1),
  };
  const frame = bodyFrameFromBounds({ minX: -5, maxX: 5, minY: -2, maxY: 2, minZ: 0, maxZ: 20 });
  const piece = {
    slot: 'upperleg',
    mirrored: true,
    indices,
    normals: new Float32Array(9),
    positions: Float32Array.of(-5.1, -1, 4, -5.1, 1, 4, -5.1, 0, 5),
    bodyClearance: { sources: [source], side: 'left', clearance: 0.24, maxClearance: 0.75 },
  };
  const morph = { bodyWidth: 1 };
  const ctx = { skinBatch(batch, _skeleton, _pose, _mats, out) { out.set(batch.positions); } };
  deformPlayerBodyGeometry(piece, morph, frame);
  assert.ok(piece.normals[0] < -0.99, 'the body morph respects the reflected winding');
  fitMorphedEquipment([piece], morph, frame, ctx);
  assert.ok(piece.positions[0] < -5.98);
  assert.ok(piece.normals[0] < -0.99, 'the clearance pass respects the same winding');
  for (let i = 0; i < piece.positions.length; i += 3) piece.positions[i] = -7;
  fitMorphedEquipment([piece], morph, frame, ctx);
  assert.ok(Math.abs(piece.positions[0] - (-5.75 - 0.75)) < 1e-5, 'excess material moves inward to its upper clearance limit');
});

test('a long thigh plate follows the leg cross-section without changing its length', () => {
  const positions = Float32Array.of(3, 0, 3, 5, 0, 3, 3, 0, 17);
  const plate = { slot: 'right upper leg (plate)', positions, indices: Uint16Array.of(0, 1, 2) };
  configureEquipmentFit([plate], { fitMode: 'rigid', morphSlot: 'upperleg' }, []);
  assert.equal(plate.prepareClearance, 'armour');
  poseEquipmentMorph([plate], { bodyWidth: 1 }, {});
  assert.ok(Math.abs((positions[3] - positions[0]) - 2.3) < 1e-5);
  assert.equal(positions[8] - positions[2], 14);
});

test('a rigid accessory follows the donor as a single shape', () => {
  const source = { fitSlot: 'upperleg', positions: Float32Array.of(1, 0, 5, 5, 0, 5) };
  const frame = bodyFrameFromBounds({ minX: -5, maxX: 5, minY: -2, maxY: 2, minZ: 0, maxZ: 20 });
  const plate = {
    positions: Float32Array.of(0, 0, 5, 6, 0, 5, 3, 2, 5),
    normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
    rigidBodySources: [source],
  };
  const ctx = { skinBatch(batch, _skeleton, _pose, _mats, out) { out.set(batch.positions); } };
  fitMorphedEquipment([plate], { bodyWidth: 1 }, frame, ctx);
  assert.ok(Math.abs(plate.positions[3] - 6.9) < 1e-5);
  assert.ok(Math.abs(plate.positions[7] - 2.3) < 1e-5);
  assert.deepEqual(plate.normals, Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1));
});


test('equipment fitting keeps abbreviated skeleton sides separate', () => {
  const left = { fitBone: 'Bip01 L Calf' };
  const right = { fitBone: 'Bip01 R Calf' };
  const piece = { bone: 'Bip01 L Foot', indices: Uint16Array.of(0, 1, 2) };
  configureEquipmentFit([piece], { fitMode: 'rigid' }, [left, right]);
  assert.deepEqual(piece.rigidBodySources, [left]);
  configureEquipmentFit([piece], { fitMode: 'cloth' }, [left, right]);
  assert.equal(piece.bodyClearance.side, 'left');
});

test('equidistant garment seams keep the normal of the first visited triangle', () => {
  const positions = [];
  const indices = [];
  for (let i = 0; i < 10; i++) {
    positions.push(-1, -1, 0, 1, -1, 0, 0, 1, 0);
    const start = 3 * i;
    // The first triangle of the right leaf faces the opposite way.
    if (i === 5) indices.push(start, start + 2, start + 1);
    else indices.push(start, start + 1, start + 2);
  }
  const source = { positions: Float32Array.from(positions), indices: Uint16Array.from(indices) };
  const surfaces = garmentFitSurfaces([source], (batch, posed) => posed.set(batch.positions));
  const garment = { positions: Float32Array.of(0, 0, 0) };
  const fitted = fitGarmentToSurfaces(garment, surfaces, { clearance: 0.25 });
  assert.deepEqual(fitted.positions, Float32Array.of(0, 0, -0.25));
  assert.deepEqual(garment.positions, Float32Array.of(0, 0, 0));
  assert.equal(fitGarmentToSurfaces(garment, surfaces, { maxDistance: 0 }), garment);
});

test('cached garment neighbourhoods follow moving triangles, poses and topology edits', () => {
  const indices = Uint16Array.from({ length: 36 }, (_, i) => i);
  const body = { indices, positions: new Float32Array(108) };
  const garment = { positions: Float32Array.of(0, 0, 0, 0.2, 0.1, -0.1, 4, 2, 2) };
  const history = new WeakMap();
  const pose = (batch, out) => out.set(batch.positions);
  const compare = (options) => {
    const reference = fitGarmentToSurfaces(garment, garmentFitSurfaces([body], pose), options);
    const fitted = fitGarmentToSurfaces(garment, garmentFitSurfaces([body], pose, history), options);
    assert.deepEqual(fitted.positions, reference.positions);
    assert.deepEqual(fitted.clearanceFit, reference.clearanceFit);
    assert.equal(fitted === garment, reference === garment);
    return fitted;
  };
  for (let frame = 0; frame < 32; frame++) {
    const shift = frame < 12 ? 0 : 48;
    garment.positions[0] = shift;
    garment.positions[3] = shift + 0.2;
    for (let i = 0; i < 12; i++) {
      const x = shift + (i === 0 || frame >= 20 ? 0 : 3 + i);
      const z = i === 0 && frame >= 20 ? 4 : 0;
      body.positions.set([x - 1, -1, z, x + 1, -1, z, x, 1, z], 9 * i);
    }
    // Half the coincident triangles face the other way. Change connectivity in place.
    if (frame === 18) for (let i = 1; i < 12; i += 2) {
      const k = i * 3;
      [indices[k + 1], indices[k + 2]] = [indices[k + 2], indices[k + 1]];
    }
    compare({ clearance: 0.25, maxDistance: 2 });
    compare({ clearance: 0.1, maxDistance: 4, conform: true, ease: 0.3 });
  }
  body.positions.fill(0);
  compare({ clearance: 0.25 });
});

test('a clearance search retries its full radius after a pose moves away from the previous hit', () => {
  const body = {
    positions: Float32Array.of(-2, -2, 0, 2, -2, 0, 0, 2, 0),
    indices: Uint16Array.of(0, 1, 2),
  };
  const garment = { positions: Float32Array.of(0, 0, 0) };
  const pose = (batch, out) => out.set(batch.positions);
  const history = new WeakMap();
  const options = { conform: true, clearance: 0.25, maxDistance: 4 };
  for (const z of [0, 2, 4, 1]) {
    garment.positions[2] = z;
    const surfaces = garmentFitSurfaces([body], pose, history);
    const actual = fitGarmentToSurfaces(garment, surfaces, options);
    const expected = fitGarmentToSurfaces(garment, garmentFitSurfaces([body], pose), options);
    assert.equal(actual === garment, z === 4);
    assert.deepEqual(actual.positions, expected.positions);
    assert.deepEqual(actual.clearanceFit, expected.clearanceFit);
  }
});

test('head scale keeps mirrored normals and smooth lighting across body sections in the posed frame', () => {
  const section = (xyz, mirrored = false) => ({
    slot: 'betterBodies', positions: Float32Array.from(xyz), indices: Uint16Array.of(0, 1, 2),
    normals: new Float32Array(9).fill(-3), mirrored,
  });
  const xy = section([0, 0, 1, 1, 0, 1, 0, 1, 1]);
  const xz = section([0, 0, 1, 1, 0, 1, 0, 0, 2], true);
  const positions = [xy.positions.slice(), xz.positions.slice()];
  poseEquipmentMorph([xy, xz], { headScale: 0.6 }, {});
  assert.deepEqual(xy.positions, positions[0]);
  assert.deepEqual(xz.positions, positions[1]);
  const seam = [0, Math.SQRT1_2, Math.SQRT1_2];
  assert.deepEqual(xy.normals, Float32Array.from([...seam, ...seam, 0, 0, 1]));
  assert.deepEqual(xz.normals, Float32Array.from([...seam, ...seam, 0, 1, 0]));
});

test('head-only poses establish sidedness for an unlabelled mod limb before a later body morph', () => {
  const part = () => ({
    slot: 'betterBodies', positions: Float32Array.of(2, 0, 2, 2, 1, 2, 3, 0, 3),
    batch: { skin: { bones: [{ name: 'Bip01 UpperArm', weights: [1, 1, 1], indices: [0, 1, 2] }] } },
  });
  const head = part(), full = part();
  poseEquipmentMorph([head], { headScale: 0.5 }, {});
  poseEquipmentMorph([full], { shoulderWidth: 0.5 }, {});
  const nextPose = Float32Array.of(-2, 0, 2, -2, 1, 2, -3, 0, 3);
  head.positions.set(nextPose);
  full.positions.set(nextPose);
  poseEquipmentMorph([head], { shoulderWidth: 0.5 }, {});
  poseEquipmentMorph([full], { shoulderWidth: 0.5 }, {});
  assert.deepEqual(head.positions, full.positions);
});

test('zero and head-only poses preserve the next mixed morph on a body with a weighted tail', () => {
  const xyz = [0.45, 0.3, 0.60, 0.35, 0.28, 0.64, 0.4, 0.35, 0.62, 0.55, -0.4, 0.84, -1, -1, 0, 1, 1, 1];
  // The full region and normal pass on these triangles, including an anchored tail corner.
  const positions = Float32Array.from([0.45, 0.3, 0.60, 0.354132652, 0.279391021, 0.64,
    0.412222356, 0.349289626, 0.62, 0.545877576, -0.399980575, 0.840101242, -1, -1, 0, 1, 1, 1]);
  const normals = Float32Array.from([-0.396526575, 0.0675761104, -0.915532708, -0.0556324460, 0.317125946, 0.946750343,
    -0.0556324460, 0.317125946, 0.946750343, -0.00725058652, 0.280647069, 0.959783673, 0, 0, 0, 0, 0, 0]);
  const morph = { hipWidth: 0.45, buttockProjection: -0.65, breastSize: 0.55, waistDepth: -0.32 };
  for (const initial of [{}, { headScale: 0.6 }]) {
    const piece = {
      slot: 'betterBodies', positions: Float32Array.from(xyz), normals: new Float32Array(xyz.length),
      indices: Uint16Array.of(0, 1, 2, 1, 3, 2),
      batch: { skin: { bones: [
        { name: 'Bip01 Tail1', indices: [0], weights: [1] },
        { name: 'Bip01 Spine', indices: [1, 2, 3], weights: [1, 1, 1] },
      ] } },
    };
    poseEquipmentMorph([piece], initial, {});
    assert.deepEqual(piece.positions, Float32Array.from(xyz));
    poseEquipmentMorph([piece], morph, {});
    assert.deepEqual(piece.positions, positions);
    assert.deepEqual(piece.normals, normals);
  }
});
