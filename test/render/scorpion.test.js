import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MobileUnit, MOBILE_GIANT_SCORPION } from '../../src/characters/mobile/mobileUnit.js';
import { ENEMY_BASICS } from '../../src/characters/enemy/enemyBasics.js';
import { scorpionPose } from '../../src/render/scorpion.js';
import clips from '../../src/assets/scorpion/clips.json' with { type: 'json' };

test('each scorpion gesture reaches contact on the classic damage marker', () => {
  const m = new MobileUnit(MOBILE_GIANT_SCORPION, ENEMY_BASICS[MOBILE_GIANT_SCORPION], () => 4, () => .5);
  const foe = { mobile: m };
  for (const clip of ['PinchLeft', 'PinchRight', 'Sting']) {
    m._change('attack');
    assert.equal(scorpionPose(foe, 0).clip, clip);
    const anim = m._anims()[m.orientation];
    m._stepFrame(anim);
    m._hold = m._underHold = true;
    m._stepFrame(anim);
    const start = clips[clip][0];
    assert.equal(scorpionPose(foe, 0).frame, start + m.groundKeys[1]);
    assert.equal(m.doMeleeDamage, false);
    m._hold = false;
    m._stepFrame(anim);
    assert.equal(m.doMeleeDamage, true);
    assert.equal(scorpionPose(foe, 0).frame, start + m.groundKeys[2]);
    m.doMeleeDamage = false;
    while (m.state === 'attack') m._stepFrame(anim);
    assert.equal(m.doMeleeDamage, false);
  }
});

test('the scorpion moves through anticipation before the damage event', () => {
  for (const [variant, contactFrame, endFrame] of [[0,20,41],[1,20,41],[2,24,49]]) {
    const contact = contactFrame/30;
    const m = new MobileUnit(MOBILE_GIANT_SCORPION, ENEMY_BASICS[MOBILE_GIANT_SCORPION], () => 4, () => .5);
    m.meleeSeq = variant;
    m._change('attack');
    const foe = { mobile: m };
    const first = scorpionPose(foe, 0).frame;
    const tick = dt => m.update(dt, {}, 0, [0,0,0], [0,0,5]);
    tick(.06);
    const moving = scorpionPose(foe, 60).frame;
    assert.ok(moving > first && moving < first+m.groundKeys[1]);
    tick(contact-.061);
    assert.equal(m.meleeSeq, variant);
    tick(.0011);
    assert.equal(m.meleeSeq, variant+1);
    assert.ok(Math.abs(scorpionPose(foe, contact*1000).frame - first-contactFrame) < .02);
    tick((endFrame-contactFrame)/30-.002);
    assert.equal(m.state, 'attack');
    assert.equal(m.meleeSeq, variant+1);
    tick(.003);
    assert.equal(m.state, 'idle');
  }
});

test('scorpion corpse carries the same pose across its reaction and stays settled', () => {
  const foe = {dead:true};
  assert.equal(scorpionPose(foe, 1000).clip, 'Fatal');
  assert.equal(scorpionPose(foe, 1300).frame, clips.Death[0]);
  assert.equal(scorpionPose(foe, 5000).frame, clips.Death[0] + clips.Death[1]-1);
  const dir = new URL('../../src/assets/scorpion/', import.meta.url);
  const glb = readFileSync(new URL('scorpion.glb',dir));
  const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
  const stride = 12*(1+doc.skins[0].joints.length);
  const bytes = readFileSync(new URL('poses.bin',dir));
  const palette = new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  const end = clips.Fatal[0]+clips.Fatal[1]-1;
  for (let i=0; i<stride; i++) {
    assert.ok(Math.abs(palette[end*stride+i]-palette[clips.Death[0]*stride+i]) < 1e-5);
  }
});

