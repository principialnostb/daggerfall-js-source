import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stonefallsExterior, stonefallsPaintExterior, stonefallsFinishPlan, holdStonefallsPictures } from '../../src/world/tamriel/stonefallsExteriors.js';
import { classicModels, HAS_ARENA2 } from '../arena1Data.mjs';
import { STONEFALLS_ARCHIVE, STONEFALLS_FINISH_COUNT } from '../../src/world/tamriel/stonefallsMaterials.js';

test('copies of a dwelling receive the full set of finishes, stable across streamed block order', () => {
  const row = (modelIdNum, recordIndex) => ({ modelIdNum, recordIndex });
  const lots = Array.from({length: STONEFALLS_FINISH_COUNT + 1}, (_, i) => row(202, i));
  const unrelated = row(160, 1), fence = row(41206, 1), loose = row(202, null);
  const west = { x: 0, y: 1, layout: { models: [lots[0], unrelated, lots[1], loose, fence] } };
  const east = { x: 1, y: 1, layout: { models: lots.slice(2) } };
  const plan = stonefallsFinishPlan(3269, 543, [west, east]);
  assert.deepEqual(plan, stonefallsFinishPlan(3269, 543, [east, west]));
  assert.equal(new Set(lots.slice(0, -1).map(lot => plan.get(lot))).size, STONEFALLS_FINISH_COUNT);
  assert.equal(plan.get(lots[0]), plan.get(lots.at(-1)));
  assert.ok(plan.has(unrelated));
  assert.ok(!plan.has(fence) && !plan.has(loose));
});

test('a visual is shared only by the same ARCH3D record, source data and finish', () => {
  const source = { modelIdNum: 202, positions: [], normals: [], uvs: [], indices: [], subMeshes: [], doors: [] };
  const first = stonefallsExterior(source, 2);
  assert.equal(first, stonefallsExterior(source, 2));
  assert.notEqual(first.id, stonefallsExterior(source, 3).id);
  assert.notEqual(first.id, stonefallsExterior({...source, modelIdNum:203}, 2).id);
  assert.notEqual(first.model, stonefallsExterior({...source}, 2).model);
});

test('the pixel holds each new material once across merged facades', async () => {
  const held = new Set(), loaded = [], uploads = [];
  const model = {subMeshes:[[STONEFALLS_ARCHIVE, 2],[64, 0],[STONEFALLS_ARCHIVE, 27]].map(
    ([textureArchive, textureRecord]) => ({textureArchive, textureRecord}))};
  for (let i=0; i<2; i++) await holdStonefallsPictures(model, held, a=>loaded.push(a), (a,r)=>uploads.push([a,r]));
  assert.deepEqual(loaded, [STONEFALLS_ARCHIVE]);
  assert.deepEqual(uploads, [[STONEFALLS_ARCHIVE, 2], [STONEFALLS_ARCHIVE, 27]]);
});

test('a painted house keeps the raised street roof, its original paintable slots and all door targets', { skip: !HAS_ARENA2 }, () => {
  const classic = classicModels(), native = { modelIdNum: 626, ...classic(626) };
  const street = stonefallsExterior(native, 3), paint = stonefallsPaintExterior(native);
  assert.ok(street.model.roofCollision && paint);
  assert.equal(stonefallsPaintExterior(native), paint);
  assert.notEqual(street.id, paint.id);
  const ridge = mesh => Math.max(...mesh.positions.filter((_, i) => i % 3 === 1));
  assert.ok(ridge(street.model) > ridge(native) + 1);
  assert.equal(ridge(paint.model), ridge(street.model));
  assert.equal(paint.model.doors, native.doors);
  const slots = paint.model.subMeshes.map(sm => sm.textureArchive % 100);
  assert.ok(slots.includes(69) && slots.includes(74));
  assert.ok(paint.model.subMeshes.every(sm => sm.textureArchive !== STONEFALLS_ARCHIVE));
  assert.equal(stonefallsPaintExterior(classic(340)), null);
});
