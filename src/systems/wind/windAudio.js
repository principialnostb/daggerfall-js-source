// WIND3 (2026-09-14, Mac: "wind audio without being too loud or
// overbearing") - THE WIND, HEARD.
//
// Daggerfall's exterior ambience has no wind: WeatherManager.
// SetAmbientEffects picks rain, storm, a sunny day or a clear night
// (systems/ambientEffects.js presetForExterior), and the wind clips in
// DAGGER.SND - AmbientWindMoan, AmbientWindMoanDeep, AmbientWindBlow1
// /1a/1b - are drawn only as DUNGEON one-shots (AMBIENT_SOUNDS.dungeon).
// The port's wind is its own thing (WIND1) and this gives it a voice:
// ONE loop whose gain follows the wind's STRENGTH and breathes with its
// GUSTS, and whose pitch rises a little as the wind gets up. The ceiling
// is WIND_GAIN_MAX, a murmur under the rain loop and the birds - Mac's
// "not too loud" is a number here, pinned - and the gain is slew-limited
// so a front's rise is a rise and a gust never pops.
//
// FIELD-WIND1 (2026-09-29, the Discord through Mac: "A repetitive moaning
// sound in the open world"): THE VOICE IS A BED, NOT A CLIP. WIND3 gave
// the loop those DAGGER.SND clips on the riding loop's shape (audio.
// setLoop: a clip played from its start again each time it ends) - the
// moan under 0.62 of the strength, the blow above. They are DFU's
// dungeon ONE-SHOTS, one every 5 to 28 seconds: short, shaped and
// pitched. AmbientWindMoan is 1.96 s that swells from nothing and falls
// back, a pitch in every fifth of a second of it, wandering from 100 to
// 613 Hz (autocorrelation 0.53 to 0.78 - a voice); AmbientWindBlow1 is a
// 5 s whistle, most of it at 550 to 613 Hz.
// Played end to end, the moan came back every 1.97 s under every breeze
// (measured live at Daggerfall: 45 starts in two minutes) - the moaning
// the players heard. WIND3 was written with no ARENA2 to hear it. There
// is no continuous wind in Daggerfall's data to loop, so the port makes
// one: white noise shaped into a soft whoosh (a band-pass under a
// low-pass), PERIODIC so the engine's native loop (audio.loop, the rain's
// door) has no seam, and levelled to the moan clip's own RMS so the gain
// law and its ceiling mean what they meant. The gusts are the gain's -
// nothing in the bed swells or repeats.
//
// It is NOT AmbientEffects: that module is DFU's AmbientEffectsPlayer
// bug for bug (its indoor carry-over included, AUDIT 26) and stays so.
// The hosts tick this beside it on the exterior frame and STOP it on
// every modal frame (inside a building or a dungeon), as they stop the
// mills' hum - the port's own sounds fall silent indoors. ENHANCED ONLY,
// behind its own row (`wind-sound` on the Features home, the pref
// `windSound`, the player's own online - ES1 folded it into the
// `enhanced-sounds` row, pref `soundEnhancements`); `?windaudio=off` the kill door.

import { audio as defaultAudio } from '../audio.js';
import { enhancedSoundsOn } from '../enhancedSounds.js'; // ES1: the wind rides the one Enhanced sounds switch
import { pageParam } from '../pageQuery.js'; // PERF-URL: the page's query, parsed once a search
import { windBedSamples, WIND_BED_KEY, WIND_BED_RATE } from './windBed.js';
import { prepareSamples } from '../soundscape/prepareSamples.js';
export { windBedSamples, WIND_BED_KEY, WIND_BED_RATE, WIND_BED_SECONDS, WIND_BED_RMS, WIND_BED_SHAPE, WIND_BED_SEED } from './windBed.js';

/** The loudest the wind ever is, as a loop gain (the rain loop plays at
 *  1, the birds at their clips' own level). */
export const WIND_GAIN_MAX = 0.18;
/** How fast the gain may move, per second: a full rise over ~3 s. */
export const WIND_SLEW_PER_S = 0.06;
/** Below this the loop is stopped rather than left whispering. */
export const WIND_GAIN_FLOOR = 0.004;

const smooth = (a, b, x) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** The gain a wind of `strength01` with gust `gust` asks for: nothing in
 *  a calm, the ceiling in a gale, the gust worth a fifth on top. Never
 *  above WIND_GAIN_MAX. Pure. */
export function windGain(strength01, gust = 1) {
  const g = Math.max(0, Math.min(1, gust));
  return Math.min(WIND_GAIN_MAX, WIND_GAIN_MAX * smooth(0.12, 0.85, strength01) * (0.8 + 0.2 * g));
}

/** The pitch: a touch lower in a breeze, a touch higher in a gale. */
export function windPitchFor(strength01) {
  return 0.92 + 0.16 * Math.max(0, Math.min(1, strength01));
}

let _bed = null;
let preparingBed = false;
/** The default bed, made once a page (the two exterior hosts share the engine and its buffer). */
const theBed = () => (_bed ??= windBedSamples());

/** The loop's switch: the enhanced skin and the `soundEnhancements` pref
 *  (ES1: one Enhanced sounds row over the port's own sounds - the wind
 *  loop's own `windSound` row folded into it), and `?windaudio=off` the
 *  kill door. */
export function windSoundOn(search = globalThis.location?.search ?? '') {
  return enhancedSoundsOn() && pageParam('windaudio', search) !== 'off'; // PERF-URL
}

/** The loop's driver: `update(wd, dt, on)` once a frame with
 *  windDrive's answer; `stop()` on a modal frame. The bed is registered on
 *  the engine when the loop is wanted and played through its native loop,
 *  ONE source for the whole blow, its gain and pitch set live; an engine
 *  not running yet answers no loop, and the next frame asks again. */
export function createWindAudio(engine = defaultAudio) {
  if (engine === defaultAudio && !preparingBed && !_bed && typeof Worker !== 'undefined' && windSoundOn()) {
    preparingBed = true;
    prepareSamples({ kind: 'wind' }).then(
      samples => { _bed ??= samples; },
      () => { /* The first audible frame can still generate the original loop. */ },
    );
  }
  let gain = 0;
  let loop = null; // the bed's loop on the engine (audio.loop's handle), or null
  const release = () => {
    if (loop) {
      loop.stop();
      loop = null;
    }
  };
  return {
    /** the current gain, for the record and the tests */
    get gain() {
      return gain;
    },
    get playing() {
      return loop != null;
    },
    update(wd, dt, on = true) {
      const target = on && wd?.on ? windGain(wd.strength01, wd.gust) : 0;
      const slew = WIND_SLEW_PER_S * Math.max(0, Number(dt) || 0);
      gain += Math.max(-slew, Math.min(slew, target - gain));
      if (gain < WIND_GAIN_FLOOR && target < WIND_GAIN_FLOOR) {
        gain = 0;
        release();
        return;
      }
      if (!loop) {
        if (!engine.registerSamples?.(WIND_BED_KEY, theBed(), WIND_BED_RATE)) return; // no context yet
        loop = engine.loop(WIND_BED_KEY, gain) ?? null;
        if (!loop) return;
      } else loop.setVolume(gain);
      loop.setPitch?.(windPitchFor(wd?.strength01 ?? 0));
    },
    stop() {
      gain = 0;
      release();
    },
  };
}
