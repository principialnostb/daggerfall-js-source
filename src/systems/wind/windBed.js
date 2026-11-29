import { section, mulberry32 } from '../soundscape/bedDsp.js';

/** FIELD-WIND1: the bed's key on the engine (audio.registerSamples), its
 *  rate, its length and its level. 22050 Hz holds everything a whoosh has
 *  (the low-pass stands at 1.8 kHz); eight seconds of noise repeat
 *  nowhere an ear can find; the RMS is AmbientWindMoan's own (DAGGER.SND
 *  record 65, 0.0349) - the level the loop played under every breeze, so
 *  the gain law means what it meant. */
export const WIND_BED_KEY = 'wind:bed';
export const WIND_BED_RATE = 22050;
export const WIND_BED_SECONDS = 8;
export const WIND_BED_RMS = 0.0349;
/** The whoosh: a band-pass about its centre, and a low-pass above it so no
 *  hiss is left. */
export const WIND_BED_SHAPE = Object.freeze({ centreHz: 500, q: 0.6, lowpassHz: 1800 });
/** The noise's seed: the same bed every boot. */
export const WIND_BED_SEED = 0x57494e44;

/**
 * FIELD-WIND1: THE BED - `seconds` of wind at `sampleRate`, mono floats. White noise from the seed, through the
 * band-pass and then the low-pass, levelled to WIND_BED_RMS. The noise runs through the two sections TWICE and the
 * second pass is kept: the first leaves every section's state where the period itself leaves it, so the last sample
 * runs into the first as any sample into the next (a filter's steady answer to a periodic input is periodic) and the
 * native loop has no seam.
 */
export function windBedSamples({
  sampleRate = WIND_BED_RATE,
  seconds = WIND_BED_SECONDS,
  seed = WIND_BED_SEED,
  rms = WIND_BED_RMS,
} = {}) {
  const n = Math.max(1, Math.round(sampleRate * seconds));
  const next = mulberry32(seed);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = next() * 2 - 1;
  const { centreHz, q, lowpassHz } = WIND_BED_SHAPE;
  const [p0, p1, p2, p3, p4] = section('bandpass', centreHz, q, sampleRate);
  const [l0, l1, l2, l3, l4] = section('lowpass', lowpassHz, Math.SQRT1_2, sampleRate);
  // direct form I: each section's last two inputs and outputs, carried from sample to sample and from the first pass
  // into the second (the low-pass's inputs are the band-pass's outputs, so their history is one)
  let x1 = 0,
    x2 = 0,
    b1 = 0,
    b2 = 0,
    y1 = 0,
    y2 = 0;
  const y = new Float64Array(n);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const v = x[i];
      const b = p0 * v + p1 * x1 + p2 * x2 - p3 * b1 - p4 * b2;
      const l = l0 * b + l1 * b1 + l2 * b2 - l3 * y1 - l4 * y2;
      x2 = x1;
      x1 = v;
      b2 = b1;
      b1 = b;
      y2 = y1;
      y1 = l;
      y[i] = l;
    }
  }
  let acc = 0;
  for (let i = 0; i < n; i++) acc += y[i] * y[i];
  const k = acc > 0 ? rms / Math.sqrt(acc / n) : 0;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = y[i] * k;
  return out;
}
