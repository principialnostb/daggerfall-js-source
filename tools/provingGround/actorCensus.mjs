// Installed only on the lab page. Zeroing the submitted vertex count keeps the
// camera, pose, palette upload, material setup and shadow pass running.
export function installActorControl() {
  const renderer = window.__renderer, gl = renderer.gl;
  const drawCharacter = renderer.drawCharacter, drawArrays = gl.drawArrays, drawElements = gl.drawElements;
  const drawArraysInstanced = gl.drawArraysInstanced, drawElementsInstanced = gl.drawElementsInstanced;
  let scope = null, mask = 'current', counts, inShadows = false;
  function reset() {
    counts = Object.fromEntries(['player','others','playerShadows'].map(key=>[key,{ submissions:0, vertices:0, draws:0 }]));
  }
  reset();
  const shadowRender = renderer._shadows.render;
  const record = renderer._shadows.recordCharacter;
  renderer._shadows.recordCharacter = function(mesh,...args) {
    if (mask !== 'reference' || !mesh?.posedShadowBox) return record.call(this,mesh,...args);
    const box = mesh.posedShadowBox;
    mesh.posedShadowBox = null;
    try { return record.call(this,mesh,...args); }
    finally { mesh.posedShadowBox = box; }
  };
  renderer._shadows.render = function(...args) {
    inShadows = true;
    try { return shadowRender.apply(this,args); }
    finally { inShadows = false; }
  };
  renderer.drawCharacter = function(mesh, ...args) {
    const enclosing = scope;
    scope = mesh === window.__perfArm.thirdMesh() ? 'player'
      : mesh.skin && mesh !== window.__perfArm.mesh() ? 'others' : null;
    if (scope) counts[scope].submissions++;
    try { return drawCharacter.call(this,mesh,...args); }
    finally { scope = enclosing; }
  };
  // vertices records submitted triangle corners on both paths, including repeated indices.
  function submittedCount(count, instances = 1) {
    const shadowVao = inShadows && window.__perfArm.thirdMesh()?.vao;
    const group = shadowVao && renderer._lastVao === shadowVao ? 'playerShadows' : scope;
    if (group) {
      counts[group].draws++;
      counts[group].vertices += count * instances;
    }
    return group === mask ? 0 : count;
  }
  gl.drawArrays = function(mode, first, count) {
    return drawArrays.call(this, mode, first, submittedCount(count));
  };
  gl.drawElements = function(mode, count, type, offset) {
    return drawElements.call(this, mode, submittedCount(count), type, offset);
  };
  gl.drawArraysInstanced = function(mode, first, count, instances) {
    return drawArraysInstanced.call(this, mode, first, submittedCount(count, instances), instances);
  };
  gl.drawElementsInstanced = function(mode, count, type, offset, instances) {
    return drawElementsInstanced.call(this, mode, submittedCount(count, instances), type, offset, instances);
  };
  window.__perfActorControl = {
    select(value) { mask = value; },
    reset,
    counts: () => counts,
  };
}
