import { flushFurnishingPixels } from './furnishingPixelBatch.js';
import { pixelViewport } from './pixelViewport.js';
import { fixtureHidden } from './fixtureDepth.js';
// Object meshes use the corrected character colour/depth pass once each.
import {drawPixelatedCharacters,blockPixels,pixelLayout,drawFurnishingPixelGroup} from './charPixelLayer.js';
import {worldPixelRows} from '../systems/worldPixel.js';
import {transformPoint} from '../world/mat4.js';
const active=new WeakSet();
export const worldPixelActive=r=>active.has(r);

// Fixture meshes share one destination. Each pixel write-back restores it before
// the next mesh. Limit its lifetime to this synchronous batch (panels, shadows
// and resizes can all select a different target on the very same frame).
export function withFixturePixelTarget(renderer, draw) {
 const previous = renderer._fixturePixelTarget;
 const destination = !previous && renderer._worldFixtureDestination;
 const gl = renderer.gl;
 renderer._fixturePixelTarget = {
  ...(destination || {}),
  paneState: gl && {enabled:false, depthMask:true, factors:[gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA]}
 };
 try { return draw(); }
 finally {
  // A nested batch may have drawn a translucent pane with different blend factors.
  if (previous) previous.blendState = null;
  renderer._fixturePixelTarget = previous;
 }
}

function uploadMeshProjection(r, projection) {
 r.gl.uniformMatrix4fv(r.uProj, false, projection);
 const frame = r._meshFrameMatrices;
 if (frame && frame.program === r.program) frame.proj.set(projection);
}

// Both visibility tests consume these points synchronously before drawing. Each renderer owns its eight corners.
function worldCorners(renderer, model, center, extent) {
 const out = renderer._worldPixelCorners ??= Array.from({length: 8}, () => [0, 0, 0]);
 const dx = extent ? extent[0] : center[3], dy = extent ? extent[1] : center[3], dz = extent ? extent[2] : center[3];
 const x0 = center[0] - dx, x1 = center[0] + dx;
 const y0 = center[1] - dy, y1 = center[1] + dy;
 const z0 = center[2] - dz, z1 = center[2] + dz;
 for (let i = 0; i < 8; i++) {
  transformPoint(model, (i & 4) ? x1 : x0, (i & 2) ? y1 : y0, (i & 1) ? z1 : z0, out[i]);
 }
 return out;
}

// A low-resolution texel belongs to exactly one object in a group. Pixel coverage, depth and
// alpha are resolved per rectangle as before, with the same independent colour and depth clears.
function flushOpaqueGroup(r, batch) {
 const projection = r._proj, cameraDirty = r._cCameraDirty;
 const target = r._worldFixtureDestination;
 active.add(r);
 let complete = false, projected = false;
 try {
  r.gl.activeTexture(r.gl.TEXTURE0);
  r._activeUnit = r.gl.TEXTURE0;
  r._tex0Bound = null;
  if (!batch.meshOnly) { r._forgetTextureShadows?.(); r._tFrameStamp = -1; }
  drawFurnishingPixelGroup(r, target, batch, entry => {
   if (batch.meshOnly && !projected) {
    r._use(r.program); uploadMeshProjection(r,r._proj); projected = true;
   }
   entry.draw();
  });
  complete = true;
 } finally {
  active.delete(r);
  if (!complete) {
   r.gl.bindFramebuffer(r.gl.FRAMEBUFFER,target.framebuffer);
   r.gl.viewport(...target.viewport);
   r.gl.disable(r.gl.SCISSOR_TEST);
   r.gl.activeTexture(r.gl.TEXTURE0);
  }
  if (complete && batch.meshOnly) r._cCameraDirty = cameraDirty;
  else { r._forgetTextureShadows?.(); r._tFrameStamp = -1; }
  r._activeUnit = r.gl.TEXTURE0;
  r._tex0Bound = null;
  r._use(r.program);
  if (projected) uploadMeshProjection(r, projection);
 }
}

function enqueueOpaque(r, batch, layout, draw, meshOnly) {
 const { px, rect } = layout;
 const [x,y,w,h] = rect;
 if (w === 0 || h === 0) return;
 const left = Math.floor(x / px), right = Math.ceil((x+w) / px);
 const bottom = Math.floor(y / px), top = Math.ceil((y+h) / px);
 if (batch.block !== px || batch.meshOnly !== meshOnly || batch.entries.length >= 16 ||
     batch.entries.some(e => left < e.right && right > e.left && bottom < e.top && top > e.bottom)) flushFurnishingPixels(r);
 batch.flush = flushOpaqueGroup;
 batch.block = px;
 batch.meshOnly = meshOnly;
 batch.entries.push({draw, rect, left, right, bottom, top});
}

export function pixelWorldDraw(r,kind,mesh,m,draw,opacity=1,alphaState=null,onEmptyCoverage=null,meshOnly=false,furnishing=false){
 if(active.has(r)||!r.gl||r._spriteDepth>0||r._panelSaved)return false;
 const batch = r._furnishingPixelBatch;
 const grouped = batch && furnishing && opacity === 1 && !alphaState && !r._fixturePixelTarget && !mesh?.pixelFootprint?.softEdges;
 if (batch && !grouped) flushFurnishingPixels(r);
 const rows=worldPixelRows(kind)/(mesh?.pixelBlockScale??1);
 if(!rows){ if(grouped) flushFurnishingPixels(r); return false; }
 const target=r._fixturePixelTarget ?? alphaState ?? {};
 const world = !r._studioDepth && !r._rwOutside && r._worldFixtureDestination;
 if (world && !r._fixturePixelTarget) {
  target.viewport ??= world.viewport;
  if (target.framebuffer === undefined) target.framebuffer = world.framebuffer;
 }
 const vp=target.viewport ??= pixelViewport(r.gl);
 const baseBlock=blockPixels(vp[3],rows);
 if(baseBlock<=1&&!mesh?.pixelFootprint){ if(grouped) flushFurnishingPixels(r); return false; }
 const footprint=mesh?.pixelFootprint;
 const center = footprint ? footprint.bounds.center : mesh?.bounds;
 const corners = center ? worldCorners(r, m, center, footprint?.bounds.extent) : null;
 if (footprint?.minScale < 1 && !grouped && pixelLayout(r,vp,rows,corners,footprint).px<=1) return false;
 // A one-pixel translucent draw still needs the native material's blending.
 if(opacity<1 && baseBlock<=1 && pixelLayout(r,vp,rows,corners,footprint).px<=1)return false;
 if(mesh?.pixelKind==='effect' && fixtureHidden(r,corners,blockPixels(vp[3],rows)+1))return true;
 if (grouped && world) {
  const empty = onEmptyCoverage ? () => { flushFurnishingPixels(r); onEmptyCoverage(); } : null;
  const layout = pixelLayout(r, vp, rows, corners, footprint, empty);
  if (layout.px > 1) { enqueueOpaque(r,batch,layout,draw,meshOnly); return true; }
  flushFurnishingPixels(r);
  return false;
 }
 const projection=r._proj, characterCameraDirty=r._cCameraDirty;
 let drew = false, completed = false;
 active.add(r);
 // Target allocation binds 2D textures on the active unit; never let it replace snow masks or world data.
 r.gl.activeTexture(r.gl.TEXTURE0);
 try{
  drawPixelatedCharacters(r,[{mesh,model:m}],rows,corners,()=>{
   drew = true;
   if (meshOnly) {
    // Target allocation can bind a new 2D image on unit 0. The mesh owns all its subsequent binds.
    r._activeUnit=r.gl.TEXTURE0;
    r._tex0Bound=null;
   } else {
    r._forgetTextureShadows?.();
    r._tFrameStamp=-1;
   }
   r._use(r.program);uploadMeshProjection(r,r._proj);
   draw();
  },opacity,footprint,target,world ? onEmptyCoverage : null);
  completed = true;
 }finally{
  active.delete(r);
  if (meshOnly && completed && drew) {
   // The resolve sampled only 2D units 0 and 6 and ended on 0. Water and billboards bind 6 at each use.
   // A rigid mesh did not submit a character under the temporary projection.
   r._activeUnit=r.gl.TEXTURE0;
   r._tex0Bound=null;
   r._cCameraDirty=characterCameraDirty;
  } else if (drew || !completed) {
   r._tFrameStamp = -1;
   r._forgetTextureShadows?.();
  } else {
   // The rectangle was empty. Only the explicit activeTexture above touched GL.
   r._activeUnit = r.gl.TEXTURE0;
  }
  r._use(r.program);
  if(drew || !completed)uploadMeshProjection(r,projection);
 }
 return true;
}

export function pixelWorldMesh(r,mesh,m,remap,options){
 const translucent=options.translucent>0;
 if((translucent&&!mesh?.pixelTranslucent)||(mesh?.pixelKind!=='objects' && mesh?.pixelKind!=='landscape' && mesh?.pixelKind!=='pond')){
  if(!active.has(r) && r._furnishingPixelBatch) flushFurnishingPixels(r);
  return false;
 }
 if(translucent){
  const draw=()=>r.drawMesh(mesh,m,remap,{noShadow:options.noShadow});
  return pixelWorldDraw(r,mesh.pixelKind,mesh,m,draw,options.translucent,null,null,true);
 }
 // Even a mesh with no resolved colour can cast a visible shadow.
 const onEmptyCoverage = !mesh.wl && !mesh.prepass && mesh.vao && mesh.subMeshes?.length ? () => {
  if (!options.noShadow) r.recordShadowMesh(mesh, m, remap);
 } : null;
 return pixelWorldDraw(r,mesh.pixelKind,mesh,m,()=>r.drawMesh(mesh,m,remap,options),1,null,onEmptyCoverage,true,!mesh.wl && !mesh.prepass);
}
