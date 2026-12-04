// MWNPC1 (2026-10-09, Mac: "I wanna do everything and ensure that performance isnt affected"): THE SKIN ON THE
// GPU - the first slice of the MW-NPC arc (bible/04-Characters/Morrowind-NPCs.md). Every third-person Morrowind body
// was skinned on the CPU per body per posed frame and its whole stream re-uploaded; it is laid out once now
// (formats/morrowind/mwGpuSkin.js), a pose writes a palette, and the vertex shader blends (renderer.js CHAR_SKIN_VS).
//
// The pins hold the GPU skin to the CPU skin it replaces, not to itself: the stream's every corner, read by the
// shader's law (skinStreamCorner - the GLSL's function in JS, held to the GLSL's text below), lands where poseAssembly
// + packFpArm put it, on the real fixture arm and on a hand-built piece that carries every case rule 39 and rule 40
// tell apart; the face normal the fragment takes off its derivatives is the packed path's lit normal under a mirrored
// lens, a mirrored model and a race's unequal scales; the boxes rule 42 gives are never smaller than the fold; and
// the rig asks the renderer for a palette a pose and never re-uploads the stream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseNif } from '../../../src/formats/morrowind/mwNifFile.js';
import { extractTracks, sampleTrack } from '../../../src/formats/morrowind/mwAnim.js';
import { accumRootRef } from '../../../src/formats/morrowind/mwSkin.js';
import { assembleFirstPersonArm, poseAssembly } from '../../../src/formats/morrowind/mwFirstPerson.js';
import { skinLayout, morphSkinLayout, skinSamePieces, packSkinStream, restreamMovedRows, writeSkinPalette, skinnedVertex, skinnedNormal, skinStreamCorner, skinStreamFloats,
  SKIN_PAL_ROW, SKIN_STATIC_FLOATS } from '../../../src/formats/morrowind/mwGpuSkin.js';
import { SKIN_PAL_ROW as ROW_HOME, SKIN_PALETTE_UNIT } from '../../../src/render/skinPalette.js';
import { packFpArm, pieceLanes, createFpArm, FP_FLOATS, gpuSkinOn } from '../../../src/combat/fpArm.js';
import { skinNormalMatrix, skinFaceFs } from '../../../src/render/renderer.js';
import { EL_CHAR_FS } from '../../../src/render/enhancedLighting.js';
import { classicLook } from '../../../src/render/classicShadowLane.js';
import { lookAt, mirrorProjectionX, multiply, perspective, transformPoint, trs } from '../../../src/world/mat4.js';
import { fixtureBodyDeps, countingRenderer, retailBodyDeps, shippedArchive } from '../../fixtures/mw/bodyRig.mjs';

import { getPref, setPref } from '../../../src/systems/uiPrefs.js';
import { modGroupEnabled, setModGroupEnabled } from '../../../src/systems/enhancedModResources.js';
import { ARMOR_MATERIAL } from '../../../src/systems/armorMaterials.js';
import { composeWornArmor } from '../../../src/formats/morrowind/mwItemMap.js';
import { set, CLOAK, isCloak } from '../../fixtures/mw/cloakRig.mjs';

const f = (n) => new Uint8Array(readFileSync(new URL(`../../fixtures/mw/${n}`, import.meta.url)));
const rd = (p) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
const close = (a, b, tol = 2e-5) => Math.abs(a - b) <= tol * (1 + Math.abs(b));

/** a deterministic stream of numbers in (-1, 1) - no Math.random in a pin */
function rng(seed) {
  let h = seed >>> 0;
  return () => { h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return ((h >>> 8) / 0x800000) - 1; };
}

/** THE FIXTURE ARM (perfrig1's): a skinned hand and a cuffed upper arm on armskel.nif, mirrored pieces included -
 *  and three hand-built pieces on its own bones that carry every case the layout must tell apart. */
async function fixtureArm() {
  const arm = await assembleFirstPersonArm({ skeletonBytes: f('armskel.nif'), parts: [{ slot: 'hand', bytes: f('armhand.nif') }, { slot: 'upperarm', bytes: f('armcuff.nif') }] });
  const tracks = extractTracks(parseNif(f('armidle.kf')));
  const refs = [...arm.skeleton.nodes.keys()];
  arm.pieces.push(...casesPieces(refs));
  return { arm, tracks, accumRoot: accumRootRef(arm.skeleton, tracks) };
}

/** Hand-built pieces on the skeleton's refs: a SKINNED one whose vertices are, in order - blended by two live bones
 *  (inexact weights that do not sum to one), by SIX (the second influence pair), by a live bone and a MISSING one
 *  (rule 40: skipped, not renormalised), by a missing bone alone (the collapse onto the post), by a weight of zero
 *  alone (the collapse too), by NO bone (untouched: the authored position), and by weights summing past one - with a
 *  rotated, translated skin transform, a shape transform and UVs that are not symmetric; a skinned one with a
 *  NEGATIVE weight (its own piece: the box law takes another branch for it); a RIGID one, mirrored, with a
 *  BoneOffset; a rigid one that HANGS. MW-SMOOTH x MWNPC1 (the arc's merge of main): each of those four authors its
 *  normals (unnormalised, and one of the skinned piece's ZERO), as a retail mesh does; the box cases author none. */
function casesPieces(refs) {
  const R = rng(7);
  const m3 = () => Array.from({ length: 9 }, () => R());
  const tr = () => ({ rotation: [0.36, 0.48, -0.8, -0.8, 0.6, 0, 0.48, 0.64, 0.6], translation: [R() * 3, R() * 3, R() * 3], scale: 1.1 });
  const positions = Float32Array.from({ length: 7 * 3 }, () => R() * 5);
  const bone = (ref, indices, weights) => ({ ref, indices: Uint16Array.from(indices), weights: Float32Array.from(weights), invBind: { a: m3(), t: [R(), R(), R()] } });
  const uvs = Float32Array.from({ length: 7 * 2 }, () => R());
  const normals = Float32Array.from({ length: 7 * 3 }, (_, i) => (i >= 18 ? 0 : R() * 2));   // vertex 6 authors a zero normal
  const skinned = {
    slot: 'cases', bone: 'x', kind: 'skinned', mirrored: false, source: null, attachRef: null, uvs, colors: null, material: null,
    batch: {
      positions, normals, uvs, colors: null, material: null, indices: Uint16Array.from([0, 1, 2, 3, 4, 5, 6, 0, 1]),
      skin: {
        transform: tr(), shapeTransform: tr(), skeletonRoot: -1, rootBone: -1,
        bones: [
          bone(refs[1], [0, 1, 2], [0.61, 0.13, 0.2]),
          bone(refs[2], [0, 1], [0.27, 0.1]),
          bone(refs[3], [1, 6], [0.1, 0.3]),
          bone(null, [2, 3], [0.5, 0.9]),
          bone(refs[4], [1, 4, 6], [0.2, 0, 1.1]),
          bone(refs[5], [1], [0.15]),
          bone(refs[6 % refs.length], [1], [0.12]),
        ],
      },
    },
    positions: new Float32Array(21), normals: new Float32Array(21), indices: Uint16Array.from([0, 1, 2, 3, 4, 5, 6, 0, 1]),
  };
  const src = Float32Array.from({ length: 4 * 3 }, () => R() * 2);
  const srcN = Float32Array.from({ length: 4 * 3 }, () => R());
  const rigid = { slot: 'casesRigid', bone: 'y', kind: 'rigid', mirrored: true, boneOffset: [0.3, -0.2, 0.7], hang: null,
    batch: null, source: src, sourceNormals: srcN, attachRef: refs[2], uvs: null, colors: null, material: null,
    positions: new Float32Array(12), normals: new Float32Array(12), indices: Uint16Array.from([0, 1, 2, 2, 3, 0]) };
  const hang = { rot: Float32Array.from([0, -1, 0, 1, 0, 0, 0, 0, 1]), hookLocal: [0.1, 0.2, 0.3], anchor: [0.05, 0, 0.4] };
  const hanging = { slot: 'casesHang', bone: 'z', kind: 'rigid', mirrored: false, boneOffset: null, hang,
    batch: null, source: Float32Array.from(src), sourceNormals: Float32Array.from(srcN), attachRef: refs[3], uvs: null, colors: null, material: null,
    positions: new Float32Array(12), normals: new Float32Array(12), indices: Uint16Array.from([0, 1, 2]) };
  const negPos = Float32Array.from({ length: 3 * 3 }, () => R() * 4);
  const negative = {
    slot: 'casesNeg', bone: 'w', kind: 'skinned', mirrored: false, source: null, attachRef: null, uvs: null, colors: null, material: null,
    batch: { positions: negPos, normals: Float32Array.from({ length: 9 }, () => R()), uvs: null, colors: null, material: null, indices: Uint16Array.from([0, 1, 2]),
      skin: { transform: tr(), shapeTransform: null, skeletonRoot: -1, rootBone: -1,
        bones: [bone(refs[1], [0, 1, 2], [0.7, 1.2, 0.5]), bone(refs[2], [1, 2], [-0.4, 0.5])] } },
    positions: new Float32Array(9), normals: new Float32Array(9), indices: Uint16Array.from([0, 1, 2]),
  };
  // THE BOX'S CASES, where the general matrices above would hide them inside a loose hull: one bone that turns
  // little (an identity inverse bind) carrying vertices far from the origin - three at full weight, one at a fifth (the
  // blend lies a fifth of the way out: scaled, outside the hull), one blended only by a missing bone (the collapse onto
  // the post's translation, near the origin), and one no bone touches, standing far off on its own
  const I3 = { a: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
  const boxCases = {
    slot: 'casesBox', bone: 'v', kind: 'skinned', mirrored: false, source: null, attachRef: null, uvs: null, colors: null, material: null,
    batch: { positions: Float32Array.from([30, 31, 29, 31, 30, 30, 29, 30, 31, 30, 30, 30, 0, 0, 0, -50, 70, -20]), uvs: null, colors: null, material: null,
      indices: Uint16Array.from([0, 1, 2, 3, 4, 5]),
      skin: { transform: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [1, 2, 3], scale: 1 }, shapeTransform: null, skeletonRoot: -1, rootBone: -1,
        bones: [{ ref: refs[1], indices: Uint16Array.from([0, 1, 2, 3]), weights: Float32Array.from([1, 1, 1, 0.2]), invBind: I3 },
          { ref: null, indices: Uint16Array.from([4]), weights: Float32Array.from([1]), invBind: I3 }] } },
    positions: new Float32Array(18), indices: Uint16Array.from([0, 1, 2, 3, 4, 5]),
  };
  // and the fifth-weight vertex again, on a piece with nothing else to widen its box: only the scaled hull holds it
  // MW-SMOOTH x MWNPC1: and a file whose normals do not match its vertices - posedNormals gives the piece none, so the
  // pack lights it by its faces, and so must the stream
  const scaled = {
    slot: 'casesScale', bone: 'u', kind: 'skinned', mirrored: false, source: null, attachRef: null, uvs: null, colors: null, material: null,
    batch: { positions: Float32Array.from([30, 31, 29, 31, 30, 30, 29, 30, 31, 30, 30, 30]), normals: Float32Array.from([0, 0, 1]), uvs: null, colors: null, material: null,
      indices: Uint16Array.from([0, 1, 2, 1, 2, 3]),
      skin: { transform: { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [1, 2, 3], scale: 1 }, shapeTransform: null, skeletonRoot: -1, rootBone: -1,
        bones: [{ ref: refs[1], indices: Uint16Array.from([0, 1, 2, 3]), weights: Float32Array.from([1, 1, 1, 0.2]), invBind: I3 }] } },
    positions: new Float32Array(12), indices: Uint16Array.from([0, 1, 2, 1, 2, 3]),
  };
  return [skinned, negative, boxCases, scaled, rigid, hanging];
}

const box = (b) => b && { minX: b.minX, minY: b.minY, minZ: b.minZ, maxX: b.maxX, maxY: b.maxY, maxZ: b.maxZ };
const contains = (outer, inner, eps = 1e-4) => outer.minX <= inner.minX + eps && outer.minY <= inner.minY + eps && outer.minZ <= inner.minZ + eps
  && outer.maxX >= inner.maxX - eps && outer.maxY >= inner.maxY - eps && outer.maxZ >= inner.maxZ - eps;

test('MWNPC1a the layout: entry 0 the identity, a post and a live bone each a skinned piece, a placement each rigid one; influences in bone order; the second pair only when a vertex needs it', async () => {
  const { arm } = await fixtureArm();
  const L = skinLayout(arm.pieces);
  assert.equal(L.ok, true, L.reason);
  assert.equal(SKIN_PAL_ROW, ROW_HOME, 'one home for the palette shape');
  assert.equal(L.pairs, 2, 'the cases piece blends one vertex by six bones - the second pair');
  assert.equal(L.most, 6);
  const cases = L.byPiece.get(arm.pieces.find((p) => p.slot === 'cases'));
  const bones = arm.pieces.find((p) => p.slot === 'cases').batch.skin.bones;
  assert.deepEqual([...cases.boneEntry].map((e) => e >= 0), bones.map((b) => b.ref != null), 'a missing bone takes no entry');
  const stride = cases.influenceStride;
  assert.equal(stride, 6);
  assert.equal(cases.infE.length, cases.n * stride);
  assert.equal(cases.infW.length, cases.n * stride);
  const rigid = L.rows.find(row => row.kind === 'rigid' && row.n > 1);
  assert.equal(rigid.influenceStride, 0);
  assert.deepEqual([rigid.infE.length, rigid.infW.length, rigid.postE.length], [1, 1, 1]);
  const slots = (v) => Array.from({ length: stride }, (_, s) => [cases.infE[v * stride + s], cases.infW[v * stride + s]]).filter(([e, w]) => e !== 0 || w !== 0);
  assert.deepEqual(slots(0).map(([e]) => e), [cases.boneEntry[0], cases.boneEntry[1]], 'vertex 0: its two bones, in bone order');
  assert.deepEqual(slots(1).map(([e]) => e), [0, 1, 2, 4, 5, 6].map((j) => cases.boneEntry[j]), 'vertex 1: six live bones in bone order; the zero weight dropped');
  assert.deepEqual(slots(2).map(([e]) => e), [cases.boneEntry[0]], 'vertex 2: the missing bone skipped (rule 40)');
  assert.deepEqual(slots(3), [], 'vertex 3: only a missing bone - no influence, the collapse');
  assert.deepEqual(slots(4), [], 'vertex 4: only a zero weight - the collapse too');
  assert.equal(cases.postE[3], cases.post); assert.equal(cases.postE[4], cases.post);
  assert.deepEqual(slots(5), [[0, 1]], 'vertex 5: untouched - the identity entry, weight one');
  assert.equal(cases.postE[5], 0, 'and an identity post: its authored position, as skinBatch keeps it');
  // the palette is three texels an entry, SKIN_PAL_ROW entries a row
  assert.equal(L.width, 3 * Math.min(L.entries, SKIN_PAL_ROW));
  assert.equal(L.palette.length, L.width * L.height * 4);
});

test('MWNPC1b the law: every vertex and every stream corner, by the shader\'s law off the palette, lands where the CPU skin and the pack put it - at several poses; and (MW-SMOOTH x MWNPC1) is lit by the normal the pack lights it by', async () => {
  const { arm, tracks, accumRoot } = await fixtureArm();
  const L = skinLayout(arm.pieces);
  const packed = packSkinStream(L, pieceLanes);
  assert.equal(packed.floats, skinStreamFloats(L.pairs));
  assert.equal(SKIN_STATIC_FLOATS, FP_FLOATS, 'the stream\'s static floats are the pack\'s corner, lane for lane');
  let cpu = null;
  let lit = 0, faced = 0;
  for (const time of [0, 0.37, 1.1, 2.6]) {
    poseAssembly(arm, { tracks, sampleTrack, time, accumRoot });
    cpu = packFpArm(arm.pieces, cpu);
    writeSkinPalette(L, arm);
    for (const r of L.rows) {
      for (let v = 0; v < r.n; v++) {
        const got = skinnedVertex(L, r.piece, v);
        for (let k = 0; k < 3; k++) assert.ok(close(got[k], r.piece.positions[v * 3 + k]), `t ${time} ${r.piece.slot} v${v}[${k}]: ${got[k]} vs ${r.piece.positions[v * 3 + k]}`);
        // MW-SMOOTH x MWNPC1: its normal is the one skinBatch / placeNormalsAtBone posed (zero where that is zero)
        const n = skinnedNormal(L, r.piece, v);
        const want = r.piece.normals ? [...r.piece.normals.subarray(v * 3, v * 3 + 3)] : [0, 0, 0];
        for (let k = 0; k < 3; k++) assert.ok(close(n[k], want[k], 1e-4), `t ${time} ${r.piece.slot} v${v} normal[${k}]: ${n[k]} vs ${want[k]}`);
      }
    }
    const corners = cpu.packed.length / FP_FLOATS;
    assert.equal(corners, packed.stream.length / packed.floats, 'one corner for each the pack writes');
    for (let c = 0; c < corners; c++) {
      const got = skinStreamCorner(packed.stream, packed.floats, L.pairs, c, L.palette);
      const o = c * FP_FLOATS, s = c * packed.floats;
      for (let k = 0; k < 3; k++) assert.ok(close(got[k], cpu.packed[o + k]), `t ${time} corner ${c}[${k}]: ${got[k]} vs ${cpu.packed[o + k]}`);
      // the static lanes: the pack's diffuse (3-5), UV (9-10) and emission (11-13), bit for bit - PIN MOVED (MW-SMOOTH x
      // MWNPC1): its normal lanes (6-8) hold the AUTHORED normal, which the shader turns
      assert.deepEqual([...packed.stream.subarray(s + 3, s + 6), ...packed.stream.subarray(s + 9, s + 14)], [...cpu.packed.subarray(o + 3, o + 6), ...cpu.packed.subarray(o + 9, o + 14)], `corner ${c}: the static floats are the pack's`);
      // the corner's normal by the shader's law: the pack's posed vertex normal - or zero where the pack lit the corner by
      // its triangle's face, which the fragment then takes off the derivatives (MWNPC1f holds that half)
      const n = skinStreamCorner(packed.stream, packed.floats, L.pairs, c, L.palette, [0, 0, 0], { normal: true });
      const pn = [...cpu.packed.subarray(o + 6, o + 9)];
      if (n[0] !== 0 || n[1] !== 0 || n[2] !== 0) {
        for (let k = 0; k < 3; k++) assert.ok(close(n[k], pn[k], 1e-4), `t ${time} corner ${c} normal[${k}]: ${n[k]} vs ${pn[k]}`);
        lit++;
      } else {
        const t0 = c - (c % 3), q = (i) => [...cpu.packed.subarray((t0 + i) * FP_FLOATS, (t0 + i) * FP_FLOATS + 3)];
        const a = q(0), b = q(1), d = q(2);
        const range = cpu.ranges.find((rg) => c >= rg.first && c < rg.first + rg.count);
        const fc = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]);
        // a triangle the collapse folded to nothing has no face: the pack's up (it covers no pixel to light)
        const face = Math.hypot(...fc) > 1e-8 ? norm(fc).map((x) => x * (range.piece.mirrored ? -1 : 1)) : [0, 1, 0];
        for (let k = 0; k < 3; k++) assert.ok(close(pn[k], face[k], 1e-3), `t ${time} corner ${c}: zero by the law, so the pack lit it by its face`);
        faced++;
      }
    }
  }
  assert.deepEqual(packed.ranges.map((r) => [r.first, r.count, r.slot, r.piece, r.textureFile]), cpu.ranges.map((r) => [r.first, r.count, r.slot, r.piece, r.textureFile]), 'the ranges are the pack\'s');
  assert.ok(lit >= 40 && faced >= 40, `both halves seen: ${lit} corners lit by their own normal, ${faced} by their face`);
});

test('MWNPC1c the boxes (rule 42): off the palette alone, every piece\'s box holds the CPU fold\'s, and the union the assembly\'s bounds - at every pose; a CPU-skinned pose keeps its exact fold', async () => {
  const { arm, tracks, accumRoot } = await fixtureArm();
  const L = skinLayout(arm.pieces);
  for (const time of [0, 0.37, 1.1, 2.6, 3.3]) {
    poseAssembly(arm, { tracks, sampleTrack, time, accumRoot });
    const exact = new Map(arm.pieces.map((p) => [p, box(p.box)]));
    const bounds = box(arm.bounds);
    writeSkinPalette(L, arm);
    for (const p of arm.pieces) assert.deepEqual(box(p.box), exact.get(p), 'a CPU-skinned pose: the fold stands, untouched by the palette');
    assert.equal(arm.cpuSkinned, true);
    poseAssembly(arm, { tracks, sampleTrack, time, accumRoot, skin: false });
    assert.equal(arm.cpuSkinned, false);
    writeSkinPalette(L, arm);
    for (const p of arm.pieces) assert.ok(contains(p.box, exact.get(p)), `t ${time} ${p.slot}: the palette's box ${JSON.stringify(box(p.box))} holds the fold ${JSON.stringify(exact.get(p))}`);
    assert.ok(contains(arm.bounds, bounds), 'and the union the assembly\'s bounds');
  }
});

test('MWNPC1d skin: false poses the skeleton and leaves the pieces - no CPU blend, no placement, no fold', async () => {
  const { arm, tracks, accumRoot } = await fixtureArm();
  poseAssembly(arm, { tracks, sampleTrack, time: 0.5, accumRoot });
  const before = arm.pieces.map((p) => Float32Array.from(p.positions));
  const calls = { skin: 0 };
  const skinBatch = arm.fns.skinBatch;
  arm.fns = { ...arm.fns, skinBatch: (...a) => { calls.skin++; return skinBatch(...a); } };
  const mats = arm.mats;
  poseAssembly(arm, { tracks, sampleTrack, time: 1.7, accumRoot, skin: false });
  assert.equal(calls.skin, 0, 'no piece blended on the CPU');
  arm.pieces.forEach((p, i) => assert.deepEqual([...p.positions], [...before[i]], `${p.slot}: its CPU positions are left as they stood`));
  assert.notEqual(arm.mats, mats, 'and the skeleton WAS posed - this frame\'s matrices');
  poseAssembly(arm, { tracks, sampleTrack, time: 1.7, accumRoot });
  assert.ok(calls.skin > 0, 'the default still skins on the CPU');
});

test('MWNPC1e a vertex past the shader\'s eight influences is REFUSED with a sentence, never trimmed (rule 39); a piece list is matched by identity', async () => {
  const { arm } = await fixtureArm();
  const cases = arm.pieces.find((p) => p.slot === 'cases');
  const refs = [...arm.skeleton.nodes.keys()];
  const nine = Array.from({ length: 9 }, (_, i) => ({ ref: refs[i % refs.length], indices: Uint16Array.from([0]), weights: Float32Array.from([0.1]), invBind: { a: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] } }));
  const wide = { ...cases, batch: { ...cases.batch, skin: { ...cases.batch.skin, bones: nine } } };
  const refused = skinLayout([wide]);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /9 bones/);
  // a weight of zero is no influence: four live bones and a fifth at zero is ONE pair, not two
  const fourAndZero = nine.slice(0, 5).map((b, i) => ({ ...b, weights: Float32Array.from([i === 4 ? 0 : 0.25]) }));
  const four = skinLayout([{ ...wide, batch: { ...wide.batch, skin: { ...wide.batch.skin, bones: fourAndZero } } }]);
  assert.equal(four.ok, true);
  assert.equal(four.most, 4, 'the zero weight is not counted');
  assert.equal(four.pairs, 1);
  const eight = skinLayout([{ ...wide, batch: { ...wide.batch, skin: { ...wide.batch.skin, bones: nine.slice(0, 8) } } }]);
  assert.equal(eight.ok, true, 'eight is carried');
  assert.equal(eight.pairs, 2);
  const L = skinLayout(arm.pieces);
  assert.equal(skinSamePieces(L, arm.pieces), true);
  assert.equal(skinSamePieces(L, [...arm.pieces]), true, 'a copied list of the same pieces is the same body');
  assert.equal(skinSamePieces(L, arm.pieces.map((p) => (p === cases ? { ...p } : p))), false, 'a swapped piece is not');
  assert.equal(skinSamePieces(L, arm.pieces.slice(1)), false, 'nor a shorter list');
  assert.equal(skinSamePieces(L, arm.pieces.slice(0, -1)), false, 'nor a prefix of the same pieces');
});

/** The fragment shader's face normal (renderer.js SKIN_FACE_DECL charFaceNormal), in JS: the derivatives of vRel
 *  over a triangle drawn at window positions sa, sb, sc, the winding against the front face, the normal matrix and
 *  the flip. */
function fsFaceNormal(A, B, C, sa, sb, sc, { frontCW, nrm, flip }) {
  const u = [sb[0] - sa[0], sb[1] - sa[1]], v = [sc[0] - sa[0], sc[1] - sa[1]];
  const det = u[0] * v[1] - u[1] * v[0];
  const AB = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], AC = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
  const dx = [0, 1, 2].map((k) => (AB[k] * v[1] - AC[k] * u[1]) / det);
  const dy = [0, 1, 2].map((k) => (AC[k] * u[0] - AB[k] * v[0]) / det);
  const d = cross(dx, dy);
  const front = frontCW ? det < 0 : det > 0;   // GL: a positive window area is counter-clockwise
  const ccw = front !== frontCW;
  const nw = ccw ? d : d.map((x) => -x);
  const n = [0, 1, 2].map((r) => flip * (nrm[r] * nw[0] + nrm[3 + r] * nw[1] + nrm[6 + r] * nw[2]));   // column-major mat3 x vec3
  return norm(n);
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };

test('MWNPC1f the face normal: the derivatives\' cross, signed by the winding against the CW front face, through sign(det M) M M^T and the flip, IS the packed path\'s lit normal - mirrored lens, mirrored model, unequal race scales', () => {
  const R = rng(11);
  const proj = mirrorProjectionX(perspective(1.1, 1.4, 0.1, 500));
  const view = lookAt([3, 2, 9], [0, 1, 0], [0, 1, 0]);
  const W = 640, H = 480;
  const toWindow = (w) => {
    const pv = multiply(proj, view);
    const x = pv[0] * w[0] + pv[4] * w[1] + pv[8] * w[2] + pv[12], y = pv[1] * w[0] + pv[5] * w[1] + pv[9] * w[2] + pv[13];
    const q = pv[3] * w[0] + pv[7] * w[1] + pv[11] * w[2] + pv[15];
    return [(x / q + 1) / 2 * W, (y / q + 1) / 2 * H];
  };
  let tested = 0;
  for (const [sx, sy, sz] of [[-0.0143, 0.0157, 0.013], [0.012, 0.012, 0.012], [-0.011, 0.0149, 0.0118]]) {
    const model = multiply(trs(0.2, 0.1, -0.3, 23, 37, 11, sx, sy, sz), trs(0, 0, 0, -90, 0, 0));   // turned about all three axes: M M^T has every off-diagonal
    const nrm = skinNormalMatrix(model);
    const m3 = (p) => [model[0] * p[0] + model[4] * p[1] + model[8] * p[2], model[1] * p[0] + model[5] * p[1] + model[9] * p[2], model[2] * p[0] + model[6] * p[1] + model[10] * p[2]];
    for (const flip of [1, -1]) {
      for (let i = 0; i < 40; i++) {
        const a = [R() * 60, R() * 60, R() * 60 + 60], b = [a[0] + R() * 20, a[1] + R() * 20, a[2] + R() * 20], c = [a[0] + R() * 20, a[1] + R() * 20, a[2] + R() * 20];
        // the packed path: flip x normalize(cross(b - a, c - a)) in the model, then the VS's mat3(uModel), then the FS's normalize
        const nm = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])).map((x) => x * flip);
        const want = norm(m3(nm));
        const got = fsFaceNormal(m3(a), m3(b), m3(c), toWindow(transformPoint(model, ...a)), toWindow(transformPoint(model, ...b)), toWindow(transformPoint(model, ...c)), { frontCW: true, nrm, flip });
        const dot = got[0] * want[0] + got[1] * want[1] + got[2] * want[2];
        assert.ok(dot > 1 - 1e-6, `scale ${sx},${sy},${sz} flip ${flip} tri ${i}: ${got} vs ${want}`);
        tested++;
      }
    }
  }
  assert.equal(tested, 240);
});

test('MWNPC1g the GLSL says what its JS law says: the blend, the post composed once, the face normal\'s sign and matrices; every lane\'s character shader takes the edit, and one without the input refuses it', () => {
  const src = rd('src/render/renderer.js');
  const vs = src.match(/const CHAR_SKIN_VS = `([\s\S]*?)`;/)[1];
  for (const line of [
    'int row = g / ${SKIN_PAL_ROW};',
    'int col = (g - row * ${SKIN_PAL_ROW}) * 3;',
    'a0 += r0 * w; a1 += r1 * w; a2 += r2 * w;',
    'if (uSkin > 1.5) {',
    'skinEntry(aSkinPost, q0, q1, q2);',
    // PIN MOVED (MW-SMOOTH x MWNPC1): the composed rows are made once and move both the position and the normal
    '  c0 = q0.x * a0 + q0.y * a1 + q0.z * a2 + vec4(0.0, 0.0, 0.0, q0.w);',
    '    p = vec3(dot(c0.xyz, aPos) + c0.w, dot(c1.xyz, aPos) + c1.w, dot(c2.xyz, aPos) + c2.w);',
    '    vec3 m = vec3(dot(c0.xyz, aNormal), dot(c1.xyz, aNormal), dot(c2.xyz, aNormal));',
    '    n = l2 > 1e-24 ? m * inversesqrt(l2) : vec3(0.0);',
    'vNormalV = mat3(uModel) * n;',
    'vRel = mat3(uModel) * p;',
    'vec4 world = uModel * vec4(p, 1.0);',
  ]) assert.ok(vs.includes(line), `CHAR_SKIN_VS: ${line}`);
  for (const line of [
    'vec3 d = cross(dFdx(vRel), dFdy(vRel));',
    'if (uSkin < 0.5) return vNormalV;',
    'if (dot(vNormalV, vNormalV) > 1e-20) return vNormalV;',   // MW-SMOOTH x MWNPC1: the skinned normal first, the face where it is zero
    'bool ccw = gl_FrontFacing != (uFrontCW > 0.5);',
    'vec3 nw = ccw ? d : -d;',
    'return normalize(uSkinFlip * (uSkinNrm * nw));',
  ]) assert.ok(src.includes(line), `the face normal: ${line}`);
  assert.ok(src.includes('char: this._charSkinProgram(src.charFs),') && src.includes('const program = this._buildProgram(CHAR_SKIN_VS, skinFaceFs(fs));'), 'the world set builds its character program from the skin VS and the edited lane shader');
  assert.ok(src.includes("vs: { mesh: VS, bb: BB_VS, terrain: TERRAIN_VS, char: CHAR_VS, charSkin: CHAR_SKIN_VS }"), 'the shadow pass keeps the unskinned CHAR_VS');   // PIN MOVED (MWNPC16): and takes the skinned one for a body's own shadow
  const classic = src.match(/const CHAR_FS = `([\s\S]*?)`;/)[1];
  for (const [name, fs] of [['classic', classic], ['lane', EL_CHAR_FS], ['classic-shadow lane', classicLook(EL_CHAR_FS)]]) {
    const out = skinFaceFs(fs);
    assert.ok(out.includes('vec3 vNormal;') && !out.includes('in vec3 vNormal;'), `${name}: the input became the global`);
    assert.ok(out.includes('void main() {\n  vNormal = charFaceNormal();'), `${name}: filled at the top of main, before any discard`);
  }
  assert.throws(() => skinFaceFs('#version 300 es\nvoid main() {}'), /MWNPC1/);
  assert.equal(SKIN_PALETTE_UNIT, 21);
});

test('MWNPC1h drawCharacter: the palette sampler always reads a complete texture, the body\'s for its draw and the identity after; drawCharacter records no shadow under the sprite target - a body casts through recordShadowBody (MWNPC16, section 24)', () => {
  const src = rd('src/render/renderer.js');
  const draw = src.slice(src.indexOf('  drawCharacter(mesh, modelMatrix, shadowSphere = null) {'), src.indexOf('  _charSpriteRT() {'));
  // PIN MOVED (MWNPC16): the shadow door no longer turns a skinned body away - it casts through its own skinned depth
  // program (test/render/mwnpc16_bodyshadow.test.js) - but drawCharacter still records nothing under the sprite target, the one
  // place a skinned body is drawn: its shadow is recordShadowBody's, from drawThird
  assert.ok(draw.includes('if (this._casting && this._spriteDepth === 0 && this._studioDepth === 0) this._shadows.recordCharacter(mesh, modelMatrix, shadowSphere);'), 'the sprite target records no shadow');
  assert.ok(draw.includes('    if (skin) {\n      gl.uniform1f(c.skin, skin.pairs);'), 'uSkin set only by a skinned draw (LA-COST1: an unskinned call sends nothing new)');
  assert.ok(draw.includes('gl.bindTexture(gl.TEXTURE_2D, skin.tex);'));
  const once = src.slice(src.indexOf('  _charSkinProgram(fs) {'), src.indexOf('  /** LA-COST7 (2026-09-27, Mac: "performance improvements"): THE SET\'S LOCATIONS'));
  assert.ok(once.includes("gl.uniform1i(gl.getUniformLocation(program, 'uSkinPalette'), SKIN_PALETTE_UNIT);"), 'the palette unit, set at link');
  assert.ok(once.includes("gl.uniform1f(gl.getUniformLocation(program, 'uFrontCW'), 1);") && src.includes('    gl.frontFace(gl.CW);'), 'and the front face, CW as the constructor sets it');
  assert.ok(once.includes('this._skinIdentityTex();'), 'and the identity on the unit');
  const after = draw.slice(draw.indexOf("if (skin) {\n      // MWNPC1: the identity back on the unit"));
  assert.ok(after.includes('gl.bindTexture(gl.TEXTURE_2D, this._skinIdentityTex());') && after.includes('gl.uniform1f(c.skin, 0);'), 'the identity back, and the skin off, after a skinned draw');
});

/** the counting renderer, with the skinned path: meshes minted each way, palettes written, streams re-uploaded */
function skinRenderer() {
  const r = countingRenderer();
  Object.assign(r.c, { skinMeshes: 0, palettes: 0, thirdPacked: 0 });
  const plain = r.createCharacterMesh;
  r.createCharacterMesh = (packed, opts) => { if (opts && opts.bounds === false) r.c.thirdPacked++; return plain(packed, opts); };
  r.createSkinnedCharacterMesh = (stream, o) => { r.c.skinMeshes++; return { vao: {}, buffers: [], count: stream.length / o.floats, floats: o.floats, skin: { tex: {}, ...o } }; };
  r.updateSkinPalette = (mesh, data) => { r.c.palettes++; r.lastPalette = Float32Array.from(data); };
  r.updateSkinStream = () => { r.c.streams = (r.c.streams | 0) + 1; };   // MW-BOW1 x MWNPC1: a moved part's corners
  r.releaseCharacterSkin = () => {};
  return r;
}
const cam = () => ({ pos: [0, 0, 0], yaw: 0, pitch: 0, move: { forward: 0, speed: 0, grounded: true } });

test('MWNPC1i the rig: a third-person body on a renderer with the skinned path is laid out once and posed by its palette alone - no stream re-upload, no packed mesh; the door shuts it back to the CPU skin', async () => {
  const renderer = skinRenderer();
  const arm = createFpArm();
  arm.attach(renderer, cam);
  const res = await arm.build({ race: 'fprace', deps: fixtureBodyDeps() });
  assert.equal(res.ok, true, res.error);
  assert.equal(arm.setViewMode('third'), true);
  arm.update(1 / 60);
  const cpuOf = () => arm.thirdMesh().ranges.map((r) => [...r.piece.positions]);
  const before = cpuOf(), palette0 = renderer.lastPalette;
  for (let i = 0; i < 5; i++) arm.update(1 / 60);
  assert.notDeepEqual([...renderer.lastPalette], [...palette0], 'the fixture idle animates - the palette follows it');
  assert.deepEqual(cpuOf(), before, 'and no piece was blended or placed on the CPU while it did (poseAssembly skin: false)');
  assert.equal(renderer.c.skinMeshes, 1, 'one skinned mesh, laid out once');
  assert.equal(renderer.c.palettes, 6, 'a palette each posed frame');
  assert.equal(renderer.c.uploads, 0, 'and not one stream re-upload');
  assert.equal(renderer.c.thirdPacked, 0, 'no packed third-person mesh minted');
  assert.equal(arm.status().third.skin, 'gpu');
  assert.ok(arm.thirdMesh().skin, 'the body\'s mesh is the skinned one');
  arm.update(1 / 60, { pose: false });
  assert.equal(renderer.c.palettes, 6, 'a clocks-only step writes no palette (PEER-CADENCE)');
  const drawn = arm.drawThird({ clientHeight: 480, clientWidth: 640 }, { proj: perspective(1.1, 1.3, 0.1, 100), view: lookAt([0, 1.5, 4], [0, 1, 0], [0, 1, 0]), eye: [0, 1.5, 4], feet: [0, 0, 0], yaw: 0 });
  assert.equal(drawn, true, 'the body draws, framed by the palette\'s boxes');
  assert.equal(renderer.c.sprites, 1);
  // the bisect door
  const had = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { value: { search: '?gpuskin=off' }, configurable: true, writable: true });
  try {
    assert.equal(gpuSkinOn(renderer), false);
    arm.update(1 / 60);
    assert.equal(arm.status().third.skin, 'cpu', '?gpuskin=off: the CPU skin');
    assert.equal(renderer.c.uploads + renderer.c.thirdPacked >= 1, true, 'its packed mesh minted');
    assert.equal(arm.thirdMesh().skin, undefined);
  } finally {
    if (had) Object.defineProperty(globalThis, 'location', had); else delete globalThis.location;
  }
  arm.update(1 / 60);
  assert.equal(arm.status().third.skin, 'gpu', 'the door open again: laid out again');
  assert.equal(renderer.c.skinMeshes, 2);
  assert.equal(gpuSkinOn(countingRenderer()), false, 'a renderer without the path keeps the CPU skin - every earlier pin\'s renderer');
  // the third-person muzzle asks the palette for its one point (skinnedVertex - MWNPC1b holds it to the CPU skin)
  const src = rd('src/combat/fpArm.js');
  assert.ok(src.includes('const at = thirdMesh && thirdMesh.skin && thirdSkin ? skinnedVertex(thirdSkin, piece, muzzleIndexOf(piece)) : posedVertex(piece.positions, muzzleIndexOf(piece));'));
});

test('the local rig keeps its indexed body when the classic cape is worn, removed and equipped again', async () => {
  const previous = getPref('modelCustomization');
  const enabled = modGroupEnabled('cloak-animation');
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
  const renderer = skinRenderer();
  renderer.indexedCharacterMeshes = true;
  const changes = [];
  renderer.updateSkinStream = (mesh, offset, data, positionsOnly) => changes.push({ mesh, offset, data, positionsOnly });
  const arm = createFpArm({ playerAppearance: true });
  arm.attach(renderer, cam);
  const steel = set(ARMOR_MATERIAL.Steel).map(piece => ({ ...piece, kind: 'armor' }));
  const dressed = [...steel, CLOAK];
  const models = composeWornArmor({ pieces: dressed, armors: [], bodyPool: [], helmStyle: 'open' })
    .adds.map(row => 'meshes/' + row.model);
  try {
    setPref('modelCustomization', true);
    setModGroupEnabled('cloak-animation', true);
    const built = await arm.build({ race: 'fprace', armor: dressed, deps: retailBodyDeps({ before: [shippedArchive(models)] }) });
    assert.ok(built.ok && built.third?.ok, built.error ?? built.third?.error);
    const frame = () => {
      arm.setViewMode('third');
      arm.update(1 / 60);
      assert.equal(arm.status().third.skin, 'gpu');
      const mesh = arm.thirdMesh();
      assert.ok(mesh.skin.indices instanceof Uint32Array);
      return mesh;
    };
    const first = frame();
    const cloak = first.ranges.find(range => isCloak(range.piece));
    assert.ok(cloak?.piece.clothPhysics);
    assert.ok(first.ranges.some(range => !isCloak(range.piece) && range.count > 0));
    assert.equal(frame(), first);
    assert.equal(changes.length, 1, 'only the cloak needs a per-frame vertex upload');
    const [patch] = changes;
    const vertices = new Set(first.skin.indices.subarray(cloak.first, cloak.first + cloak.count));
    assert.equal(patch.mesh, first);
    assert.equal(patch.positionsOnly, true);
    assert.equal(patch.offset, Math.min(...vertices));
    assert.equal(patch.data.length, vertices.size * 6);
    assert.ok(patch.data.every(Number.isFinite));
    const before = renderer.c.palettes;
    const removed = await arm.setWorn(steel);
    assert.ok(removed.ok && removed.third?.ok, removed.error ?? removed.third?.error);
    const bare = frame();
    assert.notEqual(bare, first);
    assert.equal(bare.ranges.some(range => isCloak(range.piece)), false);
    const restored = await arm.setWorn(dressed);
    assert.ok(restored.ok && restored.third?.ok, restored.error ?? restored.third?.error);
    const wornAgain = frame();
    assert.notEqual(wornAgain, bare);
    assert.equal(renderer.c.palettes, before + 2);
    assert.deepEqual(wornAgain.ranges.map(range => [range.slot, range.count]), first.ranges.map(range => [range.slot, range.count]));
  } finally {
    arm.unload();
    setPref('modelCustomization', previous);
    setModGroupEnabled('cloak-animation', enabled);
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  }
});

test('indexed skin packets expand bit-for-bit after posing, source updates and repacking', async () => {
  const { arm } = await fixtureArm();
  const pieces = arm.pieces.filter(p => p.positions && p.indices);
  const posed = pieces.find(p => p.kind !== 'skinned');
  const movingSkin = pieces.find(p => p.kind === 'skinned');
  const rigid = pieces.find(p => p !== posed && p.kind !== 'skinned');
  posed.indices = Uint16Array.of(0, 1, 2, 2, 1, 0);
  const flat = skinLayout(pieces, new Set([posed]));
  const compact = skinLayout(pieces, new Set([posed]));
  assert.ok(flat.ok && compact.ok && rigid && movingSkin);
  const original = packSkinStream(flat, pieceLanes);
  const packed = packSkinStream(compact, pieceLanes, { indexed: true });
  assert.ok(packed.indices instanceof Uint32Array);
  assert.deepEqual(packed.ranges, original.ranges);
  const compare = () => {
    const words = new Uint32Array(packed.stream.buffer);
    const expanded = new Uint32Array(original.stream.length);
    for (const [c, v] of packed.indices.entries()) {
      expanded.set(words.subarray(v * packed.floats, (v + 1) * packed.floats), c * packed.floats);
    }
    assert.deepEqual(expanded, new Uint32Array(original.stream.buffer));
  };
  compare();
  const apply = (p, rows) => {
    for (const row of rows) {
      if (!row.positionsOnly) p.stream.set(row.data, row.offset);
      else for (let v = 0; v * 6 < row.data.length; v++) {
        const offset = (row.offset + v) * p.floats, k = v * 6;
        p.stream.set(row.data.subarray(k, k + 3), offset);
        p.stream.set(row.data.subarray(k + 3, k + 6), offset + 6);
      }
    }
  };
  posed.positions = Float32Array.from(posed.positions, x => x + 1);
  movingSkin.batch.positions = Float32Array.from(movingSkin.batch.positions, x => x + 2);
  rigid.source = Float32Array.from(rigid.source, x => x + 3);
  for (const p of [posed, movingSkin, rigid]) p.sourceGen = (p.sourceGen | 0) + 1;
  const changes = restreamMovedRows(compact, pieceLanes);
  assert.equal(changes.length, 3);
  assert.equal(changes.filter(row => row.positionsOnly).length, 1);
  const movedPose = changes.find(row => row.positionsOnly);
  assert.equal(movedPose.data.length, 3 * 6, 'the upload stops before the next body piece');
  assert.ok(movedPose.data.every(Number.isFinite));
  apply(packed, changes);
  apply(original, restreamMovedRows(flat, pieceLanes));
  compare();
  assert.deepEqual(restreamMovedRows(compact, pieceLanes), []);
  const restored = packSkinStream(compact, pieceLanes);
  assert.equal(restored.indices, undefined);
  assert.deepEqual(restored.stream, original.stream);
  const again = packSkinStream(compact, pieceLanes, { indexed: true });
  assert.deepEqual(again.indices, packed.indices);
  assert.deepEqual(again.stream, packed.stream);
});

test('a skin without reusable vertices keeps its original stream and detects a new topology', async () => {
  const { arm } = await fixtureArm();
  const p = { ...arm.pieces.find(p => p.kind !== 'skinned' && p.indices?.length >= 3), indices: Uint32Array.of(0, 1, 2) };
  const layout = skinLayout([p]);
  const before = packSkinStream(layout, pieceLanes), after = packSkinStream(layout, pieceLanes, { indexed: true });
  assert.deepEqual(after, before);
  assert.equal(layout.rows[0].firstCorners, null);
  assert.equal(skinSamePieces(layout, [p]), true);
  p.indices = Uint32Array.of(2, 1, 0);
  assert.equal(skinSamePieces(layout, [p]), false);
});

test('indexed skin resolves only referenced material vertices and shares its cache across CPU use and source changes', async () => {
  const { arm } = await fixtureArm();
  const base = arm.pieces.find(p => p.kind !== 'skinned' && p.indices?.length >= 3);
  let reads = 0;
  function material(diffuse) {
    return { get vertexColorMode() { reads++; return 0; }, diffuse, emissive: [0.1, 0.2, 0.3] };
  }
  const p = { ...base, indices: Uint32Array.of(2, 0, 1, 0, 2, 1), material: material([0.25, 0.5, 0.75]), _packLanes: null };
  const L = skinLayout([p]);
  const packed = packSkinStream(L, pieceLanes, { indexed: true });
  assert.deepEqual([...packed.indices], [0, 1, 2, 1, 0, 2]);
  assert.equal(reads, 6);
  const compactLanes = p._packLanes.lanes;
  assert.equal(compactLanes.length, 3 * 8);
  assert.deepEqual(packSkinStream(L, pieceLanes, { indexed: true }).stream, packed.stream);
  p.sourceGen = (p.sourceGen | 0) + 1;
  assert.deepEqual(restreamMovedRows(L, pieceLanes)[0].data, packed.stream);
  assert.equal(p._packLanes.lanes, compactLanes);
  assert.equal(reads, 6, 'repacking and moving rigid rows reuse static material values');
  const expanded = pieceLanes(p);
  assert.equal(reads, 6);
  assert.equal(expanded.length, 6 * 8);
  for (let c = 0; c < packed.indices.length; c++) {
    const v = packed.indices[c];
    assert.deepEqual(expanded.subarray(c * 8, c * 8 + 8), compactLanes.subarray(v * 8, v * 8 + 8));
  }
  assert.deepEqual(packSkinStream(L, pieceLanes, { indexed: true }).stream, packed.stream);
  assert.equal(p._packLanes.lanes, expanded, 'the indexed GPU can also use the expanded CPU cache');

  p.material = material([1, 0.75, 0.5]);
  p.sourceGen++;
  const changed = restreamMovedRows(L, pieceLanes)[0].data;
  assert.equal(reads, 12);
  assert.equal(p._packLanes.lanes.length, 3 * 8);
  assert.deepEqual([...changed.subarray(3, 6)], [1, 0.75, 0.5]);
  const expected = packSkinStream(L, row => pieceLanes(row), { indexed: true });
  assert.deepEqual(changed, expected.stream);
  assert.equal(reads, 12);
});


test('GPU palette entries stay independent during live bind edits, lab fits and external writes', async () => {
  const { arm, tracks, accumRoot } = await fixtureArm();
  poseAssembly(arm, { tracks, sampleTrack, time: 0.37, accumRoot });
  const first = arm.pieces.find(piece => piece.slot === 'casesScale');
  const second = structuredClone(first);
  const skinA = first.batch.skin, skinB = second.batch.skin;
  skinA.transform.translation.fill(0);
  skinB.transform.translation.fill(0);
  const layout = skinLayout([first, second]);
  const assembly = { ...arm, cpuSkinned: true };
  const write = (target = layout.palette) => writeSkinPalette(layout, assembly, target);
  const row = (data, entry) => data.slice(entry * 12, entry * 12 + 12);
  const [left, right] = layout.rows;
  assert.notEqual(left.post, right.post);
  assert.notEqual(left.boneEntry[0], right.boneEntry[0]);
  const base = write().slice();
  assert.deepEqual(row(base, left.boneEntry[0]), row(base, right.boneEntry[0]));
  assert.deepEqual(row(base, left.post), row(base, 0));

  const bone = skinB.bones[0];
  bone.invBind.t[0] = 7;
  skinB.transform.translation[0] = 5;
  const external = new Float32Array(base.length).fill(NaN);
  assert.equal(write(external), external);
  assert.deepEqual(row(external, left.boneEntry[0]), row(base, left.boneEntry[0]));
  assert.notDeepEqual(row(external, right.boneEntry[0]), row(base, left.boneEntry[0]));
  assert.equal(row(external, right.post)[3], 5);
  assert.deepEqual(layout.palette, base);

  bone.invBind.t[0] = 0;
  skinB.transform.translation[0] = 0;
  const oldTool = globalThis.__mwPoseAssemblyEdit;
  try {
    globalThis.__mwPoseAssemblyEdit = () => {};
    second.labFit = { a: [1,0,0,0,1,0,0,0,1], t: [0,6,0] };
    const fitted = write();
    assert.equal(row(fitted, right.post)[7], 6);
    assert.deepEqual(row(fitted, left.post), row(base, left.post));
    second.labFit = null;
    assert.deepEqual(write(), base);
  } finally {
    if (oldTool === undefined) delete globalThis.__mwPoseAssemblyEdit;
    else globalThis.__mwPoseAssemblyEdit = oldTool;
  }
  const oldRef = bone.ref;
  bone.ref = [...arm.mats.keys()].find(ref => ref !== oldRef && ref >= 0);
  const separate = skinLayout([second]);
  const single = writeSkinPalette(separate, assembly);
  assert.deepEqual(row(write(), right.boneEntry[0]), row(single, separate.rows[0].boneEntry[0]));
  second.batch = { ...second.batch };
  assert.equal(skinSamePieces(layout, [first, second]), false);
});

test('the GPU animates the same fitted armour vertices as the CPU without uploading them each pose', async () => {
  const { arm, tracks, accumRoot } = await fixtureArm();
  arm.pieces = ['casesRigid', 'casesScale'].map(slot => arm.pieces.find(p => p.slot === slot));
  const fitted = new Map(arm.pieces.map(p => {
    const expand = positions => positions.map((x, i) => i % 3 === 1 ? x * 1.4 + 0.75 : x);
    return [p, p.kind === 'rigid' ? { source: expand(p.source), sourceNormals: p.sourceNormals }
      : { batch: { ...p.batch, positions: expand(p.batch.positions) } }];
  }));
  const layout = morphSkinLayout(arm, fitted);
  assert.ok(layout.ok, layout.reason);
  assert.equal(layout.morph.posed.size, 0);
  packSkinStream(layout, pieceLanes, { indexed: true });
  for (const time of [0, 0.37]) {
    poseAssembly(arm, { tracks, sampleTrack, time, accumRoot, morphRender: layout.morph });
    writeSkinPalette(layout, arm);
    assert.deepEqual(restreamMovedRows(layout, pieceLanes), []);
    for (const p of arm.pieces) for (const v of p.indices) {
      const actual = skinnedVertex(layout, p, v);
      for (let k = 0; k < 3; k++) assert.ok(close(actual[k], p.positions[3 * v + k]));
    }
    assert.ok(skinSamePieces(layout, arm.pieces));
  }
});

test('active morph packets preserve the final fitted plate placement and stream only nonlinear rows', async () => {
  const { arm, tracks, accumRoot } = await fixtureArm();
  const piece = slot => arm.pieces.find(p => p.slot === slot);
  const plate = { ...piece('casesNeg'), rigidBodySources: [] };
  const leg = { ...piece('casesRigid'), slot: 'thigh', rigidBodySources: [] };
  const cloth = { ...piece('casesHang'), bodyClearance: {} };
  const ordinary = piece('casesScale');
  const missing = { ...piece('casesBox'), rigidBodySources: [] };
  const mixedNormals = piece('cases');
  arm.pieces = [plate, leg, cloth, ordinary, missing];
  arm.legWear = [{ slot: leg.slot, legWear: 'thighPlate' }];

  const layout = morphSkinLayout(arm);
  assert.equal(layout.ok, true, layout.reason);
  assert.deepEqual([...layout.morph.fits.keys()], [plate]);
  assert.deepEqual(layout.morph.posed, new Set([leg, cloth, missing]));
  assert.equal(layout.byPiece.get(ordinary).kind, 'skinned');
  assert.equal(morphSkinLayout({ pieces: [mixedNormals] }).ok, false);

  packSkinStream(layout, pieceLanes, { indexed: true });
  for (const time of [0, 0.37]) {
    poseAssembly(arm, { tracks, sampleTrack, time, accumRoot });
    const fit = layout.morph.fits.get(plate);
    fit.scale = 1.15 + time;
    fit.shift = [2.5 - time, -1.3, 0.81];
    writeSkinPalette(layout, arm);
    const updates = restreamMovedRows(layout, pieceLanes);
    assert.deepEqual(updates.map(u => u.offset), [leg, cloth, missing].map(p => layout.byPiece.get(p).vertex0));
    assert.ok(updates.every(u => u.positionsOnly));
    for (let v = 0; v < plate.positions.length / 3; v++) {
      const position = skinnedVertex(layout, plate, v);
      const normal = skinnedNormal(layout, plate, v);
      for (let k = 0; k < 3; k++) {
        assert.ok(close(position[k], plate.positions[3 * v + k] * fit.scale + fit.shift[k]));
        assert.ok(close(normal[k], plate.normals[3 * v + k]));
      }
    }
  }
  assert.ok(skinSamePieces(layout, arm.pieces));
  ordinary.colors = new Float32Array(ordinary.positions.length);
  assert.equal(skinSamePieces(layout, arm.pieces), false);
});
