import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFpArm, collectArmTextures, preloadArmTextures, registerBetterHandsTextures, registerBetterBodiesRaceTexture, _memoEntryCount, characterTextureCacheMemory } from '../../../src/combat/fpArm.js';
import { createTexturePool, DECODE_TIMEOUT_MS, _resetTexturePool, _useTexturePool } from '../../../src/formats/morrowind/mwTextureClient.js';
import { handleDecode } from '../../../src/formats/morrowind/mwTextureWorker.js';

const dds = new Uint8Array(readFileSync(new URL('../../fixtures/mw/fixture.dds', import.meta.url)));
const parts = file => [{ material: { textureFile: file } }];
const tick = () => new Promise(resolve => setImmediate(resolve));

test('a player joining the NPC texture queue promotes the existing decode and shares its mip chain', async () => {
  const files = ['busy.dds', 'street.dds', 'shared.dds'];
  const log = [], messages = [];
  const w = { postMessage(m) { log.push(m.path); messages.push(m); }, terminate() {} };
  const pool = createTexturePool({ size: 1, workerFactory: () => w });
  _useTexturePool(pool);
  try {
    const gen = 'test-busy-town';
    const arcs = [{ has: path => files.some(f => path === 'textures/' + f), get: () => dds }];
    const requests = files.map(file => preloadArmTextures(parts(file), arcs, gen));
    await tick();
    requests.push(preloadArmTextures(parts('shared.dds'), arcs, gen, true));
    await tick();
    assert.deepEqual(pool.waiting(), { urgent: 1, normal: 1 });
    while (messages.length) handleDecode(messages.shift(), message => w.onmessage({ data: message }));
    await Promise.all(requests);
    assert.deepEqual(log, ['textures/busy.dds', 'textures/shared.dds', 'textures/street.dds']);
    const ready = collectArmTextures(parts('shared.dds'), arcs, gen).get('shared.dds');
    await preloadArmTextures(parts('shared.dds'), arcs, gen);
    assert.equal(collectArmTextures(parts('shared.dds'), arcs, gen).get('shared.dds').image, ready.image);
    assert.equal(pool.stats.offThread, 3);
  } finally { _resetTexturePool(); }
});

test('a replaced Better Bodies texture wins even when the earlier worker reply arrives late, and identical capped pixels follow the replacement', async () => {
  const pending = [];
  _useTexturePool({ decode: (_, bytes) => new Promise((resolve,reject) => pending.push({bytes,resolve,reject})) });
  try {
    const file='test-overlapping-body.dds', arcs=[], gen='test-skin-swap';
    registerBetterBodiesRaceTexture(arcs, file, dds);
    const old = preloadArmTextures(parts(file), arcs, gen);
    await tick();
    assert.equal(registerBetterBodiesRaceTexture(arcs, file, dds.subarray(0)), false);
    const same = preloadArmTextures(parts(file), arcs, gen);
    await tick();
    assert.equal(pending.length,1);
    const updated = dds.slice();
    assert.equal(registerBetterBodiesRaceTexture(arcs, file, updated),true);
    const fresh = preloadArmTextures(parts(file), arcs, gen);
    const capped = preloadArmTextures(parts(file), arcs, gen+'#tex256');
    await tick();
    assert.equal(pending.length,2);
    pending[0].reject(Object.assign(Error('old decoder error'),{decoderError:true}));
    let oldFinished = false;
    const oldCollectors = Promise.all([old,same]).then(() => {
      oldFinished = true;
      return collectArmTextures(parts(file),arcs,gen).get(file);
    });
    await tick();
    assert.equal(oldFinished,false,'old consumers also wait for the replacement before collecting');
    const joined = preloadArmTextures(parts(file), arcs, gen);
    await tick();
    assert.equal(pending.length,2);
    const picture = {mips:[]};
    pending[1].resolve(picture);
    await Promise.all([fresh,capped,joined]);
    assert.equal((await oldCollectors).image,picture);
    assert.equal(collectArmTextures(parts(file),arcs,gen).get(file).image,picture);
    assert.equal(collectArmTextures(parts(file),arcs,gen+'#tex256').get(file).image,picture);
  } finally { _resetTexturePool(); }
});

test('replacing the archive generation drops in-flight results and preserves a later request', async () => {
  const file = 'generation-lease.dds';
  const archive = { has: p => p.endsWith(file), get: () => dds };
  const replies = [];
  _useTexturePool({ decode: () => new Promise(resolve => replies.push(resolve)) });
  try {
    const old = preloadArmTextures(parts(file), [archive], 'test-old-pending');
    await tick();
    assert.equal(replies.length, 1);
    // A new creature build adopts the actual store generation before looking up its record.
    const deps = { loadMorrowindArchives: async () => [archive], storedMorrowindNames: async () => ['fixture.esm'],
      loadMorrowindArmRecords: async () => ({ creatures: [] }), morrowindDataGeneration: () => 'test-attached-again' };
    const build = await buildFpArm({ creature: 'absent-creature', deps });
    assert.equal(build.ok, false);
    const count = _memoEntryCount();
    replies[0]({mips:[]});
    await old;
    assert.equal(_memoEntryCount(), count, 'the old image did not re-enter the ready memo');
    const next = preloadArmTextures(parts(file), [archive], 'test-old-pending');
    await tick();
    assert.equal(replies.length, 2, 'the detached request no longer occupies the in-flight map');
    replies[1]({mips:[]});
    await next;
  } finally { _resetTexturePool(); }
});

test('texture workers release deadline closures on every completion path', async t => {
  const active = new Set(), set = globalThis.setTimeout, clear = globalThis.clearTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args) => {
    const timer=set(fn,ms,...args);
    if(ms===DECODE_TIMEOUT_MS) active.add(timer);
    return timer;
  });
  t.mock.method(globalThis,'clearTimeout',timer => {active.delete(timer);clear(timer);});
  for (const outcome of ['success','decoderError','workerError','close']) {
    let msg;
    const w={postMessage(m){msg=m;},terminate(){}};
    const pool=createTexturePool({size:1,workerFactory:()=>w});
    try {
      const result=pool.decode('texture.dds',dds);
      assert.equal(active.size,1);
      if(outcome==='success') handleDecode(msg, m=>w.onmessage({data:m}));
      if(outcome==='decoderError') w.onmessage({data:{id:msg.id,t:'error',message:'broken asset'}});
      if(outcome==='workerError') w.onerror({message:'lost worker'});
      if(outcome==='close') pool.close();
      if(outcome==='decoderError') await assert.rejects(result,/broken asset/);
      else await result;
      assert.equal(active.size,0,outcome);
    } finally {pool.close();}
  }
});

test('a synchronous collector and an in-flight capped decode converge on the same complete image', async () => {
  const file = 'same-pixels.dds', gen = 'test-async-cut', arcs = [{ immutableEntryOwner: {}, has: () => true, get: () => dds.subarray() }];
  let reply;
  _useTexturePool({ decode: () => new Promise(resolve => { reply = resolve; }) });
  try {
    const pending = preloadArmTextures(parts(file), arcs, gen + '#tex1024');
    await tick();
    const synchronously = collectArmTextures(parts(file), arcs, gen).get(file).image;
    reply({ mips: [] });
    await pending;
    assert.strictEqual(collectArmTextures(parts(file), arcs, gen + '#tex1024').get(file).image, synchronously);
  } finally { _resetTexturePool(); }
});

test('a real DDS mip cut and a race-specific skin transform retain their own images', () => {
  const file = 'multi-level.dds', gen = 'test-cut-and-tint';
  const bytes = new Uint8Array(128 + 32 + 8);
  const view = new DataView(bytes.buffer);
  for (const [off,value] of [[0,0x20534444],[4,124],[12,8],[16,8],[28,2],[80,4],[84,0x31545844]]) {
    view.setUint32(off,value,true);
  }
  const arcs = [{ immutableEntryOwner: {}, has: () => true, get: () => bytes }];
  const get = (name, key) => collectArmTextures(parts(name), arcs, key).get(name).image;
  const full = get(file,gen), same = get(file,gen+'#tex1024'), cut = get(file,gen+'#tex4');
  assert.strictEqual(same,full);
  assert.equal(full.width,8);
  assert.equal(cut.width,4);
  assert.deepEqual(cut.mips[0].rgba,full.mips[1].rgba);
  const tint = 'bb_skinf_rg.dds';
  assert.notStrictEqual(get(tint,gen),get(tint,gen+'#tex1024'));
});

test('late registration recovers both roles and mutable external archive views keep independent pixels', async () => {
  const gen = 'test-late-provider', file = 'late-emc.dds', arcs = [];
  assert.equal(collectArmTextures(parts(file),arcs,gen).get(file).ok,false);
  assert.equal(collectArmTextures(parts(file),arcs,gen+'#tex1024').get(file).ok,false);
  registerBetterBodiesRaceTexture(arcs,file,dds);
  const full=collectArmTextures(parts(file),arcs,gen).get(file);
  const capped=collectArmTextures(parts(file),arcs,gen+'#tex1024').get(file);
  assert.equal(full.ok,true);
  assert.strictEqual(full.image,capped.image);
  const mutableFile='mutable.dds', mutable=[{ has: () => true, get: () => dds }];
  const first=collectArmTextures(parts(mutableFile),mutable,gen).get(mutableFile).image;
  const second=collectArmTextures(parts(mutableFile),mutable,gen+'#tex1024').get(mutableFile).image;
  assert.notStrictEqual(first,second);
});

test('the material cache snapshot counts each backing once and partitions overlapping role policies', () => {
  const gen = 'test-texture-memory', bytes = dds.slice();
  const arcs = [{ immutableEntryOwner: {}, has: () => true, get: () => bytes }];
  const marked = new Set();
  const base = characterTextureCacheMemory(marked);
  const snapshot = (file,key) => collectArmTextures(parts(file),arcs,key).get(file).image;
  const shared = snapshot('intersect.dds',gen);
  assert.strictEqual(shared,snapshot('intersect.dds',gen+'#tex1024'));
  const onlyFull = snapshot('full-only.dds',gen);
  const onlyCapped = snapshot('capped-only.dds',gen+'#tex1024');
  const backing = image => new Set(image.mips.map(level => level.rgba.buffer));
  for (const buffer of backing(shared)) marked.add(buffer);
  for (const buffer of backing(onlyFull)) marked.add(buffer);
  const current = characterTextureCacheMemory(marked);
  const bytesOf = buffers => [...buffers].reduce((sum,buffer) => sum + buffer.byteLength,0);
  const delta = (part, field) => current.all[part][field] - base.all[part][field];
  for (const [role,image] of [['fullOnly',onlyFull],['cappedOnly',onlyCapped],['both',shared]]) {
    assert.equal(delta(role,'bytes'),bytesOf(backing(image)));
    assert.equal(delta(role,'backingStores'),backing(image).size);
  }
  assert.equal(current.represented.bytes,bytesOf(marked));
  assert.equal(current.outsideObservedRanges.bytes - base.outsideObservedRanges.bytes,bytesOf(backing(onlyCapped)));
  assert.equal(current.all.bytes,current.represented.bytes+current.outsideObservedRanges.bytes);
  assert.equal(current.all.backingStores,current.represented.backingStores+current.outsideObservedRanges.backingStores);
});

test('material aliases resolved to the same immutable file reuse all decoded levels', () => {
  const file = 'alias-plate.dds';
  const archive = { immutableEntryOwner: {}, has: path => path === 'textures/' + file, get: () => dds.subarray() };
  const a = collectArmTextures(parts(file), [archive], 'test-material-alias').get(file);
  const alias = 'Textures\\ALIAS-PLATE.TGA';
  const b = collectArmTextures(parts(alias), [archive], 'test-material-alias#tex1024').get(alias);
  assert.equal(a.ok, true);
  assert.equal(b.path, a.path);
  assert.strictEqual(b.image, a.image);
});

test('matching registered body and hand DDS share each mip policy and keep archive overrides independent', async () => {
  const bodyPath = 'textures/bbr/proof_body_m.dds', handPath = 'textures/bbr/proof_hand_m.dds';
  const raw = new Uint8Array(128 + 32 + 8);
  const view = new DataView(raw.buffer);
  for (const [offset, value] of [[0, 0x20534444], [4, 124], [12, 8], [16, 8], [28, 2], [80, 4], [84, 0x31545844]]) view.setUint32(offset, value, true);
  const hand = new Uint8Array(raw.length + 1).subarray(1);
  hand.set(raw);
  const archives = [];
  const read = (file, generation, arcs = archives) => collectArmTextures(parts(file), arcs, generation).get(file);
  const {decodeTextureImage} = await import('../../../src/formats/morrowind/mwTexture.js');
  let requests = 0;
  _useTexturePool({decode: async (path, bytes) => { requests++; return decodeTextureImage(path, bytes); }});
  try {
    registerBetterHandsTextures(archives, bodyPath, raw, handPath, hand);
    const before = characterTextureCacheMemory().all.bytes;
    for (const gen of ['proof-body-hand#tex4', 'proof-body-hand']) {
      await Promise.all([handPath, bodyPath].map(file => preloadArmTextures(parts(file), archives, gen)));
      const arm = read(bodyPath, gen), fingers = read(handPath, gen);
      assert.equal(arm.path, bodyPath);
      assert.equal(fingers.path, handPath);
      assert.strictEqual(arm.image, fingers.image);
    }
    assert.equal(requests, 2);
    assert.equal(characterTextureCacheMemory().all.bytes - before, (8 * 8 + 4 * 4 + 4 * 4) * 4);
    const reduced = read(handPath, 'proof-body-hand#tex4').image;
    const unusedAlias = 'textures/bbr/independent.dds';
    registerBetterBodiesRaceTexture(archives, unusedAlias, raw);
    assert.notStrictEqual(read(unusedAlias, 'proof-body-hand#tex4').image, reduced);
    const invalid = 'textures/bbr/foreign.bmp';
    registerBetterBodiesRaceTexture(archives, invalid, raw);
    assert.equal(read(invalid, 'proof-body-hand').ok, false);
    assert.notStrictEqual(reduced, read(handPath, 'proof-body-hand').image);
    assert.notStrictEqual(reduced, read(bodyPath, 'proof-new-gen#tex4').image);
    const other = raw.slice();
    other[160] = 31;
    const replacement = {has: path => path === handPath, get: () => other};
    const overridden = read(handPath, 'proof-loose#tex4', [replacement, ...archives]).image;
    assert.notDeepEqual(overridden.mips[0].rgba, reduced.mips[0].rgba);
    registerBetterHandsTextures(archives, bodyPath, raw, handPath, other);
    assert.strictEqual(reduced, read(bodyPath, 'proof-body-hand#tex4').image);
    assert.deepEqual(read(handPath, 'proof-body-hand#tex4').image.mips[0].rgba, overridden.mips[0].rgba);
    const previousHand = read(handPath, 'proof-body-hand#tex4').image;
    registerBetterHandsTextures(archives, bodyPath, other, handPath, other);
    assert.strictEqual(read(bodyPath, 'proof-body-hand#tex4').image, previousHand);
    assert.strictEqual(read(handPath, 'proof-replaced').image, read(bodyPath, 'proof-replaced').image);
  } finally {
    _resetTexturePool();
  }
});
