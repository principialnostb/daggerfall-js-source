import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFpArm, createFpArm } from '../../src/combat/fpArm.js';
import { sampleTrack } from '../../src/formats/morrowind/mwAnim.js';
import { clipUnionBounds, distinctReachTimes, poseAssembly, sweepShadowOf } from '../../src/formats/morrowind/mwFirstPerson.js';
import { fixtureBodyDeps, hipLanternBodyDeps, werewolfBodyDeps } from '../fixtures/mw/bodyRig.mjs';

test('a world-camera body retains the geometry and normals of each posed piece', async () => {
  const build = firstPersonLens => buildFpArm({ race: 'fprace', deps: fixtureBodyDeps(), reachSweep: false, firstPersonLens });
  const reference = await build(true);
  const npc = await build(false);
  assert.ok(reference.ok && npc.ok && reference.third.ok && npc.third.ok);
  for (const part of ['arm', 'third']) {
    const a = part === 'arm' ? reference.arm : reference.third.arm;
    const b = part === 'arm' ? npc.arm : npc.third.arm;
    assert.deepEqual(b.bounds, a.bounds);
    assert.deepEqual(b.pieces.map(p => [p.slot, p.positions, p.normals, p.indices]), a.pieces.map(p => [p.slot, p.positions, p.normals, p.indices]));
  }
});

test('reducing repeated or clamped animation samples gives identical skinned clip bounds', async () => {
  const rig = await buildFpArm({ race: 'fprace', deps: fixtureBodyDeps(), reachSweep: false });
  assert.ok(rig.ok);
  const times = [-900, -800, 0, .1, .13, .5, .5, 1, 5, 700, 800];
  const distinct = distinctReachTimes(rig.tracks, times);
  assert.ok(distinct.length < times.length);
  const union = entries => {
    const arm = sweepShadowOf(rig.arm);
    return clipUnionBounds(arm, time => poseAssembly(arm, { tracks: rig.tracks, sampleTrack, time, accumRoot: rig.accumRoot }), entries);
  };
  assert.deepEqual(union(distinct), union(times));
});

test('Euler, quaternion, translation and scale channels all contribute to the sample window', () => {
  const group = (first, last) => ({ keys: [{ time: first }, { time: last }] });
  for (const track of [{ rotationKeys: group(-4, 6).keys }, { xyzRotations: [group(-4, 6)] }, { translations: group(-4, 6) }, { scales: group(-4, 6) }]) {
    assert.deepEqual(distinctReachTimes(new Map([['bone', track]]), [-9, -8, 0, 3, 9, 12]), [-4, 0, 3, 6]);
  }
});

test('population rigs build and swap using the drawable world body alone', async () => {
  const deps = hipLanternBodyDeps();
  const archives = await deps.loadMorrowindArchives();
  const rig = createFpArm();
  const reads = [];
  const worldDeps = { ...deps, loadMorrowindArchives: async () => archives.map(a => ({
    ...a,
    has: path => { reads.push(path); return !path.includes('.1st.') && a.has(path); },
    get: path => { reads.push(path); return a.get(path); },
  })) };
  const reference = await buildFpArm({ race: 'fprace', deps, reachSweep: false });
  const model = await rig.build({ race: 'fprace', deps: worldDeps, worldModelOnly: true });
  assert.ok(reference.ok && reference.third.ok && model.ok, model.error);
  const shape = a => a.pieces.map(p => [p.slot, p.positions, p.normals, p.uvs, p.indices, p.material]);
  assert.deepEqual(shape(model.arm), shape(reference.third.arm));
  assert.deepEqual(model.groups, reference.third.groups);
  assert.equal(model.third, model);
  assert.equal(Object.keys(model).includes('third'), false);
  assert.doesNotThrow(() => JSON.stringify(model));
  assert.equal(rig.status().viewMode, 'third');
  assert.equal(rig.setViewMode('first'), false);
  assert.ok(!reads.some(path => /\.1st\./i.test(path)));
  assert.equal(await rig.setWeapon({ group: 'Weapons', templateIndex: 113, material: 0 }, { hasAmmo: false }), true);
  assert.equal(rig.status().viewMode, 'third');
  assert.equal(rig.status().reach, 0);
  assert.equal(await rig.setHipLight(true), true);
  assert.equal(model.third.hipLight?.id, 'lantern_01');
  assert.equal(model.hipLight, model.third.hipLight);
  rig.unload();
  assert.equal(rig.built(), null);
  assert.equal(rig.canThirdPerson(), false);
});

test('an unloaded population build abandons its archives; a later body stands', async () => {
  const deps = fixtureBodyDeps();
  let started, resume;
  const opened = new Promise(resolve => { started = resolve; });
  const paused = new Promise(resolve => { resume = resolve; });
  let obsoleteWalks = 0;
  const oldDeps = { ...deps,
    loadMorrowindArchives: async () => { started(); await paused; return deps.loadMorrowindArchives(); },
    storedMorrowindNames: async () => { obsoleteWalks++; return deps.storedMorrowindNames(); },
  };
  const rig = createFpArm();
  const opts = { race: 'fprace', worldModelOnly: true };
  const obsolete = rig.build({ ...opts, deps: oldDeps });
  await opened;
  rig.unload();
  const later = new Promise(resolve => {
    const off = rig.subscribe(() => { if (rig.built()?.ok) { off(); resolve(); } });
  });
  assert.equal((await rig.build({ ...opts, deps })).queued, true);
  resume();
  assert.equal((await obsolete).ok, false);
  await later;
  assert.equal(obsoleteWalks, 0);
  assert.equal(rig.status().viewMode, 'third');
  rig.unload();
});

test('a population wolf uses its world body and rejects a missing world skeleton', async () => {
  const opts = { race: 'Nord', werewolf: true, worldModelOnly: true };
  const wolf = await buildFpArm({ ...opts, deps: werewolfBodyDeps().deps });
  assert.ok(wolf.ok, wolf.error);
  assert.equal(wolf.werewolf, true);
  const missing = await buildFpArm({ ...opts, deps: werewolfBodyDeps({ wolf: false }).deps });
  assert.equal(missing.ok, false);
  assert.equal(missing.stage, 'skeleton');
});
