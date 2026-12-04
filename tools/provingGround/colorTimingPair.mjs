import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Serve the reference under the renderer's normal directory, so relative imports resolve to the
// exact same dependencies as the client. Only the two selected methods run from this snapshot.
export async function measureColorPair(page, referenceFile, cameras, view, angle, report, save) {
  const source = await readFile(referenceFile, 'utf8');
  const sha256 = createHash('sha256').update(source).digest('hex');
  const url = '/src/render/__perf_color_reference_' + sha256 + '.js';
  const pattern = '**' + url;
  const serve = (route) => route.fulfill({ contentType: 'application/javascript', body: source });
  await page.route(pattern, serve);
  const pair = (report.colorTimingPair = { referenceFile, sha256, msSign: 'current minus reference', cameras: {} });
  try {
    for (const camera of cameras) {
      await view(camera, angle);
      const expectedMode = report.scene === 'dungeon' ? 'dungeon' : 'exterior';
      const sample = await page.evaluate(sampleColorPair, { url, camera, expectedMode });
      pair.cameras[camera] = sample;
      await save();
      if (sample.controlErrors.length)
        throw Error('Color timing control failed for ' + camera + ': ' + sample.controlErrors.join(', '));
    }
  } finally {
    await page.unroute(pattern, serve);
  }
}

// The browser executes this function with a real renderer. The route timings and EMC validation
// finish separately. The group timer measures inclusive JS wall time once for nested calls.
export async function sampleColorPair({ url, camera, expectedMode, keep = 12, settle = 3 }) {
  const ref = (await import(url)).Renderer.prototype;
  const r = window.__renderer;
  const methods = ['drawBillboards', '_drawMeshBundle'];
  const live = methods.map((name) => r[name]);
  const old = methods.map((name) => ref[name]);
  const descriptors = methods.map((name) => Object.getOwnPropertyDescriptor(r, name));
  const changed = methods.filter((_, i) => String(live[i]) !== String(old[i]));
  if (!changed.length || old.some((fn) => typeof fn !== 'function'))
    throw Error('Expected different callable reference color methods');
  let active = live,
    depth = 0,
    totals;
  const makeTotals = () => ({
    groupMs: 0,
    billboardCalls: 0,
    meshCalls: 0,
    billboardInputs: 0,
    staticMaterialInputs: 0,
    dungeonMeshDraws: 0,
  });
  const rows = [],
    values = [
      'gapMs',
      'groupMs',
      'draws',
      'binds',
      'shadowDraws',
      'meshCalls',
      'billboardCalls',
      'billboardInputs',
      'staticMaterialInputs',
      'dungeonMeshDraws',
    ];
  function composition() {
    const a = window.__perfArm,
      s = a.status(),
      m = a.thirdMesh(),
      v = r._view;
    const mode = window.__mode?.();
    const raw = mode === 'dungeon' ? window.__dungeon?.() : null;
    const dungeon = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return {
      mode,
      dungeonExits: dungeon?.exits?.length ?? null,
      ready: a.ready(),
      camera: s.viewMode,
      pixel: window.__currentPixel(),
      pos: Array.from(window.__player.pos),
      forward: [-v[2], -v[6], -v[10]],
      size: [r.gl.drawingBufferWidth, r.gl.drawingBufferHeight],
      program: r._worldSet?.key ?? r._lane?.key,
      cells: window.__builtCount?.(),
      streamIdle: window.__streamIdle?.(),
      skin: m?.skin ? (m.skinIndexed ? 'indexed' : 'expanded') : null,
      worn: s.worn.map((x) => [x.label, x.dressed?.length ?? 0]),
    };
  }
  const controlErrors = new Set();
  let previousFrame = window.__frame,
    lastTick;
  async function nextFrame() {
    return new Promise((resolve, reject) => {
      let handle;
      const timeout = setTimeout(() => {
        cancelAnimationFrame(handle);
        reject(Error('Color timing frame stalled'));
      }, 15000);
      function tick(now) {
        const f = window.__frame;
        if (previousFrame === f) {
          handle = requestAnimationFrame(tick);
          return;
        }
        clearTimeout(timeout);
        if (f !== previousFrame + 1 || document.hidden) {
          reject(Error('Color timing frame skipped or document hidden'));
          return;
        }
        previousFrame = f;
        const gapMs = lastTick == null ? null : now - lastTick;
        lastTick = now;
        resolve(gapMs);
      }
      handle = requestAnimationFrame(tick);
    });
  }
  function assess(a, b) {
    for (const k of ['mode', 'camera', 'pixel', 'size', 'program', 'cells', 'skin', 'worn', 'dungeonExits']) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) controlErrors.add('changed ' + k);
    }
    if (b.mode !== expectedMode) controlErrors.add('unexpected scene mode: ' + b.mode);
    if (expectedMode === 'dungeon') {
      // __streamIdle tracks exterior map pixels. The dungeon host publishes its own built context and exit doors.
      if (!(b.dungeonExits > 0)) controlErrors.add('dungeon context or exits unavailable');
    } else if (!b.streamIdle) controlErrors.add('exterior streaming not settled');
    if (!b.ready || b.camera !== camera || !b.worn.length || b.worn.some((x) => x[1] === 0))
      controlErrors.add('camera or armour unavailable');
    if (a.pos.some((v, i) => Math.abs(v - b.pos[i]) > 0.05)) controlErrors.add('player moved');
    if (a.forward.some((v, i) => Math.abs(v - b.forward[i]) > 0.01)) controlErrors.add('camera turned');
  }
  const sequences = ['reference', 'current', 'current', 'reference', 'current', 'reference', 'reference', 'current'];
  function summarize(frames) {
    const result = {};
    for (const key of values) result[key] = frames.reduce((s, f) => s + f[key], 0) / frames.length;
    const gaps = frames.map((f) => f.gapMs).sort((a, b) => a - b);
    result.fps = 1000 / result.gapMs;
    result.p95 = gaps[Math.ceil(0.95 * gaps.length) - 1];
    result.over33 = gaps.filter((n) => n > 1000 / 30).length;
    result.over50 = gaps.filter((n) => n > 50).length;
    return result;
  }
  try {
    totals = makeTotals();
    for (const [i, name] of methods.entries()) {
      Object.defineProperty(r, name, {
        configurable: true,
        writable: true,
        value: function (...args) {
          if (i === 0) {
            totals.billboardCalls++;
            totals.billboardInputs += args[0].length;
          } else {
            totals.meshCalls++;
            const m = args[0];
            if (m?.staticShadowBounds && !m.cullWorldSubMeshes && !args[3])
              totals.staticMaterialInputs += m.subMeshes.length;
          }
          const dungeonMesh =
            expectedMode === 'dungeon' && i === 1 && args[0]?.vao && args[0].subMeshes?.length && args[1] && !args[3];
          const drawsBefore = dungeonMesh ? r.stats.draws : 0;
          const outer = depth++ === 0,
            start = outer ? performance.now() : 0;
          try {
            return active[i].apply(this, args);
          } finally {
            if (dungeonMesh) totals.dungeonMeshDraws += r.stats.draws - drawsBefore;
            depth--;
            if (outer) totals.groupMs += performance.now() - start;
          }
        },
      });
    }
    for (const impl of [old, live]) {
      active = impl;
      for (let i = 0; i < 6; i++) await nextFrame();
    }
    const initial = composition();
    assess(initial, initial);
    for (const variant of sequences) {
      active = variant === 'current' ? live : old;
      for (let i = 0; i < settle; i++) await nextFrame();
      const start = composition(),
        frames = [];
      for (let i = 0; i < keep; i++) {
        totals = makeTotals();
        const gapMs = await nextFrame(),
          s = r.stats;
        frames.push({ gapMs, ...totals, draws: s.draws, binds: s.texBinds, shadowDraws: s.shadowDraws });
      }
      const end = composition();
      assess(initial, start);
      assess(initial, end);
      rows.push({ variant, start, end, frames, mean: summarize(frames) });
    }
    const comparison = [];
    for (let i = 0; i < rows.length; i += 2) {
      const current = rows[i + (rows[i].variant === 'current' ? 0 : 1)].mean;
      const reference = rows[i + (rows[i].variant === 'reference' ? 0 : 1)].mean;
      const delta = Object.fromEntries(values.map((k) => [k, current[k] - reference[k]]));
      comparison.push(delta);
    }
    const signed = {};
    for (const key of values) {
      const d = comparison.map((p) => p[key]);
      signed[key] = { min: Math.min(...d), mean: d.reduce((s, v) => s + v, 0) / d.length, max: Math.max(...d) };
    }
    const means = Object.fromEntries(
      ['reference', 'current'].map((v) => [v, summarize(rows.filter((x) => x.variant === v).flatMap((x) => x.frames))]),
    );
    if (rows.some((row) => row.mean.billboardCalls <= 0 || row.mean.meshCalls <= 0 || row.mean.groupMs <= 0))
      controlErrors.add('missing color methods');
    if (expectedMode === 'dungeon' && rows.some((block) => block.frames.some((f) => f.dungeonMeshDraws <= 0)))
      controlErrors.add('missing native dungeon mesh draws');
    return {
      changed,
      expectedMode,
      keep,
      settle,
      order: sequences,
      controlErrors: [...controlErrors],
      rows,
      comparison,
      signed,
      means,
    };
  } finally {
    for (const [i, name] of methods.entries()) {
      if (descriptors[i]) Object.defineProperty(r, name, descriptors[i]);
      else delete r[name];
    }
  }
}
