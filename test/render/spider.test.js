import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MobileUnit } from '../../src/characters/mobile/mobileUnit.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { ENEMY_BASICS } from '../../src/characters/enemy/enemyBasics.js';
import { groundCreaturePose } from '../../src/render/groundArthropods.js';
import clips from '../../src/assets/spider/clips.json' with { type: 'json' };

test('both spider bites reach the classic hit marker once and recover fully', () => {
  const id = MOBILE_TYPES.Spider;
  const mobile = new MobileUnit(id, ENEMY_BASICS[id], () => 6, () => .5);
  const foe = { mobile, mobileType:id };
  for (const [clip,contact,end] of [['Bite',19,39], ['HookBite',25,48]]) {
    const before = mobile.meleeSeq;
    mobile._change('attack');
    assert.equal(groundCreaturePose(foe,0).clip,clip);
    for (let frame=1; frame<=end; frame++) {
      mobile.update(1/30 + 1e-8,{},0,[0,0,0],[0,0,5]);
      assert.equal(mobile.meleeSeq,before+Number(frame>=contact));
      if (frame===contact) {
        assert.ok(Math.abs(groundCreaturePose(foe,frame/30*1000).frame-clips[clip][0]-contact)<.001);
      }
    }
    assert.equal(mobile.state,'idle');
  }
});

test('the exported spider holds the same skin pose across the death transition', () => {
  const dir=new URL('../../src/assets/spider/',import.meta.url);
  const glb=readFileSync(new URL('spider.glb',dir));
  const doc=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
  const stride=12*(1+doc.skins[0].joints.length);
  const raw=readFileSync(new URL('poses.bin',dir));
  const pose=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
  const last=clips.Fatal[0]+clips.Fatal[1]-1;
  for(let i=0;i<stride;i++) assert.ok(Math.abs(pose[last*stride+i]-pose[clips.Death[0]*stride+i])<1e-5);
});

