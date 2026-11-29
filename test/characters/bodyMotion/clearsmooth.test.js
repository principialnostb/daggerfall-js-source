// CLEAR-SMOOTH (2026-11-07, src/characters/bodyMotion/armClearance.js; the owner's 12-40-11 recording: the arms twitch at
// an interval standing). A woman's plain idle in the game is OpenMW Dynamic Animations' zIdle; its left arm drifts a hair
// into the breasts and back, and the clearance's turn leapt between two ways out (0.15 and 0.38 radians) twice a loop,
// 0.35 s apart, the elbow swinging with the hand still. Held here on that clip, on the woman's own skeleton.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clearArms, CLEAR_SMOOTH } from '../../../src/characters/bodyMotion/armClearance.js';
import { parseNif } from '../../../src/formats/morrowind/mwNifFile.js';
import { extractTracks, sampleTrack } from '../../../src/formats/morrowind/mwAnim.js';
import { buildSkeleton, poseSkeleton, skeletonSpaceMatrices, GRAPH_ROOT } from '../../../src/formats/morrowind/mwSkin.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const sk = buildSkeleton(parseNif(readFileSync(join(ROOT, 'vendor/weapon-sheathing/Data Files/Animations/xbase_anim_female/xbase_anim_sh.nif'))));
const tracks = extractTracks(parseNif(readFileSync(join(process.env.DFO_TEST_MODS ?? join(ROOT, 'Mods'), 'Animations/OpenMW Dynamic Animations/animations/xbase_anim_female/zIdle;.kf'))));
const sm = (s, pose, root, refs) => skeletonSpaceMatrices(s, pose, root, refs);

test('CLEAR-SMOOTH: standing in the woman\'s idle, the clearance\'s turn moves smoothly frame to frame - no leap between two ways out (mutant: the grid\'s step, no hold)', () => {
  const previous = { L: 0, R: 0 }, dt = 1 / 60;
  let last = null, worst = 0, turned = 0;
  for (let t = 0; t < 2.67 * 2; t += dt) {
    const pose = poseSkeleton(sk, tracks, sampleTrack, t % 2.6666);
    const out = clearArms(sk, pose, GRAPH_ROOT, sm, { previous, dt, kind: 'female', moving: 0 });
    // from half a second in: the first frames ease the turn in from none
    if (last && t > 0.5) worst = Math.max(worst, Math.abs(out.L - last.L), Math.abs(out.R - last.R));
    turned = Math.max(turned, Math.abs(out.L));
    last = out;
  }
  assert.ok(turned > 0.1, `the clip does take the left arm into the skin, and it is cleared: ${turned}`);
  assert.ok(worst < 0.02, `the largest turn in a frame: ${worst.toFixed(4)} radians`);
  assert.ok(CLEAR_SMOOTH.iterations >= 8 && CLEAR_SMOOTH.temperature > 0 && CLEAR_SMOOTH.grid > 0);
});

test('resampling the same animation time keeps exact elbow turns and the held grip on the sampled skeleton', () => {
  const base = poseSkeleton(sk, tracks, sampleTrack, 0.46);
  const sample = (previous, dt, held) => {
    const pose = new Map(base);
    const out = clearArms(sk, pose, GRAPH_ROOT, sm, { armor: 1, kind: 'female', moving: 0, previous, dt, held });
    return { pose, out, previous };
  };
  // The smallest positive step also gives exp(-dt / tau) === 1 and takes the full solver.
  for (const history of [null, {}, { L: -0, R: 0 }, { L: 0.19, R: -0.1 }, { L: 0.000001, R: 0 }]) {
    for (const held of [null, { weight: 0.8 }]) {
      assert.deepEqual(sample(history && { ...history }, 0, held), sample(history && { ...history }, Number.MIN_VALUE, held));
    }
  }
  assert.notEqual(sample(null, 0, null).out.L, 0, 'an independent sample without history still solves the arm');
  const collapsed = (...args) => {
    const mats = sm(...args);
    for (const m of mats.values()) m.t = [0, 0, 0];
    return mats;
  };
  const previous = {};
  assert.deepEqual(clearArms(sk, new Map(base), GRAPH_ROOT, collapsed, { previous, dt: 0 }), { L: 0, R: 0 });
  assert.deepEqual(previous, {}, 'a collapsed limb leaves its history uninitialised');
});
