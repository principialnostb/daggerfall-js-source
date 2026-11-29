import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { makeCloakFitJob } from '../../../src/characters/cloakPreparation.js';
import { prepareArmRecords, setArmRecordWorker } from '../../../src/characters/armRecordPreparation.js';
import { prepareCloakFit } from '../../../src/characters/hairPreparationClient.js';
import { applyPreparedCloakFit, CLOAK_STILL_POSES, fitCloakOver } from '../../../src/formats/morrowind/mwCloakFit.js';
import { extractArmRecords, poseAssembly } from '../../../src/formats/morrowind/mwFirstPerson.js';
import { ARMOR_MATERIAL } from '../../../src/systems/armorMaterials.js';
import { body, isCloak, isUnder, SWEEP, turned } from '../../fixtures/mw/cloakRig.mjs';

const options = { isCloak, isUnder, poses: CLOAK_STILL_POSES };

// Exercise the browser endpoint's message and transferable buffers on a separate thread.
async function runPreparationWorker(job) {
  const endpoint = new URL('../../../src/characters/hairPreparationWorker.js', import.meta.url);
  const bridge = `
    import { parentPort, workerData } from 'node:worker_threads';
    globalThis.postMessage = (message, transfer) => parentPort.postMessage(message, transfer);
    await import(workerData);
    parentPort.on('message', data => globalThis.onmessage({ data }));
  `;
  const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(bridge)), { workerData: endpoint.href });
  try {
    const reply = once(worker, 'message');
    worker.postMessage({ id: 71, job });
    const [message] = await reply;
    assert.equal(message.id, 71);
    assert.ifError(message.error);
    return message.result;
  } finally {
    await worker.terminate();
  }
}

test('a live character worker decodes the same ESM records as the main-thread fallback', async () => {
  const bytes = readFileSync(new URL('../../fixtures/mw/armfp.esm', import.meta.url));
  const blob = new Blob([bytes]);
  const expected = extractArmRecords(bytes);
  assert.deepEqual(expected.parts.map(p => p.id), ['b_fp_hand_1st', 'b_fp_forearm_1st']);
  assert.deepEqual(await prepareArmRecords(blob), expected);
  let calls = 0;
  setArmRecordWorker(value => { calls++; return runPreparationWorker({ kind: 'armRecords', blob: value }); });
  try {
    assert.deepEqual(await prepareArmRecords(blob), expected);
    assert.equal(calls, 1);
  } finally { setArmRecordWorker(null); }
});

function geometry(arm) {
  return arm.pieces.map(p => [p.source, p.batch?.positions, p.batch?.normals, p.positions, p.normals, p.indices, p.uvs]
    .map(a => a == null ? null : Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
}

function snapshot(arm) {
  return geometry(arm).map(piece => piece.map(bytes => bytes && Buffer.from(bytes)));
}

function sameBytes(arm, expected, phase) {
  const actual = geometry(arm);
  assert.equal(actual.length, expected.length);
  actual.forEach((piece, i) => piece.forEach((bytes, field) => {
    const other = expected[i][field];
    assert.ok(bytes === null ? other === null : other !== null && bytes.equals(other), phase + ' piece ' + i + ' field ' + field);
  }));
}

test('A prepared cloak keeps the steel rig byte-identical to the synchronous fit and leaves shared bind meshes intact', async () => {
  const reference = await body(ARMOR_MATERIAL.Steel);
  const remote = await body(ARMOR_MATERIAL.Steel);
  const local = await body(ARMOR_MATERIAL.Steel);
  for (const [i, piece] of remote.pieces.entries()) {
    if (isCloak(piece)) local.pieces[i].batch = piece.batch;
  }
  const initial = snapshot(remote);
  const fromWorker = await runPreparationWorker(makeCloakFitJob(remote, options));
  const fromClient = await prepareCloakFit(local, options);
  sameBytes(remote, initial, 'after worker preparation');
  sameBytes(local, initial, 'after client preparation');
  const expectedFit = fitCloakOver(reference, options);
  assert.ok(expectedFit.pushed > 0 && fromWorker.changes.length > 0, 'the steel plate actually changes the cloth');
  assert.deepEqual(applyPreparedCloakFit(remote, fromWorker), expectedFit);
  sameBytes(local, initial, 'applying one fit leaves the other rig untouched');
  assert.deepEqual(applyPreparedCloakFit(local, fromClient), expectedFit);
  const standing = snapshot(reference);
  sameBytes(remote, standing, 'worker bind and standing pose');
  sameBytes(local, standing, 'client bind and standing pose');
  for (const { index } of fromWorker.changes) {
    for (const field of ['positions', 'normals']) {
      assert.notEqual(remote.pieces[index].batch[field].buffer, local.pieces[index].batch[field].buffer);
      assert.notEqual(remote.pieces[index][field].buffer, local.pieces[index][field].buffer);
    }
  }
  for (const arm of [reference, remote]) poseAssembly(arm, turned(arm, SWEEP.leanBack10));
  sameBytes(remote, snapshot(reference), 'after leaning');
  sameBytes(local, standing, 'the second character stays standing');
});
