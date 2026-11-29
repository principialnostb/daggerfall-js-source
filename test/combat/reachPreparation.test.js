import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assembleFirstPersonArm, clipUnionBounds, poseAssembly, sweepShadowOf } from '../../src/formats/morrowind/mwFirstPerson.js';
import { accumRootRef } from '../../src/formats/morrowind/mwSkin.js';
import { extractTracks, sampleTrack } from '../../src/formats/morrowind/mwAnim.js';
import { parseNif } from '../../src/formats/morrowind/mwNifFile.js';
import { exposeClipKeys, PackedClipKeys } from '../../src/formats/morrowind/mwPackedClipKeys.js';
import { makeReachJob, calculateReachBounds } from '../../src/formats/morrowind/mwReachPreparation.js';
import { createIdleReachMeasure } from '../../src/combat/weapon/idleReach.js';
const fixture = name => readFile(new URL('../fixtures/mw/' + name, import.meta.url));

test('serialised reach preserves every bound for weighted and rigid pieces and packed keys', async () => {
  const arm = await assembleFirstPersonArm({ skeletonBytes: await fixture('armskel.nif'),
    parts: [{ slot: 'hand', bytes: await fixture('armhand.nif') }, { slot: 'upperarm', bytes: await fixture('armcuff.nif') }] });
  assert.ok(arm.pieces.some(p => p.kind === 'skinned'));
  assert.ok(arm.pieces.some(p => p.kind !== 'skinned'));
  const tracks = extractTracks(parseNif(await fixture('armidle.kf')));
  const node = arm.skeleton.nodes.get(arm.pieces.find(p => p.kind !== 'skinned').attachRef);
  const group = { type: 1 };
  const keys = new PackedClipKeys(new Float32Array([0, 0, 0, 0, 1, 3, 4, 5]), 3);
  exposeClipKeys(group, 'keys', keys);
  tracks.set(node.name.toLowerCase(), { translations: group });
  tracks.set('invisible node', { scales: group });
  const accumRoot = accumRootRef(arm.skeleton, tracks);
  const times = [-1, 0, .25, .75, 1, 2];
  const original = arm.pieces.map(p => p.positions.slice());
  const job = structuredClone(makeReachJob(arm, tracks, times, accumRoot));
  assert.equal(group.packedKeys, keys);
  assert.ok(!job.tracks.has('invisible node'));
  const shadow = sweepShadowOf(arm);
  const expected = clipUnionBounds(shadow, t => poseAssembly(shadow, { tracks, sampleTrack, time: t, accumRoot }), times);
  assert.deepEqual(await calculateReachBounds(structuredClone(job)), expected);
  assert.deepEqual(await calculateReachBounds(job, { budgetMs: 0, current: () => false, yieldNow: async () => {} }), null);
  assert.deepEqual(arm.pieces.map(p => p.positions), original);
});

test('idle lens reuses only unchanged weighted parts when equipment is switched', async () => {
  const arm = await assembleFirstPersonArm({ skeletonBytes: await fixture('armskel.nif'),
    parts: [{ slot: 'hand', bytes: await fixture('armhand.nif') }, { slot: 'upperarm', bytes: await fixture('armcuff.nif') }] });
  const tracks = extractTracks(parseNif(await fixture('armidle.kf')));
  const root = accumRootRef(arm.skeleton, tracks);
  const measure = createIdleReachMeasure(arm, tracks, sampleTrack, root);
  const reference = (start, stop) => {
    const shadow = sweepShadowOf(arm);
    const times = Array.from({ length: 25 }, (_, i) => start + ((stop - start) * i) / 24);
    return clipUnionBounds(shadow, time => poseAssembly(shadow, { tracks, sampleTrack, time, accumRoot: root }), times);
  };
  assert.deepEqual(measure(0, 1), reference(0, 1));
  const skinned = arm.pieces.find(p => p.kind === 'skinned');
  arm.pieces = arm.pieces.filter(p => p.kind === 'skinned');
  const prior = reference(0, 1);
  assert.deepEqual(measure(0, 1), prior);
  // Equipment fitting may replace a bind batch or publish in-place geometry under a new generation.
  skinned.batch.positions[0] += 1200;
  skinned.sourceGen = (skinned.sourceGen || 0) + 1;
  const changed = reference(0, 1);
  assert.notDeepEqual(changed, prior);
  assert.deepEqual(measure(0, 1), changed);
  assert.deepEqual(measure(1, 4), reference(1, 4));
});
