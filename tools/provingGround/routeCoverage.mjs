// Observe only builds already admitted by a native street lane, before a settled
// sample. Registration in sync is cheap; only the timer inspects the small rig maps.
export async function waitForNativeTownBuilds(limitMs = 30000) {
  const {PeerBodies}=await import('/src/net/peer/peerBodies.js');
  const proto=PeerBodies.prototype, sync=proto.sync, renderer=window.__renderer, lanes=new Set();
  const start=performance.now(), frame=window.__frame;
  let pendingPeak=0, polls=0;
  function observing(...args) {
    if(this.renderer===renderer && this._buildInRange) lanes.add(this);
    return sync.apply(this,args);
  }
  try {
    proto.sync=observing;
    for(;;) {
      await new Promise(resolve=>setTimeout(resolve,150));
      polls++;
      let pending=0;
      for(const lane of lanes) for(const [id,b] of lane._bodies) {
        if (/^npc:(folk|people|watch):/.test(id) && b.goneAt==null && !b.far && b.inView &&
            b.d2<=lane._range*lane._range && (b.state==='building' || b.appearanceQueued)) pending++;
      }
      pendingPeak=Math.max(pendingPeak,pending);
      const ms=performance.now()-start, frames=window.__frame-frame;
      const state=frames>=2 && pending===0 ? 'settled' : ms>=limitMs ? 'timeout' : null;
      if(state)return {state,ms,frames,polls,pendingPeak,pendingAtEnd:pending};
    }
  } finally {proto.sync=sync;}
}

// Three frames after the timed sample, in the same camera. Count actual GL submissions.
export async function sampleRouteCoverage(scene) {
  const r=window.__renderer, gl=r.gl;
  const {fpArm}=await import('/src/combat/fpArm.js');
  const {DOOR_TYPE}=await import('/src/world/meshReader.js');
  const {PeerBodies}=await import('/src/net/peer/peerBodies.js');
  const {spherePlanes,sphereInPlanes}=await import('/src/render/bounds.js');
  const {multiply}=await import('/src/world/mat4.js');
  const unpack=value=>typeof value==='string'?JSON.parse(value):value;
  const pixel=window.__currentPixel?.(), mode=window.__mode?.();
  const place=pixel && mode==='exterior' ? window.__tesaPlace?.(...pixel.split(',').map(Number)) : null;
  const rawPeople=unpack(window.__people?.()), people=Array.isArray(rawPeople)?rawPeople:null, archive=new Set((people??[]).filter(p=>p.visible).map(p=>p.archive));
  const dungeon=mode==='dungeon'?unpack(window.__dungeon?.()):null;
  const position=window.__player?.pos;
  const nearby=mode==='exterior' && position?window.__doors?.()?.filter(d=>d.type===DOOR_TYPE.BUILDING &&
    Math.hypot(d.pos[0]-position[0],d.pos[2]-position[2])<700).length:null;
  const gpuInfo=gl.getExtension('WEBGL_debug_renderer_info');
  const gpu=gpuInfo?gl.getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL):null;
  const calls={}, restore=[];
  const npcOwners=new WeakMap(), crowdFrames=new Map();
  function crowdFrame(){
    const n=window.__frame;
    if(!crowdFrames.has(n))crowdFrames.set(n,{native:new Set(),bodies:new Map(),equipped:new Set()});
    return crowdFrames.get(n);
  }
  let pass=null, batches=null, equipment=null, characterMesh=null;

  function replace(object,name,body) {
    const fn=object[name];
    if(typeof fn!=='function')return;
    const own=Object.hasOwn(object,name);
    object[name]=body(fn);
    restore.push(()=>{if(own)object[name]=fn;else delete object[name];});
  }
  function scope(name,classify) {
    replace(r,name,fn=>function(...args){
      const outer=pass,outerEquipment=equipment,outerBatches=batches,outerMesh=characterMesh;
      try {pass=classify(...args);return fn.apply(this,args);}
      finally {pass=outer;equipment=outerEquipment;batches=outerBatches;characterMesh=outerMesh;}
    });
  }
  const hit=key=>{calls[key]=(calls[key]??0)+1;};
  const start=window.__frame, shadowFrames=[];
  try {
    // Only native actors accepted by the host population lane reach its client-side rig owner.
    replace(PeerBodies.prototype,'sync',fn=>function(peers,toScene,dt,eye,...options) {
      const result=fn.call(this,peers,toScene,dt,eye,...options);
      if(this.renderer!==r || !eye || !r._proj || !r._view)return result;
      const inView=spherePlanes(multiply(r._proj,r._view));
      const current=crowdFrame();
      for(const p of peers) {
        if(typeof p.id!=='string'||!p.id.startsWith('npc:'))continue;
        const rig=this._bodies?.get(p.id)?.rig, mesh=rig?.thirdMesh?.();
        if(mesh)npcOwners.set(mesh,{id:p.id,textures:rig.built?.()?.third?.textures});
        if(!/^npc:(folk|people|watch):/.test(p.id) || !p.look || !(p.look.outfit || p.look.items?.length))continue;
        const pos=toScene(p.shown);
        // The rig budget measures horizontal distance; a torso strictly inside the frustum
        // is a conservative witness. Do not count the population past the drawing radius.
        if(pos && Math.hypot(pos[0]-eye[0],pos[2]-eye[2])<=this._range &&
          sphereInPlanes(inView,pos[0],pos[1]+.9,pos[2],0)) current.native.add(p.id);
      }
      return result;
    });
    scope('drawTerrain',(s,m,a,t)=>s?.vao&&a&&t?'terrain':'missingTerrain');
    scope('_drawMeshBundle',(m,matrix,remap,wire)=>m?.vao&&m.subMeshes?.length&&matrix&&!wire?'worldMeshes':'unverifiedMesh');
    for(const name of ['drawWater','drawWaterSurface','drawWaterSurfaces'])scope(name,()=>'water');
    scope('_drawLowPolyTrees',()=>'trees');
    scope('drawCharacter',m=>{
      const player=m===fpArm.mesh() || m===fpArm.thirdMesh();
      const visible=m?.ranges?.filter(s=>!s.hidden && s.count>0 && s.tex)??[];
      equipment=visible;characterMesh=m;
      return player?'player':npcOwners.has(m)?'nativeCharacter':'otherCharacters';
    });
    scope('drawBillboards',list=>{
      batches=new Map();
      for(const b of list) {
        const type=b.lptProto?'trees':archive.has(b.archive)?'npcFlats':null;
        if(!type || !b.vao || !(b.indexCount>0))continue;
        let entries=batches.get(b.vao);
        if(!entries)batches.set(b.vao,entries=[]);
        entries.push([b._ibOff|0,(b._ibOff|0)+b.indexCount*4,type]);
      }
      return 'flats';
    });
    for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']) {
      replace(gl,name,fn=>function(...a) {
        const arrays=name.startsWith('drawArrays'), inst=name.endsWith('Instanced');
        const count=a[arrays?2:1];
        if(a[0]===gl.TRIANGLES && count>0 && (!inst || a[arrays?3:4]>0) && pass) {
          let key=pass;
          if(pass==='flats' && !arrays && a[2]===gl.UNSIGNED_INT)
            key=batches?.get(r._lastVao)?.find(([start,end])=>a[3]>=start && a[3]+count*4<=end)?.[2]??pass;
          hit(key);
          if(equipment && (pass==='player'||pass==='nativeCharacter') && (!r._studioDepth) && (arrays || a[2]===gl.UNSIGNED_INT)) {
            const first=arrays?a[1]:a[3]/4, end=first+count;
            const owner=npcOwners.get(characterMesh);
            // A coalesced draw can contain several complete material ranges.
            for(const range of equipment) {
              if(range.first<first || range.first+range.count>end)continue;
              if(/cloak/i.test(range.slot))hit('cloak');
              if(range.piece?.kind==='posed')hit('morph');
              if(pass!=='nativeCharacter' || !owner?.textures?.get(range.textureFile)?.ok)continue;
              if(range.slot==='betterBodies') {hit('npc3d');crowdFrame().bodies.set(characterMesh,owner.id);}
              // mwItemMap's clothing and armour slots carry the equipped record's id in parentheses.
              else if(/ \([^)]+\)/.test(range.slot))crowdFrame().equipped.add(characterMesh);
            }
          }
        }
        return fn.apply(this,a);
      });
    }
    await new Promise((resolve,reject)=>{
      let id;
      const timer=setTimeout(()=>{cancelAnimationFrame(id);reject(Error('Scene coverage stalled'));},12000);
      function tick() {
        const frame=window.__frame;
        if (frame>start && frame!==shadowFrames.at(-1)?.frame) {
          shadowFrames.push({frame, draws:r.stats.shadowDraws, duplicateBodyDraws:r.shadows?.stats?.bodyDuplicateDraws??null});
        }
        if(frame-start>=3){clearTimeout(timer);resolve();}else id=requestAnimationFrame(tick);
      }
      id=requestAnimationFrame(tick);
    });
  }finally{for(const undo of restore.reverse())undo();}
  const grass=window.__grassStats?.();
  const crowd=[...crowdFrames].map(([frame,c])=>{
    const equippedIds=new Set([...c.equipped].filter(m=>c.bodies.has(m)).map(m=>c.bodies.get(m)));
    return {frame,eligibleTownActors:c.native.size,humanoidMeshes:c.bodies.size,equippedHumanoidMeshes:equippedIds.size,
      equippedEligibleTownActors:[...equippedIds].filter(id=>c.native.has(id)).length};
  });
  return {kind:'native-draws-v1',frames:window.__frame-start,mode,pixel,gpu,calls,crowd,
    worldProgram:!!r._worldSet?.mesh, built:window.__builtCount?.()??null,idle:window.__streamIdle?.()??null,
    camera:fpArm.status().viewMode,place:place?{built:place.built,name:place.name}:null,buildingDoors:nearby??null,
    dungeonExits:dungeon?.exits?.length??null,people:Array.isArray(people)?people.length:null,
    visiblePeople:Array.isArray(people)?people.filter(p=>p.visible).length:null,
    grass:grass?{cells:grass.cells,drawn:grass.drawn}:null,shadows:r.stats?.shadowDraws??null,
    shadowFrames,
    missingMeshWarnings:r._missingMeshes?.size??0};
}

export const optionalPaths=['equippedNpcCrowd','npc3d','trees','grass','water','shadows','cloak','morph'];
export function parseRequiredPaths(input) {
  const result=input==null?[]:[...new Set(String(input).split(',').map(k=>k.trim()))].sort();
  if(result.some(k=>!optionalPaths.includes(k)))throw Error('Unknown --require-paths, expected '+optionalPaths.join(','));
  return result;
}

export function hardwareBackend(name) {
  return typeof name==='string' && !/swiftshader|llvmpipe|softpipe|\bwarp\b|basic render|software|virtual|unknown|lavapipe/i.test(name)
    && /nvidia|radeon|\bamd\b|intel|apple|mali|adreno|powervr|geforce|quadro|\brtx\b|\bgtx\b|vivante|tegra/i.test(name);
}

export function assessRouteCoverage(report,row) {
  const cold=!row.label;
  const c=cold?report.endCoverage:row.worldCoverage;
  const reasons=[], paths={}, calls=c?.calls??{};
  const samples=cold?[]:[row.start,row.end];
  const camera=cold?report.firstView:row.label?.slice('armour-'.length);
  const outdoor=report.scene==='town'||report.scene==='exterior';
  const distance=report.renderSettings?.landViewDistance;
  const grid=Number.isInteger(distance)&&distance>0?(distance*2+1)**2:Infinity;
  const status=(yes,observation)=>yes?'verified':observation?'unobserved':'incomplete';
  const evidence=c?.kind==='native-draws-v1' && c?.frames>=3;
  if(!evidence)reasons.push('no native scene draw evidence');
  const backend=cold?[report.gpu]:samples.map(s=>s?.stats?.gpu);
  paths.hardware=hardwareBackend(c?.gpu) && backend.every(s=>hardwareBackend(s) && s===c.gpu)?'verified':'incomplete';
  if(paths.hardware!=='verified')reasons.push('missing, software or inconsistent GPU backend');
  if((!cold && !['first','third'].includes(camera)) || !c?.worldProgram || !c.pixel || c.camera!==camera || c.mode!==(outdoor?'exterior':'dungeon') ||
     (!outdoor && report.scene!=='dungeon') || samples.some(s=>s?.mode!==c.mode || s.pixel!==c.pixel))reasons.push('wrong or unconfirmed native scene, map pixel, shader or camera');
  const meshOK=calls.worldMeshes>0,terrainOK=calls.terrain>0;
  paths.environment=status(outdoor?terrainOK && c?.place?.built && (report.scene!=='town' || meshOK && c?.buildingDoors>0):
    meshOK && c?.dungeonExits>0,evidence);
  if(paths.environment!=='verified' || calls.missingTerrain>0 || calls.unverifiedMesh>0 || c?.missingMeshWarnings>0)reasons.push('missing or partial native world geometry');
  paths.streaming=outdoor?status(c?.idle===true && c?.built>=grid && (cold || samples.every(s=>s?.paths?.streamIdle===true && s.paths.streamedCells>=grid)),evidence):'not-applicable';
  if(outdoor && paths.streaming!=='verified')reasons.push('incomplete streamed grid at the configured view distance');
  paths.npcs=status((calls.npc3d>0 || calls.npcFlats>0) && (report.scene!=='town' || c?.visiblePeople>0),evidence);
  if(report.scene==='town' && paths.npcs!=='verified')reasons.push('no visible native town NPC proved on the renderer');
  if(row.npcWarmup?.state==='timeout')reasons.push('native town NPC warm-up exceeded its deadline');
  for(const k of optionalPaths) {
    const value=k==='grass'?c?.grass?.drawn:k==='shadows'?c?.shadows:calls[k];
    paths[k]=status(value>0,evidence && (k!=='grass'||c?.grass!=null) && (k!=='shadows'||c?.shadows!=null));
  }
  const frames=c?.crowd;
  const hasCrowdEvidence=Array.isArray(frames) && frames.length>0 && frames.every(f=>Number.isInteger(f.frame) &&
    Number.isInteger(f.eligibleTownActors) && f.eligibleTownActors>=0 && Number.isInteger(f.humanoidMeshes) &&
    Number.isInteger(f.equippedHumanoidMeshes) && f.equippedHumanoidMeshes>=0 && f.equippedHumanoidMeshes<=f.humanoidMeshes && Number.isInteger(f.equippedEligibleTownActors) &&
    f.equippedEligibleTownActors>=0 && f.equippedEligibleTownActors<=Math.min(f.eligibleTownActors,f.equippedHumanoidMeshes));
  const crowd={eligiblePeak:hasCrowdEvidence?Math.max(0,...frames.map(f=>f.eligibleTownActors)):null,
    equippedMeshesPeak:hasCrowdEvidence?Math.max(0,...frames.map(f=>f.equippedHumanoidMeshes)):null,
    equippedTownActorsPeak:hasCrowdEvidence?Math.max(0,...frames.map(f=>f.equippedEligibleTownActors)):null};
  paths.equippedNpcCrowd=status(crowd.equippedMeshesPeak>=2,hasCrowdEvidence && evidence);
  const npcMode=report.renderSettings?.prefs?.mwNpcBodies;
  if(report.scene==='town' && (!['near','all','off'].includes(npcMode) || typeof report.renderSettings?.prefs?.enhancedNpcs!=='boolean'))reasons.push('missing effective town NPC graphics settings');
  if(report.scene==='town' && ['near','all'].includes(npcMode) && report.renderSettings?.prefs?.enhancedNpcs!==false){
    if(!hasCrowdEvidence)reasons.push('native 3D crowd coverage unavailable');
    if(crowd.eligiblePeak>=2 && crowd.equippedTownActorsPeak<2)
      reasons.push('eligible native town crowd has fewer than two proven equipped 3D NPCs in the same frame');
  }
  for(const key of report.requiredPaths??[])if(paths[key]!=='verified')reasons.push('required path unavailable: '+key);
  return {scope:cold?'cold route with end-of-route scene census':'sampled route and camera',status:reasons.length?'incomplete':'verified',camera,paths,crowd,reasons};
}

