// Local proof using the game's actual WebGL renderer; writes only ignored scratch files.
import fs from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fixtureReference, installCampfireReference } from './provingGround/fixtureReference.mjs';
import { installPixelPair } from './provingGround/pixelPair.mjs';

const batch = process.argv.includes('--fixture-batch');
const pixelIndex = process.argv.indexOf('--world-pixel-pair');
const pixelPair = pixelIndex >= 0 ? process.argv[pixelIndex+1] : null;
if (pixelPair && !batch) throw Error('--world-pixel-pair requires --fixture-batch');
const campfire = process.argv.includes('--campfire');
const outIndex = process.argv.indexOf('--out');
const out = outIndex < 0 ? 'scratch/torches' : process.argv[outIndex + 1];
const referenceIndex = process.argv.indexOf('--reference');
const reference = referenceIndex < 0 ? null : process.argv[referenceIndex + 1];
const flatIndex = process.argv.indexOf('--flat-reference');
const flatReference = flatIndex < 0 ? null : process.argv[flatIndex + 1];
if (flatReference && !batch) throw Error('--flat-reference requires --fixture-batch');
const html = `<!doctype html><style>body{margin:0;background:#171b19}canvas{width:960px;height:720px;image-rendering:pixelated}</style><canvas id="view"></canvas><script type="module">
import { Renderer } from '/src/render/renderer.js';
import { EL_LANE } from '/src/render/enhancedLighting.js';
import { campfirePaint } from '/src/world/campfireModel.js';
import { FIRE_FLAT } from '/src/systems/survival/camp.js';
import { createTorchVisual } from '/src/scenes/torchVisual.js';
import { rememberCampfireBatch, drawCampfireBillboards } from '/src/render/campfireBillboards.js';
import { getPref, setPref } from '/src/systems/uiPrefs.js';
import { countMorrowindArchives } from '/src/scenes/dataSource.js';
import { perspective, mirrorProjectionX, lookAt, identity } from '/src/world/mat4.js';
import { MeshBench, box } from '/src/world/ships/galleonMesh.js';
if (${batch} && !await countMorrowindArchives()) throw Error('Run perf:lab once to attach the game data');
const r=new Renderer(document.querySelector('canvas'));
const flatBatches = [];
let drawFlats;
if (${!!flatReference}) {
 const previous = (await import('/src/render/__perf_reference_renderer.js')).Renderer.prototype.drawBillboards;
 const current = r.drawBillboards;
 if (current.toString() === previous.toString()) throw Error('The two billboard methods are identical');
 for (const [index,record] of [1,2,5,6,6].entries()) {
   const texture = campfirePaint(record);
   for (let y=0; y<texture.height; y++) for (let x=0; x<texture.width; x++) {
     if ((x+y)%7===0) texture.colors[(y*texture.width+x)*4+3]=0;
   }
   r.uploadTexture(39001,record,texture,{cutout:true});
   if (record>=5) r.uploadEmissionTexture(39001,record,campfirePaint(5));
   const b=r.createBillboardBatch(39001,record,{w:.48,h:.65},[[(index-2)*.32,.55,.04*index]]);
   b.emissionOff=index===4;
   b.ghost=index===3;
   flatBatches.push(b);
 }
 drawFlats=(angle)=>{ if(window.flatVariant!=='empty'){
   const method=window.flatVariant==='reference'?previous:current;
   method.call(r,flatBatches,[Math.cos(angle),0,-Math.sin(angle)],[0,1,0]);
 }};
}
r.setLightingLane(EL_LANE);r.setAir(true);r.setExposure(1.15);
r.setClearColor([.09,.11,.10,1]);r.setLighting([.37,.38,.40],.35,[1,.91,.76]);r.setFog('off',0,0,100,[0,0,0]);
r.uploadTexture(38341,3,campfirePaint(3));
const fire=createTorchVisual(r,'poleIron'), b=new MeshBench(38341);
const art = ${campfire} ? FIRE_FLAT : {archive:210,record:20};
const fixtures = rememberCampfireBatch({...art,vao:{},size:{h:1.4}}, [[0,0,0],[1.5,0,0],[0,0,5],[0,0,-5]]);
const originalRows = getPref('worldPixelObjects');
window.restoreRows = () => setPref('worldPixelObjects', originalRows);
if (${batch}) setPref('worldPixelObjects', 200);
const getParameter = r.gl.getParameter.bind(r.gl);
let reads = 0;
if (${batch}) r.gl.getParameter = name => { reads++; return getParameter(name); };
box(b,3,[0,-.025,0],[2,.025,2],{tile:[.5,.5]});const floorData=b.finish();floorData.subMeshes[0].textureArchive=38341;floorData.subMeshes[0].textureRecord=3;const floor=r.createMesh(floorData);
window.render=(angle=0,lit=true,time=0)=>{
 const radius=window.topView?.02:2.5;
 const eye=[Math.sin(angle)*radius,window.topView?3.4:1.65,Math.cos(angle)*radius];
 r.setPointLights(new Float32Array(lit?[0,1.18,0,5]:[]),new Float32Array([1,.38,.1]));
 r.beginFrame(mirrorProjectionX(perspective(Math.PI/4,960/720,.05,50)),lookAt(eye,[0,.85,0],[0,1,0]),new Float32Array([.4,.8,.3]),{world:true});
 // Acquire textures before drawing the floor; draws the same pool visual the game uses.
 r.drawMesh(floor,identity());reads=0;
 if (${batch}) {
   const draw = () => drawCampfireBillboards(r,[fixtures],time);
   if ((${!!pixelPair} ? r.withWorldFixtureDestination(draw) : draw()).length) throw Error('Fixture mesh was not drawn');
 } else fire.draw([0,0,0],1.4,time);
 if(drawFlats) drawFlats(angle);
 window.fixtureReads=reads;r.resolveFrame();
 window.ready=true;
};window.pose=[.5,true,0];
if (${batch}) window.render(...window.pose);
else requestAnimationFrame(function loop(){window.render(...window.pose);requestAnimationFrame(loop);});
</script>`;
const host = batch ? '127.0.0.1' : 'localhost', port = batch ? Number(process.env.PG_PORT || 5310) : 5218;
const server = await createServer({optimizeDeps:batch ? {entries:['play/index.html']} : {noDiscovery:true,include:[]}, server: { host, port, strictPort: true, watch:null, hmr:false }, plugins: [{name:'campfire-proof',configureServer(s){
  s.middlewares.use((req,res,next)=>{if(req.url==='/__campfire'){res.setHeader('Content-Type','text/html');res.end(html);}else next();});
}}] });
await server.listen();
let browser, page;
try {
  browser = batch
    ? await chromium.launchPersistentContext('.proving-ground/performance-profile',{headless:true,viewport:{width:960,height:720},args:['--use-angle=d3d11','--ignore-gpu-blocklist']})
    : await chromium.launch({headless:true,channel:'chrome',args:['--use-gl=angle','--enable-unsafe-swiftshader']});
  page=batch ? browser.pages()[0] : await browser.newPage({viewport:{width:960,height:720}});
  await page.bringToFront();
  if (reference) await fixtureReference(page, reference);
  if (pixelPair) await installPixelPair(page,pixelPair);
  if (reference && campfire) await installCampfireReference(page, reference);
  if (flatReference) {
    const source = fs.readFileSync(flatReference,'utf8');
    await page.route('**/src/render/__perf_reference_renderer.js', route => route.fulfill({contentType:'application/javascript',body:source}));
  }
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});
  page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text());});
  page.on('requestfailed',q=>console.log('REQUEST FAILED',q.url()));
  await page.goto('http://'+host+':'+port+'/__campfire',{waitUntil:'commit',timeout:120000});
  console.log('Loading fixture renderer');
  const pending = new Set();
  page.on('request', req => pending.add(req.url()));
  page.on('requestfinished', req => pending.delete(req.url()));
  page.on('requestfailed', req => pending.delete(req.url()));
  const progress = setInterval(()=>console.log('Waiting for renderer',pending.size,[...pending].slice(-3)),30000);
  try {
    await page.waitForFunction(()=>window.ready===true,null,{timeout:600000,polling:250});
  } finally { clearInterval(progress); }
  fs.mkdirSync(out,{recursive:true});
  const reads = {};
  const capture = async (name, pose) => {
    if (batch) {
      const image=await page.evaluate(values=>{
        const now=performance.now;
        try {
          performance.now=()=>10000+values[2]*1000;
          window.render(...values);
          return document.querySelector('canvas').toDataURL();
        } finally { performance.now=now; }
      },pose);
      fs.writeFileSync(join(out,name+'.png'),Buffer.from(image.split(',')[1],'base64'));
      return image;
    } else {
      await page.evaluate(values=>new Promise(resolve=>{window.pose=values;requestAnimationFrame(()=>requestAnimationFrame(resolve));}),pose);
      await page.screenshot({path:join(out,name+'.png')});
    }
  };
  const checkedFlats = [];
  if (pixelPair) {
    const results = [];
    for (const [name,angle,lit,time] of [['front',.5,true,0],['reverse',3.5,true,.25],['unlit',.5,false,0],['overhead',.5,true,.5],['phase',.5,true,1/12]]) {
      await page.evaluate(top => {window.topView=top;},name==='overhead');
      await page.evaluate(pose => {
        const now=performance.now;
        try {
          performance.now=()=>10000+pose[2]*1000;
          for(let i=0;i<4;i++)window.render(...pose);
        } finally {performance.now=now;}
      },[angle,lit,time]);
      const images = [];
      for (const variant of ['reference','reference','current','current','reference']) {
        await page.evaluate(v => window.__perfSetPixelPass(v),variant);
        images.push(await capture(name+'-'+variant,[angle,lit,time]));
      }
      results.push({name,equal:images.every(image=>image===images[0])});
    }
    fs.writeFileSync(join(out,'pixel-comparison.json'),JSON.stringify(results,null,2));
    if (results.some(row=>!row.equal)) throw Error('World fixture pixel comparison failed');
  }
  if (flatReference) {
    for (const [name,angle,lit,time] of [['lit',.5,true,0],['cold',.5,false,0],['reverse',3.5,true,.25]]) {
      const frames = {};
      for (const variant of ['empty','reference','current']) {
        await page.evaluate(value => { window.flatVariant=value; },variant);
        // Settle any previous material or light changes and test the stability of this pose.
        await page.evaluate(values=>{
          const now=performance.now;
          try {
            performance.now=()=>10000+values[2]*1000;
            for(let i=0;i<4;i++)window.render(...values);
          } finally { performance.now=now; }
        },[angle,lit,time]);
        frames[variant]=await capture('flat-'+name+'-'+variant,[angle,lit,time]);
        const control=await capture('flat-'+name+'-'+variant+'-repeat',[angle,lit,time]);
        frames[variant+'Stable']=control===frames[variant];
      }
      checkedFlats.push({name, stable:frames.referenceStable && frames.currentStable && frames.emptyStable,
        visible:frames.current!==frames.empty && frames.reference!==frames.empty, equal:frames.current===frames.reference});
    }
    fs.writeFileSync(join(out,'flat-comparison.json'),JSON.stringify({poses:checkedFlats},null,2));
    if(checkedFlats.some(pose=>!pose.stable || !pose.visible || !pose.equal)) throw Error('See flat-comparison.json for failed poses');
  }
  for(const [name,angle,lit,time] of [['front',.5,true,0],['back',3.5,true,.25],['cold',.5,false,0],['top',.5,true,.5]]){
    await page.evaluate(top=>{window.topView=top;},name==='top');
    await capture(name,[angle,lit,time]);
    reads[name]=await page.evaluate(()=>window.fixtureReads);
  }
  await page.evaluate(()=>{window.topView=false;});
  for(let f=0;f<2;f++){
    await capture('frame-'+String(f).padStart(2,'0'),[.5,true,f/12]);
  }
  if (batch) fs.writeFileSync(join(out,'reads.json'),JSON.stringify(reads));
  console.log(JSON.stringify({errors,images:out,reads}));
  if(errors.length)process.exitCode=1;
} finally {
  if (batch && page) await page.evaluate(()=>window.restoreRows?.()).catch(()=>{});
  await browser?.close();await server.close();
}
