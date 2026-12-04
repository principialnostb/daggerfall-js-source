import { isDeepStrictEqual } from 'node:util';

export function chooseCharacterRollSeed(requested, recorded) {
  const parse = value => {
    if (value == null) return null;
    if (!/^\d+$/.test(String(value)) || Number(value) > 0xffffffff) throw Error('Invalid --character-roll-seed, expected an unsigned 32-bit integer');
    return Number(value);
  };
  const wanted = parse(requested), previous = parse(recorded);
  if (wanted !== null && previous !== null && previous !== wanted) throw Error('Route reference has a different character roll seed');
  return wanted ?? previous;
}

export function verifyCharacterRoll(current, reference) {
  if (current.seed == null) return;
  if (current.applied?.preset !== 'nord-warrior' || !Number.isFinite(current.applied.stats?.speed) ||
      current.baseSpeed !== current.applied.stats.speed || !Number.isFinite(current.liveSpeed)) {
    throw Error('Seeded test character did not supply its generated Speed');
  }
  if (reference?.seed != null && !isDeepStrictEqual(current.applied, reference.applied)) {
    throw Error('Seeded test character attributes or skills differ from the route reference');
  }
}
