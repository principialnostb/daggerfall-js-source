import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { resetClip, sampleTrack } from '../../../src/formats/morrowind/mwAnim.js';
import { clipReport, distinctReachTimes } from '../../../src/formats/morrowind/mwFirstPerson.js';
import { parseNif } from '../../../src/formats/morrowind/mwNifFile.js';
import { bindRigClip } from '../../../src/formats/morrowind/mwRigClip.js';
import { writeNif } from '../../../src/formats/morrowind/mwNifWrite.js';
import { addClipKeyTimes } from '../../../src/formats/morrowind/mwPackedClipKeys.js';
import { buildSkeleton } from '../../../src/formats/morrowind/mwSkin.js';

const file = name => new Uint8Array(readFileSync(new URL('../../fixtures/mw/' + name, import.meta.url)));

test('one KF parse serves multiple rig bindings and playback states, and a released mount can be replaced', async () => {
  const bytes = file('armidle.kf');
  const skeleton = buildSkeleton(parseNif(file('armskel.nif')));
  const empty = { nodes: new Map() };
  const cache = new Map(), mount = {};
  let reads = 0;
  const get = () => { reads++; return bytes; };
  const name = 'meshes/pose.kf';
  const a = bindRigClip(cache, mount, name, get, 'arms', skeleton);
  const b = bindRigClip(cache, mount, name, get, 'other', empty);
  const repeated = bindRigClip(cache, mount, name, get, 'arms', skeleton);
  const full = await clipReport({ kfBytes: bytes, skeleton });
  assert.equal(reads, 1);
  assert.equal(a, repeated);
  assert.equal(a.trackMap, b.trackMap);
  for (const key of ['keys', 'groups', 'binding', 'trackMap']) assert.deepEqual(a[key], full[key]);
  assert.equal(b.binding.matched.length, 0);
  assert.deepEqual(b.binding.unmatchedTracks, [...a.trackMap.keys()]);
  const first = resetClip(a.keys, 'Idle'), second = resetClip(b.keys, 'Idle');
  first.time += 1;
  assert.notEqual(first.time, second.time);
  for (const [bone, track] of a.trackMap) {
    const pose = sampleTrack(track, 1.5);
    if (pose.rotation) pose.rotation[0] += 1;
    assert.deepEqual(sampleTrack(b.trackMap.get(bone), 1.5), sampleTrack(full.trackMap.get(bone), 1.5));
  }

  const other = bindRigClip(cache, {}, name, () => file('xfixture.kf'), 'arms', skeleton);
  assert.notEqual(other.trackMap, a.trackMap);
  assert.equal(other.binding.matched.length, 0);
  cache.clear();
  const restored = bindRigClip(cache, mount, name, get, 'arms', skeleton);
  assert.equal(reads, 2);
  assert.notEqual(restored.trackMap, a.trackMap);
  assert.deepEqual(restored, a);
});

test('a failed or unversioned animation source is read again', () => {
  const cache = new Map(), owner = {};
  const name = 'meshes/test.kf', valid = file('armidle.kf');
  assert.equal(bindRigClip(cache, owner, name, () => Uint8Array.of(0), 'arms', null).ok, false);
  assert.equal(cache.size, 0);
  assert.equal(bindRigClip(cache, owner, name, () => valid, 'arms', null).ok, true);
  const one = bindRigClip(null, owner, name, () => valid, 'arms', null);
  const two = bindRigClip(null, owner, name, () => valid, 'arms', null);
  assert.notEqual(one.trackMap, two.trackMap);
});

// The small ordinary rig fixture supplies a real controller chain; give one
// controller enough keys to exercise the compact playback representation.
test('packed linear rig channels preserve sampled poses, key windows and editable arrays', async () => {
  const nif = parseNif(file('armidle.kf'));
  const channel = nif.records.find(r => r.type === 'NiKeyframeData');
  const keys = Array.from({ length: 35 }, (_, i) => {
    const time = i === 5 ? 4 : i;
    const sign = i % 2 ? -1 : 1;
    return { time, value: [sign * Math.cos(i / 3), sign * Math.sin(i / 3), 0, 0] };
  });
  channel.rotationType = 1;
  channel.rotationKeys = keys;
  channel.translations = { type: 1, keys: keys.map(({ time }, i) => ({ time, value: [i, -i, i % 3] })) };
  channel.scales = { type: 1, keys: keys.map(({ time }, i) => ({ time, value: i * 0.1 })) };
  const bytes = writeNif(nif.records, nif.roots);
  const compact = bindRigClip(new Map(), bytes, 'test', () => bytes, 'skeleton', null).trackMap;
  const ordinary = (await clipReport({ kfBytes: bytes })).trackMap;
  const [bone, track] = [...compact].find(([, t]) => t.packedKeys);
  const reference = ordinary.get(bone);
  for (let t = -1; t <= 36; t += 0.25) assert.deepEqual(sampleTrack(track, t), sampleTrack(reference, t));
  // Separate actors read the shared track at different times, also backwards through duplicate keys.
  for (const t of [30.2, 4.1, 4, 3.9, 3.8, 4.1, 4.2, 30.1, 0, 35, 4]) {
    assert.deepEqual(sampleTrack(track, t), sampleTrack(reference, t));
  }
  assert.deepEqual(distinctReachTimes(compact, [-1, 0, 9, 40]), distinctReachTimes(ordinary, [-1, 0, 9, 40]));
  for (const [start, stop] of [[4, 4], [4.1, 6.1], [-1, 35]]) {
    const actual = new Set(), expected = new Set();
    addClipKeyTimes(actual, track, start, stop);
    addClipKeyTimes(expected, reference, start, stop);
    assert.deepEqual(actual, expected);
  }
  assert.ok(track.packedKeys && track.translations.packedKeys && track.scales.packedKeys);
  assert.deepEqual(track, reference);
  track.translations.keys[0].value[0] = 42;
  assert.equal(sampleTrack(track, -1).translation[0], 42);
});

test('nonlinear and constant channels keep their tangents and interpolation on the runtime rig', async () => {
  const nif = parseNif(file('armidle.kf'));
  const channel = nif.records.find(r => r.type === 'NiKeyframeData');
  for (const type of [2, 3, 5]) {
    const times = Array.from({ length: 20 }, (_, i) => i);
    channel.rotationType = type;
    channel.rotationKeys = times.map(time => ({ time, value: [Math.cos(time), Math.sin(time), 0, 0], tbc: [0.2, -0.1, 0.3] }));
    channel.translations = { type, keys: times.map(time => ({ time, value: [time, 1, 0],
      inTan: [2, 3, 4], outTan: [5, 6, 7], tbc: [0.1, -0.2, 0.3] })) };
    const bytes = writeNif(nif.records, nif.roots);
    const compact = bindRigClip(null, bytes, 'test', () => bytes, 'skeleton', null).trackMap;
    const ordinary = (await clipReport({ kfBytes: bytes })).trackMap;
    for (const [bone, track] of compact) {
      for (const t of [0, 0.1, 4.5, 8.8, 19]) assert.deepEqual(sampleTrack(track, t), sampleTrack(ordinary.get(bone), t));
    }
  }
});
