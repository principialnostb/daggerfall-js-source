// @ts-check
// MWNPC1 (2026-10-09, Mac: "I wanna do everything and ensure that performance isnt affected"): THE SKIN ON THE
// GPU. Every Morrowind body in the world - the player's third-person body, every other player's, the family's, the
// card table's, and the NPCs the MW-NPC arc stands after it (bible/04-Characters/Morrowind-NPCs.md) - was skinned
// on the CPU per body per posed frame: poseAssembly blended every vertex of every skinned piece and placed every
// rigid one (mwSkin.js skinBatch, mwFirstPerson.js placeAtBone), packFpArm de-indexed the whole stream with a cross
// product per face, and updateCharacterMesh re-uploaded all of it. PERF-RIG1 costed that at ~0.3 ms a body at
// 3,000 vertices on the fixture rig, more on a clothed retail body, and paid per body; every page of
// 07-Rendering/Performance-Rig.md since ends on the same open item - "the real answer is GPU skinning (bone
// matrices as uniforms, the blend in the vertex shader, the static stream uploaded once)". This is that.
//
// THE SPLIT. What never changes for the life of a built body is laid out ONCE (skinLayout, packSkinStream): the
// corner stream in packFpArm's own order - the authored vertex, its diffuse, UV and emission (the pack's static
// lanes, through the pass's own colour laws: `lanesOf` IS fpArm.js pieceLanes), and its INFLUENCES: which palette
// entries blend it and by how much, and which entry is its post. What a pose changes is the PALETTE alone
// (writeSkinPalette): an affine per bone a skinned piece names, one per rigid placement, one post per skinned
// piece - kilobytes, where the CPU path re-uploaded the whole stream.
//
// THE LAW IS THE CPU SKIN'S, entry for entry, so a body drawn either way stands in the same place:
//   - a skinned vertex is post o (SUM w_b * (skelMat_b o invBind_b)) applied once (MW-D31): the per-bone product is
//     the same affineMulInto skinBatch calls, the blend accumulates in BONE order (the order skinBatch's loop adds
//     in), and the post is mwSkin.js skinPost - one home for both;
//   - an influence naming a MISSING bone (rule 40) is skipped and nothing is renormalised (rule 39); a vertex
//     touched only by missing bones (or by weights of zero) blends to zero and lands on the post's translation - the
//     reference's collapse, skinBatch's `collapse`; a vertex no bone touches keeps its authored position, which is
//     an influence of one on entry 0 (the identity) with an identity post;
//   - a rigid piece's mirror and BoneOffset (rule 13, rule 14) are facts about the FILE, fixed at bind, so they are
//     baked into its stream positions here, and its entry is the placement placeAtBone applies - the bone's
//     attachment affine, or hangAffine's for a part that hangs (HT-WAIST). The products are placeAtBone's own.
// THE NORMAL (MW-SMOOTH x MWNPC1, met at the arc's merge of main, 2026-10-10). Main's MW-SMOOTH lights every
// Morrowind mesh by the normals its file authored, posed with it (skinBatch turns one by the composed 3x3, a rigid
// part's is placed as its vertices are - placeNormalsAtBone), and by its face only where a mesh authored none or a
// corner's is zero (packFpArm). The stream carries the AUTHORED normal in the pack's own lanes (a rigid part's
// mirrored with its vertex, as placeNormalsAtBone mirrors it), and the vertex shader turns it by the same composed
// 3x3 it moves the position by and renormalises it - skinBatch's law, entry for entry. A corner with no normal to
// light by (a mesh with none: a zero stream normal; a vertex the collapse took: a zero 3x3) falls to the face normal,
// which a vertex cannot know - packFpArm writes each triangle's cross product of the POSED corners - so the fragment
// shader takes it off the triangle's own screen derivatives (renderer.js skinFaceFs), the same plane, exactly,
// because a position varying is linear across its triangle. ONE difference, stated: the pack lights a triangle that
// has one zero corner by its face at that corner alone, and the shader's interpolated normal shortens towards it -
// the face takes over only where it has all but vanished. A zero corner is a collapsed vertex (rule 40), which no
// retail body is meant to show.
//
// A PART THAT MOVES ON ITS OWN CLOCK (MW-BOW1 x MWNPC1, the same merge). A bow's limbs and string, and the arrow on
// its ArrowBone, are rigid pieces whose SOURCE the weapon clock re-poses before each pose (mwFirstPerson.js
// posePartClocks) - not an affine a palette entry could carry: a morph bends the string. Each re-pose counts the
// piece's `sourceGen`; the layout keeps the count it streamed, and restreamMovedRows re-writes a moved piece's
// corners alone, for the caller to upload into its range of the buffer (renderer.updateSkinStream) - a bow's few
// hundred corners while it draws, never the body.
//
// WHAT THE CPU SKIN STILL DOES. The first-person arm keeps it (one body, drawn lens-local, its held sheet and
// its muzzle read posed vertices every frame), and so does any body this layout refuses: a vertex blended by more
// influences than the shader carries (SKIN_MAX_INFLUENCES), which rule 39 forbids trimming. The refusal is a
// sentence, kept on the rig's notes.
//
// THE BOXES. The sprite law frames a body by its posed boxes (fpArm.js drawThird, PR-BOW1), and with no CPU skin
// there are no posed vertices to fold. Rule 42 is the reference's own answer - a skinned mesh's bounds come from its
// BONES, never from posed vertices - and writeSkinPalette takes it: each piece keeps, per palette entry, the box of
// the authored vertices that entry moves, and a pose carries those boxes through their entries (a box through an
// affine is a box, centre and extent). The blend of points inside boxes lies inside their hull, scaled by the
// weights' sum, so the union is a CONSERVATIVE box - never smaller than the fold it replaces. The box is the
// sprite's window, never its size (PR-BOW1: a texel stays MW_ARM_PIXEL screen pixels however large the window), so
// a looser box draws the same picture with more margin. A portrait that frames ITSELF by the box (fpArm.js
// figure) poses on the CPU for its exact fold, once, and draws through the palette.

import { isMorphedBodySlot } from '../../characters/bodyShape.js';
import { skinPost, affineMulInto } from './mwSkin.js';
import { hangAffine } from './mwFirstPerson.js';
import { poseLabOn, fitOver } from './mwPoseLab.js'; // POSE-LAB: the Animation Lab's seam, off in the game
import { SKIN_PAL_ROW } from '../../render/skinPalette.js'; // the palette's shape, one home

export { SKIN_PAL_ROW };

/** The influences a vertex may carry: two vec4 pairs. More is refused, never trimmed (rule 39). */
export const SKIN_MAX_INFLUENCES = 8;
/** The corner's static floats: position 3, diffuse 3, normal 3, UV 2, emission 3 - packFpArm's corner, lane for lane
 *  (fpArm.js FP_FLOATS), its position and normal the AUTHORED ones the shader poses (MW-SMOOTH x MWNPC1). */
export const SKIN_STATIC_FLOATS = 14;
/** Floats a corner for `pairs` influence pairs: the static fourteen, four indices and four weights a pair, the post. */
export const skinStreamFloats = (pairs) => SKIN_STATIC_FLOATS + 8 * pairs + 1;

const IDENTITY = Object.freeze({ a: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]), t: Object.freeze([0, 0, 0]) });

/** The pieces a stream draws, in packFpArm's order and by its test (positions AND indices). */
const drawable = (p) => !!(p && p.positions && p.indices);

/**
 * THE LAYOUT: every palette entry a body's pieces name, and every vertex's influences in them. Pure, and made once
 * per built body (a weapon or torch swap that hands the rig new pieces makes a new one - skinSamePieces).
 *
 * Entry 0 is the identity. Then per drawable piece, in order: a skinned piece takes its POST, then one entry per
 * bone its skin names (a missing bone - ref null - takes none); a rigid piece takes its PLACEMENT.
 *
 */
export function skinLayout(pieces, posedRows = null, fittedSources = null) {
  let next = 1;
  let most = 1;
  const rows = [];
  const list = [];
  for (const p of pieces ?? []) {
    if (!drawable(p)) continue;
    list.push(p);
    if (posedRows?.has(p)) {
      const n = p.positions.length / 3;
      rows.push({ piece: p, kind: 'posed', n, pos: p.positions, nrm: p.normals,
        influenceStride: 0, infW: Float32Array.of(1), infE: Int32Array.of(0), postE: Int32Array.of(0),
        corner0: 0, sub: null, gen: -1 });
    } else if (p.kind === 'skinned') {
      const batch = fittedSources?.get(p)?.batch ?? p.batch;
      const skin = batch && batch.skin;
      if (!skin || !batch.positions) return { ok: /** @type {const} */ (false), reason: `${p.slot}: a skinned piece with no skin to blend` };
      const n = batch.positions.length / 3;
      const post = next++;
      const boneEntry = new Int32Array(skin.bones.length).fill(-1);
      for (let j = 0; j < skin.bones.length; j++) if (skin.bones[j].ref != null) boneEntry[j] = next++;
      // pass 1: per vertex, the influences that blend (a live bone, a weight that is not zero) and whether any
      // influence touched it at all - the two cases skinBatch tells apart (rule 39's untouched, rule 40's collapse)
      const count = new Uint8Array(n);
      const touched = new Uint8Array(n);
      let negative = false;
      for (let j = 0; j < skin.bones.length; j++) {
        const bone = skin.bones[j];
        for (let k = 0; k < bone.indices.length; k++) {
          const v = bone.indices[k];
          touched[v] = 1;
          if (boneEntry[j] < 0 || bone.weights[k] === 0) continue;
          if (bone.weights[k] < 0) negative = true;
          if (count[v] < 255) count[v]++;
        }
      }
      let k8 = 1;
      for (let v = 0; v < n; v++) if (count[v] > k8) k8 = count[v];
      if (k8 > SKIN_MAX_INFLUENCES) {
        return {
          ok: /** @type {const} */ (false),
          reason: `${p.slot}: a vertex blended by ${k8} bones - the shader carries ${SKIN_MAX_INFLUENCES}, and rule 39 forbids trimming`,
        };
      }
      if (k8 > most) most = k8;
      // pass 2: the influences, in BONE order - the order skinBatch's loop accumulates in
      const infE = new Int32Array(n * k8);
      const infW = new Float32Array(n * k8);
      const postE = new Int32Array(n);
      const fill = new Uint8Array(n);
      const wsum = new Float64Array(n);
      for (let j = 0; j < skin.bones.length; j++) {
        if (boneEntry[j] < 0) continue;
        const bone = skin.bones[j];
        for (let k = 0; k < bone.indices.length; k++) {
          const w = bone.weights[k];
          if (w === 0) continue;
          const v = bone.indices[k];
          const s = v * k8 + fill[v]++;
          infE[s] = boneEntry[j];
          infW[s] = w;
          wsum[v] += w;
        }
      }
      // the boxes rule 42 carries: per bone entry, the authored vertices it moves; the untouched ones on entry 0
      const pos = batch.positions;
      const boxes = new Map();
      const untouched = emptyBox();
      let collapse = false;
      let wMin = Infinity,
        wMax = -Infinity;
      for (let v = 0; v < n; v++) {
        const x = pos[v * 3],
          y = pos[v * 3 + 1],
          z = pos[v * 3 + 2];
        if (!touched[v]) {
          infE[v * k8] = 0;
          infW[v * k8] = 1;
          postE[v] = 0;
          grow(untouched, x, y, z);
          continue;
        }
        postE[v] = post;
        // AUDIT MW-NPC II G1: THE CPU SKIN'S COLLAPSE, by its own test - a touched vertex whose live weights sum to none
        // or less (mwSkin.js skinBatch: `wsum[v] > 0 ? composePost(o) : touched[v] ? collapse : null`) lands on the
        // post's translation; its influences zeroed, the shader's accumulator is the CPU's zero one. The layout
        // collapsed only a vertex with no live influence, and blended a +0.5/-0.5 one the CPU had collapsed.
        if (fill[v] === 0 || !(wsum[v] > 0)) {
          for (let s = 0; s < fill[v]; s++) infW[v * k8 + s] = 0;
          collapse = true;
          continue;
        }
        if (wsum[v] < wMin) wMin = wsum[v];
        if (wsum[v] > wMax) wMax = wsum[v];
        for (let s = 0; s < fill[v]; s++) {
          const e = infE[v * k8 + s];
          let b = boxes.get(e);
          if (!b) boxes.set(e, (b = emptyBox()));
          grow(b, x, y, z);
        }
      }
      // MW-SMOOTH: the authored normals, when the piece poses them (packFpArm reads `p.normals` beside its positions)
      const nrm =
        p.normals && p.normals.length === pos.length && batch.normals && batch.normals.length === pos.length
          ? batch.normals
          : null;
      // Dynamic cloak vertices are bounded relative to their fitted bind shape;
      // expand the conservative per-bone boxes by that maximum displacement.
      const pad = Math.max(0, Number(p.clothPhysicsMaxOffset) || 0);
      if (pad) {
        for (const box of boxes.values()) {
          box.minX -= pad;
          box.minY -= pad;
          box.minZ -= pad;
          box.maxX += pad;
          box.maxY += pad;
          box.maxZ += pad;
        }
        if (untouched.minX <= untouched.maxX) {
          untouched.minX -= pad;
          untouched.minY -= pad;
          untouched.minZ -= pad;
          untouched.maxX += pad;
          untouched.maxY += pad;
          untouched.maxZ += pad;
        }
      }
      rows.push({
        piece: p,
        kind: 'skinned',
        n,
        post,
        boneEntry,
        pos,
        nrm,
        batch: p.batch,
        fittedSource: fittedSources?.get(p),
        clothPositionsOnly: !!p.clothPhysics,
        influenceStride: k8,
        infE,
        infW,
        postE,
        boxes: Array.from(boxes, ([entry, box]) => paletteBox(entry, box)),
        untouched: untouched.minX <= untouched.maxX ? untouched : null,
        collapse,
        negative,
        wMin: Number.isFinite(wMin) ? wMin : 1,
        wMax: Number.isFinite(wMax) ? wMax : 1,
        corner0: 0,
        sub: null,
        gen: p.sourceGen | 0,
      });
    } else {
      const src = p.source;
      if (!src) return { ok: /** @type {const} */ (false), reason: `${p.slot}: a rigid piece with no authored positions` };
      const n = src.length / 3;
      const entry = next++;
      const row = {
        piece: p,
        fittedSource: fittedSources?.get(p),
        kind: 'rigid',
        n,
        entry,
        pos: new Float32Array(src.length),
        nrm: null,
        gen: -1,
        influenceStride: 0,
        infE: Int32Array.of(entry),
        infW: Float32Array.of(1),
        postE: Int32Array.of(0),
        boxes: [],
        untouched: null,
        collapse: false,
        negative: false,
        wMin: 1,
        wMax: 1,
        corner0: 0,
        sub: null,
      };
      syncRigidRow(row);
      rows.push(row);
    }
  }
  let corner = 0;
  for (const r of rows) {
    r.corner0 = corner;
    r.vertex0 = corner;
    r.firstCorners = null;
    r.topology = r.piece.indices;
    corner += Math.floor(r.piece.indices.length / 3) * 3;
  }
  if (!list.length) return { ok: /** @type {const} */ (false), reason: 'no drawable piece' };
  const entries = next;
  const width = 3 * Math.min(entries, SKIN_PAL_ROW);
  const height = Math.ceil(entries / SKIN_PAL_ROW);
  const palette = new Float32Array(width * height * 4);
  const byPiece = new Map(rows.map((r) => [r.piece, r]));
  return { ok: /** @type {const} */ (true), entries, pairs: most > 4 ? 2 : 1, most, width, height, rows, pieces: list, byPiece, palette,
    mutablePositions: rows.some(row => row.kind === 'posed' || row.clothPositionsOnly) };
}

function mixedFaceNormals(normals, indices) {
  const hasNormal = v => normals[v * 3] !== 0 || normals[v * 3 + 1] !== 0 || normals[v * 3 + 2] !== 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = hasNormal(indices[i]);
    if (hasNormal(indices[i + 1]) !== a || hasNormal(indices[i + 2]) !== a) return true;
  }
  return false;
}

/** A morph combines nonlinear vertex edits with ordinary bone placements and uniformly
 * fitted plates. Keep the former in posed rows, using the plate's final fit on its palette entry. */
export function morphSkinLayout(arm, fittedSources = null) {
  const legSlots = new Set((arm.legWear ?? []).filter(p => p.legWear === 'trousers' || p.legWear === 'thighPlate').map(p => p.slot));
  const posed = new Set();
  const fits = new Map();
  for (const p of arm.pieces) {
    if (fittedSources?.has(p) && !p.clothPhysics && !arm.wolfPeltMotion?.moving.has(p)) continue;
    if (p.clothPhysics || arm.wolfPeltMotion?.moving.has(p) || legSlots.has(p.slot) ||
        isMorphedBodySlot(p.slot) || p.bodyClearance || (p.morphSlot && !p.rigidBodySources)) {
      posed.add(p);
    } else if (p.rigidBodySources) {
      fits.set(p, { scale: 1, shift: [0, 0, 0] });
    }
  }
  let layout = skinLayout(arm.pieces, posed, fittedSources);
  if (!layout.ok) return layout;
  // An untouched vertex uses the shared identity post. A correction on the
  // piece's own post would miss it, so this unusual plate streams its exact vertices.
  for (const r of layout.rows) {
    if ('untouched' in r && r.untouched && fits.delete(r.piece)) posed.add(r.piece);
  }
  if (layout.rows.some(r => r.kind !== 'posed' && posed.has(r.piece))) layout = skinLayout(arm.pieces, posed, fittedSources);
  if (!layout.ok) return layout;
  for (const row of layout.rows) {
    const p = row.piece;
    // A mixture of missing/zero and authored corner normals uses the CPU pack's
    // per-corner face normal. A shared indexed vertex cannot supply that value.
    const authored = p.kind === 'skinned' ? p.batch.normals : p.sourceNormals;
    if (('collapse' in row && row.collapse) || (authored && mixedFaceNormals(authored, p.indices))) {
      return { ok: false, reason: p.slot + ': mixed authored and face normals on a morphed body' };
    }
    Object.assign(row, {
      material: p.material, texture: p.material?.textureFile, colors: p.colors, uvs: p.uvs,
      fitSources: p.rigidBodySources, clearance: p.bodyClearance, morphSlot: p.morphSlot, cloth: p.clothPhysics,
    });
  }
  return Object.assign(layout, { morph: { posed, fits, fittedSources, legWear: arm.legWear } });
}

/**
 * A RIGID ROW'S STREAM POSITIONS AND NORMALS off its piece's source, when the source has moved since (`sourceGen`):
 * rule 13 + rule 14 baked - placeAtBone's own (mirror ? -x : x) + offset, in its order - and the normals mirrored as
 * placeNormalsAtBone mirrors them (an offset moves no normal); the box rule 42 carries for its one entry. Answers
 * whether it moved.
 */
function syncRigidRow(r) {
  const p = r.piece;
  const gen = p.sourceGen | 0;
  if (r.gen === gen) return false;
  r.gen = gen;
  const source = r.fittedSource ?? p;
  const src = source.source,
    pos = r.pos;
  const o = p.boneOffset;
  const ox = o ? o[0] : 0,
    oy = o ? o[1] : 0,
    oz = o ? o[2] : 0;
  const box = emptyBox();
  for (let v = 0; v < pos.length; v += 3) {
    pos[v] = (p.mirrored ? -src[v] : src[v]) + ox;
    pos[v + 1] = src[v + 1] + oy;
    pos[v + 2] = src[v + 2] + oz;
    grow(box, pos[v], pos[v + 1], pos[v + 2]);
  }
  r.boxes = r.n ? [paletteBox(r.entry, box)] : [];
  const sn =
    p.normals && p.normals.length === pos.length && source.sourceNormals && source.sourceNormals.length === pos.length
      ? source.sourceNormals
      : null;
  if (!sn) r.nrm = null;
  else {
    const nrm = r.nrm || (r.nrm = new Float32Array(pos.length));
    for (let v = 0; v < nrm.length; v += 3) {
      nrm[v] = p.mirrored ? -sn[v] : sn[v];
      nrm[v + 1] = sn[v + 1];
      nrm[v + 2] = sn[v + 2];
    }
  }
  return true;
}

/**
 * True when `layout` was laid out of exactly these drawable pieces, in order - packFpArm's sameRanges question - and
 * each skinned one still skins by the batch it was laid out from: a fit replaces a cloak's batch (mwCloakFit.js
 * fitCloakOver), and the stream carries the weights (AUDIT MW-CLOAK x MWNPC1).
 */
export function skinSamePieces(layout, pieces) {
  if (!layout || !layout.ok) return false;
  let k = 0;
  for (const p of pieces ?? []) {
    if (!drawable(p)) continue;
    const r = layout.rows[k];
    if (layout.pieces[k++] !== p || r.topology !== p.indices) return false;
    if (r.kind === 'skinned' && r.batch !== p.batch) return false;
    if (layout.morph && (r.material !== p.material || r.texture !== p.material?.textureFile ||
        r.colors !== p.colors || r.uvs !== p.uvs || r.fitSources !== p.rigidBodySources ||
        r.clearance !== p.bodyClearance || r.morphSlot !== p.morphSlot || r.cloth !== p.clothPhysics)) return false;
  }
  return k === layout.pieces.length;
}

/**
 * Use indexed packing only with vertex-invariant lanes such as pieceLanes. A custom per-corner
 * attribute supplier must use the expanded stream, including for subsequent updates.
 * THE STATIC STREAM, once per layout: packFpArm's corner order (every triangle of every drawable piece, its three
 * corners in index order) and its ranges, one per piece, in the same shape - so hangRangeTextures, the rule 57
 * flags, foldRangeBoxes and every reader of a range read this mesh as they read the packed one. `lanesOf(piece)`
 * answers the eight static floats a corner (fpArm.js pieceLanes - the colour laws' one home).
 *
 * A corner: position 3, diffuse 3, UV 2, emission 3, then per influence pair four entry indices and four weights,
 * then the post's entry. Indices travel as floats - exact below 2^24, far past any palette.
 */
export function packSkinStream(layout, lanesOf, { indexed = false } = {}) {
  const floats = skinStreamFloats(layout.pairs);
  const slots = 4 * layout.pairs;
  let corners = 0;
  for (const r of layout.rows) corners += Math.floor(r.piece.indices.length / 3) * 3;
  const compact = indexed ? indexSkinRows(layout.rows, corners, floats) : null;
  const stream = new Float32Array((compact?.vertexCount ?? corners) * floats);
  const ranges = [];
  let o = 0;
  for (const r of layout.rows) {
    const p = r.piece;
    if (!compact) {
      r.vertex0 = r.corner0;
      r.firstCorners = null;
    }
    r.sub = null;
    if (r.kind === 'posed') {
      r.pos = p.positions;
      r.nrm = p.normals;
    }
    if (r.kind === 'skinned' && r.gen !== (p.sourceGen | 0)) {
      syncSkinnedSource(r);
      r.gen = p.sourceGen | 0;
    }
    if (r.kind === 'rigid') syncRigidRow(r); // a source re-posed since the layout (MW-BOW1) streams where it is now
    if (o !== r.vertex0 * floats)
      throw new Error(`MWNPC1: ${p.slot}'s vertices begin at ${o / floats}, the layout says ${r.vertex0}`);
    const start = o;
    o = writeRowCorners(layout, r, lanesOf, stream, o);
    if (r.kind === 'posed' || r.clothPositionsOnly) {
      r.sub = new Float32Array((o - start) / floats * 6);
      r.gen = p.sourceGen | 0;
    }
    const textured = !!(p.uvs && p.material && p.material.textureFile);
    const count = Math.floor(p.indices.length / 3) * 3; // the corners written - a whole triangle list, as every retail piece is
    ranges.push({
      first: r.corner0,
      count,
      slot: p.slot,
      piece: p,
      textureFile: textured ? p.material.textureFile : null,
      tex: null,
      hidden: false,
    });
  }
  if (o !== stream.length)
    throw new Error(`MWNPC1: the skin stream wrote ${o} of ${stream.length} floats (${slots} slots a corner)`);
  return { stream, floats, ranges, ...(compact ? { indices: compact.indices } : {}) };
}

/** Build a piece-local list of first corners and a body-wide element buffer. A vertex
 * may only be shared when all its corners have identical lanes (as in pieceLanes). */
function indexSkinRows(rows, corners, floats) {
  const indices = new Uint32Array(corners);
  let vertexCount = 0;
  for (const row of rows) {
    const source = row.piece.indices;
    const count = Math.floor(source.length / 3) * 3;
    const mapped = new Uint32Array(row.n);
    const first = [];
    row.vertex0 = vertexCount;
    for (let c = 0; c < count; c++) {
      const v = source[c];
      if (!Number.isInteger(v) || v < 0 || v >= row.n) return null;
      if (!mapped[v]) {
        first.push(c);
        mapped[v] = first.length;
      }
      indices[row.corner0 + c] = vertexCount + mapped[v] - 1;
    }
    row.firstCorners = Uint32Array.from(first);
    vertexCount += first.length;
  }
  // Keep drawArrays when the element buffer would use up all the vertex savings.
  return vertexCount * floats + corners < corners * floats ? { indices, vertexCount } : null;
}

function syncSkinnedSource(r) {
  // The skinned row's positions and normals are the batch's arrays. A
  // cloth step mutates them in place, so rewrite only that row's stream.
  const batch = r.fittedSource?.batch ?? r.piece.batch;
  r.pos = batch.positions;
  r.nrm =
    r.piece.normals &&
    r.piece.normals.length === r.pos.length &&
    batch.normals &&
    batch.normals.length === r.pos.length
      ? batch.normals
      : null;
}

/** One row's corners into `out` from float `o`, in packFpArm's corner order and lanes (the stream's own law above);
 *  answers the float after its last. */
function writeRowCorners(layout, r, lanesOf, out, o) {
  const idx = r.piece.indices;
  const pos = r.pos,
    nrm = r.nrm;
  const first = r.firstCorners;
  const count = first?.length ?? Math.floor(idx.length / 3) * 3;
  const lanes = first && lanesOf.indexed ? lanesOf.indexed(r.piece, first) : lanesOf(r.piece);
  const compactLanes = first && lanes.length === count * 8;
  const stride = r.influenceStride, slots = stride || 1;
  for (let i = 0; i < count; i++) {
    const c = first ? first[i] : i;
    const v = idx[c], l = (compactLanes ? i : c) * 8;
    out[o++] = pos[v * 3];
    out[o++] = pos[v * 3 + 1];
    out[o++] = pos[v * 3 + 2];
    out[o++] = lanes[l];
    out[o++] = lanes[l + 1];
    out[o++] = lanes[l + 2];
    if (nrm) {
      out[o++] = nrm[v * 3];
      out[o++] = nrm[v * 3 + 1];
      out[o++] = nrm[v * 3 + 2];
    } else {
      out[o++] = 0;
      out[o++] = 0;
      out[o++] = 0;
    }
    out[o++] = lanes[l + 3];
    out[o++] = lanes[l + 4];
    out[o++] = lanes[l + 5];
    out[o++] = lanes[l + 6];
    out[o++] = lanes[l + 7];
    // The shader reads full vec4s. CPU rows store only the influences this piece uses.
    const base = v * stride;
    for (let pr = 0; pr < layout.pairs; pr++) {
      for (let s = 0; s < 4; s++) {
        const slot = pr * 4 + s;
        out[o + s] = slot < slots ? r.infE[base + slot] : 0;
        out[o + s + 4] = slot < slots ? r.infW[base + slot] : 0;
      }
      o += 8;
    }
    out[o++] = r.postE[stride ? v : 0];
  }
  return o;
}

/**
 * MW-BOW1 x MWNPC1: THE ROWS WHOSE SOURCE MOVED since they were streamed (a part on its own clock - the header), each
 * re-synced and its corners re-written into a buffer of its own: answers `[{ offset, data }]` - the float offset of its
 * range in the stream and the floats to put there (renderer.updateSkinStream). The list and each buffer are reused
 * across poses; a body with nothing that moves answers an empty list and writes nothing.
 */
export function restreamMovedRows(layout, lanesOf) {
  const out = layout._moved || (layout._moved = []);
  out.length = 0;
  const floats = skinStreamFloats(layout.pairs);
  for (const r of layout.rows) {
    if (r.kind === 'posed' || r.clothPositionsOnly) {
      const gen = r.piece.sourceGen | 0;
      // Nonlinear morph rows may change without a source revision. Cloth bind vertices cannot.
      if (!(layout.morph && r.kind === 'posed') && r.gen === gen) continue;
      r.gen = gen;
      if (r.kind === 'posed') {
        r.pos = r.piece.positions;
        r.nrm = r.piece.normals;
      } else {
        syncSkinnedSource(r);
      }
      const { indices } = r.piece;
      for (let i = 0, o = 0; o < r.sub.length; i++, o += 6) {
        const v = indices[r.firstCorners ? r.firstCorners[i] : i] * 3;
        for (let k = 0; k < 3; k++) {
          r.sub[o + k] = r.pos[v + k];
          r.sub[o + 3 + k] = r.nrm?.[v + k] ?? 0;
        }
      }
      out.push({ offset: r.vertex0, data: r.sub, positionsOnly: true });
      continue;
    }
    let changed = false;
    if (r.kind === 'rigid') {
      changed = syncRigidRow(r);
    } else {
      const gen = r.piece.sourceGen | 0;
      if (r.gen === gen) continue;
      r.gen = gen;
      syncSkinnedSource(r);
      changed = true;
    }
    if (!changed) continue;
    const size = (r.firstCorners?.length ?? Math.floor(r.piece.indices.length / 3) * 3) * floats;
    if (!r.sub || r.sub.length !== size) r.sub = new Float32Array(size);
    writeRowCorners(layout, r, lanesOf, r.sub, 0);
    out.push({ offset: r.vertex0 * floats, data: r.sub, positionsOnly: false });
  }
  return out;
}

/** Write one affine into palette entry `e`: three texels, rows [a0 a1 a2 t0] [a3 a4 a5 t1] [a6 a7 a8 t2]. */
function putEntry(pal, e, m) {
  const o = e * 12;
  const a = m.a,
    t = m.t;
  pal[o] = a[0];
  pal[o + 1] = a[1];
  pal[o + 2] = a[2];
  pal[o + 3] = t[0];
  pal[o + 4] = a[3];
  pal[o + 5] = a[4];
  pal[o + 6] = a[5];
  pal[o + 7] = t[1];
  pal[o + 8] = a[6];
  pal[o + 9] = a[7];
  pal[o + 10] = a[8];
  pal[o + 11] = t[2];
}

/** Read palette entry `e` back as an affine (into `out`). */
function getEntry(pal, e, out) {
  const o = e * 12;
  out.a[0] = pal[o];
  out.a[1] = pal[o + 1];
  out.a[2] = pal[o + 2];
  out.t[0] = pal[o + 3];
  out.a[3] = pal[o + 4];
  out.a[4] = pal[o + 5];
  out.a[5] = pal[o + 6];
  out.t[1] = pal[o + 7];
  out.a[6] = pal[o + 8];
  out.a[7] = pal[o + 9];
  out.a[8] = pal[o + 10];
  out.t[2] = pal[o + 11];
  return out;
}

// The cancellation from a root to itself is identity on every pose. Check the
// authored inputs too, so a running tool can still edit the bind transform.
function sameTransform(snapshot, tr) {
  if (!snapshot || !tr) return snapshot === tr;
  if (!Object.is(snapshot.scale, tr.scale)) return false;
  for (let i = 0; i < 9; i++) if (!Object.is(snapshot.rotation[i], tr.rotation[i])) return false;
  for (let i = 0; i < 3; i++) if (!Object.is(snapshot.translation[i], tr.translation[i])) return false;
  return true;
}
function copyTransform(tr) {
  return tr && { rotation: Array.from(tr.rotation), translation: Array.from(tr.translation), scale: tr.scale };
}
function rowPost(row, skin, skeleton, pose) {
  if (skin.rootBone !== skin.skeletonRoot) return skinPost(skin, skeleton, pose);
  const memo = row.bindPost;
  if (memo && sameTransform(memo.transform, skin.transform) && sameTransform(memo.shape, skin.shapeTransform)) return memo.value;
  const value = skinPost(skin, skeleton, pose);
  row.bindPost = { transform: copyTransform(skin.transform), shape: copyTransform(skin.shapeTransform), value };
  return value;
}

const _bone = { a: new Float32Array(9), t: [0, 0, 0] };

/**
 * THE POSE: every entry of the layout's palette for the skeleton `assembly` was last posed in (poseAssembly, with or
 * without its CPU skin - `assembly.pose` and `assembly.mats` are this frame's either way). When the CPU did NOT skin
 * this pose (`assembly.cpuSkinned === false`), each drawn piece's `box` and the assembly's `bounds` are written off
 * the palette (rule 42, the header); when it did, its exact fold stands. Answers the palette.
 */
export function writeSkinPalette(layout, assembly, pal = layout.palette, exactBounds = false) {
  const { skeleton, pose, mats, fns } = assembly;
  putEntry(pal, 0, IDENTITY);
  for (const r of layout.rows) {
    const p = r.piece;
    if (r.kind === 'posed') continue;
    if (r.kind === 'skinned') {
      const skin = p.batch.skin;
      putEntry(pal, r.post, rowPost(r, skin, skeleton, pose));
      for (let j = 0; j < skin.bones.length; j++) {
        if (r.boneEntry[j] < 0) continue;
        const bone = skin.bones[j];
        putEntry(pal, r.boneEntry[j], affineMulInto(mats.get(bone.ref), bone.invBind, _bone));
      }
    } else {
      // AUDIT MW-CLOAK x MWNPC1: stowed gear the cloak turned this pose (mwCloakFit.js applyCloakFollow) is placed where
      // the follow put it - the bone's attachment turned about the bone - as the CPU path places it
      const at = p.followAt ?? fns.attachmentTransform(mats, p.attachRef);
      putEntry(pal, r.entry, p.hang ? hangAffine(at, p.hang) : at);
    }
  }
  if (layout.morph) {
    for (const [piece, fit] of layout.morph.fits) {
      const row = layout.byPiece.get(piece);
      if (!row) continue;
      const start = (row.kind === 'skinned' ? row.post : row.entry) * 12;
      for (let axis = 0; axis < 3; axis++) {
        const o = start + axis * 4;
        for (let j = 0; j < 3; j++) pal[o + j] *= fit.scale;
        pal[o + 3] = pal[o + 3] * fit.scale + fit.shift[axis];
      }
    }
  }
  if (poseLabOn()) fitEntries(layout, pal);
  if (!exactBounds && assembly.cpuSkinned === false) assembly.bounds = skinBoxes(layout, pal);
  return pal;
}

/** POSE-LAB: THE PALETTE'S HALF of a tool's fit - a fitted piece's own entry (a skinned piece's post, a rigid one's
 *  placement) with the fit laid over it, as mwPoseLab.js fitPieces moves the CPU skin's vertices. */
function fitEntries(layout, pal) {
  for (const r of layout.rows) {
    if (!r.piece.labFit || r.kind === 'posed') continue;
    const e = r.kind === 'skinned' ? r.post : r.entry;
    putEntry(pal, e, fitOver(r.piece.labFit, getEntry(pal, e, _bone)));
  }
}

// ---- the boxes (rule 42) -------------------------------------------------

function emptyBox() {
  return { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
}
function grow(b, x, y, z) {
  if (x < b.minX) b.minX = x;
  if (x > b.maxX) b.maxX = x;
  if (y < b.minY) b.minY = y;
  if (y > b.maxY) b.maxY = y;
  if (z < b.minZ) b.minZ = z;
  if (z > b.maxZ) b.maxZ = z;
}
function unionInto(out, b) {
  if (b.minX < out.minX) out.minX = b.minX;
  if (b.maxX > out.maxX) out.maxX = b.maxX;
  if (b.minY < out.minY) out.minY = b.minY;
  if (b.maxY > out.maxY) out.maxY = b.maxY;
  if (b.minZ < out.minZ) out.minZ = b.minZ;
  if (b.maxZ > out.maxZ) out.maxZ = b.maxZ;
}
// Rigid source edits rebuild their box. A skinned row's padded bind boxes last
// for its layout. The shader's rows are contiguous [xx, xy, xz, tx, ...].
function paletteBox(entry, b) {
  return { offset: entry * 12,
    cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, cz: (b.minZ + b.maxZ) / 2,
    hx: (b.maxX - b.minX) / 2, hy: (b.maxY - b.minY) / 2, hz: (b.maxZ - b.minZ) / 2 };
}
function includePaletteBox(hull, pal, { offset: o, cx, cy, cz, hx, hy, hz }) {
  const x = pal[o] * cx + pal[o + 1] * cy + pal[o + 2] * cz + pal[o + 3];
  const y = pal[o + 4] * cx + pal[o + 5] * cy + pal[o + 6] * cz + pal[o + 7];
  const z = pal[o + 8] * cx + pal[o + 9] * cy + pal[o + 10] * cz + pal[o + 11];
  const ex = Math.abs(pal[o]) * hx + Math.abs(pal[o + 1]) * hy + Math.abs(pal[o + 2]) * hz;
  const ey = Math.abs(pal[o + 4]) * hx + Math.abs(pal[o + 5]) * hy + Math.abs(pal[o + 6]) * hz;
  const ez = Math.abs(pal[o + 8]) * hx + Math.abs(pal[o + 9]) * hy + Math.abs(pal[o + 10]) * hz;
  const minX = x - ex, minY = y - ey, minZ = z - ez;
  const maxX = x + ex, maxY = y + ey, maxZ = z + ez;
  if (minX < hull.minX) hull.minX = minX;
  if (minY < hull.minY) hull.minY = minY;
  if (minZ < hull.minZ) hull.minZ = minZ;
  if (maxX > hull.maxX) hull.maxX = maxX;
  if (maxY > hull.maxY) hull.maxY = maxY;
  if (maxZ > hull.maxZ) hull.maxZ = maxZ;
}
/** A box through an affine: its centre through the affine, its half-extent through the affine's absolute 3x3. */
function boxThrough(m, b, out) {
  const cx = (b.minX + b.maxX) / 2,
    cy = (b.minY + b.maxY) / 2,
    cz = (b.minZ + b.maxZ) / 2;
  const hx = (b.maxX - b.minX) / 2,
    hy = (b.maxY - b.minY) / 2,
    hz = (b.maxZ - b.minZ) / 2;
  const a = m.a,
    t = m.t;
  const x = a[0] * cx + a[1] * cy + a[2] * cz + t[0];
  const y = a[3] * cx + a[4] * cy + a[5] * cz + t[1];
  const z = a[6] * cx + a[7] * cy + a[8] * cz + t[2];
  const ex = Math.abs(a[0]) * hx + Math.abs(a[1]) * hy + Math.abs(a[2]) * hz;
  const ey = Math.abs(a[3]) * hx + Math.abs(a[4]) * hy + Math.abs(a[5]) * hz;
  const ez = Math.abs(a[6]) * hx + Math.abs(a[7]) * hy + Math.abs(a[8]) * hz;
  out.minX = x - ex;
  out.maxX = x + ex;
  out.minY = y - ey;
  out.maxY = y + ey;
  out.minZ = z - ez;
  out.maxZ = z + ez;
  return out;
}
/** The blend's hull scaled by every weight sum in [lo, hi]: a linear function of the scale is extreme at its ends. */
function scaleHull(b, lo, hi) {
  const out = emptyBox();
  for (const s of [lo, hi]) {
    grow(out, b.minX * s, b.minY * s, b.minZ * s);
    grow(out, b.maxX * s, b.maxY * s, b.maxZ * s);
  }
  return out;
}

const _post = { a: new Float32Array(9), t: [0, 0, 0] };
const _tb = emptyBox();

/** Each drawn piece's posed box off the palette, written to `piece.box` (the object foldPieceBounds keeps there);
 *  answers their union, or null when nothing is drawn. */
function skinBoxes(layout, pal) {
  const all = emptyBox();
  for (const r of layout.rows) {
    if (r.kind === 'posed') {
      if (r.piece.box) unionInto(all, r.piece.box);
      continue;
    }
    let hull = emptyBox();
    for (const b of r.boxes) includePaletteBox(hull, pal, b);
    const box = emptyBox();
    if (r.kind === 'skinned') {
      if (hull.minX <= hull.maxX) {
        if (r.negative) {
          // a negative weight leaves the hull: every coordinate is within (sum |w|) x the farthest corner. Bounded by
          // eight influences of at most |w| each, read off the corners' own magnitude - loose, and never smaller.
          const reach =
            Math.max(
              Math.abs(hull.minX),
              Math.abs(hull.maxX),
              Math.abs(hull.minY),
              Math.abs(hull.maxY),
              Math.abs(hull.minZ),
              Math.abs(hull.maxZ),
            ) *
            SKIN_MAX_INFLUENCES *
            Math.max(Math.abs(r.wMin), Math.abs(r.wMax), 1);
          hull = { minX: -reach, minY: -reach, minZ: -reach, maxX: reach, maxY: reach, maxZ: reach };
        } else if (r.wMin !== 1 || r.wMax !== 1) {
          hull = scaleHull(hull, Math.min(r.wMin, 1), Math.max(r.wMax, 1));
        }
        unionInto(box, boxThrough(getEntry(pal, r.post, _post), hull, _tb));
      }
      if (r.collapse) {
        getEntry(pal, r.post, _post);
        grow(box, _post.t[0], _post.t[1], _post.t[2]);
      }
      if (r.untouched) unionInto(box, r.untouched);
    } else {
      unionInto(box, hull);
    }
    const p = r.piece;
    const out = p.box || (p.box = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 });
    out.minX = box.minX;
    out.minY = box.minY;
    out.minZ = box.minZ;
    out.maxX = box.maxX;
    out.maxY = box.maxY;
    out.maxZ = box.maxZ;
    if (box.minX <= box.maxX) unionInto(all, box);
  }
  return all.minX <= all.maxX
    ? { minX: all.minX, minY: all.minY, minZ: all.minZ, maxX: all.maxX, maxY: all.maxY, maxZ: all.maxZ }
    : null;
}

// ---- the shader's law, in JS ---------------------------------------------

const EMPTY_INFLUENCE = Object.freeze([0, 0]);

function vertexInfluences(row, vertex) {
  const stride = row.influenceStride, count = stride || 1, base = vertex * stride;
  const slots = new Array(SKIN_MAX_INFLUENCES).fill(EMPTY_INFLUENCE);
  for (let s = 0; s < count; s++) slots[s] = [row.infE[base + s], row.infW[base + s]];
  return slots;
}

const _acc = new Float32Array(12);
const _cmp = new Float32Array(12);

/**
 * ONE vertex by the vertex shader's law (renderer.js CHAR_SKIN_VS skinRows): the influences' rows accumulated in
 * slot order, the post composed onto the sum, the result applied to the stream position. For the readers that ask
 * for ONE posed point of a GPU-skinned body - the third-person muzzle (fpArm.js weaponMuzzle) - and for the pins,
 * which hold this law against skinBatch and placeAtBone. Null when the piece is not in the layout.
 */
export function skinnedVertex(layout, piece, v, pal = layout.palette, out = [0, 0, 0]) {
  const r = layout.byPiece.get(piece);
  if (!r || v < 0 || v >= r.n) return null;
  const slots = vertexInfluences(r, v);
  return skinPoint(pal, slots, r.postE[r.influenceStride ? v : 0], r.pos[v * 3], r.pos[v * 3 + 1], r.pos[v * 3 + 2], out);
}

/** MW-SMOOTH x MWNPC1: ONE vertex's normal by the shader's law - its authored normal through the composed 3x3,
 *  renormalised; zero where it has none (the face lights it then). Null when the piece is not in the layout. */
export function skinnedNormal(layout, piece, v, pal = layout.palette, out = [0, 0, 0]) {
  const r = layout.byPiece.get(piece);
  if (!r || v < 0 || v >= r.n) return null;
  if (!r.nrm) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return out;
  }
  const slots = vertexInfluences(r, v);
  return skinNormal(pal, slots, r.postE[r.influenceStride ? v : 0], r.nrm[v * 3], r.nrm[v * 3 + 1], r.nrm[v * 3 + 2], out);
}

/**
 * The stream's corner `c` by the shader's law - read off the STREAM exactly as the vertex attributes are, so a pin
 * holds the packing and the law together. `normal` asks for its normal instead (MW-SMOOTH x MWNPC1): the authored
 * normal through the same composed 3x3, renormalised - zero where there is none to light by (the face's then).
 */
export function skinStreamCorner(stream, floats, pairs, c, pal, out = [0, 0, 0], { normal = false } = {}) {
  const o = c * floats;
  const slots = [];
  for (let pr = 0; pr < pairs; pr++) {
    for (let s = 0; s < 4; s++)
      slots.push([stream[o + SKIN_STATIC_FLOATS + pr * 8 + s], stream[o + SKIN_STATIC_FLOATS + pr * 8 + 4 + s]]);
  }
  if (normal) return skinNormal(pal, slots, stream[o + floats - 1], stream[o + 6], stream[o + 7], stream[o + 8], out);
  return skinPoint(pal, slots, stream[o + floats - 1], stream[o], stream[o + 1], stream[o + 2], out);
}

/** The shader's normal: the composed 3x3 (skinPoint's, its translation never added) on the authored normal,
 *  renormalised as skinBatch renormalises - and zero, never a NaN, where the 3x3 or the normal is (CHAR_SKIN_VS). */
function skinNormal(pal, slots, postEntry, x, y, z, out) {
  composeAt(pal, slots, postEntry);
  const nx = _cmp[0] * x + _cmp[1] * y + _cmp[2] * z;
  const ny = _cmp[4] * x + _cmp[5] * y + _cmp[6] * z;
  const nz = _cmp[8] * x + _cmp[9] * y + _cmp[10] * z;
  const l2 = nx * nx + ny * ny + nz * nz;
  const k = l2 > 1e-24 ? 1 / Math.sqrt(l2) : 0;
  out[0] = nx * k;
  out[1] = ny * k;
  out[2] = nz * k;
  return out;
}

function skinPoint(pal, slots, postEntry, x, y, z, out) {
  composeAt(pal, slots, postEntry);
  out[0] = _cmp[0] * x + _cmp[1] * y + _cmp[2] * z + _cmp[3];
  out[1] = _cmp[4] * x + _cmp[5] * y + _cmp[6] * z + _cmp[7];
  out[2] = _cmp[8] * x + _cmp[9] * y + _cmp[10] * z + _cmp[11];
  return out;
}

/** The influences' rows accumulated in slot order and the post composed onto the sum, into _cmp (rows [a | t]). */
function composeAt(pal, slots, postEntry) {
  _acc.fill(0);
  for (const [e, w] of slots) {
    const o = Math.round(e) * 12;
    for (let i = 0; i < 12; i++) _acc[i] += pal[o + i] * w;
  }
  // composed = post o acc: rows [a | t], the post's 3x3 times the accumulated rows, its translation added once
  const q = Math.round(postEntry) * 12;
  for (let row = 0; row < 3; row++) {
    const p0 = pal[q + row * 4],
      p1 = pal[q + row * 4 + 1],
      p2 = pal[q + row * 4 + 2],
      pt = pal[q + row * 4 + 3];
    for (let col = 0; col < 4; col++) {
      _cmp[row * 4 + col] = p0 * _acc[col] + p1 * _acc[4 + col] + p2 * _acc[8 + col] + (col === 3 ? pt : 0);
    }
  }
}
