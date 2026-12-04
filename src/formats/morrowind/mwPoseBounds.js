import { yieldPreparationTurn } from '../../characters/armRecordPreparation.js';
import { clipKeyChannels, PackedClipKeys } from './mwPackedClipKeys.js';

const ZERO3 = Object.freeze([0, 0, 0]);

/** PR-BOW1b (2026-09-24): meshBounds' fold, PIECE BY PIECE - poseAssembly's
 *  one walk of the posed vertices. Each piece's own box is written onto the
 *  piece (`p.box`: one object the piece owns, living and dying with it and
 *  rewritten every pose, so a frame mints nothing), and the union is
 *  answered exactly as meshBounds answers it (null when nothing is finite).
 *  The third-person pass folds what it draws off these boxes
 *  (fpArm.js foldRangeBoxes) - it walked every posed vertex a SECOND time,
 *  per body per frame, the repeated walk AUDIT MWBODY A4 removed once. */
export function foldPieceBounds(pieces, deferred = null) {
  let minX = Infinity; let minY = Infinity; let minZ = Infinity;
  let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
  for (const s of pieces) {
    if (deferred?.has(s)) continue;
    const p = s.positions;
    let aX = Infinity; let aY = Infinity; let aZ = Infinity;
    let bX = -Infinity; let bY = -Infinity; let bZ = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]; const y = p[i + 1]; const z = p[i + 2];
      if (x < aX) aX = x; if (x > bX) bX = x;
      if (y < aY) aY = y; if (y > bY) bY = y;
      if (z < aZ) aZ = z; if (z > bZ) bZ = z;
    }
    const b = s.box || (s.box = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 });
    b.minX = aX; b.minY = aY; b.minZ = aZ; b.maxX = bX; b.maxY = bY; b.maxZ = bZ;
    if (aX < minX) minX = aX; if (bX > maxX) maxX = bX;
    if (aY < minY) minY = aY; if (bY > maxY) maxY = bY;
    if (aZ < minZ) minZ = aZ; if (bZ > maxZ) maxZ = bZ;
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

/**
 * HT-WAIST: A PART THAT HANGS. Every other rigid part RIDES its bone - the bone's whole transform, rotation and
 * all, is its placement (placeAtBone). A lantern hooked to a belt does not: it hangs PLUMB from the hook whatever
 * the pelvis is doing, and swings about it. So a part carrying a `hang` takes, instead of the bone's affine:
 *
 *   the hook   - a point fixed to the bone (`hookLocal`, in the bone's own frame), so it follows the hip's walk
 *   the anchor - the point of the part that hangs FROM the hook (`anchor`, in the part's placed coordinates:
 *                after its attitude, the mirror and rule 14's offset - hangAnchor measures it once, at bind)
 *   the attitude - `rot`, a rig-space 3x3 the part's owner writes each frame (plumb, times the swing)
 *   the size   - `size`, a uniform scale about the anchor its owner sets once at bind (HT-WAIST-SIZE: a lantern made
 *                for a street or a hand, hung at a belt lantern's height - combat/fpArm.js hipLanternSize); 1 unset
 *
 * and the answer is an affine placeAtBone takes like any other: v -> rot * size * (v - anchor) + hook. The rig space
 * is the actor's own (Z up), so plumb there is plumb in the world - the body only turns in yaw. The result is
 * written into the hang's own scratch, so the per-frame path allocates nothing. (A normal under the size is
 * renormalised as a bone's scale is - placeNormalsAtBone, and the skin shader's.)
 */
export function hangAffine(at, hang) {
  const out = hang._at ?? (hang._at = { a: new Float32Array(9), t: [0, 0, 0] });
  const s = hang.size > 0 ? hang.size : 1, r = hang.rot, A = out.a;
  for (let i = 0; i < 9; i++) A[i] = r[i] * s;
  const k = hang.hookLocal ?? ZERO3, n = hang.anchor ?? ZERO3, a = at.a;
  const hx = a[0] * k[0] + a[1] * k[1] + a[2] * k[2] + at.t[0];
  const hy = a[3] * k[0] + a[4] * k[1] + a[5] * k[2] + at.t[1];
  const hz = a[6] * k[0] + a[7] * k[1] + a[8] * k[2] + at.t[2];
  out.t[0] = hx - (A[0] * n[0] + A[1] * n[1] + A[2] * n[2]);
  out.t[1] = hy - (A[3] * n[0] + A[4] * n[1] + A[5] * n[2]);
  out.t[2] = hz - (A[6] * n[0] + A[7] * n[1] + A[8] * n[2]);
  return out;
}

/** Each animation channel holds its endpoint outside its keys. Reach needs the
 * union of positions, so identical sample times and identical endpoint poses
 * contribute once. This is for the unmodified track sampler on the sweep shadow. */
export function distinctReachTimes(tracks, times) {
  let first = Infinity, last = -Infinity;
  for (const track of tracks.values()) {
    for (const keys of clipKeyChannels(track)) {
      if (!keys || keys.length < 2) continue;
      first = Math.min(first, keys instanceof PackedClipKeys ? keys.timeAt(0) : keys[0].time);
      last = Math.max(last, keys instanceof PackedClipKeys ? keys.timeAt(keys.length - 1) : keys[keys.length - 1].time);
    }
  }
  if (!times.length) return [];
  if (first > last) return [times[0]];
  if (!Number.isFinite(first) || !Number.isFinite(last)) return [...new Set(times)];
  return [...new Set(times.map(t => Math.max(first, Math.min(last, t))))];
}

/** LOAD-STALL 2 (bible/07-Rendering/Load-Stalls.md): clipUnionBounds IN SLICES. The reach sweep poses the whole arm at
 *  every clip's samples - two thousand poses on a retail rig with the animation packs, measured 500-750 ms held on the
 *  frame's thread at every equip (tools/mwBuildProbe.mjs). The same union, the same poses in the same order; the thread
 *  is handed back each `budgetMs`. `yieldNow` is the door back (a macrotask by default). */
export async function clipUnionBoundsSliced(assembly, poseAt, times, { budgetMs = 6, yieldNow = yieldPreparationTurn, now = () => performance.now(), current = () => true } = {}) {
  let acc = null;
  let mark = now();
  for (const t of times ?? []) {
    poseAt(t);
    const b = assembly.bounds;
    if (b) {
      acc = acc ? {
        minX: Math.min(acc.minX, b.minX), minY: Math.min(acc.minY, b.minY), minZ: Math.min(acc.minZ, b.minZ),
        maxX: Math.max(acc.maxX, b.maxX), maxY: Math.max(acc.maxY, b.maxY), maxZ: Math.max(acc.maxZ, b.maxZ),
      } : { ...b };
    }
    if (now() - mark >= budgetMs) {
      await yieldNow();
      if (!current()) return null; // The owner replaced this rig during the yield. Never cache a partial union.
      mark = now();
    }
  }
  return acc;
}
