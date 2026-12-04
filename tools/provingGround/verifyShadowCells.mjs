// Post-timing probe in the isolated browser. Sample the real pass after its record,
// material, size and frustum gates have chosen the indexed cell path.
export async function verifyShadowCells({ frames = 12, useCells = true } = {}) {
  const renderer = window.__renderer, pass = renderer?._shadows;
  const out = {frames:0, replays:0, indexedVisits:0, ambiguousVisits:0, meshes:0,
    referenceCellTests:0, nativeLeafRadiusReads:0,
    visibleCells:0, referenceDraws:0, actualDraws:0, culledCountDifferences:0, drawDifferences:0};
  out.projection={useProgramCalls:0, projectionUploads:0, uniqueProgramsPerReplaySum:0,
    uniqueDrawProgramsPerReplaySum:0, drawsChecked:0, mismatchedUploads:0, drawsWithoutCorrectProjection:0};
  if (!pass) return {...out, status:'no-shadow-pass'};
  const {spherePlanes, sphereInPlanes} = await import('/src/render/bounds.js');
  const seen = new Set(), available = new Set(), indexedMeshes = new Set();
  let largestBatch = 0;
  // A small exact snapshot lets the two CPU traversal kernels run alternately
  // on the same native planes without restarting the desktop or the game.
  const samples = new Map();
  function sampleInput(record, planes) {
    const cells = record.mesh.shadowCells, entry = record.staticSpheres;
    let sample = samples.get(entry);
    if (!sample) {
      if (samples.size >= 4 || cells.length > 2048) return;
      sample = {matrix:Array.from(record.matrix), origin:entry.origin, geometry:entry.geometry,
        spheres:Array.from(record.cellSpheres.subarray(0, cells.length * 4)),
        cells:cells.map(c => [c.startIndex,c.primitiveCount]), planes:[]};
      samples.set(entry,sample);
    }
    if (sample.planes.length >= 8 || sample.origin !== entry.origin || sample.geometry !== entry.geometry ||
        sample.matrix.some((v,i) => v !== record.matrix[i])) return;
    if (!sample.planes.some(p=>p.every((v,i)=>v===planes[i]))) sample.planes.push(Array.from(planes));
  }
  function override(owner, name, descriptor) {
    const previous = Object.getOwnPropertyDescriptor(owner, name);
    Object.defineProperty(owner, name, {configurable:true, ...descriptor});
    return () => { if (previous) Object.defineProperty(owner,name,previous); else delete owner[name]; };
  }
  function expected(record, planes, id, expectedCommands) {
    const cells=record.mesh.shadowCells, spheres=record.cellSpheres;
    let run=null, culled=0;
    for (let k=0;k<cells.length;k++) {
      const j=k*4;
      out.referenceCellTests++;
      if (!sphereInPlanes(planes,spheres[j],spheres[j+1],spheres[j+2],spheres[j+3])) { culled++; continue; }
      out.visibleCells++;
      const cell=cells[k], count=cell.primitiveCount*3, offset=cell.startIndex*4;
      if (run && run[1]+run[2]*4===offset) run[2]+=count;
      else { run=[id,offset,count]; expectedCommands.push(run); }
    }
    return culled;
  }

  const originalReplay=pass.replay, gl=pass.gl;
  let probeError = null;
  function sampleReplay(...args) {
    out.replays++;
    const [f,vp]=args, planes=args[9] ?? spherePlanes(vp);
    const owners=new Map(), repeats=new Set(), indexed=new Map();
    for (let i=0;i<this.count;i++) {
      const r=this.records[i], vao=r.mesh?.shadowVao;
      if (!vao) continue;
      available.add(vao);
      largestBatch = Math.max(largestBatch,r.mesh.shadowCells?.length ?? 0);
      if (owners.has(vao)) repeats.add(vao);
      else owners.set(vao,r);
    }
    const undo=[], commands=[], actual=[];
    let bound=null;
    try {
      for (const [vao,r] of owners) {
        const e=r.staticSpheres;
        if (!useCells || !e?.cellBlocks) continue;
        indexedMeshes.add(vao);
        if (repeats.has(vao)) { out.ambiguousVisits++; continue; }
        const blocks=e.cellBlocks;
        const id=indexed.size+1;
        indexed.set(vao,id);
        let visited=false, referenceCulled=0;
        undo.push(override(e,'cellBlocks',{get() {
          if (!visited) {
            visited=true;
            try {
              seen.add(vao); out.indexedVisits++; sampleInput(r,planes);
              referenceCulled=expected(r,planes,id,commands);
              // Count actual reads of the radius component by the native kernel.
              // Neither the independent reference walk nor fixture copying uses this proxy.
              const spheres=r.cellSpheres;
              const counted=new Proxy(spheres,{get(target,key) {
                if (typeof key==='string' && (Number(key)&3)===3 && String(Number(key))===key) out.nativeLeafRadiusReads++;
                const value=target[key];
                return typeof value==='function' ? value.bind(target) : value;
              }});
              undo.push(override(r,'cellSpheres',{value:counted}));
            } catch (error) { probeError ??= String(error); }
          }
          return blocks;
        }}));
        undo.push(()=>{
          if (visited && e.cellWork && e.cellWork.culled!==referenceCulled) out.culledCountDifferences++;
        });

      }
      const programOf=new Map(Object.values(this.programs).filter(p=>p?.p && p.proj).map(p=>[p.p,p]));
      const used=new Set(), drew=new Set(), valid=new Set();
      const stats=out.projection;
      let active=null;
      const use=gl.useProgram, upload=gl.uniformMatrix4fv;
      undo.push(override(gl,'useProgram',{value:function(program) {
        stats.useProgramCalls++; active=program; used.add(active);
        return use.call(this,program);
      }}));
      undo.push(override(gl,'uniformMatrix4fv',{value:function(location,transpose,values,offset=0) {
        const program=programOf.get(active);
        if (program && location===program.proj) {
          stats.projectionUploads++;
          let matches=!transpose && values.length>=offset+16;
          for (let i=0;matches && i<16;i++) matches=Object.is(Math.fround(values[offset+i]),Math.fround(vp[i]));
          if (matches) valid.add(active);
          else { valid.delete(active); stats.mismatchedUploads++; }
        }
        return upload.apply(this,arguments);
      }}));
      for (const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']) {
        const draw=gl[name];
        if (!draw) continue;
        undo.push(override(gl,name,{value:function(...args) {
          stats.drawsChecked++; drew.add(active);
          if (!valid.has(active)) stats.drawsWithoutCorrectProjection++;
          return draw.apply(this,args);
        }}));
      }
      undo.push(()=>{
        stats.uniqueProgramsPerReplaySum+=used.size;
        stats.uniqueDrawProgramsPerReplaySum+=drew.size;
      });

      if (indexed.size) {
        const bind=f.bindVao, draw=gl.drawElements;
        undo.push(override(f,'bindVao',{value:function(vao) { bound=vao; return bind.call(this,vao); }}));
        undo.push(override(gl,'drawElements',{value:function(mode,count,type,offset) {
          if (indexed.has(bound)) actual.push([indexed.get(bound),offset,count,mode,type]);
          return draw.call(this,mode,count,type,offset);
        }}));
      }
      return originalReplay.apply(this,args);
    } finally {
      for (let i=undo.length-1;i>=0;i--) undo[i]();
      out.referenceDraws+=commands.length; out.actualDraws+=actual.length;
      for (let i=0;i<Math.max(commands.length,actual.length);i++) {
        const a=actual[i], c=commands[i];
        if (!a || !c || c[0]!==a[0] || c[1]!==a[1] || c[2]!==a[2] || a[3]!==gl.TRIANGLES || a[4]!==gl.UNSIGNED_INT) out.drawDifferences++;
      }
    }
  }
  const restore=override(pass,'replay',{value:sampleReplay});
  try {
    for (let i=0;i<frames;i++) {
      await new Promise(resolve=>requestAnimationFrame(resolve));
      out.frames++;
    }
  } finally { restore(); }
  out.meshes=seen.size;
  if (probeError) throw Error(probeError);
  const status=out.projection.drawsWithoutCorrectProjection || out.projection.mismatchedUploads || out.culledCountDifferences || out.drawDifferences ? 'mismatch' : out.indexedVisits ? 'equivalent' : 'no-indexed-replay';
  return {...out,status,availableCellMeshes:available.size,availableIndexedMeshes:indexedMeshes.size,
    largestCellBatch:largestBatch,samples:[...samples.values()]};
}
