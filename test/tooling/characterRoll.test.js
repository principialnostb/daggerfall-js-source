import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chooseCharacterRollSeed,verifyCharacterRoll} from '../../tools/provingGround/characterRoll.mjs';
import {applyTestCharacter,testPresetById} from '../../src/systems/testRoom.js';

test('a recorded uint32 character seed is inherited, a conflicting roll is refused', () => {
  assert.equal(chooseCharacterRollSeed(null,null),null);
  assert.equal(chooseCharacterRollSeed('0',null),0);
  assert.equal(chooseCharacterRollSeed(null,4294967295),4294967295);
  assert.equal(chooseCharacterRollSeed('24',24),24);
  assert.throws(()=>chooseCharacterRollSeed('4',3),/different/);
  for(const value of [true,-1,1.5,'4294967296']) assert.throws(()=>chooseCharacterRollSeed(value,null),/Invalid/);
});

test('the real Nord Warrior preset replays rolled attributes and skills across different default random streams',
    {skip:!process.env.ARENA2_PATH}, async t => {
  const preset=testPresetById('nord-warrior');
  const fetchBytes=async name=>new Uint8Array(await readFile(join(process.env.ARENA2_PATH,name)));
  const saved=Object.getOwnPropertyDescriptor(globalThis,'__pgCharacterRoll');
  t.after(()=>{ if(saved) Object.defineProperty(globalThis,'__pgCharacterRoll',saved); else delete globalThis.__pgCharacterRoll; });
  const random=t.mock.method(Math,'random',()=>0.11);
  async function create(seed) {
    const fixture=globalThis.__pgCharacterRoll={seed,preset:preset.id};
    const player={};
    await applyTestCharacter(player,preset,{fetchBytes});
    assert.deepEqual(fixture.applied.stats,player.stats);
    assert.deepEqual(fixture.applied.skills,player.skills);
    return {seed,applied:fixture.applied,baseSpeed:player.stats.speed,liveSpeed:player.stats.speed};
  }
  const normalA=await create(null), first=await create(35);
  random.mock.mockImplementation(()=>0.91);
  const normalB=await create(null), replay=await create(35), other=await create(36);
  assert.notDeepEqual(normalA.applied,normalB.applied);
  assert.deepEqual(first.applied,replay.applied);
  verifyCharacterRoll(replay,first);
  assert.notDeepEqual(other.applied.skills,first.applied.skills);
  assert.throws(()=>verifyCharacterRoll(other,first),/differ/);
});
