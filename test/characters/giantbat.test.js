import impClips from '../../src/assets/imp/clips.json' with { type: 'json' };
import test from 'node:test';
import assert from 'node:assert/strict';
import { batFrame, markFlyingCreature } from '../../src/render/giantBat.js';
import clips from '../../src/assets/giant-bat/clips.json' with { type: 'json' };

test('Giant Bat holds its wind-up before the Swoop contact, and freezes when the mobile clock freezes', () => {
  const mobile = { state:'attack', frame:1, _timer:0.099, orientation:0, _anims:()=>[{fps:10}] };
  const foe = {mobileType:3, mobile}, batch = {};
  assert.equal(markFlyingCreature(batch, foe), batch);
  assert.equal(batch.giantBat, foe);
  const contact = clips.Swoop[0]+15;
  assert.ok(batFrame(foe,batch,0)<contact);
  mobile.frame = 2;
  mobile._timer = 0;
  assert.equal(batFrame(foe,batch,200),contact);
  assert.equal(batFrame(foe,batch,1000),contact);
});

test('each corpse ends at the final baked pose and an unrelated mobile keeps its billboard', () => {
  const bat = {mobileType:3, dead:true};
  const b = markFlyingCreature({},bat);
  assert.equal(batFrame(bat,b,performance.now()+2000),clips.Death[0]+clips.Death[1]-1);
  assert.deepEqual(markFlyingCreature({}, {mobileType:2}), {});
});

test('held bite cannot rewind when the timer wraps or the hold releases', () => {
  const m = {state:'attack', frame:1, _underHold:true, _hold:true, orientation:0, _anims:()=>[{fps:10}], _timer:.09};
  const f = {mobile:m}, b = {};
  const raised = batFrame(f,b,1000);
  assert.ok(raised <= clips.Swoop[0]+9);
  m._timer = .001;
  assert.equal(batFrame(f,b,1011),raised);
  m._hold = false;
  assert.equal(batFrame(f,b,1020),raised);
  m.frame = 2;
  m._timer = 0;
  assert.equal(batFrame(f,b,1100),clips.Swoop[0]+15);
});

test('a fresh wound restarts recoil and attacking keeps the contact marker', () => {
  const m = {state:'idle',frame:0,_timer:0,orientation:0,_anims:()=>[{fps:10}]};
  const f = {mobile:m,_hfAt:1}, b = {};
  assert.equal(batFrame(f,b,1100),clips.Hurt[0]+3);
  f._hfAt = 1.15;
  assert.equal(batFrame(f,b,1150),clips.Hurt[0]);
  m.state = 'attack';
  m.frame = 2;
  assert.equal(batFrame(f,b,1200),clips.Swoop[0]+15);
  m.state = 'idle';
  m.frame = 0;
  assert.equal(batFrame(f,b,1700),clips.Hover[0]);
});

test('flight levels out into the combat stance on closing with a visible opponent', () => {
  const f = {mobile:{state:'move',frame:0,_timer:0}, ai:{inSight:true,_dist:4,stopDistance:2.25}};
  const b = {};
  assert.equal(batFrame(f,b,0),clips.Pursuit[0]);
  f.ai._dist = 2.7;
  assert.equal(batFrame(f,b,0),clips.Approach[0]);
  f.mobile.state = 'idle';
  assert.equal(batFrame(f,b,0),clips.Approach[0]);
  f.ai.inSight = false;
  assert.equal(batFrame(f,b,0),clips.Hover[0]);
});

test('landing depends on floor clearance and both death clips meet at the same support height', () => {
  const corpse = height => ({mobileType:3,dead:true,idleH:2,ai:{feet:[0,height,0]},corpsePos:[0,0,0]});
  const low = corpse(0), high = corpse(2);
  const a = markFlyingCreature({},low), b = markFlyingCreature({},high);
  const now = performance.now()+160+(clips.Fatal[1]-1)*1000/30;
  assert.ok(batFrame(low,a,now)>=clips.Death[0] && batFrame(low,a,now)<clips.Death[0]+clips.Death[1]);
  assert.ok(batFrame(high,b,now)>=clips.Fall[0] && batFrame(high,b,now)<clips.Fall[0]+clips.Fall[1]);
  assert.ok(Math.abs(clips.fallSupport.at(-1)-clips.deathSupport[0])<1e-5);
});

test('imp claw hits on the classic marker and the repeated frame recovers; spell starts at release', () => {
  const mobile = {state:'attack',frame:3,_iter:5,_timer:0,orientation:0,_anims:()=>[{fps:10,record:5}],frameCount:()=>4};
  const foe = {mobileType:1,mobile}, batch = markFlyingCreature({},foe);
  assert.equal(batch.imp3d,foe);
  assert.equal(batFrame(foe,batch,0),impClips.Claw[0]+18);
  mobile.frame=1; mobile._iter=6;
  assert.equal(batFrame(foe,batch,1),impClips.Claw[0]+22);
  mobile.impBackhand=true;
  assert.equal(batFrame(foe,batch,1),impClips.Backhand[0]+22);
  mobile.state='idle'; foe.ai={inSight:true,_dist:1};
  assert.equal(batFrame(foe,batch,1),impClips.Approach[0]);
  mobile.state='spell'; mobile.frame=0;
  assert.equal(batFrame(foe,batch,2),impClips.Cast[0]);
});

test('death after live batch registration shares one fall across corpse draws', () => {
  for (const [type, records] of [[1,impClips],[3,clips]]) {
    const foe = {mobileType:type,dead:false,idleH:2};
    const live = markFlyingCreature({},foe);
    foe.dead = true;
    const now = performance.now();
    assert.equal(batFrame(foe,live,now),records.Fatal[0]);
    const dropAt=now+(records.Fatal[1]-1)*1000/30;
    assert.ok(batFrame(foe,live,dropAt-10)>records.Fatal[0]);
    assert.ok(Math.abs(batFrame(foe,live,dropAt)-records.Fall[0])<1e-5);
    const corpse = markFlyingCreature({},foe);
    assert.equal(batFrame(foe,corpse,now+100),batFrame(foe,live,now+100));
    assert.equal(batFrame(foe,{...corpse},now+2000),records.Death[0]+records.Death[1]-1);
  }
});
