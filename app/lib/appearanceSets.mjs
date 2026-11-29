export const BARBARIAN_SET = 'pixal-barbarian';
export const setColours = Object.freeze([BARBARIAN_SET, BARBARIAN_SET + '-brown', BARBARIAN_SET + '-black']);

export function normalizeAppearanceSet(value) {
  return setColours.includes(value) ? value : null;
}
