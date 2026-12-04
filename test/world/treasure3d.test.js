import { cropFlatKey, MAX_CROP_UPLOADS_PER_PASS } from '../../src/render/placedGardenCrops.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import { isDrySourceFlat, isWaterSourceFlat } from '../../src/systems/survival/items.js';
import { RANDOM_TREASURE_ICONS } from '../../src/systems/loot/lootDataTables.js';
import { dungeonRemainsKind, dungeonRemainsVariant, fittedDungeonRemains } from '../../src/world/dungeonRemainsModel.js';
import { footprintBlockPixels } from '../../src/render/charPixelLayer.js';
import { buildTreasureModel, hasTreasureModel, selectTreasureAppearance } from '../../src/world/treasureModel.js';
import { acquireTreasureModel, drawTreasurePiles, markDungeonProp, markTreasurePile, releaseTreasureModel, releaseTreasurePile } from '../../src/render/treasurePiles.js';
import { drawPlacedFurnishings, markPlacedFurnishing, placedFurnishingModels, placedWaterSourceGrass, releasePlacedFurnishing } from '../../src/render/furnishingMorrowind.js';
import { placedRmbProp, placedRmbPropIds } from '../../src/world/placedRmbProps.js';
import { buildPlacedRmbProp } from '../../src/world/placedRmbMesh.js';
import { dungeonFurnishingDonor } from '../../src/world/dungeonFurnishingDonors.js';
import { dungeonColumnKind } from '../../src/world/dungeonColumnModel.js';
import { fixtureRecord } from '../../src/world/lightFixtureModel.js';
import { dungeonRdbPropRecords, fixedDungeonLootRecords, loadDungeonRdbArt } from '../../src/world/dungeonRdbArt.js';
import { placeDungeonLoot } from '../../src/scenes/dungeonFurniture.js';

test('approved RMB furnishings route by their placed record, including legacy aliases and glass', async () => {
  const unavailable = [], glass = [];
  assert.equal(placedRmbPropIds.length, 98);
  for (const id of placedRmbPropIds) {
    const [archive, record] = id.split(':').map(Number);
    const spec = placedRmbProp(id);
    const route = placedFurnishingModels({ archive, record });
    if (spec.source) {
      assert.ok(route.lowPoly, id);
      continue;
    }
    assert.ok(route.rareNif, id);
    if (spec.kind === 'nif' || spec.kind === 'bones') {
      unavailable.push(id);
      continue;
    }
    const { mesh, paint } = await buildPlacedRmbProp(38343, 10000, id, spec, []);
    assert.ok(mesh.positions.every(Number.isFinite), id);
    assert.ok(mesh.indices.every(n => n < mesh.vertexCount), id);
    if (id === '200:14') assert.ok(mesh.vertexCount < mesh.indices.length * .6, 'the chair reuses identical corners');
    assert.ok(Math.abs(mesh.aabb.center[1] - mesh.aabb.extent[1]) < 1e-6, id);
    assert.equal(paint.colors.length, paint.width * paint.height * 4, id);
    if (mesh.glassRange) {
      glass.push(id);
      const [opaque, clear] = mesh.subMeshes;
      assert.equal(clear.startIndex, opaque.primitiveCount * 3, id);
      assert.equal(clear.primitiveCount + opaque.primitiveCount, mesh.indices.length / 3, id);
    }
  }
  assert.deepEqual(glass, ['208:2','253:41','254:46','254:52','254:34']);
  assert.ok(unavailable.includes('206:1') && unavailable.includes('206:8'));
  for (const record of [0,47]) assert.ok(hasTreasureModel(record));
  assert.equal(placedFurnishingModels({ archive: 216, record: 47 }).rareNif, '216:47');
});

test('dungeon treasure rolls stay in the approved set and preserve approved appearances', () => {
  const approved = [0, 20, 22, 24, 25, 30, 37, 43, 45, 46, 47];
  assert.deepEqual(RANDOM_TREASURE_ICONS.filter(hasTreasureModel), approved);
  for (const record of RANDOM_TREASURE_ICONS) {
    const selected = selectTreasureAppearance(record, () => .58);
    assert.ok(approved.includes(selected));
    if (!approved.includes(record)) continue;
    assert.equal(selected, record);
    const mesh = buildTreasureModel(record);
    assert.ok(mesh.positions.every(Number.isFinite), String(record));
    assert.ok(mesh.aabb.extent[2] > 0, String(record));
    assert.ok(Math.abs(mesh.aabb.extent[0] - .5) < 1e-6, String(record));
    assert.ok(Math.abs(mesh.aabb.center[1] + mesh.aabb.extent[1] - 1) < 1e-6, String(record));
  }
});

test('marked dungeon piles replace only their own sprites and share a GPU lease', () => {
  const meshes = [], drawn = [], destroyed = [], uploaded = [], released = [];
  const renderer = {
    createMesh: data => { const mesh = { data }; meshes.push(mesh); return mesh; },
    drawMesh: (mesh, matrix) => drawn.push([mesh, matrix]),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (_, record) => uploaded.push(record),
    releaseTexture: (_, record) => released.push(record),
  };
  const sprite = { archive: 216, record: 30, size: { w: .5, h: .7 }, vao: {} };
  const a = markTreasurePile({ ...sprite, origin: [10, 0, 0] }, [1, 2, 3]);
  const b = markTreasurePile({ ...sprite }, [4, 5, 6]);
  const unknown = markTreasurePile({ ...sprite, record: 1 }, [0, 0, 0]);
  assert.deepEqual(drawTreasurePiles(renderer, [sprite, a, b, unknown], false, true), [sprite, unknown]);
  assert.equal(meshes.length, 1);
  assert.equal(drawn[0][0], drawn[1][0]);
  assert.deepEqual(Array.from(drawn[0][1].slice(12, 15)), [11, 2, 3]);
  const prior = getPref('enhancedTreasurePiles');
  const chain = markDungeonProp({ ...sprite, archive: 211, record: 4 }, [[0, 0, 0]]);
  try {
    setPref('enhancedTreasurePiles', false);
    assert.deepEqual(drawTreasurePiles(renderer, [a, b, chain], true, false), [a, b]);
    assert.equal(drawn.length, 3);
    setPref('enhancedTreasurePiles', true);
    assert.deepEqual(drawTreasurePiles(renderer, [a], false, true), []);
    assert.equal(drawn[3][0], drawn[0][0]);
    const propsPrior = getPref('enhancedDungeonProps');
    try {
      setPref('enhancedDungeonProps', false);
      assert.deepEqual(drawTreasurePiles(renderer, [a, chain], false, true), [chain]);
      assert.equal(drawn[4][0], drawn[0][0]);
    } finally {
      setPref('enhancedDungeonProps', propsPrior);
    }
  } finally {
    setPref('enhancedTreasurePiles', prior);
  }
  releaseTreasurePile(renderer, a);
  assert.equal(destroyed.length, 0);
  releaseTreasurePile(renderer, b);
  assert.deepEqual(destroyed, [meshes[0]]);
  releaseTreasurePile(renderer, chain);
  assert.deepEqual(destroyed, meshes);
  assert.deepEqual(released, uploaded);
});

test('the 25 approved RDB models load through the prop and fixed-loot paths', async () => {
  const calls = { draw: [], upload: [], destroyed: [], released: [] };
  const renderer = {
    createMesh(data) {
      assert.ok(data.indices.every(index => index * 3 < data.positions.length));
      assert.ok(data.positions.every(Number.isFinite));
      return data;
    },
    createBillboardBatch(archive, record, size, centers) { return { archive, record, size, centers, vao: {} }; },
    drawMesh: (mesh, pose) => calls.draw.push({ mesh, pose }),
    destroyMesh: mesh => calls.destroyed.push(mesh),
    uploadTexture: (archive, record, paint, opts) => calls.upload.push({ record, paint, opts }),
    releaseTexture: (archive, record) => calls.released.push(record),
  };
  const props = dungeonRdbPropRecords.map(([id]) => {
    const [archive, record] = id.split(':').map(Number);
    return markDungeonProp({ archive, record, size: { w: 1, h: 2 }, vao: {} }, [[1, 2, 3]]);
  });
  const loot = fixedDungeonLootRecords.map(([record]) => {
    const pile = { record, pos: [6, 8, 10], isFixed: true };
    placeDungeonLoot(renderer, {}, pile, { w: 1, h: 2 }, () => assert.fail('Fixed treasure should never be grounded'));
    assert.deepEqual(pile.pos, [6, 7, 10]);
    return pile.batch;
  });
  const random = markTreasurePile({ ...loot[0] }, [6, 7, 10]);
  const all = [...props, ...loot];
  assert.equal(all.length, 25);
  assert.deepEqual(drawTreasurePiles(renderer, all, true, true), all, 'sprites remain while the art streams');
  await loadDungeonRdbArt();
  assert.deepEqual(drawTreasurePiles(renderer, [...all, random], true, true), [random]);
  assert.equal(calls.draw.length, all.length);
  assert.deepEqual(Array.from(calls.draw[props.length].pose.slice(12, 15)), [6, 7, 10]);
  assert.equal(calls.draw[3].pose[5], 2, 'hanging plants follow the original height');
  assert.equal(calls.draw[1].pose[5], 1, 'the sword keeps its modeled proportions');
  assert.equal(calls.draw[0].pose[5], 2, 'the bloodied prop follows its authored height');
  assert.ok(calls.draw[0].mesh.sharedPaints.values().next().value.cutout, 'the floor stain uses its painted silhouette');
  const tree = calls.draw[dungeonRdbPropRecords.findIndex(([id]) => id === '500:30')].mesh;
  assert.equal(tree.subMeshes[0].twoSided, true);
  assert.equal(tree.indices.length / 3, 7212, 'the tropical tree submits one copy per two-sided triangle');
  for (const [index, { mesh }] of calls.draw.entries()) {
    const id = dungeonRdbPropRecords[index]?.[0];
    const vegetation = id === '211:46' || id?.startsWith('50');
    assert.equal(mesh.pixelKind, vegetation ? 'landscape' : 'objects', id);
    assert.ok(mesh.pixelFootprint.bounds.extent.every(n => Number.isFinite(n) && n >= 0), id);
  }
  assert.equal(calls.upload.length, 5, 'atlases are shared');
  assert.ok(calls.upload.some(({ paint, opts }) => opts?.cutout && paint.colors.some((v, i) => i % 4 === 3 && v === 0)));
  assert.deepEqual(drawTreasurePiles(renderer, all, true, false), loot);
  assert.deepEqual(drawTreasurePiles(renderer, all, false, true), props);
  for (const batch of all) releaseTreasurePile(renderer, batch);
  assert.equal(calls.destroyed.length, all.length);
  assert.deepEqual(calls.released, calls.upload.map(({record}) => record));
});


test('large treasure close-ups use coarser Medium blocks without affecting small piles or HD', () => {
  assert.equal(footprintBlockPixels(1080, 360, .015, .035), 3);
  assert.equal(footprintBlockPixels(1080, 360, .14, .035), 5);
  assert.equal(footprintBlockPixels(1080, 0, .14, .035), 1);
});

test('single dungeon chains replace both records and share a mesh across grouped placements', () => {
  const draws = [], destroyed = [];
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, matrix) => draws.push([mesh, matrix]),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture() {},
    releaseTexture() {},
  };
  const first = markDungeonProp({ archive: 211, record: 4, size: { w: .325, h: 1.95 }, vao: {} }, [[1, 2, 3], [4, 5, 6]]);
  const second = markDungeonProp({ ...first, archive: 100, record: 5 }, [[7, 8, 9]]);
  const double = markDungeonProp({ ...first, record: 6 }, [[0, 0, 0]]);
  assert.deepEqual(drawTreasurePiles(renderer, [first, second, double], true), []);
  assert.equal(draws.length, 4);
  assert.ok(draws.slice(0, 3).every(([mesh]) => mesh === draws[0][0]));
  assert.ok(draws[3][0].indices.length > draws[0][0].indices.length);
  assert.deepEqual(Array.from(draws[1][1].slice(12, 15)), [4, 5, 6]);
  releaseTreasurePile(renderer, first);
  assert.equal(destroyed.length, 0);
  releaseTreasurePile(renderer, second);
  assert.deepEqual(destroyed, [draws[0][0]]);
  releaseTreasurePile(renderer, double);
  assert.deepEqual(destroyed, [draws[0][0], draws[3][0]]);
});

test('static remains distinguish piles, mounted skulls and standalone bones', () => {
  assert.deepEqual([[206, 0], [206, 1], [206, 8], [100, 17], [206, 10], [206, 7], [206, 29], [206, 30], [206, 31], [206, 32], [206, 26], [100, 4], [211, 34]].map(args => dungeonRemainsKind(...args)),
    ['skull', 'skull', 'bones', 'bones', 'standing', 'stakes', 'ribs', 'arm', 'bone', null, 'cage', 'cage', 'broken-cage']);
  for (const kind of ['skull', 'bones']) {
    const variants = Array.from({ length: 32 }, (_, i) => dungeonRemainsVariant(kind, i * .35, .5));
    assert.equal(new Set(variants).size, kind === 'skull' ? 4 : 3);
    assert.deepEqual(variants, variants.map((_, i) => dungeonRemainsVariant(kind, i * .35, .5)));
  }
});

test('RDB replacements use fitted remains and existing furnishing identities', () => {
  assert.equal(dungeonRemainsKind(206, 11), 'skeleton-hanging');
  assert.equal(fittedDungeonRemains(206, 11), 'skeleton-hanging');
  assert.equal(fittedDungeonRemains(206, 36), undefined);
  assert.equal(dungeonColumnKind(203, 0), dungeonColumnKind(203, 5));
  assert.equal(dungeonColumnKind(203, 1), dungeonColumnKind(203, 6));
  assert.equal(fixtureRecord(200, 10), fixtureRecord(200, 9));
  assert.equal(dungeonFurnishingDonor('200:20'), '200:14');
  assert.equal(dungeonFurnishingDonor('205:28'), '205:28');
  assert.equal(dungeonFurnishingDonor('100:0'), null);
  const drawn = [];
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, pose) => drawn.push({ mesh, pose }),
    destroyMesh() {},
    uploadTexture() {},
    releaseTexture() {},
  };
  const make = (archive, record, size) => markDungeonProp({ archive, record, size, vao: {} }, [[1, 2, 3]]);
  const column = make(203, 0, { w: .6, h: 2.4 });
  const donor = make(203, 5, { w: .5, h: 3.2 });
  const flattened = make(100, 19, { w: .3, h: 1.2 });
  assert.deepEqual(drawTreasurePiles(renderer, [column, donor, flattened], true), []);
  assert.equal(drawn[0].mesh, drawn[1].mesh);
  assert.ok(Math.abs(drawn[0].pose[5] - 2.4) < 1e-6);
  assert.ok(Math.abs(drawn[1].pose[5] - 3.2) < 1e-6);
  for (const batch of [column, donor, flattened]) releaseTreasurePile(renderer, batch);
});


test('placed barrels and their DET aliases share the dungeon fallback without Morrowind', () => {
  const drawn = [], destroyed = [];
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, pose) => drawn.push({ mesh, pose }),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture() {},
    releaseTexture() {},
  };
  const barrel = (archive, record) => markPlacedFurnishing({
    archive, record, vao: {}, size: { w: 1, h: 1.25 }, origin: [10, 0, 2],
  }, [[2, .5, 3]]);
  const batches = [barrel(205, 0), barrel(10027, 10)];
  assert.equal(placedFurnishingModels(batches[0]).spec[0], 'o/contain_barrel_01.nif');
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel), []);
  assert.equal(drawn.length, 2);
  assert.equal(drawn[0].mesh, drawn[1].mesh);
  for (const { pose } of drawn) assert.ok(Math.abs(pose[5] - .78) < 1e-6);
  assert.deepEqual(Array.from(drawn[0].pose.slice(12, 15)), [12, .5, 5]);
  releasePlacedFurnishing(renderer, batches[0], releaseTreasureModel);
  assert.equal(destroyed.length, 0);
  releasePlacedFurnishing(renderer, batches[1], releaseTreasureModel);
  assert.deepEqual(destroyed, [drawn[0].mesh]);
});

test('placed goblets retain their authored dimensions and books have a separate cap', () => {
  const poses = [];
  const renderer = { drawMesh: (_, pose) => poses.push(pose) };
  const goblet = h => markPlacedFurnishing({
    archive: 200, record: 0, vao: {}, size: { w: h * 2 / 3, h },
  }, [[2, .75, 3]]);
  const batches = [goblet(.45), goblet(.12)];
  assert.equal(placedFurnishingModels({ archive: 56790, record: 1 }).maxLength, undefined);
  const bottle = placedFurnishingModels({ archive: 205, record: 12 });
  assert.equal(bottle.maxLength, undefined);
  assert.equal(bottle.spec[0], 'm/misc_com_bottle_03.nif');
  const book = placedFurnishingModels({ archive: 209, record: 4 });
  assert.ok(Math.abs(book.maxLength - .30) < 1e-6);
  for (const [record, maxLength] of [[0, .78], [8, .58], [9, .58]]) {
    const storage = placedFurnishingModels({ archive: 205, record });
    assert.equal(storage.maxLength, maxLength);
    assert.equal(storage.tabletopPixels, false);
  }
  for (const record of [17, 19, 20]) {
    assert.equal(placedFurnishingModels({ archive: 205, record }).maxLength, undefined);
  }
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, () => ({})), []);
  assert.ok(Math.abs(poses[0][5] - .45) < 1e-6);
  assert.ok(Math.abs(poses[1][5] - .12) < 1e-6);
  assert.equal(poses[0][13], .75);
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, () => {});
});

test('placed book and bottle groups preserve their components and fall back as a unit', () => {
  for (let record = 0; record <= 10; record++) {
    const { spec, assembly } = placedFurnishingModels({ archive: 209, record });
    assert.ok(spec || assembly, '209:' + record);
  }
  for (const [archive, record, count] of [[56790, 4, 3], [209, 6, 2], [205, 31, 5]]) {
    const batch = markPlacedFurnishing({ archive, record, vao: {}, size: { w: .3, h: .2 } }, [[0, 0, 0]]);
    const { assembly } = placedFurnishingModels(batch);
    assert.equal(assembly.parts.length, count);
    assert.ok(assembly.parts.every(([id]) => {
      const [a, r] = id.split(':').map(Number);
      return placedFurnishingModels({ archive: a, record: r }).spec;
    }));
    const batches = [batch];
    assert.equal(drawPlacedFurnishings({}, batches, () => assert.fail()), batches);
    releasePlacedFurnishing({}, batch, () => assert.fail());
  }
});

test('both waterside flats draw three-dimensional racks with the authored height and object pixelation', () => {
  const draws = [];
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh() {},
    uploadTexture() {},
    releaseTexture() {},
  };
  const batches = [[15, 3.15, 2.8], [16, 3.175, 4.225]].map(([record, w, h]) => markPlacedFurnishing({
    archive: 212, record, vao: {}, size: { w, h }, origin: [10, 0, 2],
  }, [[2, 0, 3]]));
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel), []);
  assert.equal(draws.length, 2);
  for (const [i, { mesh, pose }] of draws.entries()) {
    assert.equal(mesh.pixelKind, 'objects');
    assert.equal(mesh.subMeshes.length, 3);
    assert.ok(mesh.positions.every(Number.isFinite));
    assert.ok(mesh.aabb.extent[2] * pose[10] > .7);
    const top = (mesh.aabb.center[1] + mesh.aabb.extent[1]) * pose[5];
    assert.ok(Math.abs(top - batches[i].size.h) < .04);
    assert.deepEqual(Array.from(pose.slice(12, 15)), [12, 0, 5]);
  }
  assert.ok(draws[1].mesh.indices.length > draws[0].mesh.indices.length);
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
});

test('the courtyard fountain animates its two streams and keeps its original placement', () => {
  const draws = [], destroyed = [], paints = new Set();
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const batches = [2, 19].map(record => markPlacedFurnishing({
    archive: 212, record, vao: {}, size: { w: 1.95, h: 1.6 }, origin: [10, 2, -4],
  }, [[3, .25, 8]]));
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel), [batches[1]]);
  assert.equal(draws.length, 1);
  const [{ mesh, pose }] = draws;
  assert.equal(mesh.pixelKind, 'objects');
  assert.deepEqual(Array.from(pose.slice(12, 15)), [13, 2.25, 4]);
  const ys = mesh.positions.filter((_, i) => i % 3 === 1);
  assert.equal(Math.min(...ys), 0);
  assert.equal(Math.max(...ys), 1);
  assert.ok(mesh.normals.every((n, i) => i % 3 !== 0 || Math.hypot(n, mesh.normals[i + 1], mesh.normals[i + 2]) > .99));
  assert.deepEqual(mesh.subMeshes.map(slot => slot.fountainWater ?? 0).sort(), [-1, 0, 0, 0, 1]);
  const water = mesh.subMeshes.filter(slot => slot.fountainWater);
  assert.deepEqual(water[0].fountainImpact, water[1].fountainImpact);
  assert.ok(Math.hypot(...water[0].fountainImpact) > .6 && Math.hypot(...water[0].fountainImpact) < .7);
  assert.equal(new Set(mesh.subMeshes.filter(slot => !slot.fountainWater).map(slot => slot.textureRecord)).size, 1);
  assert.ok(mesh.subMeshes.every(slot => paints.has(slot.textureArchive + ':' + slot.textureRecord)));
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  assert.deepEqual(destroyed, [mesh]);
  assert.equal(paints.size, 0);
});

test('remaining water-source flats keep their interaction and draw the fitted 3D props', () => {
  const draws = [], destroyed = [];
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture() {}, releaseTexture() {},
  };
  const sizes = [[0, 79, 107], [3, 78, 64], [8, 26, 51], [9, 26, 51]];
  const batches = sizes.map(([record, w, h]) => markPlacedFurnishing({
    archive: 212, record, vao: {}, size: { w: w / 40, h: h / 40 }, origin: [20, 4, -10],
  }, [[2, .5, 7]]));
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel), []);
  assert.equal(draws.length, 4);
  assert.deepEqual(sizes.map(([record]) => isWaterSourceFlat(212, record)), [true, false, true, true]);
  assert.deepEqual(sizes.map(([record]) => isDrySourceFlat(212, record)), [false, true, false, false]);
  for (let i = 0; i < draws.length; i++) {
    const { mesh, pose } = draws[i], { w, h } = batches[i].size;
    assert.deepEqual(Array.from(pose.slice(12, 15)), [22, 4.5, -3]);
    assert.ok(Math.abs(pose[0] - w) < 1e-6 && Math.abs(pose[5] - h) < 1e-6);
    assert.equal(mesh.pixelKind, 'objects');
    assert.ok(mesh.positions.every(Number.isFinite));
    const ys = mesh.positions.filter((_, n) => n % 3 === 1);
    assert.equal(Math.min(...ys), 0);
    assert.equal(Math.max(...ys), 1);
  }
  const [well, dry, copper, iron] = draws.map(({ mesh }) => mesh);
  assert.ok(well.subMeshes.length >= 5);
  const shingles = well.subMeshes.find(slot => slot.textureRecord === 136);
  const roof = [...well.indices.slice(shingles.startIndex, shingles.startIndex + shingles.primitiveCount * 3)];
  for (const end of [-1, 1]) {
    const cap = roof.filter(v => end * well.normals[v * 3] > .99 && end * well.positions[v * 3] > .497);
    assert.ok(cap.some(v => well.positions[v * 3 + 1] === 1), 'the ridge has an end cap');
    assert.ok(cap.some(v => well.positions[v * 3 + 1] < .94), 'the cap extends down into the shingles');
  }
  const pool = well.subMeshes.find(slot => slot.fountainWater === 1);
  assert.equal(pool.fountainShelter, .72);
  const rimUV = well.uvs.slice(pool.startIndex * 2 + 2, pool.startIndex * 2 + 4);
  assert.ok(Math.abs(Math.hypot(...rimUV) - 1) < 1e-6);
  assert.equal(dry.subMeshes.some(slot => slot.fountainWater || slot.textureRecord === 132), false);
  assert.deepEqual(copper.positions, iron.positions);
  assert.notDeepEqual(copper.subMeshes.map(slot => slot.textureRecord), iron.subMeshes.map(slot => slot.textureRecord));
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  assert.equal(destroyed.length, 4);
});

test('grass stays out of water bowls including the space needed for leaning blades', () => {
  const make = record => markPlacedFurnishing({
    archive: 212, record, size: { w: 2, h: 2 }, origin: [90, 0, 90],
  }, [[8, 0, 10]]);
  const well = placedWaterSourceGrass([make(0)]);
  assert.equal(well(8, 10), true);
  assert.equal(well(9.15, 10), true);
  assert.equal(well(10.5, 10), true);
  assert.equal(well(11, 10), false);
  assert.equal(placedWaterSourceGrass([make(3)])(9.4, 10), true);
  assert.equal(placedWaterSourceGrass([make(8)]), null);
});

test('the three street signs draw fitted meshes through the shared furnishing pass', () => {
  const draws = [], paints = new Set();
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh() {},
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const shape = { w: 1.5, h: 3.675 };
  const batches = [4, 5, 6, 19].map(record => markPlacedFurnishing({
    archive: 212, record, size: shape, vao: {}, origin: [9, 0, 2],
  }, [[3, 0, 4]]));
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel), [batches[3]]);
  assert.equal(draws.length, 3);
  assert.ok(draws[0].mesh.positions.length > draws[1].mesh.positions.length);
  for (const { mesh, pose } of draws) {
    assert.equal(mesh.pixelKind, 'objects');
    assert.deepEqual(Array.from(pose.slice(12, 15)), [12, 0, 6]);
    assert.ok(mesh.positions.every(Number.isFinite));
    assert.ok(mesh.subMeshes.every(slot => paints.has(slot.textureArchive + ':' + slot.textureRecord)));
  }
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  assert.equal(paints.size, 0);
});

test('shore posts keep the same timber width despite the wider wet sprite and reach the pond bed', () => {
  const draws = [];
  const renderer = {
    createMesh: data => data, drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh() {}, uploadTexture() {}, releaseTexture() {},
  };
  const batches = [13, 14].map((record, i) => markPlacedFurnishing({
    archive: 212, record, size: { w: [16 / 40, 28 / 40][i], h: 97 / 40 }, vao: {},
  }, [[4, 0, 6]], () => (_x, _z) => i ? -.5 : null));
  assert.equal(batches[0].pondRack(), false);
  assert.equal(batches[1].pondRack(), true);
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), []);
  assert.equal(draws.length, 2);
  assert.ok(draws[1].mesh.positions.length > draws[0].mesh.positions.length);
  const widthAtBase = ({ mesh, pose }) => {
    const xs = mesh.positions.filter((_, n) => n % 3 === 0 && Math.abs(mesh.positions[n + 1] - .075) < 1e-6);
    return (Math.max(...xs) - Math.min(...xs)) * pose[0];
  };
  assert.ok(Math.abs(widthAtBase(draws[0]) - widthAtBase(draws[1])) < 1e-6);
  for (const [i, { mesh, pose }] of draws.entries()) {
    const ys = mesh.positions.filter((_, n) => n % 3 === 1);
    assert.ok(Math.abs(Math.min(...ys) * pose[5] - (i ? -.62 : 0)) < 1e-6);
    assert.equal(Math.max(...ys), 1);
    assert.equal(mesh.pixelKind, 'objects');
  }
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
});

test('net, rubble, firewood and scarecrow use their authored yard placement and share material leases', () => {
  const draws = [], paints = new Set();
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh() {},
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const records = [[212, 7, 87, 43], [212, 11, 65, 36], [212, 12, 65, 36], [211, 20, 57, 93], [211, 3, 39, 20], [212, 19, 32, 80]];
  const batches = records.map(([archive, record, w, h]) => markPlacedFurnishing({
    archive, record, size: { w: w / 40, h: h / 40 }, vao: {}, origin: [10, 0, 2],
  }, [[3, .5, 4]]));
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel), [batches[5]]);
  assert.equal(draws.length, 5);
  assert.notDeepEqual(draws[1].mesh.positions, draws[2].mesh.positions);
  for (const { mesh, pose } of draws) {
    const heights = mesh.positions.filter((_, i) => i % 3 === 1);
    assert.equal(Math.min(...heights), 0);
    assert.equal(Math.max(...heights), 1);
    assert.equal(mesh.pixelKind, 'objects');
    assert.deepEqual(Array.from(pose.slice(12, 15)), [13, .5, 6]);
    assert.ok(mesh.subMeshes.every(slot => paints.has(slot.textureArchive + ':' + slot.textureRecord)));
  }
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  assert.equal(paints.size, 0);
});

test('placed spear bundles share the dungeon mesh at their authored base and size', () => {
  const draws = [];
  const renderer = {
    createMesh: data => ({ data }),
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh: () => {},
    uploadTexture: () => {},
    releaseTexture: () => {},
  };
  const batch = markPlacedFurnishing({ archive: 211, record: 14, size: { w: .5, h: 2 }, vao: {}, origin: [10, 0, 20] }, [[1, .25, 3]]);
  const prior = getPref('enhancedGroundLoot');
  const shared = acquireTreasureModel(renderer, '211:14');
  try {
    setPref('enhancedGroundLoot', true);
    assert.deepEqual(drawPlacedFurnishings(renderer, [batch], acquireTreasureModel, releaseTreasureModel), []);
    assert.equal(draws.length, 1);
    assert.equal(draws[0].mesh, shared);
    assert.deepEqual(Array.from(draws[0].pose.slice(12, 15)), [11, .25, 23]);
    assert.deepEqual([draws[0].pose[0], draws[0].pose[5], draws[0].pose[10]], [.5, 2, .5]);

    setPref('enhancedGroundLoot', false);
    assert.deepEqual(drawPlacedFurnishings(renderer, [batch], acquireTreasureModel, releaseTreasureModel), [batch]);
    assert.equal(draws.length, 1);
  } finally {
    setPref('enhancedGroundLoot', prior);
    releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
    releaseTreasureModel(renderer, '211:14');
  }
});

test('placed columns keep their height and wheels use their authored width as diameter', () => {
  const draws = [];
  const renderer = {
    createMesh: data => ({ data }),
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh: () => {},
    uploadTexture: () => {},
    releaseTexture: () => {},
  };
  const records = [[203, 5, 1, 3], [211, 17, 1.5, .5]];
  const batches = records.map(([archive, record, w, h]) => markPlacedFurnishing({ archive, record, size: { w, h }, vao: {} }, [[1, .25, 3]]));
  const column = acquireTreasureModel(renderer, 'column-fluted');
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), []);
    assert.equal(draws.length, 2);
    assert.equal(draws[0].mesh, column);
    assert.equal(draws[0].pose[5], 3);
    const wheel = draws[1];
    assert.deepEqual([wheel.pose[0], wheel.pose[5], wheel.pose[10]], [1.5, 1.5, 1.5]);
    assert.deepEqual(Array.from(wheel.pose.slice(12, 15)), [1, .25, 3]);
    const heights = wheel.mesh.data.positions.filter((_, i) => i % 3 === 1);
    assert.equal(Math.min(...heights), 0);
    assert.ok(Math.max(...heights) < .25);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
    releaseTreasureModel(renderer, 'column-fluted');
  }
});

test('standing stones and basin keep their authored base and the shovel lies at its original length', () => {
  const draws = [], paints = new Set(), destroyed = [];
  const renderer = {
    createMesh: data => ({data}),
    drawMesh: (mesh,pose) => draws.push({mesh,pose}),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (archive,record) => paints.add(archive + ':' + record),
    releaseTexture: (archive,record) => paints.delete(archive + ':' + record),
  };
  const records = [[212,17,1.3,1.8],[212,18,1.3,1.8],[212,10,.75,1.6],[214,1,2.1,.45]];
  const batches = records.map(([archive,record,w,h]) =>
    markPlacedFurnishing({archive,record,size:{w,h},vao:{},origin:[5,0,8]},[[2,.25,3]]));
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer,batches,acquireTreasureModel,releaseTreasureModel),[]);
    assert.equal(draws.length,4);
    for (const [i,{mesh,pose}] of draws.entries()) {
      const [,record,w,h] = records[i];
      assert.deepEqual(Array.from(pose.slice(12,15)),[7,.25,11]);
      assert.ok(Math.abs(pose[0]-w)<1e-6 && Math.abs(pose[10]-w)<1e-6);
      assert.ok(Math.abs(pose[5]-(record===1 ? w : h))<1e-6);
      const heights = mesh.data.positions.filter((_,k)=>k%3===1);
      assert.ok(Math.abs(Math.min(...heights)) < 1e-6);
      assert.ok(Math.abs(Math.max(...heights)-(record===1 ? 0 : 1)) < (record===1 ? .07 : 1e-6));
    }
    const [moss,gray,basin,shovel] = draws.map(({mesh})=>mesh.data);
    const texture = mesh => mesh.subMeshes[0].textureRecord;
    assert.equal(texture(moss),texture(gray));
    assert.notEqual(texture(moss),texture(basin));
    assert.equal(shovel.subMeshes.length,2);
    const edgeCounts = new Map(), {indices} = shovel;
    for (let i=0;i<indices.length;i+=3) {
      const [a,b,c] = indices.subarray(i,i+3);
      for (const [u,v] of [[a,b],[b,c],[c,a]]) {
        const key = u<v ? u+':'+v : v+':'+u;
        edgeCounts.set(key,(edgeCounts.get(key) ?? 0)+1);
      }
    }
    assert.ok([...edgeCounts.values()].every(count=>count===2));
    assert.equal(paints.size,4);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer,batch,releaseTreasureModel);
  }
  assert.equal(paints.size,0);
  assert.equal(destroyed.length,4);
});

test('storage props draw with their authored base, fish attachment and the low profile of both heaps', () => {
  const draws = [], paints = new Set(), destroyed = [];
  const renderer = {
    createMesh: data => ({data}),
    drawMesh: (mesh,pose) => draws.push({mesh,pose}),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (archive,record) => paints.add(archive + ':' + record),
    releaseTexture: (archive,record) => paints.delete(archive + ':' + record),
  };
  const records = [[211,30,.325,2.1],[211,11,.475,1.275],[200,17,2.075,.875],[10024,1,.4,.175]];
  const batches = records.map(([archive,record,w,h]) =>
    markPlacedFurnishing({archive,record,size:{w,h},vao:{},origin:[5,0,8]},[[2,.25,3]]));
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer,batches,acquireTreasureModel,releaseTreasureModel),[]);
    assert.equal(draws.length,4);
    for (const [i,{mesh,pose}] of draws.entries()) {
      const [,,width,height] = records[i];
      assert.deepEqual(Array.from(pose.slice(12,15)),[7,.25,11]);
      assert.ok(Math.abs(pose[5]-(i<2 ? height : width))<1e-6);
      assert.equal(mesh.data.subMeshes.length,1);
      assert.ok(mesh.data.uvs.every(u=>u>0&&u<1));
      const heights = mesh.data.positions.filter((_,k)=>k%3===1);
      assert.ok(Math.abs(Math.min(...heights))<1e-6);
      assert.ok(i<2 ? Math.abs(Math.max(...heights)-1)<1e-6 : Math.max(...heights)<.27);
    }
    const fish = draws[1].mesh.data.positions;
    for(let i=0;i<fish.length;i+=3) {
      if(fish[i+1]>.99) assert.ok(Math.hypot(fish[i],fish[i+2])<.04);
    }
    assert.equal(paints.size,4);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer,batch,releaseTreasureModel);
  }
  assert.equal(paints.size,0);
  assert.equal(destroyed.length,4);
});

test('loose fish keep their low profile and the two pipe arrangements share one material', () => {
  const draws = [], paints = new Set(), destroyed = [];
  const renderer = {
    createMesh: data => ({data}),
    drawMesh: (mesh,pose) => draws.push({mesh,pose}),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (archive,record) => paints.add(archive + ':' + record),
    releaseTexture: (archive,record) => paints.delete(archive + ':' + record),
  };
  const records = [[8,1.075,.6],[10,.725,.275],[24,.425,.3],[25,.55,.35]];
  const batches = records.map(([record,w,h]) =>
    markPlacedFurnishing({archive:211,record,size:{w,h},vao:{},origin:[5,0,8]},[[2,.25,3]]));
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer,batches,acquireTreasureModel,releaseTreasureModel),[]);
    assert.equal(draws.length,4);
    for (const [i,{mesh,pose}] of draws.entries()) {
      const [,width,height] = records[i];
      assert.deepEqual(Array.from(pose.slice(12,15)),[7,.25,11]);
      assert.ok(Math.abs(pose[5]-(i<2 ? width : height)) < 1e-6);
      assert.equal(mesh.data.subMeshes.length,1);
      assert.ok(mesh.data.uvs.every(u=>u>0&&u<1));
      const heights = mesh.data.positions.filter((_,k)=>k%3===1);
      assert.ok(Math.abs(Math.min(...heights)) < 1e-6);
      assert.ok(i<2 ? Math.max(...heights)<.27 : Math.abs(Math.max(...heights)-1)<1e-6);
    }
    const [blueFish,oliveFish,singlePipe,pipePair] = draws.map(({mesh})=>mesh.data.subMeshes[0]);
    assert.notEqual(blueFish.textureRecord,oliveFish.textureRecord);
    assert.equal(singlePipe.textureRecord,pipePair.textureRecord);
    assert.equal(pipePair.primitiveCount,2*singlePipe.primitiveCount);
    assert.equal(paints.size,3);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer,batch,releaseTreasureModel);
  }
  assert.equal(paints.size,0);
  assert.equal(destroyed.length,4);
});

test('approved yard tools and broom holder use their original sprite bases', () => {
  const draws = [], paints = new Set(), destroyed = [];
  const renderer = {
    createMesh: data => ({data}),
    drawMesh: (mesh,pose) => draws.push({mesh,pose}),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (archive,record) => paints.add(archive + ':' + record),
    releaseTexture: (archive,record) => paints.delete(archive + ':' + record),
  };
  const records = [[214,10,.7,2.5],[200,19,.9,1.05],[211,13,.9,2.775],[214,5,.475,1.75]];
  const batches = records.map(([archive,record,w,h]) =>
    markPlacedFurnishing({archive,record,size:{w,h},vao:{},origin:[5,0,8]},[[2,.25,3]]));
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer,batches,acquireTreasureModel,releaseTreasureModel),[]);
    assert.equal(draws.length,records.length);
    for (const [i,{mesh,pose}] of draws.entries()) {
      const [,,width,height] = records[i];
      assert.deepEqual(Array.from(pose.slice(12,15)),[7,.25,11]);
      assert.ok(Math.abs(pose[0]-width)<1e-6 && Math.abs(pose[5]-height)<1e-6 && Math.abs(pose[10]-width)<1e-6);
      assert.equal(mesh.data.subMeshes.length,1);
      assert.ok(mesh.data.uvs.every(u=>u>0&&u<1));
      assert.ok(mesh.data.positions.every(Number.isFinite));
      const ys = mesh.data.positions.filter((_,k)=>k%3===1);
      assert.ok(Math.abs(Math.min(...ys))<1e-6 && Math.abs(Math.max(...ys)-1)<1e-6);
    }
    assert.equal(paints.size,records.length);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer,batch,releaseTreasureModel);
  }
  assert.equal(paints.size,0);
  assert.equal(destroyed.length,records.length);
});

test('approved market props draw at their original bases and keep the statues out of the set', () => {
  const draws = [], paints = new Set(), destroyed = [];
  const renderer = {
    createMesh: data => ({data}),
    drawMesh: (mesh,pose,remap,options) => draws.push({mesh,pose,options}),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (archive,record) => paints.add(archive + ':' + record),
    releaseTexture: (archive,record) => paints.delete(archive + ':' + record),
  };
  const produceIds = ['10021:3','10021:14','10021:4','10021:16','10024:2'];
  const tableIds = ['211:1','10021:15','10021:10','10021:12','10021:2','10021:1','10021:0','10021:9'];
  const miscIds = ['208:6','208:3','208:5','208:1','214:12','213:6','200:11','200:13','204:0','218:4','218:2','218:3'];
  const rareIds = ['205:18','211:23','211:38','209:11','207:6','216:4','216:5','216:16','216:21'];
  const ids = [
    '204:2','204:3','204:4','204:5','204:6','204:7','204:8',
    '10021:6','10021:7','10021:8','211:40','213:0','211:9','10024:0',
    '205:41','211:2','218:0','218:1','211:47','214:7','203:2','203:3','211:51',
    ...produceIds,
    ...tableIds,
    ...miscIds,
    ...rareIds,
  ];
  const flatIds = new Set(['211:9','214:7','10021:4','10024:2','10021:9','10021:10','10021:12',
    '208:5','208:1','214:12','200:11','200:13','204:0','218:4', ...rareIds.filter(id=>id!=='211:38')]);
  const produceAtlases = new Set();
  const tableAtlases = new Set();
  const batchFor = id => {
    const [archive,record] = id.split(':').map(Number);
    return {archive,record,size:{w:1.5,h:2.5},vao:{},origin:[5,0,8]};
  };
  const centers = [[2,.25,3]];
  const batches = ids.map(id=>markPlacedFurnishing(batchFor(id),centers));
  const statues = ['202:5','202:6'].map(id=>markPlacedFurnishing(batchFor(id),centers));
  const roomOrange = markPlacedFurnishing(batchFor('10021:17'),centers);
  const dungeonRoll = acquireTreasureModel(renderer,'204:6');
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer,[...batches,...statues,roomOrange],acquireTreasureModel,releaseTreasureModel),
      statues);
    assert.equal(draws.pop().mesh,draws[ids.indexOf('213:0')].mesh);
    const hourglass = draws[ids.indexOf('208:6')];
    const [glass] = draws.splice(ids.indexOf('208:6')+1,1);
    assert.equal(glass.pose,hourglass.pose);
    assert.equal(glass.mesh,hourglass.mesh.glass);
    assert.equal(glass.mesh.data,hourglass.mesh.data);
    assert.equal(glass.mesh.pixelFootprint,hourglass.mesh.pixelFootprint);
    assert.equal(glass.mesh.pixelTranslucent,true);
    assert.deepEqual(glass.options,{translucent:.28,noShadow:true});
    assert.equal(glass.mesh.subMeshes[0].startIndex,hourglass.mesh.subMeshes[0].primitiveCount*3);
    assert.equal(draws.length,ids.length);
    assert.ok(dungeonRoll.data.subMeshes.length>1);
    for (const [i,{mesh,pose}] of draws.entries()) {
      const id = ids[i], flat = flatIds.has(id);
      assert.deepEqual(Array.from(pose.slice(12,15)),[7,.25,11],id);
      assert.equal(pose[0],1.5,id);
      assert.equal(pose[5],flat ? 1.5 : 2.5,id);
      assert.equal(pose[10],1.5,id);
      assert.equal(mesh.data.subMeshes.length,id==='208:6' ? 2 : 1,id);
      const {textureArchive,textureRecord} = mesh.data.subMeshes[0];
      assert.ok(paints.has(textureArchive+':'+textureRecord),id);
      if (produceIds.includes(id)) produceAtlases.add(textureRecord);
      if (tableIds.includes(id) && id!=='10021:9') tableAtlases.add(textureRecord);
      assert.ok(mesh.data.positions.every(Number.isFinite),id);
      assert.ok(mesh.data.uvs.every(u=>u>0&&u<1),id);
      const {center,extent} = mesh.data.aabb;
      assert.ok(Math.abs(center[1]-extent[1])<1e-6,id);
      assert.ok(flat ? center[1]+extent[1]<.75 : Math.abs(center[1]+extent[1]-1)<1e-6,id);
    }
    assert.equal(produceAtlases.size,1);
    assert.equal(tableAtlases.size,1);
  } finally {
    releaseTreasureModel(renderer,'204:6');
    releasePlacedFurnishing(renderer,roomOrange,releaseTreasureModel);
    for (const batch of batches) releasePlacedFurnishing(renderer,batch,releaseTreasureModel);
  }
  assert.equal(paints.size,0);
  assert.equal(destroyed.length,ids.length+1);
});

test('garden trees use the placed-prop pass and draw their leafy and flowering crowns', () => {
  const draws = [], paints = new Set();
  const renderer = {
    createMesh: data => ({ data }),
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh: () => {},
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const batches = [16, 17].map(record => markPlacedFurnishing({ archive: 213, record, size: { w: 1.2, h: 1.8 }, vao: {} }, [[2, .5, 3]]));
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), []);
  assert.equal(draws.length, 2);
  const [leaves, flowers] = draws.map(({ mesh, pose }) => {
    assert.deepEqual(Array.from(pose.slice(12, 15)), [2, .5, 3]);
    const data = mesh.data;
    const heights = data.positions.filter((_, i) => i % 3 === 1);
    assert.ok(Math.abs(Math.min(...heights)) < .01);
    assert.equal(Math.max(...heights), 1);
    assert.ok(data.subMeshes.every(slot => paints.has(slot.textureArchive + ':' + slot.textureRecord)));
    return data.subMeshes.length;
  });
  assert.ok(flowers > leaves);
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  assert.equal(paints.size, 0);
});

test('fallen branches sit low and garden flowers fit their authored batches', () => {
  const draws = [], paints = new Set();
  const renderer = {
    createMesh: data => ({ data }),
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh: () => {},
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const records = [[213, 11], [213, 12], [254, 11], [254, 26], [254, 30]];
  const batches = records.map(([archive, record]) => markPlacedFurnishing({ archive, record, size: { w: 1, h: 2 }, vao: {} }, [[2, .5, 3]]));
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), []);
    assert.equal(draws.length, records.length);
    for (const [i, { mesh, pose }] of draws.entries()) {
      assert.deepEqual(Array.from(pose.slice(12, 15)), [2, .5, 3]);
      const { positions, subMeshes } = mesh.data;
      assert.ok(positions.every(Number.isFinite));
      const heights = positions.filter((_, n) => n % 3 === 1);
      assert.equal(Math.min(...heights), 0);
      assert.ok(Math.abs(Math.max(...heights) - (i < 2 ? .43 : 1)) < .001);
      assert.ok(subMeshes.every(slot => paints.has(slot.textureArchive + ':' + slot.textureRecord)));
    }
    assert.notDeepEqual(draws[0].mesh.data.positions, draws[1].mesh.data.positions);
    assert.notDeepEqual(draws[2].mesh.data.positions, draws[3].mesh.data.positions);
    assert.notDeepEqual(draws[3].mesh.data.positions, draws[4].mesh.data.positions);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  }
  assert.equal(paints.size, 0);
});

test('cabbage beds draw one mesh nearby and release it after returning to their flats', () => {
  const draws = [], destroyed = [], paints = new Set();
  const renderer = {
    _camPos: [1, 0, 7],
    createMesh: data => ({ data }),
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const centers = [[1, .2, 1], [6, .3, 5]];
  const batch = markPlacedFurnishing({ archive: 301, record: 18, size: { w: 1, h: 2 }, vao: {}, origin: [4, 0, 6] }, centers);
  const alias = markPlacedFurnishing({ archive: 10035, record: 1, size: { w: .5, h: .4 }, vao: {} }, [[0, 0, 0]]);
  assert.equal(cropFlatKey(301, 18, 7.9, 8), '301_18_0_1');
  assert.equal(cropFlatKey(10035, 1, -1, 7), '10035_1_-1_0');
  assert.equal(cropFlatKey(511, 22, 8, 8), '511_22');
  assert.equal(cropFlatKey(301, 24, 8, 8), '301_24');
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer, [batch, alias], acquireTreasureModel, releaseTreasureModel), []);
    assert.equal(draws.length, 2);
    const [cell, temple] = draws;
    assert.deepEqual(Array.from(cell.pose.slice(12, 15)), [7.5, .25, 9]);
    assert.equal(cell.mesh.data.models, 2);
    assert.ok(temple.mesh.data.positions.every(Number.isFinite));
    assert.ok(paints.size > 0);

    renderer._camPos = [-16, 0, 21];
    assert.deepEqual(drawPlacedFurnishings(renderer, [batch, alias], acquireTreasureModel, releaseTreasureModel), [batch, alias]);
    assert.equal(draws.length, 2);
    assert.equal(destroyed.length, 0);
    renderer._camPos = [90, 0, 90];
    assert.deepEqual(drawPlacedFurnishings(renderer, [batch, alias], acquireTreasureModel, releaseTreasureModel), [batch, alias]);
    assert.deepEqual(destroyed, [cell.mesh, temple.mesh]);
    assert.equal(paints.size, 0);
  } finally {
    releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
    releasePlacedFurnishing(renderer, alias, releaseTreasureModel);
  }
});

test('cereals, sunflowers and vines use one texture per close cell and fall back at distance', () => {
  const meshes = [], paints = new Set();
  const renderer = {
    _camPos: [3, 0, 3],
    createMesh: data => (meshes.push(data), data),
    drawMesh: () => {}, destroyMesh: () => {},
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const records = [19, 21, 3, 4, 7, 8];
  const batches = records.map(record => markPlacedFurnishing({ archive: 301, record, size: { w: .85, h: 1.975 }, vao: {} }, [[1, 0, 1], [5, 0, 1]]));
  try {
    for (const record of records) assert.equal(cropFlatKey(301, record, 9, 0), `301_${record}_1_0`);
    assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), []);
    assert.equal(meshes.length, records.length);
    for (const mesh of meshes) {
      assert.equal(mesh.models, 2);
      assert.equal(mesh.subMeshes.length, 1);
      const { textureArchive, textureRecord } = mesh.subMeshes[0];
      assert.ok(paints.has(textureArchive + ':' + textureRecord));
      assert.ok(mesh.uvs.every(u => u > 0 && u < 1));
    }
    assert.notEqual(meshes[0].subMeshes[0].textureRecord, meshes[1].subMeshes[0].textureRecord);
    assert.equal(meshes[2].subMeshes[0].textureRecord, meshes[3].subMeshes[0].textureRecord);
    assert.equal(meshes[4].subMeshes[0].textureRecord, meshes[5].subMeshes[0].textureRecord);
    renderer._camPos = [90, 0, 90];
    assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), batches);
    assert.equal(paints.size, 0);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  }
});

test('temple lavender and flowering bed aliases share each garden crop atlas', () => {
  const meshes = [], destroyed = [];
  const renderer = {
    _camPos: [2, 0, 2],
    createMesh: data => (meshes.push(data), data),
    drawMesh: () => {}, destroyMesh: mesh => destroyed.push(mesh), uploadTexture: () => {}, releaseTexture: () => {},
  };
  const records = [[301, 12], [10035, 2], [301, 15], [10035, 3]];
  const batches = records.map(([archive, record]) => markPlacedFurnishing({ archive, record, size: { w: 1, h: .8 }, vao: {} }, [[2, 0, 2]]));
  try {
    assert.equal(cropFlatKey(10035, 2, 9, 0), '10035_2_1_0');
    assert.equal(cropFlatKey(10035, 3, 9, 0), '10035_3_1_0');
    assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), []);
    assert.equal(meshes.length, records.length);
    const material = meshes.map(mesh => {
      assert.equal(mesh.subMeshes.length, 1);
      return mesh.subMeshes[0].textureRecord;
    });
    assert.equal(material[0], material[1]);
    assert.equal(material[2], material[3]);
    assert.notEqual(material[0], material[2]);
    renderer._camPos = [90, 0, 90];
    assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), batches);
    assert.deepEqual(destroyed, meshes);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  }
});

test('all four temple shrub aliases draw the same material as their matching garden crop', () => {
  const meshes = [], paints = new Set();
  const renderer = {
    _camPos: [2, 0, 2],
    createMesh: data => (meshes.push(data), data),
    drawMesh: () => {}, destroyMesh: () => {},
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const used = new Set();
  for (const [temple, classic] of [[4, 16], [5, 13], [6, 14], [7, 17]]) {
    const records = [[301, classic], [10035, temple]];
    const batches = records.map(([archive, record]) => markPlacedFurnishing({ archive, record, size: { w: 1, h: .8 }, vao: {} }, [[2, 0, 2]]));
    try {
      assert.equal(cropFlatKey(10035, temple, 10, 0), `10035_${temple}_1_0`);
      assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), []);
      const [ordinary, templeMesh] = meshes.splice(0);
      assert.equal(ordinary.subMeshes.length, 1);
      assert.deepEqual(ordinary.subMeshes, templeMesh.subMeshes);
      assert.ok(ordinary.uvs.every(u => u > 0 && u < 1));
      const { textureArchive, textureRecord } = ordinary.subMeshes[0];
      assert.ok(paints.has(textureArchive + ':' + textureRecord));
      used.add(textureRecord);
    } finally {
      for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
    }
    assert.equal(paints.size, 0);
  }
  assert.equal(used.size, 4);
});

test('all remaining garden records draw fitted meshes nearby and release them at distance', () => {
  const meshes = [], destroyed = [], paints = new Set();
  const renderer = {
    _camPos: [0, 0, 0], createMesh: data => (meshes.push(data), data),
    drawMesh: () => {}, destroyMesh: mesh => destroyed.push(mesh),
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const records = [0,1,2,5,6,9,10,11,20,22,23].map(record => [301,record]).concat([[213,15],[253,21]]);
  const batches = records.map(([archive,record]) => {
    assert.equal(cropFlatKey(archive,record,9,0), `${archive}_${record}_1_0`);
    return markPlacedFurnishing({archive,record,size:{w:1.2,h:.7},vao:{}},[[0,0,0],[4,0,0]]);
  });
  try {
    let remaining = batches;
    for (let i=0;i<Math.ceil(batches.length/MAX_CROP_UPLOADS_PER_PASS);i++) {
      remaining = drawPlacedFurnishings(renderer,remaining,acquireTreasureModel,releaseTreasureModel);
    }
    assert.deepEqual(remaining,[]);
    assert.equal(meshes.length,records.length);
    assert.equal(paints.size,4);
    for (const mesh of meshes) {
      assert.equal(mesh.models,2);
      assert.equal(mesh.subMeshes.length,1);
      assert.ok(mesh.uvs.every(u=>u>0&&u<1));
      assert.ok(mesh.positions.every(Number.isFinite));
      assert.ok(mesh.subMeshes[0].primitiveCount<=7500);
    }
    renderer._camPos = [90,0,90];
    assert.deepEqual(drawPlacedFurnishings(renderer,batches,acquireTreasureModel,releaseTreasureModel),batches);
    assert.deepEqual(destroyed,meshes);
    assert.equal(paints.size,0);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer,batch,releaseTreasureModel);
  }
});

test('crop cells over the upload budget draw their flats until the next pass', () => {
  let uploads = 0;
  const renderer = {
    createMesh: data => { uploads++; return { data }; },
    drawMesh: () => {}, destroyMesh: () => {}, uploadTexture: () => {}, releaseTexture: () => {},
  };
  const batches = Array.from({ length: MAX_CROP_UPLOADS_PER_PASS + 1 }, (_, x) =>
    markPlacedFurnishing({ archive: 301, record: 18, size: { w: 1, h: 2 }, vao: {} }, [[x, 0, 0]]));
  try {
    assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), [batches.at(-1)]);
    assert.equal(uploads, MAX_CROP_UPLOADS_PER_PASS);
    assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel, releaseTreasureModel), []);
    assert.equal(uploads, batches.length);
  } finally {
    for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  }
});

test('packed basket and handcart join the placed prop pass at their original base', () => {
  const draws = [], paints = new Set();
  const renderer = {
    createMesh: data => data,
    drawMesh: (mesh, pose) => draws.push({ mesh, pose }),
    destroyMesh() {},
    uploadTexture: (archive, record) => paints.add(archive + ':' + record),
    releaseTexture: (archive, record) => paints.delete(archive + ':' + record),
  };
  const records = [[10, 46, 31], [28, 68, 37]];
  const batches = records.map(([record, w, h]) => markPlacedFurnishing({
    archive: 205, record, size: { w: w / 40, h: h / 40 }, vao: {}, origin: [4, 0, -7],
  }, [[5, .2, 9]]));
  assert.deepEqual(drawPlacedFurnishings(renderer, batches, acquireTreasureModel), []);
  assert.equal(draws.length, 2);
  for (const [i, { mesh, pose }] of draws.entries()) {
    const [, w, h] = records[i];
    assert.equal(mesh.pixelKind, 'objects');
    assert.equal(pose[0], Math.fround(w / 40));
    assert.equal(pose[5], Math.fround(h / 40));
    assert.deepEqual(Array.from(pose.slice(12, 15)), [9, Math.fround(.2), 2]);
    assert.equal(Math.min(...mesh.positions.filter((_, n) => n % 3 === 1)), 0);
    assert.ok(mesh.subMeshes.every(slot => paints.has(slot.textureArchive + ':' + slot.textureRecord)));
  }
  for (const batch of batches) releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  assert.equal(paints.size, 0);
});

test('water racks fit each post to the active floor and keep the deck when the terrain changes ring', () => {
  const meshes = [], drops = [], draws = [], samples = [];
  const renderer = { createMesh: data => (meshes.push(data), data), drawMesh: mesh => draws.push(mesh),
    destroyMesh: mesh => drops.push(mesh), uploadTexture() {}, releaseTexture() {} };
  let floor = (x, z) => { samples.push([x, z]); return 9 - (x - 100) * .2 - (z - 50) * .3; };
  const batch = markPlacedFurnishing({ archive: 212, record: 15, size: { w: 3.15, h: 2.8 }, vao: {},
    origin: [200, 20, -500] }, [[100, 10, 50]], () => floor);
  const draw = () => drawPlacedFurnishings(renderer, [batch], acquireTreasureModel, releaseTreasureModel);
  draw(); draw();
  assert.equal(samples.length, 6);
  assert.equal(new Set(samples.map(([x, z]) => x + ',' + z)).size, 6);
  assert.equal(meshes.length, 1);
  const [fitted] = meshes;
  for (const [x, z] of samples.slice()) {
    const deepest = [];
    for (let i = 0; i < fitted.positions.length; i += 3) {
      const [dx, dy, dz] = fitted.positions.subarray(i, i + 3);
      if (Math.hypot(dx * 3.15 + 100 - x, dz * 3.15 + 50 - z) < .13) deepest.push(10 + dy * 2.8);
    }
    const tip = Math.min(...deepest), ground = 9 - (x - 100) * .2 - (z - 50) * .3;
    assert.ok(tip > ground - .14 && tip < ground - .10);
  }
  floor = undefined;
  draw();
  assert.deepEqual(drops, [fitted]);
  const plain = meshes[1];
  const deck = mesh => Array.from(mesh.positions).filter((_, i, a) => a[i - i % 3 + 1] * 2.8 > 2.5);
  assert.deepEqual(deck(fitted), deck(plain));
  assert.equal(draws[2], plain);
  releasePlacedFurnishing(renderer, batch, releaseTreasureModel);
  assert.deepEqual(drops, meshes);
});

test('the pond draws its visible racks with opaque objects before the water and queues ordinary flats', async () => {
  const { Renderer } = await import('../../src/render/renderer.js');
  const meshes = [], queue = [];
  const r = { createMesh: data => data, drawMesh: mesh => meshes.push(mesh), uploadTexture() {}, destroyMesh() {}, releaseTexture() {} };
  const batch = markPlacedFurnishing({ archive: 212, record: 15, size: { w: 3.15, h: 2.8 }, vao: {} },
    [[0, 1, 0]], () => () => 0);
  const flat = { vao: {} };
  Renderer.prototype.queueExteriorFlat.call(r, queue, batch);
  Renderer.prototype.queueExteriorFlat.call(r, queue, flat);
  Renderer.prototype.queueExteriorFlat.call(r, queue, batch, true);
  assert.equal(meshes.length, 1);
  assert.deepEqual(queue, [flat, batch]);
  releasePlacedFurnishing(r, batch, releaseTreasureModel);
});
