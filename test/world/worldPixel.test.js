import {test} from 'node:test';
import assert from 'node:assert/strict';
import {worldPixelRows,classicPixelKind,WORLD_PIXEL_KEYS} from '../../src/systems/worldPixel.js';
import {setPref,resetPrefs} from '../../src/systems/uiPrefs.js';
import {FEATURES,checkFeature} from '../../src/systems/features.js';
import {CHAR_PIXEL_TIERS} from '../../src/systems/charPixel.js';
import {pixelWorldDraw,pixelWorldMesh,worldPixelActive,withFixturePixelTarget} from '../../src/render/worldPixelLayer.js';
import {withFurnishingPixelBatch,flushFurnishingPixels} from '../../src/render/furnishingPixelBatch.js';
import {identity,transformPoint} from '../../src/world/mat4.js';
import {boxCorners,footprintBlockPixels} from '../../src/render/charPixelLayer.js';
import {drawCampPixelFlame,drawCampPixelFlameShells} from '../../src/scenes/campfirePixelFlame.js';
import {Renderer} from '../../src/render/renderer.js';

test('narrow fixtures use smaller pixel blocks at a distance and keep their chosen tier up close',()=>{
 assert.equal(footprintBlockPixels(983,270,.05,.025,1,.2),4);
 assert.equal(footprintBlockPixels(983,200,.001,.025,1,.2),1);
 assert.equal(footprintBlockPixels(983,270,.001,.025),4);
});

test('objects use shared tiers and saved environment preferences are ignored',()=>{
 resetPrefs();
 try {
  for(const [kind,key] of Object.entries(WORLD_PIXEL_KEYS)){
   const row=FEATURES.find(r=>r.id==='world-pixel-'+kind);
   assert.ok(row);assert.deepEqual(checkFeature(row),[]);assert.equal(row.control.key,key);if(kind==='objects')assert.equal(row.control.tiers,CHAR_PIXEL_TIERS);
   else assert.deepEqual(row.control.tiers.map(([v])=>v),[0,540]);
  }
  assert.equal(worldPixelRows('environment'),0);assert.equal(worldPixelRows('objects'),540);
  setPref('worldPixelEnvironment',200);setPref(WORLD_PIXEL_KEYS.objects,0);
  assert.equal(worldPixelRows('environment'),0);assert.equal(worldPixelRows('objects'),0);
  setPref(WORLD_PIXEL_KEYS.landscape,360);
  setPref(WORLD_PIXEL_KEYS.objects,270);
  for (const saved of [540,360,270,200,0]) {
   setPref(WORLD_PIXEL_KEYS.landscape,saved);
   assert.deepEqual([worldPixelRows('landscape'),worldPixelRows('pond')],saved ? [540,360] : [0,0]);
  }
  assert.equal(worldPixelRows('environment'),0);assert.equal(worldPixelRows('objects'),270);
  setPref(WORLD_PIXEL_KEYS.objects,123);assert.equal(worldPixelRows('objects'),540);
  assert.equal(worldPixelRows('effect'),0);
 }finally{resetPrefs();}
});
test('classic furniture is an object, buildings stay environment',()=>{
 assert.equal(classicPixelKind(41000),'objects');assert.equal(classicPixelKind(41999),'objects');
 assert.equal(classicPixelKind(42000),'environment');assert.equal(classicPixelKind(1000),'environment');
});
test('HD, one-pixel blocks, effects and UI targets bypass the world layer',()=>{
 const r={gl:{VIEWPORT:1,getParameter:()=>[0,0,960,540]}};
 const fail=()=>assert.fail('bypassed draws remain owned by caller');
 assert.equal(pixelWorldDraw(r,'environment',{},identity(),fail),false);
 assert.equal(pixelWorldDraw(r,'objects',{},identity(),fail),false);
 assert.equal(pixelWorldMesh(r,{pixelKind:'effect'},identity(),null,{}),false);
 assert.equal(pixelWorldMesh(r,{},identity(),null,{translucent:.5}),false);
 r._spriteDepth=1;assert.equal(pixelWorldDraw(r,'objects',{},identity(),fail),false);
});

// Exercise the real shared pass and its recursion with a stateful GL seam; image quality is checked by worldPixelProbe.
function passRenderer(){
 const state={depthMask:true,opacity:1},samples=[];
 const enabled=new Set(),written=[],bindings=new Map([[23,'snow-mask']]);let unit=23;
 const gl=new Proxy({
  getParameter:k=>k==='VIEWPORT'?[0,0,1440,1080]:k==='DEPTH_WRITEMASK'?state.depthMask:null,
  getProgramParameter:()=>true,
  activeTexture:u=>{unit=u==='TEXTURE0'?0:u==='TEXTURE6'?6:u;},
  bindTexture:(target,tex)=>bindings.set(unit,tex),
  isEnabled:k=>enabled.has(k),enable:k=>enabled.add(k),disable:k=>enabled.delete(k),
  uniform1f:(loc,value)=>{state.opacity=value;},
  depthMask:value=>{state.depthMask=value;},
  drawArrays:()=>{written.push(enabled.has('POLYGON_OFFSET_FILL'));samples.push({...state,blend:enabled.has('BLEND')});},
 },{get:(o,k)=>k in o?o[k]:/^[A-Z_0-9]+$/.test(k)?k:()=>({})});
 const r={gl,_proj:identity(),_view:identity(),_clearColor:[0,0,0,1],program:{},uProj:{},
  _use(){},_bindVao(){},_forgetTextureShadows(){}};
 return {r,written,bindings,state,samples};
}
test('an object enters the shared pass once and restores projection and recursion state',()=>{
 resetPrefs();const {r,written,bindings}=passRenderer(),P=r._proj;let draws=0;
 const camera=r._meshFrameMatrices={program:r.program,proj:Float32Array.from(P)};
 r.drawMesh=(mesh,m,remap,options)=>{
  assert.equal(worldPixelActive(r),true);
  assert.deepEqual(camera.proj,r._proj,'mesh camera uses the temporary projection');
  assert.equal(pixelWorldMesh(r,mesh,m,remap,options),false);draws++;
 };
 assert.equal(pixelWorldMesh(r,{pixelKind:'objects',bounds:[0,0,0,.25]},identity(),null,{}),true);
 assert.deepEqual(camera.proj,P,'mesh camera returns to the projection restored on the GL program');
 assert.equal(bindings.get(23),'snow-mask','target allocation must preserve world data units');
 assert.equal(draws,1);assert.equal(written.length,1);assert.equal(r._proj,P);assert.equal(worldPixelActive(r),false);
});

test('a spoked cart writes depth for solid pixels and blends partial pixels without writing depth', () => {
 resetPrefs();
 const {r,written,state,samples}=passRenderer(), gl=r.gl;
 r._worldFixtureDestination={framebuffer:{},viewport:[0,0,1440,1080]};
 gl.getUniformLocation=(_,name)=>name;
 const coverage=[];
 gl.uniform1i=(name,value)=>{if(name==='uCoveragePass')coverage.push(value);};
 const mesh={pixelKind:'objects',pixelFootprint:{bounds:{center:[0,0,0],extent:[.3,.2,.3]},area:.05,minScale:.65,maxScale:1,softEdges:true}};
 let raster=0;
 withFurnishingPixelBatch(r,()=> {
  assert.equal(pixelWorldDraw(r,'objects',mesh,identity(),()=>{raster++;},1,null,null,true,true),true);
  assert.equal(r._furnishingPixelBatch.entries.length,0);
 });
 assert.equal(raster,1);
 assert.deepEqual(coverage,[1,2,0]);
 assert.equal(written.length,2);
 assert.deepEqual(samples.map(({depthMask,blend})=>[depthMask,blend]),[[true,false],[false,true]]);
 assert.equal(state.depthMask,true);
 assert.equal(gl.isEnabled(gl.BLEND),false);
});

test('disjoint opaque furnishings share a target without changing raster or resolve scissors', () => {
 resetPrefs();
 function run(group) {
  const {r}=passRenderer(), gl=r.gl, world={};
  r._worldFixtureDestination={framebuffer:world, viewport:[13,7,1440,1080]};
  let fbo=world, rect, targets=0;
  const log={raster:[], clear:[], resolve:[]};
  gl.createFramebuffer=()=>({});
  gl.bindFramebuffer=(_,v)=>{if (v!==world && fbo===world) targets++; fbo=v;};
  gl.scissor=(...q)=>{rect=q};
  gl.clear=()=>log.clear.push(rect);
  gl.drawArrays=()=>{assert.equal(fbo, world);log.resolve.push(rect)};
  const put=(x,i)=>{
   const m=identity(); m[12]=x;
   const draw=()=>{assert.notEqual(fbo,world); log.raster.push([i,rect]);};
   pixelWorldDraw(r,'objects',{bounds:[0,0,0,.04]},m,draw,1,null,null,false,true);
  };
  const series=()=>{
   put(-.7,1);put(.15,2);put(-.69,3);put(.8,4);
   flushFurnishingPixels(r);
   assert.equal(fbo,world);
   assert.equal(log.resolve.length,4);
  };
  if (group) withFurnishingPixelBatch(r,series); else series();
  assert.equal(r._furnishingPixelBatch,undefined);
  return {log,targets};
 }
 const single=run(false), grouped=run(true);
 assert.deepEqual(grouped.log,single.log);
 assert.equal(single.targets,4);assert.equal(grouped.targets,2);
});

test('a failed furnishing draw or resolve restores the world target, culling, scissor and texture unit', () => {
 resetPrefs();
 for (const failure of ['geometry','resolve','prepare']) {
  const {r}=passRenderer(), gl=r.gl;
  const target={framebuffer:{},viewport:[13,7,1440,1080]};
  r._worldFixtureDestination=target;
  gl.enable(gl.CULL_FACE);
  let fbo, viewport, unit, resolved=0;
  gl.bindFramebuffer=(_,v)=>{fbo=v}; gl.viewport=(...v)=>{viewport=v};
  gl.activeTexture=v=>{unit=v};
  gl.drawArrays=()=>{if(failure==='resolve') throw Error(failure);resolved++;};
  const draw=()=>{
   if (failure==='geometry') {gl.activeTexture(gl.TEXTURE6);gl.disable(gl.CULL_FACE);throw Error(failure);}
  };
  assert.throws(()=>withFurnishingPixelBatch(r,()=>{
   pixelWorldDraw(r,'objects',{bounds:[0,0,0,.1]},identity(),draw,1,null,null,false,true);
   if(failure==='prepare') throw Error(failure);
  }),new RegExp(failure));
  assert.equal(fbo,target.framebuffer);assert.deepEqual(viewport,target.viewport);
  assert.equal(unit,gl.TEXTURE0);assert.equal(r._activeUnit,gl.TEXTURE0);
  assert.equal(gl.isEnabled(gl.SCISSOR_TEST),false);assert.equal(gl.isEnabled(gl.CULL_FACE),true);
  assert.equal(worldPixelActive(r),false);assert.equal(r._furnishingPixelBatch,undefined);
  assert.equal(resolved,failure==='prepare'?1:0);
 }
});

test('pixel bounds reuse private points while preserving each transformed corner', () => {
 resetPrefs();
 const {r} = passRenderer(), other = passRenderer().r;
 const models = [identity(), Float32Array.from([.3,-.75,1,0, 0,1,.25,0, -2,.1,1,0, .25,1,-2,1])];
 const center = [.075,-.253,.921], extent = [.312,.02,.718];
 const sphere = {bounds:[...center,.35]}, footprint = {pixelFootprint:{bounds:{center,extent},area:.4,maxScale:1.5}};
 let points;
 for (const model of models) for (const mesh of [sphere,footprint]) {
  pixelWorldDraw(r, 'objects', mesh, model, () => {});
  const [x,y,z] = center, [rx,ry,rz] = mesh === sphere ? [.35,.35,.35] : extent;
  const reference = boxCorners({minX:x-rx,maxX:x+rx,minY:y-ry,maxY:y+ry,minZ:z-rz,maxZ:z+rz}, (a,b,c) => transformPoint(model,a,b,c));
  assert.deepEqual(r._worldPixelCorners, reference);
  if (points) points.forEach((p,i) => assert.equal(r._worldPixelCorners[i],p));
  points ??= [...r._worldPixelCorners];
 }
 pixelWorldDraw(other, 'objects', sphere, models[0], () => {});
 assert.notEqual(other._worldPixelCorners[0], points[0]);
});

test('fixtures share one viewport and destination, scoped to each batch even after a failure',()=>{
 const {r}=passRenderer(),queries=[],restored=[];
 let viewport=[7,11,1440,1080],framebuffer=null;
 r.gl.getParameter=key=>{
  queries.push(key);
  return key==='VIEWPORT'?viewport:framebuffer;
 };
 r.gl.bindFramebuffer=(_,value)=>{framebuffer=value;};
 r.gl.viewport=(...values)=>{viewport=values;restored.push(values);};
 const draw=()=>pixelWorldDraw(r,'objects',{},identity(),()=>{});
 const pair=()=>{draw();draw();};
 assert.throws(()=>withFixturePixelTarget(r,()=>{pair();throw Error('end batch');}),/end batch/);
 assert.deepEqual(queries,['VIEWPORT','FRAMEBUFFER_BINDING']);
 assert.equal(framebuffer,null);
 assert.deepEqual(restored.at(-1),[7,11,1440,1080]);
 viewport=[3,5,1920,1200];
 const panel={};framebuffer=panel;queries.length=0;
 withFixturePixelTarget(r,pair);
 assert.deepEqual(queries,['VIEWPORT','FRAMEBUFFER_BINDING']);
 assert.deepEqual(restored.at(-1),[3,5,1920,1200]);
 assert.equal(framebuffer,panel);
});
test('pixelated flame shells blend once, keep world depth untouched and restore GL state',()=>{
 resetPrefs();
 const {r,state,samples}=passRenderer(),seen=[],mesh={pixelKind:'effect'},m=identity();
 r.drawMesh=(...args)=>seen.push(args);
 drawCampPixelFlame(r,mesh,m,.26);
 assert.deepEqual(seen,[[mesh,m,null,{noShadow:true}]],'opaque isolated target records shell depth');
 assert.deepEqual(samples,[{opacity:.26,depthMask:false,blend:true}]);
 assert.equal(state.depthMask,true);assert.equal(r.gl.isEnabled(r.gl.BLEND),false);
 assert.equal(worldPixelActive(r),false);
});

test('placed glass resolves with its opacity and falls back at one pixel or HD', () => {
 resetPrefs();
 try {
  const { r, state, samples } = passRenderer(), draws = [];
  const mesh = {
   pixelKind: 'objects', pixelTranslucent: true,
   pixelFootprint: { bounds: { center: [0, 0, 0], extent: [.03, .04, .02] }, area: .035, maxScale: 1.55 },
  };
  const pose = identity(), options = { translucent: .21, noShadow: true };
  const native = [];
  r._close2D = () => {};
  r._drawTranslucent = (...args) => native.push(args);
  r.drawMesh = (...args) => draws.push(args);
  const draw = () => Renderer.prototype.drawMesh.call(r, mesh, pose, null, options);
  draw();
  assert.deepEqual(draws, [[mesh, pose, null, { noShadow: true }]]);
  assert.deepEqual(samples, [{ opacity: .21, depthMask: false, blend: true }]);
  assert.equal(state.depthMask, true);
  r.gl.getParameter = key => key === 'VIEWPORT' ? [0, 0, 960, 540] : null;
  draw();
  setPref(WORLD_PIXEL_KEYS.objects, 0);
  draw();
  assert.deepEqual(native, [[mesh, pose, null, .21], [mesh, pose, null, .21]]);
  assert.equal(draws.length, 1);
 } finally { resetPrefs(); }
});
test('paired pixelated shells read the incoming blend state once and restore it after both draws',()=>{
 resetPrefs();
 const {r,state,samples}=passRenderer(), mesh={pixelKind:'effect'};
 r.drawMesh=()=>{};
 const query=r.gl.getParameter;
 const reads=[];
 const blendFactors=['BLEND_SRC_RGB','BLEND_DST_RGB','BLEND_SRC_ALPHA','BLEND_DST_ALPHA'];
 const original=[r.gl.ONE,r.gl.ZERO,r.gl.DST_ALPHA,r.gl.ONE_MINUS_DST_ALPHA];
 let factors=original;
 r.gl.blendFuncSeparate=(...values)=>{factors=values;};
 r.gl.getParameter=(key)=>{
  reads.push(key);
  const factor=blendFactors.indexOf(key);
  return factor<0?query(key):factors[factor];
 };
 r.gl.enable(r.gl.BLEND);
 state.depthMask=false;
 drawCampPixelFlameShells(r,mesh,mesh,identity());
 assert.deepEqual(reads.filter(key=>key==='DEPTH_WRITEMASK'||key.startsWith('BLEND_')),
  ['DEPTH_WRITEMASK','BLEND_SRC_RGB','BLEND_DST_RGB','BLEND_SRC_ALPHA','BLEND_DST_ALPHA']);
 assert.deepEqual(samples,[{opacity:.47,depthMask:false,blend:true},{opacity:.26,depthMask:false,blend:true}]);
 assert.equal(state.depthMask,false);
 assert.equal(r.gl.isEnabled(r.gl.BLEND),true);
 assert.deepEqual(factors,original);
});

test('flame shells reuse the actual blend state until glass or a nested fixture changes it',()=>{
 const {r,state}=passRenderer(),gl=r.gl;
 const blendKeys=[gl.BLEND_SRC_RGB,gl.BLEND_DST_RGB,gl.BLEND_SRC_ALPHA,gl.BLEND_DST_ALPHA];
 const straight=[gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA];
 const custom=[gl.ONE,gl.ZERO,gl.ZERO,gl.ONE];
 let factors=custom,reads=0;
 const parameter=gl.getParameter;
 gl.getParameter=k=>{
  const i=blendKeys.indexOf(k);
  if(i>=0){reads++;return factors[i];}
  return parameter(k);
 };
 gl.blendFuncSeparate=(...v)=>{factors=v;};
 r._drawMeshBundle=()=>{};
 r.drawMesh=()=>{};
 gl.enable(gl.BLEND);gl.depthMask(false);
 const shell=()=>drawCampPixelFlame(r,{pixelKind:'effect'},identity(),.47);
 const pane=()=>Renderer.prototype._drawTranslucent.call(r,{},identity(),null,.42);
 withFixturePixelTarget(r,()=>{
  shell();shell();
  assert.equal(reads,4);
  assert.deepEqual(factors,custom);assert.equal(state.depthMask,false);assert.equal(gl.isEnabled(gl.BLEND),true);
  pane();shell();shell();
  assert.equal(reads,4); // The pane publishes the straight-alpha state it installed.
  assert.deepEqual(factors,straight);assert.equal(state.depthMask,true);assert.equal(gl.isEnabled(gl.BLEND),false);
  withFixturePixelTarget(r,()=>{gl.blendFuncSeparate(...custom);shell();});
  shell();
  assert.equal(reads,12);assert.deepEqual(factors,custom);
 });
 shell();
 assert.equal(reads,16);
});
test('HD flame preserves the direct translucent draw and core remains shadowless',()=>{
 resetPrefs();setPref(WORLD_PIXEL_KEYS.objects,0);
 try {
  const {r,samples}=passRenderer(),seen=[],mesh={pixelKind:'effect'},m=identity();r.drawMesh=(...args)=>seen.push(args);
  drawCampPixelFlame(r,mesh,m,.47);drawCampPixelFlame(r,mesh,m);
  assert.deepEqual(seen,[[mesh,m,null,{noShadow:true,translucent:.47}],[mesh,m,null,{noShadow:true}]]);
  assert.equal(samples.length,0);
 }finally{resetPrefs();}
});

test('pixelated props keep half-covered blocks and preserve shadows when every block is empty', () => {
  resetPrefs();
  const { r, written } = passRenderer();
  r._worldFixtureDestination = { viewport: [0, 0, 1440, 1080], framebuffer: null };
  const mesh = { pixelKind: 'objects', bounds: [0, 0, 0, 1], vao: {}, subMeshes: [{}] };
  const casters = [], draws = [];
  r.recordShadowMesh = (...args) => casters.push(args);
  r.drawMesh = (...args) => draws.push(args);
  function rect(left, right, bottom, top, noShadow = false) {
    const m = identity();
    m[0] = (right - left) / 1440;
    m[5] = (top - bottom) / 1080;
    m[12] = (right + left) / 1440 - 1;
    m[13] = (top + bottom) / 1080 - 1;
    assert.equal(pixelWorldMesh(r, mesh, m, null, { noShadow }), true);
    return m;
  }
  const small = rect(720.45, 720.55, 540.45, 540.55);
  assert.deepEqual(casters, [[mesh, small, null]]);
  // Two sample centres, on opposite sides of a block boundary.
  rect(721.45, 722.55, 540.45, 540.55, true);
  assert.equal(casters.length, 1);
  assert.equal(written.length, 0);
  assert.equal(draws.length, 0);
  // The same width inside one block reaches precisely two of four samples.
  rect(720.45, 721.55, 540.45, 540.55);
  assert.equal(written.length, 1);
  assert.equal(draws.length, 1);
});


test('a rigid pixel pass preserves other program bindings and uploads each distinct resolve value',()=>{
 resetPrefs();
 const {r}=passRenderer(),gl=r.gl;
 const constants=[],sizes=[],opacities=[];
 gl.getUniformLocation=(_p,name)=>name;
 gl.uniform1i=(name,value)=>constants.push([name,value]);
 gl.uniform3f=(name,...values)=>{if(name==='uGrid')sizes.push(values);};
 gl.uniform1f=(name,value)=>{if(name==='uOpacity')opacities.push(value);};
 const emission=r._tex1Bound={},snow=r._tSnowArr=[1,2,3,4],screen=r._sq={};
 r._frameStamp=7;r._tFrameStamp=7;r._cFrameStamp=7;
 let invalidations=0;
 r._forgetTextureShadows=function(){invalidations++;Renderer.prototype._forgetTextureShadows.call(this);};
 const m=identity(),mesh={pixelKind:'objects',bounds:[0,0,0,1]};
 const tex={};
 r.drawMesh=()=>{
  assert.equal(r._activeUnit,gl.TEXTURE0);
  assert.equal(r._tex0Bound,null);
  r._tex0Bound=tex;
 };
 for(let i=0;i<3;i++)pixelWorldMesh(r,mesh,m,null,{});
 drawCampPixelFlame(r,mesh,m,.47);
 drawCampPixelFlame(r,mesh,m,.26);
 assert.deepEqual(constants,[['uColor',0],['uDepth',6],['uSub',2]]);
 assert.deepEqual(sizes,[[0,0,2]]); assert.deepEqual(opacities,[1,.47,.26]);
 setPref(WORLD_PIXEL_KEYS.objects,270);
 try{pixelWorldMesh(r,mesh,m,null,{});}finally{resetPrefs();}
 assert.deepEqual(sizes,[[0,0,2],[0,0,4]]);
 assert.deepEqual(constants.at(-1),['uSub',4]);
 assert.equal(invalidations,0);
 assert.equal(r._frameStamp,7); assert.equal(r._tFrameStamp,7); assert.equal(r._cFrameStamp,7);
 assert.equal(r._tex0Bound,null);assert.equal(r._tex1Bound,emission);assert.equal(r._sq,screen);assert.equal(r._tSnowArr,snow);
 r.drawMesh=()=>{throw Error('draw failed');};
 assert.throws(()=>pixelWorldMesh(r,mesh,m,null,{}),/draw failed/);
 assert.equal(invalidations,1);assert.equal(r._tex1Bound,null);assert.equal(r._tFrameStamp,-1);
 assert.equal(r._activeUnit,null);
});
