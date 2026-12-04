import {distanceRouteError} from '../../tools/provingGround/distanceRoute.mjs';
import {assessRouteCoverage,hardwareBackend,parseRequiredPaths,sampleRouteCoverage,waitForNativeTownBuilds} from '../../tools/provingGround/routeCoverage.mjs';
import { animationAssetFailure, rowValidation, reportValidation, requiredSources } from '../../tools/provingGround/renderValidation.mjs';
import { coldCameraSlot, coldExteriorWindows, coldKitErrors, coldViewProbe, coldWindows, recordStreet } from '../../tools/provingGround/coldStreet.mjs';
import { installedEmcModule } from '../../tools/provingGround/installedEmc.mjs';
import { selectArena2, describeArena2, verifyServedArena2, selectMorrowind, describeMorrowind, verifyStoredMorrowind } from '../../tools/provingGround/arena2Edition.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sampleGameFrames } from '../../tools/provingGround/performance.mjs';
import { measureCharacterReturn } from '../../tools/provingGround/characterReturn.mjs';
import { comparePerformance } from '../../tools/provingGround/comparePerformance.mjs';
import { installFlatPair } from '../../tools/provingGround/flatCensus.mjs';
import { profileInterval } from '../../tools/provingGround/hitchProfile.mjs';

function game(ms, timers = {}) {
  const document = new EventTarget();
  document.hidden = false;
  const window = Object.assign(new EventTarget(), { __frame:0, __player:{pos:[0,0,0]}, __renderer:{stats:{draws:1,texBinds:2}} });
  class KeyboardEvent extends Event { constructor(type, options) { super(type, options); this.key=options.key; this.code=options.code; } }
  let callback;
  const result = runInNewContext('(' + sampleGameFrames.toString() + ')(ms)', {
    window, document, ms, KeyboardEvent, Date, setTimeout, clearTimeout, ...timers,
    requestAnimationFrame(tick) { callback = tick; return 1; },
    cancelAnimationFrame() { callback = null; },
  });
  return { result, document, window, refresh: stamp => callback(stamp), pending: () => !!callback };
}

test('a death screen cannot pass a return walk yet keeps the whole frame history', async () => {
  const start = {pos:[10,20,30], view:'third', health:12, overlay:null};
  const end = {...start, health:0, overlay:'DeathScreen'};
  const sample = {arrivalGaps:[1200,20], gaps:[17,90],
    player:{submissions:2,draws:8}, route:{start,end,simulationMs:107}, hitches:[]};
  const sampler = () => {};
  const page = {evaluate:async fn => fn===sampler ? sample : {pixel:'8,9',translation:[0,0,0]}};
  const result = await measureCharacterReturn(page,sampler,{arrival:{local:start.pos,pixel:[8,9]}, camera:'third'});
  assert.equal(result.valid,false);
  assert.deepEqual(result.validationErrors,['Player dead','Return walk failed to move']);
  assert.equal(result.travel.over100,1);
  assert.equal(result.walk.over50,1);
  assert.equal(result.combined.frames,4);
});

test('performance lab measures game frames across skipped browser refreshes', async () => {
  const g = game(40);
  g.refresh(10);
  g.window.__frame++;
  g.refresh(20);
  g.refresh(30);
  g.window.__frame++;
  g.refresh(45);
  g.window.__renderer.stats.draws = 5;
  g.window.__frame++;
  g.refresh(60);
  const { gaps, draws, binds } = await g.result;
  assert.deepEqual([...gaps], [25, 15]);
  assert.equal(draws, 3);
  assert.equal(binds, 2);
  assert.equal(g.pending(), false);
});

test('hiding the tab invalidates an in-flight reading even when rAF stops', async () => {
  const g = game(40);
  g.document.hidden = true;
  g.document.dispatchEvent(new Event('visibilitychange'));
  await assert.rejects(g.result, /tab hidden/);
  assert.equal(g.pending(), false);
});

test('walking covers the same simulation time through a freeze; frame intervals and hitch counts retain wall time', async () => {
  const g = game({ms:1400, turn:40, heading:0, simulationRoute:true});
  const events = [], angles = [];
  let moving = false, now = 0;
  g.document.addEventListener('keydown', e => { moving = true; events.push([e.code, g.window.__frame]); });
  g.document.addEventListener('keyup', e => { moving = false; events.push([e.code, g.window.__frame]); });
  g.window.__look = yaw => angles.push(yaw * 180 / Math.PI);
  function frame(gap) {
    now += gap;
    if (moving) g.window.__player.pos[0] += Math.min(100, gap);
    g.window.__frame++;
    g.refresh(now);
  }
  g.refresh(0);
  assert.equal(moving, false);
  frame(20);
  frame(1000);
  assert.equal(angles.at(-1), 0);
  for (let i = 0; i < 9; i++) frame(100);
  frame(100);
  assert.ok(Math.abs(angles.at(-1) - 10) < 1e-10);
  for (let i = 0; i < 3; i++) frame(100);
  const {route,gaps,hitches} = await g.result;
  assert.equal(route.simulationMs, 1400);
  assert.equal(route.wallMs, 2300);
  assert.equal(gaps.reduce((a,b) => a+b), 2300);
  assert.equal(hitches.filter(h => h.gapMs === 1000).length, 1);
  assert.deepEqual([...route.start.pos], [0,0,0]);
  assert.deepEqual([...route.end.pos], [1400,0,0]);
  assert.deepEqual(events, [['KeyW',route.start.frame], ['KeyW',route.end.frame]]);
  assert.equal(moving, false);
});

test('walking releases KeyW on a hidden or departing page, a stalled loop, and a failed frame observer', async () => {
  for (const failure of ['hidden','pagehide','timeout','observer']) {
    let now = 0, expire;
    const g = game({ms:300,turn:1,heading:0,simulationRoute:true}, {
      Date:{now:()=>now}, setTimeout:fn=>{expire=fn;return 1;}, clearTimeout:()=>{},
    });
    const events=[];
    for (const type of ['keydown','keyup']) g.document.addEventListener(type, e=>events.push(e.type));
    g.window.__look = () => {};
    g.window.__frame++; g.refresh(0);
    assert.deepEqual(events, ['keydown']);
    if (failure === 'hidden') { g.document.hidden=true; g.document.dispatchEvent(new Event('visibilitychange')); }
    if (failure === 'pagehide') g.window.dispatchEvent(new Event('pagehide'));
    if (failure === 'timeout') { now=31000; expire(); }
    if (failure === 'observer') { g.window.__look=()=>{throw Error('observer failed');}; g.window.__frame++; g.refresh(10); }
    await assert.rejects(g.result, /hidden|left|stalled|observer failed/);
    assert.deepEqual(events, ['keydown','keyup']);
    assert.equal(g.pending(), false);
  }
});

test('a hitch profile charges only samples overlapping the selected frame', () => {
  const profile = {startTime:1000,endTime:17000,samples:[1,2,3],timeDeltas:[1000,4000,8000],
    nodes:['frame','draw','idle'].map((functionName,i) => ({
      id:i+1,children:i === 0 ? [2] : [],callFrame:{functionName}
    }))};
  assert.deepEqual(profileInterval(profile,4000,15000), [
    {stack:'draw ← frame',ms:8},{stack:'frame',ms:2},{stack:'idle',ms:1}
  ]);
  assert.throws(() => profileInterval(profile,0,8000), /outside/);
});

test('comparing reports distinguishes FPS gain from frame-time savings and rejects a changed camera', () => {
  const state = { pos:[0,0,0], cameraForward:[0,0,1], stats:{gpu:'hardware',canvas:[1280,960]} };
  const rows = ['bare-first','bare-third','armour-first','armour-third'].map(label => ({
    label, start:state, end:state, fps:20, frameMs:{p50:32,p95:100,p99:120},
  }));
  const before = { errors:[],assetFailures:[],rows };
  const after = structuredClone(before);
  after.rows.forEach(row => { row.fps=40; row.frameMs.p95=75; });
  after.rows[0].end = { ...state, pos:[3,0,4] };
  Object.assign(before.rows[0], {frames:100, routeTiming:{wallMs:4200}, worldCoverage:{people:96}});
  Object.assign(after.rows[0], {frames:80, routeTiming:{wallMs:3000}, worldCoverage:{people:91}});
  before.rows[0].over50 = 7;
  after.rows[0].over50 = 2;
  assert.throws(()=>comparePerformance(before,after),/Unverified EMC report/);
  assert.throws(()=>comparePerformance(before,{...after,routeClock:'simulation'},{diagnostic:true}),/Different route clocks/);
  const [first] = comparePerformance(before, after, {diagnostic:true});
  assert.equal(first.verification,'diagnostic');
  assert.equal(first.over50Before, 7);
  assert.equal(first.over50After, 2);
  assert.deepEqual([first.framesBefore, first.framesAfter, first.wallMsBefore, first.wallMsAfter], [100,80,4200,3000]);
  assert.deepEqual([first.over50PctBefore, first.over50PctAfter], [7,2.5]);
  assert.deepEqual([first.activePeopleRangeBefore, first.activePeopleRangeAfter], [[96,96],[91,91]]);
  assert.equal(first.over100After, null);
  assert.deepEqual([first.p50Before,first.p95Before,first.p99Before],[32,100,120]);
  assert.equal(first.fpsGainPct,100);
  assert.equal(first.meanFrameSavedPct,50);
  assert.equal(first.p95SavedPct,25);
  assert.equal(first.maxEndGapM,5);
  after.rows[0].start.cameraForward=[1,0,0];
  assert.throws(()=>comparePerformance(before,after,{diagnostic:true}),/direction/);
});

test('the lab can compare two saved billboard passes and restore the running game', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'perf-flat-pair-'));
  const files = ['old','candidate'].map(name => join(folder,name+'.js'));
  t.after(async () => { await Promise.all(files.map(file => rm(file,{force:true}))); await rmdir(folder); });
  await Promise.all(files.map((file,i) => writeFile(file,
    'export class Renderer { drawBillboards() { return '+i+'; } }')));
  const routes = new Map();
  const renderer = { drawBillboards: () => 'live' };
  const previous = globalThis.window;
  globalThis.window = { __renderer:renderer };
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const page = {
    async route(pattern,handler) {
      await handler({ fulfill: ({body}) => routes.set(pattern.slice(2),'data:text/javascript,'+encodeURIComponent(body)) });
    },
    evaluate: (callback,urls) => callback(urls.map(url=>routes.get(url))),
  };
  const {reference,candidate} = await installFlatPair(page,...files);
  assert.notEqual(reference.sha256,candidate.sha256);
  for (const [variant,value] of [['reference',0],['current',1],['live','live']]) {
    globalThis.window.__perfSetFlatPass(variant);
    assert.equal(renderer.drawBillboards(),value);
  }
});

test('cold windows label a short run by its real duration and count the final boundary frame once', () => {
  const gaps = [...Array(299).fill(100), 108];
  const [whole, extra] = coldWindows(gaps, 30);
  assert.equal(extra, undefined);
  assert.deepEqual([whole.start, whole.end, whole.n, whole.measuredMs, whole.over100], [0, 30, 300, 30008, 1]);
  assert.equal(whole.fps, 300000 / 30008);
  const [thresholds]=coldWindows([20,33,33.1,50,50.1,100,100.1],1);
  assert.deepEqual([thresholds.p50,thresholds.p95,thresholds.p99,thresholds.over33,thresholds.over50,thresholds.over100],[50,100.1,100.1,5,3,1]);
  const sample={coldSave:'save',firstView:'third',views:['third'],rows:[thresholds],errors:[],assetFailures:[]};
  const [same]=comparePerformance(sample,sample,{diagnostic:true});
  assert.deepEqual([same.p50Before,same.p95After,same.p99Before,same.over33After,same.over50After,same.over100After],[50,100.1,100.1,5,3,1]);
});

test('cold windows account for a hitch that crosses a split and the full measured frame time', () => {
  const gaps = [29990, 25, 29990, 45000, 15005];
  const rows = coldWindows(gaps, 120);
  assert.deepEqual(rows.map(r => [r.start, r.end, r.n]), [[0,30,1],[30,60,1],[60,120,3],[0,120,5]]);
  assert.equal(rows[2].p99, 45000);
  assert.equal(rows.slice(0, -1).reduce((total, r) => total + r.measuredMs, 0), rows.at(-1).measuredMs);
});

test('exterior timing includes the full stall across 30 s and all frames before the route ends', () => {
  const [cold, total] = coldExteriorWindows([12000, 9000, 14000, 1000]);
  assert.deepEqual([cold.window, cold.end, cold.n, cold.measuredMs], ['first30s', 30, 3, 35000]);
  assert.deepEqual([total.window, total.end, total.n, total.measuredMs], ['toRouteEnd', 36, 4, 36000]);
  assert.equal(cold.max, 14000);
  const [shortCold, shortTotal] = coldExteriorWindows([17, 33]);
  assert.equal(shortCold.measuredMs, shortTotal.measuredMs);
  assert.equal(shortCold.end, 0.05);
});

test('installed EMC waits for the same desktop manifest before importing the body loaders', async () => {
  const entry = await readFile(new URL('../../src/testBuildEntry.js', import.meta.url), 'utf8');
  const source = installedEmcModule(entry, '/checkout/src/testBuildEntry.js').replaceAll('import(', 'load(');
  const events = [];
  let release;
  const mounted = new Promise(resolve => { release = resolve; });
  const load = async path => {
    events.push(path);
    if (path.endsWith('enhancedModResources.js')) return { initEnhancedModResources: () => mounted };
    if (path.endsWith('enhancedModProfile.js')) return { enableStandardModProfile: () => events.push('profile enabled') };
    if (path !== './main.js') throw Error('Unexpected import ' + path);
  };
  const boot = runInNewContext(source, { load, console });
  assert.deepEqual(events, ['./systems/enhancedModResources.js']);
  release();
  await boot;
  assert.deepEqual(events, ['./systems/enhancedModResources.js', './systems/enhancedModProfile.js', 'profile enabled', './main.js']);
  const loader = await readFile(new URL('../../src/systems/enhancedModResources.js', import.meta.url), 'utf8');
  const mountedLoader = installedEmcModule(loader, '/checkout/src/systems/enhancedModResources.js');
  assert.ok(mountedLoader.includes("fetch('/__installed_emc'"));
  assert.ok(!mountedLoader.includes('dagger://game/test-emc'));
  assert.equal(installedEmcModule(entry, '/checkout/src/combat/fpArm.js'), null);
});

test('the cold save overrides only the copied slot camera flag and keeps the native route pose', () => {
  const data = { pose: { yaw: .25, camera: { firstPerson: false, baseDistance: 192 } }, characterId: 'same' };
  const slot = { data: JSON.stringify(data), info: '{"slot":3}' };
  const first = coldCameraSlot(slot, 'first');
  assert.deepEqual(JSON.parse(first.data), { ...data, pose: { ...data.pose, camera: { firstPerson: true, baseDistance: 192 } } });
  assert.equal(first.info, slot.info);
  assert.deepEqual(JSON.parse(slot.data), data);
  assert.deepEqual(coldCameraSlot(first, 'third'), slot);
  assert.throws(() => coldCameraSlot({ data: '{}' }, 'first'), /native camera/);
});

test('cold first-person movement starts on exterior frame one while the native body is loading', () => {
  let tick, stamp = 0;
  const events = [], turns = [];
  const window = { __frame: 0, __mode: () => 'exterior', __currentPixel: () => '12,34', __player: { pos: [0,1,2] },
    __builtCount: () => 1, __renderer: { stats: { draws: 1 } }, __look: (...args) => turns.push(args) };
  const document = { hidden: false, body: { textContent: '' }, dispatchEvent: e => events.push([window.__frame, e.code]) };
  const unbuilt = { built: () => null, status: () => ({ viewMode: 'first' }), ready: () => false, thirdActive: () => false,
    canThirdPerson: () => false, thirdMesh: () => null, mesh: () => null, viewMode: () => 'first' };
  const options = { pixel:'12,34', seconds:2, camera:'first', turn:90, turnCycle:800, walking:true, origin:0, steelParts:[] };
  const context = { window, document, globalThis: window, URLSearchParams, location:{search:'?loadkey=1'}, options,
    performance:{now:() => stamp}, requestAnimationFrame:cb => { tick = cb; }, KeyboardEvent:class { constructor(type, args) { Object.assign(this, args); } },
    fpArm:unbuilt, mwViewThirdPerson:() => false, mwViewTogglePerspective:() => assert.fail('unnecessary toggle') };
  runInNewContext('(' + recordStreet.toString() + ')(options)', context);
  runInNewContext(coldViewProbe('', '/src/player/mwView.js'), context);
  assert.equal(coldViewProbe('', '/src/player/mwView.js?raw'), null);
  for (const [frame,time] of [[1,20],[2,40],[439,2020]]) { window.__frame=frame; stamp=time; tick(time); }
  assert.deepEqual(events, [[1,'KeyW'],[439,'KeyW']]);
  assert.equal(turns.length, 2);
  assert.equal(window.__coldResult.firstExteriorFrame.frame, 1);
  assert.equal(window.__coldResult.firstCameraFrame.frame, 1);
  assert.equal(window.__coldResult.firstCameraFrame.view, 'first');
  assert.equal(window.__coldResult.observations[0].rigReady, false);
  assert.equal(window.__coldResult.equipmentReady, undefined);
});

test('cold kit validates the actual view during the route and a submitted, decoded EMC body afterwards', () => {
  const steel = ['helm', 'left_pauldron', 'right_pauldron', 'cuirass', 'gauntlets', 'greaves', 'boots']
    .map(part => 'armour (daggerfall_steel_' + part + ')');
  const slots = ['betterBodies', ...steel];
  const sample = { frame: 9, rigView:'first', view: 'first', rigReady: true, worn: 7, draws: 30, better: false, assembledSlots: slots, handSlots: [] };
  const loading = { ...sample, frame:1, rigReady:false, worn:0, assembledSlots:[] };
  const raw = { firstCameraFrame:{view:'first',frame:1}, cameraChanges:[{view:'first',frame:1}], equipmentReady:{frame:9}, observations: [loading,sample], texturedSlots: [], worn: steel.map(part => ({ dressed: [part] })) };
  const verified = { bytes: 100, sha256: 'a'.repeat(64), signature: true };
  const submission = { camera: 'third', draws: 8, texturedSlots: slots, worn: raw.worn,
    betterBodiesSource: { model: '/__installed_emc/file/Mods/model.nif', skin: '/__installed_emc/file/Mods/skin.dds', modelBytes: verified, skinBytes: verified } };
  assert.deepEqual(coldKitErrors('first', raw, submission), []);
  const invalidFirst = { ...raw, observations: [loading,sample,{ ...sample, frame:10, assembledSlots: slots.slice(0, -1) }] };
  assert.ok(coldKitErrors('first', raw, submission).length === 0);
  assert.ok(coldKitErrors('first', { ...raw, observations:[loading] }, submission).some(e => /never confirmed/.test(e)));
  assert.ok(coldKitErrors('first', invalidFirst, submission).some(e => /lost after first assembly/.test(e)));
  assert.ok(coldKitErrors('first', { ...raw, firstCameraFrame:{view:'first',frame:9} }, submission).some(e => /missed the first/.test(e)));
  assert.ok(coldKitErrors('first', invalidFirst, submission).length);
  assert.ok(coldKitErrors('first', raw, { ...submission, draws: 0 }).length);
  assert.ok(coldKitErrors('first', raw, { ...submission, texturedSlots: slots.slice(1) }).length);
  assert.ok(coldKitErrors('first', raw, { ...submission, betterBodiesSource: { model: '/Mods/model.nif', skin: '/Mods/skin.dds' } }).length);
  assert.ok(coldKitErrors('first', raw, { ...submission, betterBodiesSource: { ...submission.betterBodiesSource, skinBytes: { ...verified, signature: false } } }).length);
  const third = { ...raw, firstCameraFrame:{view:'third',frame:9}, cameraChanges:[{view:'first',frame:1},{view:'third',frame:9}],
    texturedSlots: slots, observations: [{ ...sample, view:'third', rigView:'third', thirdActive:true }] };
  assert.ok(coldKitErrors('third', third, submission).length);
  assert.deepEqual(coldKitErrors('third', { ...third, observations: [{ ...third.observations[0], better: true }] }, submission), []);
});

test('EMC first-person timing requires an actual textured hand, weapon and playing installed animation', () => {
  const animation='Mods/Animations/ReAnimation/animations/xbase_anim.1st/x1hIdle.kf';
  const state={ready:true,view:'first',skeleton:'meshes/xbase_anim.1st.nif',posedGroup:'idle1h',idle:'../../../'+animation};
  const options={files:['file/'+animation]};
  const slots=['helm','left_pauldron','right_pauldron','cuirass','gauntlets','greaves','boots'].map(p=>'slot (daggerfall_steel_'+p+')');
  const submission={camera:'first',frames:3,submissions:3,draws:30,worn:slots.map(s=>({dressed:[s]})),
    texturedSlots:['right hand (daggerfall_steel_gauntlets)','weapon'],handState:{drew:true,reason:'morrowind-model-drew',sheathed:false,gate:{armActive:true}}};
  const verdict=(s,opt=options)=>rowValidation('first',[state,state],s,opt);
  assert.equal(verdict(submission).status,'verified');
  assert.equal(verdict({...submission,draws:0}).status,'rejected');
  assert.equal(verdict({...submission,texturedSlots:['weapon']}).status,'rejected');
  assert.equal(verdict({...submission,handState:{...submission.handState,sheathed:true}}).status,'rejected');
  assert.equal(verdict(submission,{files:['file/Mods/Animations/someOther.kf']}).status,'rejected');
  assert.equal(rowValidation('first',[{...state,action:'retail/action.kf'}],submission,options).status,'rejected');
  assert.equal(reportValidation({validationPolicy:'installed-emc',rows:[]}).status,'rejected');
});

test('installed EMC requires source hashes, effective desktop settings, decoded body, and player draw inside the route', () => {
  const sha='f'.repeat(64),bytes={bytes:16,sha256:sha,signature:true};
  const active='Mods/Animations/OpenMW/animations/xbase_anim/walk.kf';
  const names=['helm','left_pauldron','right_pauldron','cuirass','gauntlets','greaves','boots'].map(p=>'slot (daggerfall_steel_'+p+')');
  const submission={camera:'third',frames:3,draws:42,submissions:3,texturedSlots:['betterBodies',...names],
    worn:names.map(n=>({dressed:[n]})),betterBodiesSource:{model:'/__installed_emc/a',skin:'/__installed_emc/b',modelBytes:bytes,skinBytes:bytes}};
  const gpu='ANGLE (NVIDIA, NVIDIA GeForce GTX 650, D3D11)',pixel='123,456';
  const state={ready:true,view:'third',mode:'exterior',pixel,stats:{gpu},paths:{streamIdle:true,streamedCells:169},posedGroup:'walk',skeleton:'base_anim.nif',movement:active};
  const worldCoverage={kind:'native-draws-v1',frames:3,mode:'exterior',camera:'third',pixel,gpu,worldProgram:true,built:169,idle:true,place:{built:true},buildingDoors:5,people:8,visiblePeople:3,crowd:[{frame:10,eligibleTownActors:1,humanoidMeshes:0,equippedHumanoidMeshes:0,equippedEligibleTownActors:0}],calls:{worldMeshes:10,terrain:6,npcFlats:2}};
  const profile={storedPrefs:{worldPixelLandscape:360,cloudQuality:'hi'},video:{TargetFrameRate:'75'},modGroups:{bodies:true,animations:true},modProfile:{},landViewDistance:6,sha256:sha};
  const report={validationPolicy:'installed-emc',scene:'town',views:['third'],headings:[0],repeats:1,substitutions:[],requiredPaths:[],errors:[],assetFailures:[],installedFilesBeforePostCheck:2,installedPack:{distinctFilesServed:3,filesServed:['file/'+active,'a','b'],fingerprints:{['file/'+active]:sha,a:sha,b:sha}},
    emc:{packs:[{id:'bb',group:'bodies'},{id:'odar',group:'animations'}].map(p=>({...p,connected:true,groupReady:true,groupEnabled:true})),
      effective:{'morrowind-animation':{},'morrowind-textures':{}}},desktopReference:profile,
    renderSettings:{prefs:{mwNpcBodies:'all',enhancedNpcs:true,morrowindThirdPersonOnly:true,worldPixelLandscape:540,cloudQuality:'hi'},storedPrefs:{...profile.storedPrefs},cap:75,video:{...profile.video},modProfile:{},landViewDistance:6},
    equippedBodyAfterRoute:submission,provenance:{runtime:'vite-chromium',
      morrowind:{schema:'morrowind-samples-v1',path:'mw',source:'desktop-profile',editionSha256:sha,
        archives:['MORROWIND.BSA','MORROWIND.ESM'].map(name=>({name,bytes:8,sampleSha256:sha})),
        storedSamples:Object.fromEntries(['MORROWIND.BSA','MORROWIND.ESM'].map(name=>[name,{bytes:8,sha256:sha}]))},arena2:{schema:'arena2-catalogue-v1',source:'desktop-profile',path:'classic/ARENA2',files:1500,textures:400,books:91,editionSha256:sha,witness:{name:'TEXTURE.233',sha256:sha,servedSha256:sha}},source:{branch:'13.11-build',head:'abc',worktreeRoot:'D:/src',servedDigest:sha,servedModuleCount:requiredSources.length,
    required:requiredSources.map(path=>({path,match:true,diskSha256:sha,servedSha256:sha}))},
    emc:{directory:'installed',packs:['faces.pack','emc.pack'].map(file=>({file,size:1000,indexSha256:sha}))}},
    rows:[{label:'armour-third',worldCoverage,heading:0,trial:1,variant:'current',start:state,end:state,validation:{status:'verified'},submission,timedPlayer:{draws:30,submissions:4}}]};
  assert.equal(reportValidation(report).status,'verified');
  const previousFormat=structuredClone(report);
  delete previousFormat.provenance.arena2;
  assert.throws(()=>comparePerformance(previousFormat,report),/unverified ARENA2 edition/);
  const differentMw=structuredClone(report);
  differentMw.provenance.morrowind.editionSha256='0'.repeat(64);
  assert.throws(()=>comparePerformance(report,differentMw),/Different Morrowind core archive editions/);
  delete differentMw.provenance.morrowind.storedSamples['MORROWIND.ESM'];
  assert.equal(reportValidation(differentMw).status,'rejected');
  const differentEdition=structuredClone(report);
  differentEdition.provenance.arena2.editionSha256='0'.repeat(64);
  assert.throws(()=>comparePerformance(report,differentEdition),/Different ARENA2 editions/);
  differentEdition.provenance.arena2.witness.servedSha256='1'.repeat(64);
  assert.equal(reportValidation(differentEdition).status,'rejected');
  const altered=structuredClone(report);
  altered.installedPack.fingerprints['file/'+active]='a'.repeat(64);
  assert.throws(()=>comparePerformance(report,altered),/Different delivered EMC bytes/);
  delete altered.installedPack.fingerprints['file/'+active];
  assert.equal(reportValidation(altered).status,'rejected');
  altered.installedPack.fingerprints={...report.installedPack.fingerprints,a:'0'.repeat(64)};
  assert.ok(reportValidation(altered).reasons.some(r=>r.includes('decoded Better Bodies model differs')));
  const scope=reportValidation(report).scope;
  assert.deepEqual(scope.cameras,['third']);
  assert.equal(scope.rows[0].paths.npcs,'verified');
  assert.equal(scope.rows[0].paths.grass,'incomplete');
  assert.equal(scope.wholeGameVerified,false);
  assert.equal(scope.desktopFrameRateVerified,false);
  for(const gpu of ['ANGLE (Google, SwiftShader)','ANGLE (Microsoft Basic Render Driver)','llvmpipe','WARP','unknown','WebKit WebGL']) {
    assert.equal(hardwareBackend(gpu),false);
    assert.equal(reportValidation({...report,rows:[{...report.rows[0],worldCoverage:{...worldCoverage,gpu}}]}).status,'rejected');
  }
  for(const field of [{idle:false},{built:5},{worldProgram:false},{camera:'first'},{visiblePeople:0},
      {calls:{...worldCoverage.calls,terrain:0}},{calls:{...worldCoverage.calls,worldMeshes:0}},{missingMeshWarnings:1}]) {
    assert.equal(reportValidation({...report,rows:[{...report.rows[0],worldCoverage:{...worldCoverage,...field}}]}).status,'rejected');
  }
  assert.equal(reportValidation({...report,views:['third','first']}).status,'rejected');
  assert.equal(reportValidation({...report,substitutions:['flat-ab']}).status,'rejected');
  assert.equal(reportValidation({...report,requiredPaths:['npc3d']}).status,'rejected');
  const crowd=(eligible,visible,equippedTown)=>[{frame:1,eligibleTownActors:eligible,humanoidMeshes:visible,
    equippedHumanoidMeshes:visible,equippedEligibleTownActors:equippedTown}];
  const crowdReport=(frames,requiredPaths=[])=>({...report,requiredPaths,rows:[{...report.rows[0],
    worldCoverage:{...worldCoverage,crowd:frames,calls:{...worldCoverage.calls,npc3d:90}}}]});
  assert.equal(reportValidation(crowdReport(crowd(2,0,0))).status,'rejected');
  assert.equal(reportValidation(crowdReport(crowd(2,2,0))).status,'rejected');
  assert.equal(reportValidation(crowdReport(crowd(1,1,1),['equippedNpcCrowd'])).status,'rejected');
  assert.equal(reportValidation(crowdReport(crowd(2,2,2),['equippedNpcCrowd'])).status,'verified');
  const unfinished=crowdReport(crowd(2,2,2));
  unfinished.rows[0].npcWarmup={state:'timeout',pendingAtEnd:3};
  assert.equal(reportValidation(unfinished).status,'rejected');
  assert.equal(reportValidation({...report,rows:[{...report.rows[0],worldCoverage:null}]}).status,'rejected');
  assert.equal(reportValidation({...report,rows:[{...report.rows[0],start:{...state,paths:{...state.paths,streamedCells:8}}}]}).status,'rejected');
  assert.deepEqual(parseRequiredPaths('water,trees,trees'),['trees','water']);
  assert.throws(()=>parseRequiredPaths('fake'));
  const dungeon={...worldCoverage,mode:'dungeon',dungeonExits:1,buildingDoors:null,place:null,calls:{worldMeshes:4}};
  const dungeonState={...state,mode:'dungeon',paths:{}};
  const dungeonRow={...report.rows[0],worldCoverage:dungeon,start:dungeonState,end:dungeonState};
  const dungeonCheck=assessRouteCoverage({...report,scene:'dungeon'},dungeonRow);
  assert.equal(dungeonCheck.status,'verified');
  assert.equal(dungeonCheck.paths.streaming,'not-applicable');
  assert.equal(dungeonCheck.paths.npcs,'unobserved');
  assert.equal(assessRouteCoverage({...report,scene:'exterior'},{...report.rows[0],worldCoverage:{...worldCoverage,buildingDoors:0,calls:{terrain:2}}}).status,'verified');
  report.rows[0].timedPlayer.draws=0;
  assert.equal(reportValidation(report).status,'rejected');
  report.rows[0].timedPlayer.draws=30;
  report.renderSettings.prefs.worldPixelLandscape=360;
  assert.equal(reportValidation(report).status,'rejected');
  report.renderSettings.prefs.worldPixelLandscape=540;
  const witnesses=report.provenance.source.required;
  assert.equal(new Set(requiredSources).size, requiredSources.length);
  for(const path of ['src/scenes/pixelBuild.js','src/render/lightClusters.js','src/player/collider.js','src/formats/morrowind/mwPackedClipKeys.js','src/formats/morrowind/mwCloakFit.js','src/formats/morrowind/mwFirstPerson.js','src/characters/bodyMotion/freshReturn.js']) {
    assert.ok(requiredSources.includes(path), path);
  }
  for(const witness of witnesses){
    report.provenance.source.required=witnesses.filter(v=>v.path!==witness.path);
    assert.ok(reportValidation(report).reasons.includes('missing runtime source witness: '+witness.path));
  }
});

test('settled town waits only for actual native builds and restores sync on drain, timeout or error', async () => {
  const proof = waitForNativeTownBuilds.toString().replace("const {PeerBodies}=await import('/src/net/peer/peerBodies.js');", '');
  async function scenario(mode) {
    class PeerBodies { sync() { return 42; } }
    const window={__renderer:{},__frame:0}, sync=PeerBodies.prototype.sync;
    const lane=Object.assign(new PeerBodies(),{renderer:window.__renderer,_buildInRange:true,_range:10,_bodies:new Map()});
    const body={state:'building',d2:4,inView:true};
    for(const [id,changes] of [
      ['npc:folk:far',{far:true}],['npc:people:growing-outside',{d2:121}],['npc:watch:left',{goneAt:0}],
      ['npc:people:behind',{inView:false}],['online-player',{}],['npc:foe:0',{}],['npc:people:ready',{state:'ok'}],
    ])lane._bodies.set(id,{...body,...changes});
    if(mode!=='empty')lane._bodies.set('npc:folk:A',body);
    if(mode==='drain')lane._bodies.set('npc:watch:B',{...body,state:'ok',appearanceQueued:true});
    if(mode==='error')lane._bodies={ [Symbol.iterator](){throw Error('injected read error');} };
    let time=0,calls=0;
    const timer=(resume,ms)=>{
      time+=ms;
      if(mode!=='stall')window.__frame+=3;
      calls++;
      assert.equal(lane.sync(),42);
      if(mode==='drain' && calls===2) {
        body.state='ok';
        lane._bodies.get('npc:watch:B').appearanceQueued=false;
      }
      resume();
    };
    try {
      const out=await runInNewContext('('+proof+')(300)',{PeerBodies,window,performance:{now:()=>time},setTimeout:timer});
      return [out.state,out.pendingPeak,out.pendingAtEnd,calls];
    } finally { assert.equal(PeerBodies.prototype.sync,sync); }
  }
  assert.deepEqual(await scenario('drain'),['settled',2,0,2]);
  assert.deepEqual(await scenario('empty'),['settled',0,0,1]);
  assert.deepEqual(await scenario('timeout'),['timeout',1,1,2]);
  assert.deepEqual(await scenario('stall'),['timeout',1,1,2]);
  await assert.rejects(scenario('error'),/injected read error/);
});

test('scene census counts native GL submissions, filtered trees and equipped ranges and restores every hook', async () => {
  const gpu='ANGLE (NVIDIA, GeForce GTX 650, D3D11)';
  const glPrototype={TRIANGLES:4,UNSIGNED_INT:5125,getExtension:()=>({UNMASKED_RENDERER_WEBGL:1}),getParameter:()=>gpu,
    drawElements(){},drawArrays(){}};
  const gl=Object.create(glPrototype);
  const vao={}, terrain={vao}, environmentMesh={vao,subMeshes:[{}]}, player={ranges:[{slot:'cloak',piece:{kind:'posed'},count:6,first:8,tex:{}}]};
  const nativeBillboards=[{vao,_ibOff:0,indexCount:42,archive:57},{vao,_ibOff:168,indexCount:60,lptProto:{}}];
  const renderPrototype={drawTerrain(){gl.drawArrays(4,0,6);},_drawMeshBundle(){gl.drawElements(4,3,5125,0);},
    drawBillboards(){this._lastVao=vao;gl.drawElements(4,42,5125,0);gl.drawElements(4,12,5125,192);},
    drawCharacter(mesh){if(mesh===player)gl.drawElements(4,6,5125,32);else gl.drawElements(4,12,5125,0);}};
  const renderer=Object.assign(Object.create(renderPrototype),{gl,_worldSet:{mesh:{}},stats:{shadowDraws:2}});
  const window={__renderer:renderer,__frame:0,__player:{pos:[0,1,0]},__currentPixel:()=>'7,8',__mode:()=>'exterior',
    __tesaPlace:()=>({name:'Daggerfall',built:true}),__people:()=>JSON.stringify([{visible:true,archive:57}]),__doors:()=>[{type:3,pos:[1,1,1]}],
    __streamIdle:()=>true,__builtCount:()=>169,__grassStats:()=>({drawn:12,cells:4})};
  const fpArm={mesh:()=>null,thirdMesh:()=>player,status:()=>({viewMode:'third'})};
  renderer._proj={};renderer._view={};
  class PeerBodies {sync(){}}
  const lane=new PeerBodies(), rig=(mesh,ok)=>({thirdMesh:()=>mesh,built:()=>({third:{textures:new Map([['body.dds',{ok:true}],['coat.dds',{ok}]])}})});
  const mk=()=>({ranges:[{slot:'betterBodies',textureFile:'body.dds',count:6,first:0,tex:{}},
    {slot:'outfit (cloth)',textureFile:'coat.dds',count:6,first:6,tex:{}}]});
  const first=mk(),second=mk(),fallback=mk(),peer=mk();
  const ids=['npc:folk:1','npc:folk:2','npc:folk:3','online-player'];
  const meshes=[first,second,fallback,peer], native=ids.map(id=>({id,shown:[1,1,2],look:{outfit:'cloth'}}));
  lane.renderer=renderer;lane._range=60;lane._bodies=new Map(ids.map((id,i)=>[id,{rig:rig(meshes[i],i!==2)}]));
  const importFree=sampleRouteCoverage.toString().replace(/const \{[^}]+\}=await import\('[^']+'\);/g,'');
  function requestAnimationFrame(fn) {
    return setImmediate(()=>{
      window.__frame++;
      renderer.drawTerrain(terrain,{}, {}, {});
      renderer._drawMeshBundle(environmentMesh,{},null,false);
      renderer.drawBillboards(nativeBillboards);
      lane.sync(native,x=>x,.016,[0,0,0]);
      renderer.drawCharacter(player);
      renderer.drawCharacter(first);renderer.drawCharacter(first);renderer.drawCharacter(fallback);renderer.drawCharacter(peer);
      if(window.__frame===2)renderer.drawCharacter(second);
      fn();
    });
  }
  const proof=await runInNewContext('('+importFree+')("town")',{window,fpArm,PeerBodies,sphereInPlanes:()=>true,spherePlanes:()=>({}),multiply:()=>({}),DOOR_TYPE:{BUILDING:3},
    requestAnimationFrame,cancelAnimationFrame:clearImmediate,setTimeout,clearTimeout});
  assert.equal(proof.frames,3);
  for(const key of ['terrain','worldMeshes','npcFlats','trees','player','cloak','morph'])assert.equal(proof.calls[key],3,key);
  assert.equal(proof.buildingDoors,1);
  assert.deepEqual(Array.from(proof.crowd,c=>[c.eligibleTownActors,c.humanoidMeshes,c.equippedHumanoidMeshes,c.equippedEligibleTownActors]),[[3,2,1,1],[3,3,2,2],[3,2,1,1]]);
  assert.ok(!Object.hasOwn(gl,'drawElements'));
  assert.ok(!Object.hasOwn(renderer,'drawBillboards'));
});


test('ARENA2 edition selection uses the EMC profile unless overridden, and distinguishes archives and books', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dfo-arena2-edition-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const emc = join(root, 'EMC'), arena = join(root, 'Data');
  const fallback = join(root, 'fallback');
  await mkdir(arena);
  assert.equal(selectArena2({override: arena, installedDirectory: emc, fallback}).source, 'ARENA2_PATH');
  assert.deepEqual(selectArena2({fallback}), {source: 'default', path: fallback});
  assert.throws(() => selectArena2({installedDirectory: emc, fallback}), /config.json/);
  await writeFile(join(root, 'config.json'), JSON.stringify({arena2Path: arena}));
  const selected = selectArena2({installedDirectory: emc, fallback});
  assert.deepEqual(selected, {source: 'desktop-profile', path: arena});
  for (const name of ['ARCH3D.BSA', 'BLOCKS.BSA', 'MAPS.BSA', 'texture.233']) await writeFile(join(arena, name), 'one');
  const plain = describeArena2(selected);
  const explicit = describeArena2(selectArena2({override: arena}));
  assert.equal(explicit.editionSha256, plain.editionSha256);
  assert.equal(plain.books, 0);
  await mkdir(join(arena, 'books'));
  await writeFile(join(arena, 'books', 'BOK00000.TXT'), 'book');
  const complete = describeArena2(selected);
  assert.equal(complete.books, 1);
  assert.notEqual(complete.editionSha256, plain.editionSha256);
  await writeFile(join(arena, 'ARCH3D.BSA'), 'two');
  assert.notEqual(describeArena2(selected).editionSha256, complete.editionSha256);
  await writeFile(join(arena, 'texture.233'), 'two');
  const changed = describeArena2(selected);
  assert.notEqual(changed.witness.sha256, complete.witness.sha256);
  await assert.rejects(verifyServedArena2({evaluate: async () => complete.witness.sha256}, changed), /texture differs/);
  await verifyServedArena2({evaluate: async () => changed.witness.sha256}, changed);
  assert.equal(changed.witness.servedSha256, changed.witness.sha256);
});

test('strict Morrowind data follows the profile, samples core and expansion files, and verifies stored ranges', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dfo-mw-edition-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const emc = join(root, 'EMC'), data = join(root, 'Data Files');
  await mkdir(data);
  await writeFile(join(root, 'config.json'), JSON.stringify({morrowindPath: data}));
  const selected = selectMorrowind({installedDirectory: emc});
  assert.deepEqual(selected, {source:'desktop-profile', path:data});
  assert.deepEqual(selectMorrowind({override: data, installedDirectory: emc}), {source:'MORROWIND_DATA', path:data});
  await writeFile(join(data,'Morrowind.bsa'), Buffer.alloc(8192));
  assert.throws(() => describeMorrowind(selected), /Missing core/);
  await writeFile(join(data,'Morrowind.esm'), 'master');
  const base = describeMorrowind(selected);
  const bytes = Buffer.alloc(8192); bytes[4096] = 1;
  await writeFile(join(data,'Morrowind.bsa'), bytes);
  const changed = describeMorrowind(selected);
  assert.notEqual(changed.editionSha256, base.editionSha256);
  assert.notEqual(changed.cacheSha256, base.cacheSha256);
  await writeFile(join(data,'Tribunal.esm'), 'expansion');
  const expansion = describeMorrowind(selected);
  assert.notEqual(expansion.editionSha256, changed.editionSha256);
  const samples = Object.fromEntries(expansion.archives.map(a => [a.name, {bytes:a.bytes, sha256:a.sampleSha256}]));
  await verifyStoredMorrowind({evaluate: async () => samples}, expansion);
  assert.deepEqual(expansion.storedSamples, samples);
  delete samples['MORROWIND.ESM'];
  await assert.rejects(verifyStoredMorrowind({evaluate: async () => samples}, expansion), /attached core/);
});
test('return route includes teleport stalls and starts walking at the translated street on the next game frame', async () => {
  const g = game({ms: 80, heading: 0, simulationRoute: true, arrival: {pixel: [207,213], local: [4,5,6]}});
  const keys = [];
  for (const type of ['keydown','keyup']) g.document.addEventListener(type, () => keys.push([type, g.window.__frame]));
  g.window.__look = () => {};
  let complete;
  g.window.__tesaJump = (x,y) => {
    assert.deepEqual([x,y], [207,213]);
    return new Promise(resolve => { complete = resolve; });
  };
  g.window.__currentPixel = () => '207,213';
  g.window.__dwStat = () => ({probe:{t:[10,-2,100]}});
  g.window.__pose = (x,y,z) => { g.window.__player.pos = [x,y,z]; };
  const frame = t => { g.window.__frame++; g.refresh(t); };
  frame(20);
  g.refresh(100);
  frame(300);
  assert.deepEqual(keys, []);
  complete();
  await new Promise(resolve => setImmediate(resolve));
  frame(440);
  frame(480);
  frame(520);
  const record = await g.result;
  assert.deepEqual([...record.arrivalGaps], [280,140]);
  assert.deepEqual([...record.gaps], [40,40]);
  assert.deepEqual([...record.route.start.pos], [14,3,106]);
  assert.deepEqual(keys, [['keydown',3],['keyup',5]]);
});

test('native distance walk turns at the same world locations despite speed changes and different frame delivery', async () => {
  const metres = 18;
  async function walk(frameMs, speedAt) {
    const g = game({ms:5000, heading:0, turn:45, turnCycle:2400, simulationRoute:true, routeMetres:metres});
    let yaw = 0, moving = false;
    g.window.__look = angle => {yaw = angle;};
    g.document.addEventListener('keydown', () => {moving = true;});
    g.document.addEventListener('keyup', () => {moving = false;});
    for (let n = 1; g.pending() && n <= 1500; n++) {
      if (moving) {
        const distance = speedAt(n) * Math.min(100, frameMs) / 1000;
        g.window.__player.pos[0] += Math.sin(yaw) * distance;
        g.window.__player.pos[2] += Math.cos(yaw) * distance;
      }
      g.window.__frame++;
      g.refresh(n * frameMs);
    }
    assert.equal(moving,false);
    const {route,gaps} = await g.result;
    return {start:route.start,end:route.end,routeTiming:route,frames:gaps.length};
  }
  const before = await walk(13, n=>n<170 ? 2 : 5);
  const after = await walk(37, n=>n<100 ? 5 : 2);
  assert.notEqual(before.routeTiming.wallMs,after.routeTiming.wallMs);
  assert.equal(distanceRouteError(after,metres,before),null);
  const detour = structuredClone(after);
  detour.routeTiming.checkpoints[14][0] += 1;
  assert.match(distanceRouteError(detour,metres,before),/different distance route at metre/);
  const wrongEnd = structuredClone(after);
  wrongEnd.end.pos[2] += 2;
  assert.match(distanceRouteError(wrongEnd,metres,before),/incomplete distance route/);
});

test('performance acceptance records an animation substitution reported by the game', () => {
  const event = {level:'error', phase:'animation-load', action:'animation-clip-load-failed',
    modId:'reanimation-v3', resource:'3', details:{rig:'meshes/base_anim.nif',fallback:'archive'}};
  const log = event => '[mod-diagnostics] ' + JSON.stringify(event);
  assert.match(animationAssetFailure(log(event)), /reanimation-v3 \/ 3 \/ meshes\/base_anim\.nif/);
  assert.equal(animationAssetFailure(log({...event, level:'info'})), null);
  assert.equal(animationAssetFailure(log({...event, action:'animation-loaded'})), null);
  assert.equal(animationAssetFailure('[mod-diagnostics] malformed'), null);
  assert.equal(animationAssetFailure('[perf] frame'), null);
});
