import { pixelViewport } from './pixelViewport.js';
import { modGroupReady } from '../systems/enhancedModResources.js';
// @ts-check
// CHAR-PIX1 (2026-10-27, the owner: "в оригинале моделька персонажа немного пикселизируется как и у нпс ... сделай эту
// пикселизацию грамотно"): THE MORROWIND BODY, PIXELATED IN PLACE. Daggerfall's own people are sprites drawn on its
// 320x200 frame, so a body is as chunky as the world around it. The port's Morrowind bodies left that look at
// MW-TP-MESH-ALL (fpArm.js drawThird) because the old way to it was a picture pasted on a camera-facing card
// (characterSprite.js): the feet lost the ground, the card popped where the distance switched it, and the picture
// re-rounded its size each frame and shimmered.
//
// This pass keeps the mesh and only lowers its resolution: the body is drawn under the WORLD's own camera into a
// low-resolution colour + depth target, then written back block by block, each block taking its texel's colour AND its
// depth (gl_FragDepth). Nothing moves: the perspective, the ground contact and the occlusion are the mesh's own, and a
// wall or a tuft in front of a leg cuts it per block. The blocks sit on a grid locked to the screen, so a body that
// walks slides under a still grid the way a sprite did on Daggerfall's frame - no swimming, no re-rounding.
//
// The size is in ROWS PER SCREEN HEIGHT, not in pixels: 200 is Daggerfall's own frame, at any window or render scale.
// Three dials (systems/features.js char-pixel-*): the first-person hands (fpArm.js draw, the viewmodel's own sprite
// pass), the player's own body, and everyone else's - NPCs, foes, guards, other players.
import { buildProgram } from './glProgram.js';
import { getPref } from '../systems/uiPrefs.js';
import { CHAR_PIXEL_INITIAL, CHAR_PIXEL_PREFS } from '../systems/charPixel.js';

/** The rows a dial stands at (0 off) - `who` fp, player or npc. */
export function charPixelRows(who) {
  if (who !== 'npc' && !modGroupReady('bodies')) return 0;
  const v = Number(getPref(CHAR_PIXEL_PREFS[who] ?? CHAR_PIXEL_PREFS.npc));
  return Number.isFinite(v) && v >= 0 ? v : CHAR_PIXEL_INITIAL[who] ?? 0;
}

/** The size of a block in pixels of a target `height` tall, at `rows` (whole pixels, so every block is the same; 1 is none). */
export const blockPixels = (height, rows) => (rows > 0 ? Math.max(1, Math.round(height / rows)) : 1);

const VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D uColor;
uniform highp sampler2D uDepth;
uniform vec3 uGrid;   // the viewport's corner and the block size, in target pixels
uniform float uOpacity; // optional translucent mesh write-back; character blocks remain opaque
uniform int uSub;     // CHAR-PIX-AVG: the low texels a block holds along each side (PIX_SUB_MAX at most)
uniform float uMinCoverage;
uniform int uCoveragePass;
out vec4 outColor;
void main() {
  ivec2 t = ivec2(floor((gl_FragCoord.xy - uGrid.xy) / uGrid.z)) * uSub;
  vec3 sum = vec3(0.0);
  float n = 0.0, d = 1.0;
  for (int j = 0; j < 4; j++) {
    if (j >= uSub) break;
    for (int i = 0; i < 4; i++) {
      if (i >= uSub) break;
      ivec2 s = t + ivec2(i, j);
      vec4 c = texelFetch(uColor, s, 0);
      if (c.a < 0.5) continue;
      sum += c.rgb; n += 1.0;
      d = min(d, texelFetch(uDepth, s, 0).r);
    }
  }
  float count = float(uSub * uSub);
  if (n < 1.0) discard;
  if (uCoveragePass == 0 && n < uMinCoverage * count) discard;
  if (uCoveragePass == 1 && n < count) discard;
  if (uCoveragePass == 2 && n == count) discard;
  outColor = vec4(sum / n, uCoveragePass == 2 ? n / count : uOpacity);
  gl_FragDepth = d;   // the nearest the body stands in the block
}`;

/** CHAR-PIX-AVG (2026-11-07, the owner: grey and white pixels on a black bra): a block was ONE point of the body - one
 *  texel of its texture's mip - so where a texture is fine-grained (the underwear's fur edge, its grey stitching, the
 *  skin through a ragged hem) a block took a light grain the eye never sees in the whole. The low target is drawn
 *  PIX_SUB_MAX times finer each way (no finer than the screen), and a block is the mean of its body texels - the colour
 *  the area holds; the body takes the block where it covers half of it, at its nearest depth. */
export const PIX_SUB_MAX = 4;
export const pixSub = (px) => Math.max(1, Math.min(PIX_SUB_MAX, px));

const layers = new WeakMap();   // renderer -> its target, program and buffers

function layerOf(renderer) {
  let L = layers.get(renderer);
  if (L) return L;
  const gl = renderer.gl;
  const prog = buildProgram(gl, VS, FS, 'char-pixel');
  L = {
    prog, vao: gl.createVertexArray(), fbo: gl.createFramebuffer(), color: gl.createTexture(), depth: gl.createTexture(),
    w: 0, h: 0, uColor: gl.getUniformLocation(prog, 'uColor'), uDepth: gl.getUniformLocation(prog, 'uDepth'),
    uGrid: gl.getUniformLocation(prog, 'uGrid'), uOpacity: gl.getUniformLocation(prog, 'uOpacity'), uSub: gl.getUniformLocation(prog, 'uSub'), proj: new Float32Array(16),
    uMinCoverage: gl.getUniformLocation(prog, 'uMinCoverage'),
    uCoveragePass: gl.getUniformLocation(prog, 'uCoveragePass'),
    samplersSet: false, gridX: NaN, gridY: NaN, block: 0, sub: 0, minCoverage: NaN, opacity: NaN,
  };
  layers.set(renderer, L);
  return L;
}

function sizeLayer(renderer, L, w, h) {
  if (L.w >= w && L.h >= h) return;
  const gl = renderer.gl;
  // Allocate on the material unit so resizing never unbinds a lighting texture.
  gl.activeTexture(gl.TEXTURE0);
  renderer._activeUnit = gl.TEXTURE0;
  renderer._tex0Bound = null;
  L.w = Math.max(L.w, w); L.h = Math.max(L.h, h);
  const tex = (t, fmt, type, internal) => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, L.w, L.h, 0, fmt, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  tex(L.color, gl.RGBA, gl.UNSIGNED_BYTE, gl.RGBA8);
  tex(L.depth, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.DEPTH_COMPONENT24);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, L.fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, L.color, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, L.depth, 0);
}

// The resolve discards blocks with fewer than half of their subsamples covered.
function samplesOnAxis(low, high, size, block, sub) {
  const scale = sub / block;
  // Include a quarter screen pixel on either side for transform/raster rounding.
  const first = Math.ceil((((low + 1) * size * .5) - .25) * scale - .5);
  const last = Math.floor((((high + 1) * size * .5) + .25) * scale - .5);
  if (first > last) return 0;
  const firstBlock = Math.floor(first / sub), lastBlock = Math.floor(last / sub);
  if (firstBlock === lastBlock) return last - first + 1;
  if (lastBlock - firstBlock > 1) return sub;
  return Math.max((firstBlock + 1) * sub - first, last - lastBlock * sub + 1);
}

/** The screen rectangle (target pixels, relative to the viewport) the world points `corners` cover, padded a block;
 *  null when any stands behind the eye (the whole viewport then). */
function screenRect(corners, pv, vw, vh, pad, block = 0, onEmptyCoverage = null) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y, z] of corners) {
    const w = pv[3] * x + pv[7] * y + pv[11] * z + pv[15];
    if (w <= 1e-4) return null;
    const nx = (pv[0] * x + pv[4] * y + pv[8] * z + pv[12]) / w, ny = (pv[1] * x + pv[5] * y + pv[9] * z + pv[13]) / w;
    x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny);
  }
  const mx = (x1 - x0) * 0.1, my = (y1 - y0) * 0.1;   // a tenth more each side: a swung blade or a cape past the box
  x0 -= mx; x1 += mx; y0 -= my; y1 += my;
  const l = Math.max(0, Math.floor((x0 + 1) * 0.5 * vw) - pad), b = Math.max(0, Math.floor((y0 + 1) * 0.5 * vh) - pad);
  const r = Math.min(vw, Math.ceil((x1 + 1) * 0.5 * vw) + pad), t = Math.min(vh, Math.ceil((y1 + 1) * 0.5 * vh) + pad);
  if (onEmptyCoverage && r > l && t > b) {
    const sub = pixSub(block);
    const samples = samplesOnAxis(x0, x1, vw, block, sub) * samplesOnAxis(y0, y1, vh, block, sub);
    if (2 * samples < sub * sub) {
      onEmptyCoverage();
      return [0, 0, 0, 0];
    }
  }
  return r > l && t > b ? [l, b, r - l, t - b] : [0, 0, 0, 0];
}

const mul4 = (a, b, out) => {   // column-major a*b
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return out;
};
const _pv = new Float32Array(16);

import {knownPixelBlendState,knownPixelCullState} from './pixelBlendState.js';
function readPixelBlendState(gl) {
  const known = knownPixelBlendState(gl);
  if (known) return known;
  return { enabled: gl.isEnabled(gl.BLEND), depthMask: gl.getParameter(gl.DEPTH_WRITEMASK),
    factors: [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map(key => gl.getParameter(key)) };
}

// Keep large close-up props from gaining detail just because they cover more of the screen.
export function footprintBlockPixels(height, rows, fraction, referenceFraction, maxScale = 1.65, minScale = 1) {
  const scale = Math.min(maxScale, Math.max(minScale, Math.sqrt(fraction / referenceFraction)));
  return blockPixels(height, rows / scale);
}

/**
 * Draw `draws` ({ mesh, model }, drawn in order under one picture) pixelated at `rows` per screen height, or straight
 * through renderer.drawCharacter when the dial is off or a block would be one pixel. `corners`, optional: world points
 * that hold the whole figure (its box's eight) - the write-back covers their rectangle alone, not the screen.
 * A rigid mesh may supply onEmptyCoverage to record its shadow when no block could survive the resolve.
 * Optional opacity applies only to pixel write-back: translucent callers draw opaque into the isolated target;
 * their HD/one-pixel fallback belongs to the caller. Character callers keep the default one.
 */
export function drawPixelatedCharacters(renderer, draws, rows, corners = null, draw = d => renderer.drawCharacter(d.mesh, d.model), opacity = 1, footprintProfile = null, target = null, onEmptyCoverage = null, minCoverage = 0.5) {
  // HD and an already active sprite target use the original meshes at any
  // viewport size. Querying GL here can stall the main thread every frame.
  if (!(rows > 0) || renderer._spriteDepth > 0) {
    for (const d of draws) draw(d);
    return;
  }
  if (Array.isArray(target) || ArrayBuffer.isView(target)) target = {viewport:target};
  const gl = renderer.gl;
  // The exterior body pass publishes its actual world destination. Independent
  // views keep their own target, including a nested inventory/studio picture.
  if (!target && !renderer._panelSaved && !renderer._studioDepth) target = renderer._worldFixtureDestination;
  const vp = /** @type {Int32Array} */ (target?.viewport ?? pixelViewport(gl));
  const { px, rect } = pixelLayout(renderer, vp, rows, corners, footprintProfile, onEmptyCoverage);
  if (px <= 1) {
    for (const d of draws) draw(d);
    return;
  }
  if (!rect[2]) return;
  drawPixelTarget(renderer, vp, px, rect, draws, draw, opacity, target, minCoverage, false, opacity === 1 && footprintProfile?.softEdges);
}

export function pixelLayout(renderer, vp, rows, corners, footprintProfile, onEmptyCoverage) {
  const footprintPV = footprintProfile && corners ? mul4(renderer._proj, renderer._view, _pv) : null;
  const footprint = footprintPV ? screenRect(corners, footprintPV, vp[2], vp[3], 0) : null;
  const px = footprint
    ? footprintBlockPixels(vp[3], rows, footprint[2] * footprint[3] / (vp[2] * vp[3]), footprintProfile.area, footprintProfile.maxScale, footprintProfile.minScale)
    : blockPixels(vp[3], rows);
  if (px <= 1) return { px, rect: null };
  const vw = vp[2], vh = vp[3];
  const rect = corners ? screenRect(corners, footprintPV ?? mul4(renderer._proj, renderer._view, _pv), vw, vh, px * 2, px, onEmptyCoverage) : null;
  return { px, rect: rect ?? [0, 0, vw, vh] };
}

export function drawFurnishingPixelGroup(renderer, target, batch, draw) {
  drawPixelTarget(renderer, target.viewport, batch.block, batch.entries[0].rect, batch.entries, draw, 1, target, .5, true);
}

function drawPixelTarget(renderer, vp, px, rect, draws, draw, opacity, target, minCoverage, separate = false, softEdges = false) {
  const gl = renderer.gl, vw = vp[2], vh = vp[3];
  const L = layerOf(renderer);
  const lw = Math.ceil(vw / px), lh = Math.ceil(vh / px), sub = pixSub(px);
  const fboWas = target?.framebuffer !== undefined ? target.framebuffer : gl.getParameter(gl.FRAMEBUFFER_BINDING);
  if (target) target.framebuffer = fboWas; // null is a real destination (the canvas)
  sizeLayer(renderer, L, lw * sub, lh * sub);
  gl.bindFramebuffer(gl.FRAMEBUFFER, L.fbo);
  // The low target is lw*px wide, a little past the viewport: the clip space is squeezed to it, so each sub*sub texels
  // are exactly one block of the screen, its grid anchored at the viewport's corner.
  const sx = vw / (lw * px), sy = vh / (lh * px);
  const P = renderer._proj, Q = L.proj;
  for (let c = 0; c < 4; c++) {
    Q[c * 4] = sx * P[c * 4] + (sx - 1) * P[c * 4 + 3];
    Q[c * 4 + 1] = sy * P[c * 4 + 1] + (sy - 1) * P[c * 4 + 3];
    Q[c * 4 + 2] = P[c * 4 + 2]; Q[c * 4 + 3] = P[c * 4 + 3];
  }
  gl.viewport(0, 0, lw * sub, lh * sub);
  gl.enable(gl.SCISSOR_TEST);
  const cc = renderer._clearColor;
  function clearRect([rx, ry, rw, rh]) {
    const tl = Math.floor(rx / px), tb = Math.floor(ry / px), tr = Math.ceil((rx + rw) / px), tt = Math.ceil((ry + rh) / px);
    gl.scissor(tl * sub, tb * sub, (tr - tl) * sub, (tt - tb) * sub);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.clearColor(cc[0], cc[1], cc[2], cc[3]);
  }
  const incomingCull = separate ? (knownPixelCullState(gl) ?? gl.isEnabled(gl.CULL_FACE)) : null;
  const sp = renderer._proj;
  renderer._proj = Q; renderer._cCameraDirty = true;
  try {
    if (!separate) clearRect(rect);
    for (const d of draws) {
      if (separate) clearRect(d.rect);
      draw(d);
    }
  } catch (error) {
    gl.disable(gl.SCISSOR_TEST);
    if (incomingCull !== null) {
      if (incomingCull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
    }
    gl.activeTexture(gl.TEXTURE0);
    renderer._activeUnit = gl.TEXTURE0;
    renderer._tex0Bound = null;
    throw error;
  } finally {
    renderer._proj = sp; renderer._cCameraDirty = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboWas);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
  }

  renderer._use(L.prog);
  renderer._bindVao(L.vao);
  gl.activeTexture(gl.TEXTURE6);
  gl.bindTexture(gl.TEXTURE_2D, L.depth);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, L.color);
  renderer._tex0Bound = null;   // PERF-TEX3: unit 0 is this pass's now
  // These uniforms belong to this private resolve program. Changing framebuffers or drawing another material preserves them.
  if (!L.samplersSet) {
    gl.uniform1i(L.uColor, 0); gl.uniform1i(L.uDepth, 6);
    L.samplersSet = true;
  }
  if (L.gridX !== vp[0] || L.gridY !== vp[1] || L.block !== px) {
    gl.uniform3f(L.uGrid, vp[0], vp[1], px);
    L.gridX = vp[0]; L.gridY = vp[1]; L.block = px;
  }
  if (L.sub !== sub) { gl.uniform1i(L.uSub, sub); L.sub = sub; }
  if (L.minCoverage !== minCoverage) { gl.uniform1f(L.uMinCoverage, minCoverage); L.minCoverage = minCoverage; }
  if (L.opacity !== opacity) { gl.uniform1f(L.uOpacity, opacity); L.opacity = opacity; }
  // The renderer's front face is CW for its life (renderer.js frontFace) - this triangle would be culled as a back.
  const culled = knownPixelCullState(gl) ?? gl.isEnabled(gl.CULL_FACE);
  gl.disable(gl.CULL_FACE);
  // Translucent shells render opaque into the isolated colour/depth target, then blend once per block.
  // Keep their nearest depth for occlusion, while leaving the world's depth untouched.
  const alpha = opacity < 1;
  // Every shell restores the state it borrowed. Its neighbours can reuse that
  // snapshot until a regular translucent mesh (e.g. lantern glass) owns it.
  const saved = alpha || softEdges ? (target?.blendState ?? readPixelBlendState(gl)) : null;
  if (saved && target) target.blendState = saved;
  if (alpha) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
  function resolve([rx, ry, rw, rh]) {
    gl.scissor(vp[0] + rx, vp[1] + ry, rw, rh);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  try {
    if (softEdges) {
      // Resolve solid blocks first. Partial coverage then shades thin edges
      // without claiming the depth of the ground visible through the spokes.
      gl.disable(gl.BLEND);
      gl.uniform1i(L.uCoveragePass, 1);
      resolve(rect);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniform1i(L.uCoveragePass, 2);
      resolve(rect);
    } else if (separate) for (const d of draws) resolve(d.rect);
    else resolve(rect);
  } finally {
    if (softEdges) gl.uniform1i(L.uCoveragePass, 0);
    if (saved) { gl.depthMask(saved.depthMask); gl.blendFuncSeparate(...saved.factors); if (saved.enabled) gl.enable(gl.BLEND); else gl.disable(gl.BLEND); }
    if (culled) gl.enable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);   // the next body draws into this target - it may not sample it
    renderer._activeUnit = gl.TEXTURE0;
  }
}

/** The eight corners of a box in a model's space, taken to the world by `toWorld` (x, y, z) => [x, y, z]. */
export function boxCorners(box, toWorld) {
  const out = [];
  for (const x of [box.minX, box.maxX]) for (const y of [box.minY, box.maxY]) for (const z of [box.minZ, box.maxZ]) out.push(toWorld(x, y, z));
  return out;
}
