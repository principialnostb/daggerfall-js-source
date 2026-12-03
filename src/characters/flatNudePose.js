// @ts-check
import { applyClimbRig } from '../combat/climbRig.js';

const brunette = Object.freeze({
  race: 'Redguard',
  appearanceHeadId: 'b_n_redguard_f_head_02',
  appearanceHairId: 'b_n_breton_f_hair_02',
  hairColor: '#161319',
});
const blonde = Object.freeze({
  race: 'Breton',
  appearanceHeadId: 'b_n_breton_f_head_01',
  appearanceHairId: 'b_n_breton_f_hair_02',
  hairColor: '#d7ae68',
});

export function flatNudeBodyOf(record) {
  if (record === 11 || record === 13) return blonde;
  return record === 12 || record === 14 ? brunette : null;
}

const hand = (side) => ({
  at: [side * 21, -3, 2],
  fingers: [side * 0.3, 0.95, -0.23],
  palm: [0, 0, -1],
  pole: [side, -0.3, 0],
  curl: 0.12,
  w: 1,
});
const foot = (side) => ({
  at: [side * 18, 40, 6],
  toe: [side * 0.18, 1, 0],
  pole: [side * 0.22, 0.1, 1],
  w: 1,
});
const sitting = {
  w: 1,
  offset: [0, 0, -73],
  hands: { L: hand(-1), R: hand(1) },
  feet: { L: foot(-1), R: foot(1) },
};

/** Targets in the retail rig's units, with +Y facing forward and +Z up. */
export function flatNudeMotion(skeleton, pose, root, matrices) {
  return applyClimbRig(skeleton, pose, root, matrices, sitting);
}
