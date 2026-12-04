// Sample outside the FPS window. Wrappers time the browser call (including driver waits).
export async function sampleWorldCalls(frames) {
  const r = window.__renderer;
  const gl = r.gl;
  const counts = {};
  const restore = [];
  let pass = 'other';
  function wrap(obj, name, category) {
    const original = obj[name];
    const own = Object.hasOwn(obj,name);
    obj[name] = function (...args) {
      const outer = pass;
      if (obj === r) pass = category(args);
      let key = pass;
      if (obj === gl) {
        key += '/' + name;
        if (name === 'getParameter' || name === 'isEnabled') key += '/' + args[0];
      }
      const row = counts[key] ??= { calls:0, ms:0 };
      if (obj === gl && (name === 'bufferData' || name === 'bufferSubData')) {
        const sub = name === 'bufferSubData';
        const data = args[sub ? 2 : 1];
        if (typeof data === 'number') row.allocatedBytes = (row.allocatedBytes ?? 0) + data;
        else if (data) {
          const element = data.BYTES_PER_ELEMENT ?? 1;
          const offset = args[3] ?? 0;
          const bytes = args[4] ? args[4] * element : data.byteLength - offset * element;
          row.sourceBytes = (row.sourceBytes ?? 0) + bytes;
        }
      }
      const start = performance.now();
      try { return original.apply(this,args); }
      finally {
        row.calls++;
        row.ms += performance.now() - start;
        pass = outer;
      }
    };
    restore.push(() => { if (own) obj[name]=original; else delete obj[name]; });
  }
  try {
    for (const name of ['drawBillboards','drawCharacter','drawMesh']) {
      wrap(r,name,args => name==='drawMesh' ? name+'/'+(args[0]?.pixelKind ?? 'environment') : name);
    }
    for (const name of ['getParameter','isEnabled','drawArrays','drawElements','drawElementsInstanced','drawArraysInstanced','bufferData','bufferSubData','texImage2D','texSubImage2D','clear','bindFramebuffer']) wrap(gl,name);
    const start=window.__frame;
    await new Promise((resolve,reject)=>{
      let id;
      const timer = setTimeout(() => {
        cancelAnimationFrame(id);
        reject(Error('World census stalled'));
      }, 30000);
      const tick = () => {
        if (window.__frame - start >= frames) {
          clearTimeout(timer);
          resolve();
        } else id = requestAnimationFrame(tick);
      };
      id=requestAnimationFrame(tick);
    });
    return {frames:window.__frame-start, counts};
  } finally { for (const undo of restore.reverse()) undo(); }
}

// At entry to each translucent pixel write-back, compare the values about to
// be restored with the six values the previous implementation read here.
export async function verifyShellState(frames) {
  const r = window.__renderer, gl = r.gl;
  const original = gl.enable, own = Object.hasOwn(gl,'enable');
  let checked = 0, mismatches = 0;
  let destinations = 0;
  const world = r.withWorldFixtureDestination;
  const ownWorld = Object.hasOwn(r,'withWorldFixtureDestination');
  if (world) r.withWorldFixtureDestination = function(draw) {
    return world.call(this, () => {
      const target = this._worldFixtureDestination;
      const viewport = gl.getParameter(gl.VIEWPORT);
      destinations++;
      if (target.framebuffer !== gl.getParameter(gl.FRAMEBUFFER_BINDING) ||
          viewport.some((v,i) => v !== target.viewport[i])) mismatches++;
      return draw();
    });
  };
  const keys = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA];
  gl.enable = function (cap) {
    const saved = r._fixturePixelTarget?.blendState;
    if (cap === gl.BLEND && saved) {
      checked++;
      if (saved.enabled !== gl.isEnabled(gl.BLEND) || saved.depthMask !== gl.getParameter(gl.DEPTH_WRITEMASK)
        || keys.some((key,i) => saved.factors[i] !== gl.getParameter(key))) mismatches++;
    }
    return original.call(this,cap);
  };
  try {
    const start = window.__frame;
    await new Promise((resolve,reject) => {
      let id;
      const timer = setTimeout(() => {
        cancelAnimationFrame(id);
        reject(Error('Shell verification stalled'));
      }, 30000);
      const tick = () => {
        if (window.__frame - start >= frames) {
          clearTimeout(timer);
          resolve();
        } else id = requestAnimationFrame(tick);
      };
      id=requestAnimationFrame(tick);
    });
    return {checked,mismatches,destinations};
  } finally {
    if (own) gl.enable=original; else delete gl.enable;
    if (ownWorld) r.withWorldFixtureDestination=world; else delete r.withWorldFixtureDestination;
  }
}
