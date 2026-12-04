// Record color program commands only after the timing window. Track outside writers too:
// a shadow or UI pass may change a texture unit, active program or VAO between two buildings.
export async function verifyColorState({ frames = 4 } = {}) {
  const r = window.__renderer,
    gl = r.gl;
  const [{ spherePlanes, sphereInPlanes }, { multiply }, { billboardKey }] = await Promise.all([
    import('/src/render/bounds.js'),
    import('/src/world/mat4.js'),
    import('/src/render/billboardKey.js'),
  ]);
  const geo = {
    placements: 0,
    groups: 0,
    outsideGroups: 0,
    submittedGroups: 0,
    submittedOutside: 0,
    submittedTriangles: 0,
    outsideTriangles: 0,
    omittedOutside: 0,
    omittedVisible: 0,
    missingMaterials: 0,
    unmatchedDraws: 0,
    duplicateDraws: 0,
  };
  const cameraUniforms = { reads: 0, projectionWrites: 0, viewWrites: 0, differingPlacements: 0 };
  const pixelTargets = { drawTargetChanges: 0, resolveDraws: 0, resolveScissorPixels: 0 };
  const resolvePrograms = new Map();
  function isPixelResolve(program) {
    if (!program) return false;
    if (!resolvePrograms.has(program)) {
      const uniforms = ['uMinCoverage', 'uSub', 'uDepth'];
      resolvePrograms.set(program, uniforms.every(name => gl.getUniformLocation(program, name) !== null));
    }
    return resolvePrograms.get(program);
  }
  let drawTarget = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
  let scissor = gl.getParameter(gl.SCISSOR_BOX);
  let projection,
    view,
    cameraDirty = true,
    readFrame;
  function colorCamera() {
    if (cameraDirty || readFrame !== window.__frame) {
      projection = gl.getUniform(r.program, r.uProj);
      view = gl.getUniform(r.program, r.uView);
      if (projection?.length !== 16 || view?.length !== 16) throw Error('World color camera uniforms unavailable');
      cameraUniforms.reads++;
      cameraDirty = false;
      readFrame = window.__frame;
    }
    if (!sameValue(projection, r._proj ?? []) || !sameValue(view, r._view ?? [])) cameraUniforms.differingPlacements++;
    return multiply(projection, view);
  }
  const billboardProof = { checked: 0, ambiguous: 0, unmatched: 0, mismatches: 0, materials: {} };
  let bbGroups = null,
    modelPlanes = null,
    submitted = null;
  const textureIds = new WeakMap();
  let nextTexture = 1;
  function texId(t) {
    if (!t) return 0;
    if (!textureIds.has(t)) textureIds.set(t, nextTexture++);
    return textureIds.get(t);
  }
  function visible(sm) {
    const b = sm._bounds;
    return !b || b[3] < 0 || sphereInPlanes(modelPlanes, b[0], b[1], b[2], b[3]);
  }
  const names = new Map(),
    rows = {},
    restore = [],
    boundTextures = new Map(),
    uniforms = new Map();
  const fieldNames = new Map(),
    ranges = new WeakMap();
  const issues = [],
    meshProof = { checked: 0, mismatches: 0, unknownTextures: 0 };
  const props = [
    'program',
    'charProgram',
    'bbProgram',
    'terrainProgram',
    'waterSurfaceProgram',
    'waterSurfaceProgramLane',
    'waterProgram',
    'decalProgram',
  ];
  for (const key of props) if (r[key]) names.set(r[key], key);
  for (const [k, v] of Object.entries(r)) {
    if (v instanceof WebGLUniformLocation) fieldNames.set(v, k);
    else if (v && Object.getPrototypeOf(v) === Object.prototype && /Loc|Uniform/i.test(k)) {
      for (const [name, loc] of Object.entries(v))
        if (loc instanceof WebGLUniformLocation) fieldNames.set(loc, k + '.' + name);
    }
  }
  let prog = gl.getParameter(gl.CURRENT_PROGRAM),
    unit = gl.getParameter(gl.ACTIVE_TEXTURE) - gl.TEXTURE0;
  let vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING),
    currentMesh = null;
  for (const u of [0, 1]) {
    gl.activeTexture(gl.TEXTURE0 + u);
    boundTextures.set(u + ':' + gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D));
  }
  gl.activeTexture(gl.TEXTURE0 + unit);
  function wrap(owner, k, fn) {
    const original = owner[k],
      desc = Object.getOwnPropertyDescriptor(owner, k);
    if (typeof original !== 'function') return;
    Object.defineProperty(owner, k, { configurable: true, writable: true, value: fn(original) });
    restore.push(() => {
      if (desc) Object.defineProperty(owner, k, desc);
      else delete owner[k];
    });
  }
  function row(p) {
    const name = names.get(p);
    if (!name) return null;
    return (rows[name] ??= { draws: 0, commands: {}, textureUnits: {}, uniforms: {} });
  }
  function count(group, key, same) {
    const stat = (group[key] ??= { calls: 0, unchanged: 0 });
    stat.calls++;
    if (same) stat.unchanged++;
  }
  const sameValue = (a, b) => a?.length === b.length && b.every((v, i) => Object.is(v, a[i]));
  function checkMesh(mode, count_, type, offset) {
    if (!currentMesh || prog !== r.program || mode !== gl.TRIANGLES || type !== gl.UNSIGNED_INT) return;
    const m = currentMesh;
    let byOffset = ranges.get(m);
    if (!byOffset) {
      byOffset = new Map(m.subMeshes.filter((sm) => sm.primitiveCount > 0).map((sm) => [4 * sm.startIndex, sm]));
      ranges.set(m, byOffset);
    }
    const sm = byOffset.get(offset);
    if (!sm || sm.primitiveCount * 3 !== count_) {
      if (submitted) geo.unmatchedDraws++;
      return;
    }
    if (modelPlanes) {
      if (submitted.has(sm)) geo.duplicateDraws++;
      submitted.add(sm);
      geo.submittedGroups++;
      geo.submittedTriangles += count_ / 3;
      if (!visible(sm)) {
        geo.submittedOutside++;
        geo.outsideTriangles += count_ / 3;
      }
    }
    const actual = boundTextures.get('0:' + gl.TEXTURE_2D),
      emission = boundTextures.get('1:' + gl.TEXTURE_2D);
    if (!sm._evTex || !sm._evEmis) {
      meshProof.unknownTextures++;
      return;
    }
    meshProof.checked++;
    if (vao !== m.vao || actual !== sm._evTex || emission !== sm._evEmis) {
      meshProof.mismatches++;
      if (issues.length < 5)
        issues.push({
          offset,
          count: count_,
          archive: sm.textureArchive,
          record: sm.textureRecord,
          vao: vao === m.vao,
          albedo: actual === sm._evTex,
          emission: emission === sm._evEmis,
        });
    }
  }
  try {
    wrap(
      r,
      'drawBillboards',
      (orig) =>
        function (batches, ...tail) {
          const old = bbGroups;
          bbGroups = new Map();
          for (const b of batches) {
            if (!b.vao || b.castOnly) continue;
            let list = bbGroups.get(b.vao);
            if (!list) bbGroups.set(b.vao, (list = []));
            list.push(b);
          }
          try {
            return orig.call(this, batches, ...tail);
          } finally {
            bbGroups = old;
          }
        },
    );
    wrap(
      r,
      '_drawMeshBundle',
      (orig) =>
        function (mesh, mat, remap, wire, ...tail) {
          const old = currentMesh,
            priorPlanes = modelPlanes,
            priorSubmitted = submitted;
          currentMesh = wire ? null : mesh;
          modelPlanes = null;
          submitted = null;
          if (currentMesh?.vao && currentMesh.staticShadowBounds && !mesh.cullWorldSubMeshes && mat) {
            modelPlanes = spherePlanes(multiply(colorCamera(), mat));
            submitted = new Set();
            geo.placements++;
            for (const sm of mesh.subMeshes) {
              geo.groups++;
              if (!visible(sm)) geo.outsideGroups++;
            }
          }
          try {
            const result = orig.call(this, mesh, mat, remap, wire, ...tail);
            if (submitted) {
              for (const sm of mesh.subMeshes) {
                if (sm.primitiveCount <= 0 || submitted.has(sm)) continue;
                const key = sm.textureArchive + '_' + sm.textureRecord;
                const resolved = remap?.has(key) ? remap.get(key) : key;
                const ready =
                  (sm._evGen === r._texGen && sm._evRemap === remap && sm._evTex) ||
                  r.textures.has(resolved + '#opaque') ||
                  r.textures.has(resolved);
                if (!ready) geo.missingMaterials++;
                else if (!visible(sm)) geo.omittedOutside++;
                else {
                  geo.omittedVisible++;
                  if (issues.length < 5)
                    issues.push({
                      omittedVisible: key,
                      startIndex: sm.startIndex,
                      count: sm.primitiveCount * 3,
                      placement: Array.from(mat).slice(12, 15),
                    });
                }
              }
            }
            return result;
          } finally {
            currentMesh = old;
            modelPlanes = priorPlanes;
            submitted = priorSubmitted;
          }
        },
    );
    wrap(gl, 'bindFramebuffer', orig => function(target, fb) {
      if (target === gl.FRAMEBUFFER || target === gl.DRAW_FRAMEBUFFER) {
        if (drawTarget !== fb) pixelTargets.drawTargetChanges++;
        drawTarget = fb;
      }
      return orig.call(this, target, fb);
    });
    wrap(gl, 'scissor', orig => function(x, y, width, height) {
      scissor[2] = width;
      scissor[3] = height;
      return orig.call(this, x, y, width, height);
    });
    wrap(
      gl,
      'useProgram',
      (orig) =>
        function (p) {
          const dest = row(p);
          if (dest) count(dest.commands, 'useProgram', p === prog);
          prog = p;
          return orig.call(this, p);
        },
    );
    wrap(
      gl,
      'activeTexture',
      (orig) =>
        function (x) {
          const dest = row(prog),
            next = x - gl.TEXTURE0;
          if (dest) count(dest.commands, 'activeTexture', unit === next);
          unit = next;
          return orig.call(this, x);
        },
    );
    wrap(
      gl,
      'bindTexture',
      (orig) =>
        function (target, texture) {
          const dest = row(prog),
            key = unit + ':' + target,
            unchanged = boundTextures.has(key) && boundTextures.get(key) === texture;
          if (dest) {
            count(dest.commands, 'bindTexture', unchanged);
            count(dest.textureUnits, key, unchanged);
          }
          boundTextures.set(key, texture);
          return orig.call(this, target, texture);
        },
    );
    wrap(
      gl,
      'deleteTexture',
      (orig) =>
        function (texture) {
          if (texture) for (const [key, t] of boundTextures) if (t === texture) boundTextures.set(key, null);
          return orig.call(this, texture);
        },
    );
    wrap(
      gl,
      'bindVertexArray',
      (orig) =>
        function (v) {
          const dest = row(prog);
          if (dest) count(dest.commands, 'bindVertexArray', vao === v);
          vao = v;
          return orig.call(this, v);
        },
    );
    const setters = [
      'uniform1f',
      'uniform2f',
      'uniform3f',
      'uniform4f',
      'uniform1i',
      'uniform2i',
      'uniform3i',
      'uniform4i',
      'uniform1fv',
      'uniform2fv',
      'uniform3fv',
      'uniform4fv',
      'uniformMatrix3fv',
      'uniformMatrix4fv',
    ];
    for (const setter of setters)
      wrap(
        gl,
        setter,
        (orig) =>
          function (loc, ...args) {
            const dest = row(prog);
            if (dest && loc) {
              const vector = setter.endsWith('v'),
                matrix = setter.startsWith('uniformMatrix');
              const data = vector ? args[matrix ? 1 : 0] : args;
              const sliceFrom = vector ? (args[matrix ? 2 : 1] ?? 0) : 0;
              const len = vector ? args[matrix ? 3 : 2] || data.length - sliceFrom : data.length;
              let vals = null;
              if (len <= 16) vals = Array.from({ length: len }, (_, i) => data[sliceFrom + i]);
              const prev = uniforms.get(loc);
              const unchanged = vals !== null && prev?.setter === setter && sameValue(prev.vals, vals);
              count(dest.commands, 'uniform', unchanged);
              count(dest.uniforms, fieldNames.get(loc) ?? setter, unchanged);
              if (vals) uniforms.set(loc, { setter, vals });
              else uniforms.delete(loc);
            }
            const result = orig.call(this, loc, ...args);
            // beginFrame and the cropped pixel-world pass write these mesh uniforms. A later
            // mutation of the caller's matrix does not change the value held by the GL program.
            if (setter === 'uniformMatrix4fv' && prog === r.program && loc) {
              if (loc === r.uProj) {
                cameraUniforms.projectionWrites++;
                cameraDirty = true;
              } else if (loc === r.uView) {
                cameraUniforms.viewWrites++;
                cameraDirty = true;
              }
            }
            return result;
          },
      );
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])
      wrap(
        gl,
        k,
        (orig) =>
          function (...args) {
            const dest = row(prog);
            if (dest) dest.draws++;
            if (k === 'drawArrays' && args[0] === gl.TRIANGLES && isPixelResolve(prog)) {
              pixelTargets.resolveDraws++;
              pixelTargets.resolveScissorPixels += scissor[2] * scissor[3];
            }
            if (k === 'drawElements') {
              checkMesh(...args);
              if (prog === r.bbProgram && bbGroups) {
                const [mode, num, type, at] = args;
                const opts =
                  mode === gl.TRIANGLES && type === gl.UNSIGNED_INT
                    ? (bbGroups
                        .get(vao)
                        ?.filter((b) => at >= (b._ibOff | 0) && at + num * 4 <= (b._ibOff | 0) + b.indexCount * 4) ??
                      [])
                    : [];
                const items = opts.map((b) => {
                  const key = billboardKey(b);
                  return {
                    key,
                    albedo: r.textures.get(key),
                    emission: (!b.emissionOff && r.emissionTextures.get(key)) || r._blackTex,
                  };
                });
                const pick = items[0];
                if (!pick?.albedo) billboardProof.unmatched++;
                else if (items.some((i) => i.albedo !== pick.albedo || i.emission !== pick.emission))
                  billboardProof.ambiguous++;
                else {
                  const actual = boundTextures.get('0:' + gl.TEXTURE_2D),
                    glow = boundTextures.get('1:' + gl.TEXTURE_2D);
                  billboardProof.checked++;
                  const key = pick.key + '|' + texId(actual) + '|' + texId(glow);
                  billboardProof.materials[key] = (billboardProof.materials[key] ?? 0) + 1;
                  if (actual !== pick.albedo || glow !== pick.emission) {
                    billboardProof.mismatches++;
                    if (issues.length < 5)
                      issues.push({
                        billboard: pick.key,
                        albedo: actual === pick.albedo,
                        emission: glow === pick.emission,
                      });
                  }
                }
              }
            }
            return orig.apply(this, args);
          },
      );
    let last = window.__frame,
      seen = 0;
    await new Promise((resolve, reject) => {
      let request;
      const timer = setTimeout(() => {
        cancelAnimationFrame(request);
        reject(Error('Color sample stalled'));
      }, 20000);
      function tick() {
        if (window.__frame !== last) {
          if (window.__frame !== last + 1) {
            clearTimeout(timer);
            reject(Error('Color sample skipped a game frame'));
            return;
          }
          last = window.__frame;
          seen++;
        }
        if (seen >= frames) {
          clearTimeout(timer);
          resolve();
        } else request = requestAnimationFrame(tick);
      }
      request = requestAnimationFrame(tick);
    });
    return {
      frames: seen,
      scope: 'world color programs; first established values only for equality',
      rows,
      meshProof,
      billboardProof,
      staticMeshCoverage: geo,
      cameraUniforms,
      pixelTargets,
      issues,
    };
  } finally {
    for (const undo of restore.reverse()) undo();
  }
}
