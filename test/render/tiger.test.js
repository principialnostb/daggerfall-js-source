import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MobileUnit } from '../../src/characters/mobile/mobileUnit.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { ENEMY_BASICS } from '../../src/characters/enemy/enemyBasics.js';
import { groundCreaturePose } from '../../src/render/groundArthropods.js';
import clips from '../../src/assets/tiger/clips.json' with { type: 'json' };

test('tiger tells hold at the third classic entry and land once after release', () => {
  const id = MOBILE_TYPES.SabertoothTiger;
  const mobile = new MobileUnit(id, ENEMY_BASICS[id], () => 6, () => .5);
  const foe = { mobile, mobileType:id };
  const tick = (dt, intent) => mobile.update(dt, intent, 0, [0,0,0], [0,0,5]);
  for (const [clip,ready,contact,end] of [['Pounce',18,24,48], ['PawSwipe',14,20,40]]) {
    const before = mobile.meleeSeq;
    tick(.01,{striking:true,hold:true});
    tick(1,{hold:true});
    assert.equal(mobile.meleeSeq,before);
    assert.deepEqual(groundCreaturePose(foe,0),{clip,frame:clips[clip][0]+ready});
    tick((contact-ready)/30-.001,{});
    assert.equal(mobile.meleeSeq,before);
    tick(.0011,{});
    assert.equal(mobile.meleeSeq,before+1);
    assert.ok(Math.abs(groundCreaturePose(foe,0).frame-clips[clip][0]-contact)<.01);
    tick((end-contact)/30+.001,{});
    assert.equal(mobile.state,'idle');
    assert.equal(mobile.meleeSeq,before+1);
  }
});

test('exported tiger keeps the death boundary and walk loop continuous', () => {
  const dir=new URL('../../src/assets/tiger/',import.meta.url);
  const model=readFileSync(new URL('tiger.glb',dir));
  const gltf=JSON.parse(model.subarray(20,20+model.readUInt32LE(12)));
  const stride=12*(1+gltf.skins[0].joints.length);
  const raw=readFileSync(new URL('poses.bin',dir));
  const data=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
  for (const [first,next] of [['Fatal','Death'],['Walk','Walk'],['Idle','Idle']]) {
    const end=clips[first][0]+clips[first][1]-1;
    for(let i=0;i<stride;i++) assert.ok(Math.abs(data[end*stride+i]-data[clips[next][0]*stride+i])<1e-5);
  }
});

test('swiping tiger keeps its bearing paw planted and the pounce gathers both hind feet', () => {
  const dir=new URL('../../src/assets/tiger/',import.meta.url);
  const model=readFileSync(new URL('tiger.glb',dir));
  const gltf=JSON.parse(model.subarray(20,20+model.readUInt32LE(12)));
  const raw=readFileSync(new URL('poses.bin',dir));
  const names=gltf.skins[0].joints.map(index=>gltf.nodes[index].name);
  function point(clip,frame,joint,rest) {
    const index=names.indexOf(joint);
    assert.ok(index>=0,joint);
    const offset=((clips[clip][0]+frame)*(names.length+1)+index+1)*48;
    return [0,1,2].map(row=>rest.reduce((v,x,i)=>v+x*raw.readFloatLE(offset+16*row+4*i),0));
  }
  // Game coordinates: Y up, forward along -Z. Track pad centres in the
  // baked palettes that the renderer actually samples.
  const pad=[.075,-.228,-.246,1];
  for(let f=0;f<clips.PawSwipe[1];f++) {
    const planted=point('PawSwipe',f,'ForePaw.R',pad);
    assert.ok(Math.hypot(...planted.map((v,i)=>v-pad[i]))<.002,`bearing paw at frame ${f}`);
  }
  const rake=f=>point('PawSwipe',f,'ForePaw.L',[-.071,-.228,-.246,1]);
  const raised=rake(17), contact=rake(20), finish=rake(24), planted=rake(28);
  assert.ok(raised[1]-finish[1]>.19 && finish[0]-raised[0]>.13);
  assert.ok(contact[2]<raised[2]-.10 && finish[1]<contact[1]-.11);
  assert.ok(Math.hypot(...rake(32).map((v,i)=>v-planted[i]))<.002);
  assert.ok(rake(35)[1]>planted[1]+.03);
  // Measure extension relative to the moving toe joint in the baked skin.
  const tip=[-.076,-.231,-.282,1];
  const claw=f=>point('PawSwipe',f,'Claws.L',tip);
  const extension=f=>Math.hypot(...point('PawSwipe',f,'Digits.L',tip).map((v,i)=>v-claw(f)[i]));
  assert.ok(extension(20)>.024 && extension(28)<.001);
  assert.ok(claw(20)[1]-claw(23)[1]>.12 && claw(23)[0]-claw(20)[0]>.09);
  for(const [side,sign] of [['L',-1],['R',1]]) {
    const foot=[sign*.075,-.228,.159,1],hip=[sign*.060,.093,.145,1];
    function trailing(f) {
      return point('Pounce',f,'HindPaw.'+side,foot)[2]-point('Pounce',f,'Thigh.'+side,hip)[2];
    }
    assert.ok(trailing(27)>.15 && trailing(36)<-.055,`rear leg excursion on ${side}`);
  }
});

