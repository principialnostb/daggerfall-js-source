import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export async function installFlatPair(page, referenceFile, candidateFile) {
  async function serve(file, variant) {
    const source = await readFile(file, 'utf8');
    const url = '/src/render/__perf_' + variant + '_renderer.js';
    await page.route('**' + url, route => route.fulfill({contentType:'application/javascript',body:source}));
    return { url, file, sha256: createHash('sha256').update(source).digest('hex') };
  }
  const reference = await serve(referenceFile, 'reference');
  const candidate = candidateFile ? await serve(candidateFile, 'candidate') : null;
  await page.evaluate(async ([referenceUrl, candidateUrl]) => {
    const renderer = window.__renderer;
    const live = renderer.drawBillboards;
    const original = (await import(referenceUrl)).Renderer.prototype.drawBillboards;
    const current = candidateUrl ? (await import(candidateUrl)).Renderer.prototype.drawBillboards : live;
    const passes = { current, reference:original, live };
    window.__perfSetFlatPass = variant => { renderer.drawBillboards = passes[variant]; };
  }, [reference.url, candidate?.url]);
  return { reference, candidate };
}

// Executed in the page, outside the timed window. The outer total includes
// the mesh replacements and instanced trees drawn inside drawBillboards.
export async function sampleFlatPass(frameCount) {
  const r = window.__renderer;
  const counters = {};
  const restore = [];
  const records = {};
  const ranges = new WeakMap();
  let depth = 0;
  function wrap(name) {
    const original = r[name];
    const own = Object.hasOwn(r, name);
    counters[name] = { calls:0, draws:0, binds:0, ms:0 };
    r[name] = function (...args) {
      const outer = name === 'drawBillboards';
      if (!outer && !depth) return original.apply(this,args);
      if (outer) for (const b of args[0]) {
        if (!b.vao) continue;
        let offsets = ranges.get(b.vao);
        if (!offsets) ranges.set(b.vao, offsets = new Map());
        offsets.set(b._ibOff | 0, b);
      }
      const draws = r.stats.draws, binds = r.stats.texBinds, start = performance.now();
      if (outer) depth++;
      try { return original.apply(this,args); }
      finally {
        if (outer) depth--;
        const counter = counters[name];
        counter.calls++;
        counter.draws += r.stats.draws-draws;
        counter.binds += r.stats.texBinds-binds;
        counter.ms += performance.now()-start;
      }
    };
    restore.push(() => { if (own) r[name] = original; else delete r[name]; });
  }
  const startFrame = window.__frame;
  try {
    const gl = r.gl, originalDraw = gl.drawElements;
    const own = Object.hasOwn(gl,'drawElements');
    gl.drawElements = function(mode,count,type,offset) {
      const batch = depth && ranges.get(r._lastVao)?.get(offset);
      if (batch && count === batch.indexCount) {
        const record = batch.archive+'_'+batch.record;
        const stats = records[record] ??= {draws:0,quads:0};
        stats.draws++;
        stats.quads += count/6;
      }
      return originalDraw.call(this,mode,count,type,offset);
    };
    restore.push(()=>{if(own) gl.drawElements=originalDraw; else delete gl.drawElements;});
    for (const name of ['drawBillboards','_drawMeshBundle','_drawLowPolyTrees']) wrap(name);
    await new Promise((resolve,reject) => {
      let handle;
      const timer = setTimeout(() => { cancelAnimationFrame(handle); reject(Error('Flat census stalled')); },30000);
      function tick() {
        if (window.__frame-startFrame >= frameCount) { clearTimeout(timer); resolve(); }
        else handle = requestAnimationFrame(tick);
      }
      handle = requestAnimationFrame(tick);
    });
    return { frames:window.__frame-startFrame, counters, records };
  } finally { for (const undo of restore) undo(); }
}
