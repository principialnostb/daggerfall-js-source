// Browser-side reduction keeps shader text, texture data and Spector's full trace out of Playwright.
async function captureSpectorFrame() {
  const gl = window.__renderer.gl;
  const spector = new window.SPECTOR.Spector();
  const frame = await new Promise((resolve, reject) => {
    const ok = spector.onCapture.add(value => { cleanup(); resolve(value); });
    const bad = spector.onError.add(message => { cleanup(); reject(Error(String(message))); });
    const timer = setTimeout(() => {
      cleanup();
      spector.stopCapture();
      reject(Error('Spector.js did not capture a frame in 15 seconds'));
    }, 15000);
    function cleanup() {
      clearTimeout(timer);
      spector.onCapture.remove(ok);
      spector.onError.remove(bad);
    }
    try { spector.captureCanvas(gl.canvas, 0, true, false); }
    catch (error) { cleanup(); reject(error); }
  });
  const draws = [], programs = new Map(), errors = [], totals = {};
  for (const command of frame.commands) {
    const { id, name, commandArguments: args } = command;
    if (name === 'getError' && command.result) errors.push({ id, result: command.result });
    if (!/^draw(Arrays|Elements)(Instanced(ANGLE)?)?$|^drawRangeElements$/.test(name)) continue;
    const range = name === 'drawRangeElements';
    const indexed = name.includes('Elements');
    const state = command.DrawCall?.programStatus;
    const program = state?.program?.__SPECTOR_Object_TAG?.id ?? null;
    if (program !== null && !programs.has(program)) {
      programs.set(program, { id: program, linked: state.LINK_STATUS, log: (state.infoLog || '').slice(0, 300) });
    }
    const count = args[range ? 3 : indexed ? 1 : 2];
    const offset = args[range ? 5 : indexed ? 3 : 1];
    const type = indexed ? args[range ? 4 : 2] : null;
    const instances = name.includes('Instanced') ? args[indexed ? 4 : 3] : 1;
    totals[name] = (totals[name] || 0) + 1;
    draws.push([id, name, program, args[0], count, type, offset, instances, ...(range ? [args[1], args[2]] : [])]);
  }
  if (!draws.length) throw Error('Spector.js captured no draws from the game canvas');
  return { quickCapture: true, commandCount: frame.commands.length, drawCount: draws.length,
    totals, errors, programs: [...programs.values()], columns: ['command', 'draw', 'program', 'mode', 'count',
      'indexType', 'firstVertexOrIndexByteOffset', 'instances', 'rangeStart?', 'rangeEnd?'], draws };
}

export async function captureLocalSpector(page, bundle) {
  if (typeof bundle !== 'string' || !bundle.trim()) throw Error('--spector-bundle needs a local bundle path');
  await page.addScriptTag({ path: bundle });
  let timer;
  try {
    return await Promise.race([page.evaluate(captureSpectorFrame), new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Spector.js capture exceeded the 45-second host timeout')), 45000);
    })]);
  } finally { clearTimeout(timer); }
}
