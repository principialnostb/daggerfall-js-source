// Run inside the isolated performance page. CPU zone boundaries belong to the existing
// CPU meter. Only the GPU's world spans get timer queries, and results retain their issue frame.
export async function installReturnFrameProfile() {
  const [{PeerBodies}, {frameSampleAt}] = await Promise.all([
    import('/src/net/peer/peerBodies.js'), import('/src/systems/frameClock.js'),
  ]);
  const renderer = window.__renderer, meter = renderer?._perf, gl = renderer?.gl;
  if (!meter?.cpu || meter.zones) throw Error('--return-frame-profile needs --perf-clock cpu');
  if (window.__returnFrameProfile) throw Error('Return frame profile already active');
  const ext = meter.ext, pending = [], free = [], rows = [], undo = [];
  let active = null, current = null, finished = false, disjoints = 0;
  const packet = () => ({cpuMs:{}, npcSyncMs:0, npcDrawMs:0, worldGpuMs:0, submitted:0, resolved:0, missing:0});
  const add = (out, key, ms) => { out[key] = (out[key] ?? 0) + ms; };
  function wrap(object, name, make) {
    const original = object[name], descriptor = Object.getOwnPropertyDescriptor(object,name);
    if (typeof original !== 'function') throw Error('Missing frame-profile hook '+name);
    const wrapped = make(original);
    Object.defineProperty(object,name,{configurable:true,writable:true,value:wrapped});
    undo.push(() => {
      if (object[name] !== wrapped) return;
      if (descriptor) Object.defineProperty(object,name,descriptor); else delete object[name];
    });
  }
  function drain() {
    if (!ext || !pending.length) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      disjoints++;
      for (const {q,row} of pending) { row.missing++; gl.deleteQuery(q); }
      pending.length=0;
      return;
    }
    while (pending.length) {
      const {q,row}=pending[0];
      if (!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)) break;
      row.worldGpuMs += gl.getQueryParameter(q,gl.QUERY_RESULT) / 1e6;
      row.resolved++;
      free.push(q);
      pending.shift();
    }
  }
  function closeGpu() {
    if (!active) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    pending.push(active); active=null;
  }
  function markGpu(name) {
    closeGpu();
    if (!ext || !current || name !== 'world') return;
    current.submitted++;
    // A backlogged driver must never make the sampler wait or accumulate queries.
    if (pending.length>=48) { current.missing++; return; }
    const q = free.pop() ?? gl.createQuery();
    if (!q) { current.missing++; return; }
    gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
    active={q,row:current};
  }
  function start() {
    if (current) throw Error('Return profile started twice');
    current=packet();
    wrap(meter,'_cpuClose',original => function(...args) {
      const label=this.cpuOpen?.[0], before=label ? this.cpuZones.get(label) ?? 0 : 0;
      const result=original.apply(this,args);
      if (current && label) add(current.cpuMs,label,this.cpuZones.get(label)-before);
      return result;
    });
    wrap(meter,'addCpu',original => function(name,ms) {
      if (current && ms>0) add(current.cpuMs,name,ms);
      return original.call(this,name,ms);
    });
    if (ext) {
      wrap(meter,'mark',original => function(name) { markGpu(name); return original.call(this,name); });
      wrap(meter,'stop',original => function() { closeGpu(); return original.call(this); });
    }
    for (const [name,counter] of [['sync','npcSyncMs'],['draw','npcDrawMs']]) {
      wrap(PeerBodies.prototype,name,original => function(...args) {
        if (!current || this.renderer!==renderer || !this._buildInRange) return original.apply(this,args);
        const row=current, begin=performance.now();
        try { return original.apply(this,args); } finally { row[counter]+=performance.now()-begin; }
      });
    }
  }
  function take(phase,frame,raf,gapMs) {
    if (!current) return;
    rows.push(Object.assign(current,{phase,frame,raf,observedAt:performance.now(),gapMs,script:frameSampleAt(raf),
      scriptOpeningGap:frameSampleAt(raf-gapMs)}));
    current=packet();
    drain();
  }
  function stop() {
    if (finished) return;
    finished=true;
    closeGpu();
    for (const restore of undo.reverse()) restore();
    current=null;
  }
  function finish() {
    stop();
    try {
      // Late queries are marked missing so the end-of-walk decode checkpoint is never delayed.
      drain();
      return {gpuTimer:!!ext, disjointEvents:disjoints, rows};
    } finally {
      for(const {q,row} of pending) { row.missing++; gl.deleteQuery(q); }
      for(const q of free) gl.deleteQuery(q);
      delete window.__returnFrameProfile;
    }
  }
  window.__returnFrameProfile={start,take,stop,finish};
}
