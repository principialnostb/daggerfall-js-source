// Post-route proof in a live town. Each pair uses the same native NPC draw and pose.
export async function verifyCharacterTiles() {
  const { PeerBodies } = await import('/src/net/peer/peerBodies.js');
  const { getPref, setPref } = await import('/src/systems/uiPrefs.js');
  const normalRows = getPref('charPixelNpc'), testRows = 360;
  const shelf = 'dagger.ui.v1', savedShelf = localStorage.getItem(shelf);
  const renderer = window.__renderer, gl = renderer.gl;
  const meshes = new WeakMap(), restore = [];
  const first = window.__frame;
  let frame = -1, actors = [], best = [], pixelLayerDraws = 0;
  let fbo, color, depth, width, height, measured = null;
  function wrap(target, name, make) {
    const own = Object.getOwnPropertyDescriptor(target, name);
    const original = target[name];
    target[name] = make(original);
    restore.push(() => { if (own) Object.defineProperty(target, name, own); else delete target[name]; });
  }
  function attach(w, h) {
    fbo ??= gl.createFramebuffer();
    color ??= gl.createRenderbuffer();
    depth ??= gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    if (width === w && height === h) return;
    const previous = gl.getParameter(gl.RENDERBUFFER_BINDING);
    try {
      for (const [buffer, format, attachment] of [
        [color, gl.RGBA8, gl.COLOR_ATTACHMENT0], [depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
      ]) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
        gl.renderbufferStorage(gl.RENDERBUFFER, format, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
      }
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('NPC check framebuffer incomplete');
      width = w; height = h;
    } finally { gl.bindRenderbuffer(gl.RENDERBUFFER, previous); }
  }
  function compare(draw, args, scissor, viewport, drawFbo) {
    const readFbo = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const shadowRecords = renderer._shadows;
    const ownRecord = shadowRecords && Object.getOwnPropertyDescriptor(shadowRecords, 'recordCharacter');
    const [x, y, w, h] = scissor;
    function capture(reference) {
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
      if (reference) renderer._cFrameStamp = -1;
      const counts = { uniforms: 0, draws: 0 };
      measured = counts;
      try { draw.apply(renderer, args); } finally { measured = null; }
      const pixels = new Uint8Array(w * h * 4);
      gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return { counts, pixels };
    }
    try {
      attach(viewport[0] + viewport[2], viewport[1] + viewport[3]);
      if (shadowRecords) shadowRecords.recordCharacter = () => {};
      // Read the naturally inherited program state before the forced reference resets it.
      const current = capture(false), reference = capture(true);
      let visible = 0, difference = 0;
      for (let i = 0; i < reference.pixels.length; i += 4) {
        if (reference.pixels[i + 3]) visible++;
        if (reference.pixels[i] !== current.pixels[i] || reference.pixels[i+1] !== current.pixels[i+1] ||
            reference.pixels[i+2] !== current.pixels[i+2] || reference.pixels[i+3] !== current.pixels[i+3]) difference++;
      }
      return { width: w, height: h, visible, difference, current: current.counts, reference: reference.counts };
    } finally {
      if (shadowRecords) {
        if (ownRecord) Object.defineProperty(shadowRecords, 'recordCharacter', ownRecord);
        else delete shadowRecords.recordCharacter;
      }
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawFbo);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFbo);
    }
  }
  try {
    if (normalRows !== testRows) setPref('charPixelNpc', testRows);
    wrap(PeerBodies.prototype, 'sync', fn => function(peers, ...rest) {
      const result = fn.call(this, peers, ...rest);
      if (this.renderer === renderer) for (const peer of peers) {
        if (!/^npc:(folk|people|watch):/.test(peer.id)) continue;
        const mesh = this._bodies.get(peer.id)?.rig?.thirdMesh?.();
        if (mesh) meshes.set(mesh, peer.id);
      }
      return result;
    });
    const methods = new Set();
    for (let p = gl; p; p = Object.getPrototypeOf(p)) for (const name of Object.getOwnPropertyNames(p)) {
      if (/^uniform(?:[1-4]|Matrix)|^draw(?:Elements|Arrays)(?:Instanced)?$/.test(name)) methods.add(name);
    }
    for (const name of methods) wrap(gl, name, fn => function(...args) {
      if (measured) { if (name.startsWith('draw')) measured.draws++; else if (args[0] != null) measured.uniforms++; }
      return fn.apply(this, args);
    });
    return await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => finish(false), 4000);
      let done = false;
      function finish(passed) {
        done = true;
        clearTimeout(timeout);
        resolve({ passed, kind: 'native-npc-pixel-layer', ordinaryNpcRows: normalRows ?? 0,
          controlNpcRows: getPref('charPixelNpc'), phase: 'after-all-timings', frames: window.__frame - first,
          pixelLayerDraws, actors: passed || actors.length >= best.length ? actors : best });
      }
      wrap(renderer, 'drawCharacter', fn => function(...args) {
        const id = meshes.get(args[0]);
        if (done || !id || renderer._spriteDepth || renderer._studioDepth) return fn.apply(this, args);
        try {
          if (frame !== window.__frame) {
            if (actors.length > best.length) best = actors;
            frame = window.__frame; actors = [];
          }
          const drawFbo = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
          if (drawFbo && drawFbo !== renderer._frameFbo && gl.isEnabled(gl.SCISSOR_TEST) && !actors.some(a => a.id === id)) {
            pixelLayerDraws++;
            const row = compare(fn, args, gl.getParameter(gl.SCISSOR_BOX), gl.getParameter(gl.VIEWPORT), drawFbo);
            actors.push({ id, frame, ...row });
            if (row.difference || row.reference.draws !== row.current.draws) finish(false);
            else if (actors.filter(a => a.visible && a.current.draws).length >= 2 &&
                actors.some(a => a.visible && a.current.uniforms < a.reference.uniforms)) finish(true);
            else if (actors.length >= 3 || pixelLayerDraws >= 8) finish(false);
          }
        } catch (error) { clearTimeout(timeout); done = true; reject(error); }
        return fn.apply(this, args);
      });
    });
  } finally {
    for (const undo of restore.reverse()) undo();
    if (fbo) gl.deleteFramebuffer(fbo);
    if (depth) gl.deleteRenderbuffer(depth);
    if (color) gl.deleteRenderbuffer(color);
    if (normalRows !== testRows) {
      setPref('charPixelNpc', normalRows);
      if (savedShelf == null) localStorage.removeItem(shelf);
      else localStorage.setItem(shelf, savedShelf);
      if (getPref('charPixelNpc') !== normalRows || localStorage.getItem(shelf) !== savedShelf) throw Error('NPC detail setting did not restore');
    }
  }
}
