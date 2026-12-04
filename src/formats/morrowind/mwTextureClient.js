// ═══════════════════════════════════════════════════════════════════
// MW-TEXTHREAD — MORROWIND TEXTURES, DECODED OFF THE MAIN THREAD, IN
// PARALLEL.
//
// A Morrowind build decodes every texture its pieces name - the arms,
// the third-person body's skin and clothes and armour, the weapon - and
// MW-LOAD measured the decoder at 55-59 ms for one 1024x1024 DXT
// texture with its mip chain, 11-13 ms at 512 (Morrowind-Assets.md).
// Each of them ran on the thread that draws the frame, one after
// another, while the world was loading around the player. This client
// hands them to a small pool of module Workers (mwTextureWorker.js)
// that run the SAME decoder, several at once, and answers the SAME
// image - `{ width, height, mips: [{ width, height, rgba }] }`, the
// pixels transferred back.
//
// The shape is unityBundleClient.js's, law for law:
//  - `new Worker(new URL(...))` stays in exactly that spelling
//    (eslint.config.js's note: Vite's static analysis matches the bare
//    constructor to bundle the worker entry).
//  - The factory is injectable, so node never evaluates `new Worker`
//    and a test drives a hand-rolled fake.
//  - The bytes are COPIED to the worker, never transferred: the
//    caller's own bytes are what the fallback reads if the worker dies
//    before it answers.
//  - THE FALLBACK IS THE OLD PATH, NOT A FAILURE: no Worker (node, a
//    test, an old host), a factory that throws, a worker that dies, or
//    ?texturethread=off decode on this thread with the same decoder -
//    the fallback costs the stall and nothing else.
//  - A DECODER ERROR IS NOT A DEAD WORKER: the worker answered, the
//    decoder is pure, and the same bytes would fail here too - the
//    error is the answer (rejected, `decoderError` set), and the file
//    is not decoded twice.
//  - AN IDLE POOL LETS ITS WORKERS GO (AUDIT MW-TEXTHREAD F6): the
//    decodes come in a build's bursts, and a worker kept for the rest
//    of the session after one is a heap and a thread for nothing. Once
//    every job has answered and TEXTURE_IDLE_MS pass with nothing new,
//    they are terminated; the next decode opens them again.
// ═══════════════════════════════════════════════════════════════════

import { decodeTextureImage, textureDecodeActivity, endTextureDecodeTrace } from './mwTexture.js';
import { adoptOpaqueMipLevels, opaqueTextureStorageActivity } from './mwTextureStorage.js';
import { modDiagnostics } from '../../systems/modDiagnostics.js';

// A worker reply confirms that the decoder ran. Timed out or lost replies remain visible as
// posted minus confirmed jobs, even when the fallback completes on the main thread.
let workerDecodes = 0, workerPosts = 0, workerDecodePaths = null;
export function characterTextureDecodeCounts(trackPaths = false) {
  const main = textureDecodeActivity(trackPaths);
  if (trackPaths && !workerDecodePaths) workerDecodePaths = new Map();
  return { ...opaqueTextureStorageActivity(), sync: main.sync, worker: workerDecodes, total: main.sync + workerDecodes, posted: workerPosts,
    syncPaths: main.paths, workerPaths: workerDecodePaths ? Object.fromEntries(workerDecodePaths) : null };
}
export function stopCharacterTextureDecodeTrace() {
  workerDecodePaths = null;
  endTextureDecodeTrace();
}

/** The most workers the pool opens. A build asks for dozens of decodes
 *  at once; past a few the cores are the limit, not the pool. */
export const TEXTURE_WORKERS_MAX = 4;

/** AUDIT MW-TEXTHREAD F6: how long a pool with nothing to do keeps its
 *  workers - past one build's gaps (a parse, a read) between its bursts. */
export const TEXTURE_IDLE_MS = 5000;

/** LOAD-HOLD: how long a worker may hold one job before it is let go and the job decodes on this thread. */
export const DECODE_TIMEOUT_MS = 20000;

/** The escape hatch, read once per pool (the ?terrainthread=off shape). */
export function textureThreadDisabled(search = globalThis.location?.search) {
  try {
    return /[?&]texturethread=off\b/.test(search ?? '');
  } catch {
    return false;
  }
}

/** The one place the worker URL is spelled. Split out so tests can
 *  inject a factory and node never evaluates `new Worker`. */
function defaultWorkerFactory() {
  return new Worker(new URL('./mwTextureWorker.js', import.meta.url), { type: 'module' });
}

/** How many workers: one core is the frame's, and never more than the cap. */
export function texturePoolSize(cores = globalThis.navigator?.hardwareConcurrency) {
  const n = Number.isFinite(cores) && cores > 0 ? Math.floor(cores) : 2;
  return Math.max(1, Math.min(TEXTURE_WORKERS_MAX, n - 1));
}

/**
 * A pool of texture workers. `decode(path, bytes, { levels })` resolves
 * the decoder's image, off this thread when a worker can be had and on
 * it when not; a decoder error rejects with `decoderError: true`
 * whichever thread ran it. A worker that dies takes the jobs it held
 * back to this thread and leaves the pool; a pool whose every worker
 * died (or whose factory throws) decodes here from then on.
 */
export function createTexturePool({ workerFactory = null, size = texturePoolSize(), idleMs = TEXTURE_IDLE_MS } = {}) {
  const factory =
    workerFactory ?? (textureThreadDisabled() || typeof Worker === 'undefined' ? null : defaultWorkerFactory);
  const here = (path, bytes, levels) => {
    try {
      return Promise.resolve(decodeTextureImage(path, bytes, levels == null ? undefined : { levels }));
    } catch (e) {
      const error = Object.assign(e instanceof Error ? e : new Error(String(e)), { decoderError: true });
      modDiagnostics.record({
        level: 'error',
        phase: 'texture-decode',
        action: 'texture-decode-failed',
        modId: 'morrowind-textures',
        resource: path,
        message: error.message,
        details: { decoder: 'main-thread', byteLength: bytes?.byteLength ?? null, levels: levels ?? null },
      });
      return Promise.reject(error);
    }
  };
  const slots = []; // { w, jobs: Map<id, {path, bytes, levels, resolve, reject}> }
  let dead = !factory;
  let opened = 0;
  let nextId = 1;
  let pumpRef = () => {}; // LOAD-STALL 3: the queue's pump, defined below the workers it feeds
  const stats = { offThread: 0, onThread: 0, workers: 0 };

  // AUDIT MW-TEXTHREAD F6: every job answered, the workers go after idleMs of quiet - a new job restarts the quiet
  // (wake), and a worker with a job in hand is never among them. A retired worker is not a dead one: `opened` gives
  // its place back, so the next decode opens it again (pick).
  let idle = null;
  const wake = () => {
    if (idle !== null) {
      clearTimeout(idle);
      idle = null;
    }
  };
  const rest = () => {
    if (idle !== null || !slots.length || slots.some((s) => s.jobs.size > 0)) return;
    idle = setTimeout(() => {
      idle = null;
      for (const s of slots.filter((x) => x.jobs.size === 0)) {
        slots.splice(slots.indexOf(s), 1);
        opened--;
        try {
          s.w.terminate?.();
        } catch {
          /* already gone */
        }
      }
      stats.workers = slots.length;
    }, idleMs);
    idle.unref?.(); // node: an idle pool never holds the process open
  };

  const drop = (slot, why) => {
    const i = slots.indexOf(slot);
    if (i < 0) return; // once: onerror and a failed post both reach here
    slots.splice(i, 1);
    stats.workers = slots.length;
    try {
      slot.w.terminate?.();
    } catch {
      /* already gone */
    }
    // the jobs it held go back to this thread - the caller's bytes are still whole
    for (const j of slot.jobs.values()) {
      clearTimeout(j.timer);
      stats.onThread++;
      here(j.path, j.bytes, j.levels).then(j.resolve, j.reject);
    }
    slot.jobs.clear();
    Promise.resolve().then(() => pumpRef()); // LOAD-STALL 3: what waited for it goes to the rest, or here when none are left
    if (!slots.length && opened >= size) {
      dead = true;
      console.warn('[mw textures] workers unavailable; decoding on the main thread -', why);
      modDiagnostics.record({
        level: 'warn',
        phase: 'texture-decode',
        action: 'worker-pool-fallback',
        modId: 'morrowind-textures',
        resource: 'worker-pool',
        message: String(why ?? 'worker unavailable'),
        details: { fallback: 'main-thread', poolSize: size },
      });
    }
    rest();
  };
  const open = () => {
    opened++;
    const slot = { w: null, jobs: new Map() };
    try {
      slot.w = factory();
      slot.w.onerror = (e) => drop(slot, e?.message ?? 'mw texture worker failed');
      slot.w.onmessage = (ev) => {
        const m = ev.data ?? {};
        const j = slot.jobs.get(m.id);
        if (!j) return;
        workerDecodes++;
        if (workerDecodePaths) workerDecodePaths.set(j.path, (workerDecodePaths.get(j.path) ?? 0) + 1);
        slot.jobs.delete(m.id);
        clearTimeout(j.timer);
        if (m.t === 'image') j.resolve(j.compactOpaque ? adoptOpaqueMipLevels(m.image) : m.image);
        else {
          const error = Object.assign(new Error(m.message ?? 'mw texture worker error'), { decoderError: true });
          modDiagnostics.record({
            level: 'error',
            phase: 'texture-decode',
            action: 'texture-decode-failed',
            modId: 'morrowind-textures',
            resource: j.path,
            message: error.message,
            details: { decoder: 'worker', byteLength: j.bytes?.byteLength ?? null, levels: j.levels ?? null },
          });
          j.reject(error);
        }
        pumpRef();
        rest();
      };
      slots.push(slot);
      stats.workers = slots.length;
      return slot;
    } catch (e) {
      try {
        slot.w?.terminate?.();
      } catch {
        /* never spawned */
      }
      if (!slots.length) {
        dead = true;
        console.warn('[mw textures] workers unavailable; decoding on the main thread -', e?.message ?? e);
      }
      return null;
    }
  };
  /** A free worker (LOAD-STALL 3: one job in hand each), a new one while the pool is short; null when all are busy. */
  const pick = () => {
    for (const s of slots) if (s.jobs.size === 0) return s;
    return opened < size ? open() : null;
  };

  // LOAD-STALL 3 (the owner, 2026-10-28: a weapon "иногда 5-10 секунд", the body slow on entering the world): THE QUEUE
  // IS HERE, AND THE PLAYER'S JOBS GO FIRST. Every job used to be posted at once to the least-busy worker, whose own
  // message queue is first come first served - so in a town, where the NPC bodies' builds hand the pool dozens of
  // pictures each, the player's sword waited behind all of them. A worker holds one job; the rest wait on this side,
  // `urgent` ones (the player's rig - fpArm) ahead of the others.
  const waiting = { urgent: [], normal: [] };
  const post = (slot, j) => {
    slot.jobs.set(j.id, j);
    // LOAD-HOLD: a worker that holds a job past DECODE_TIMEOUT_MS is let go - its jobs decode here (drop's own law) -
    // so a worker that died without a word cannot hold a picture, and the rig waiting on it, for ever
    j.timer = setTimeout(() => {
      if (slot.jobs.get(j.id) === j) drop(slot, 'mw texture worker stopped answering');
    }, DECODE_TIMEOUT_MS);
    /** @type {any} */ (j.timer)?.unref?.();
    // a COPY: the caller's bytes are the fallback's if this never answers
    const copy = j.bytes.slice();
    try {
      slot.w.postMessage({ t: 'decode', id: j.id, path: j.path, bytes: copy, levels: j.levels, compactOpaque: j.compactOpaque }, [copy.buffer]);
      workerPosts++;
      stats.offThread++;
    } catch (e) {
      drop(slot, e?.message ?? 'mw texture worker refused a job');
    }
  };
  const pump = () => {
    while (waiting.urgent.length || waiting.normal.length) {
      if (dead) {
        // the pool is gone: what waits decodes here, as a job a dying worker held does
        for (const j of [...waiting.urgent.splice(0), ...waiting.normal.splice(0)]) {
          stats.onThread++;
          here(j.path, j.bytes, j.levels).then(j.resolve, j.reject);
        }
        return;
      }
      const slot = pick();
      if (!slot) {
        if (dead) continue;
        return;
      } // a factory that just failed made the pool dead: decode here
      post(slot, (waiting.urgent.length ? waiting.urgent : waiting.normal).shift());
    }
  };
  pumpRef = pump;

  return {
    stats,
    /** Jobs waiting for a worker, by lane (a test seam). */
    waiting: () => ({ urgent: waiting.urgent.length, normal: waiting.normal.length }),
    /** @returns {Promise<{width:number, height:number, mips:{width:number, height:number, rgba:Uint8Array}[]}>} */
    decode(path, bytes, { levels = null, urgent = false, compactOpaque = false } = {}) {
      if (dead) {
        stats.onThread++;
        return here(path, bytes, levels);
      }
      wake();
      let job;
      const promise = new Promise((resolve, reject) => {
        job = { id: nextId++, path, bytes, levels, compactOpaque, resolve, reject };
        (urgent ? waiting.urgent : waiting.normal).push(job);
        pump();
      });
      job.promise = promise;
      return promise;
    },
    // A player can join an NPC's outstanding texture request. Move that exact
    // job up the queue. A running decode is already as early as it can be.
    prioritize(promise) {
      const index = waiting.normal.findIndex(job => job.promise === promise);
      if (index >= 0) waiting.urgent.push(waiting.normal.splice(index, 1)[0]);
    },
    /** Close every worker; later decodes run on this thread. */
    close() {
      dead = true;
      wake();
      for (const s of [...slots]) {
        slots.splice(slots.indexOf(s), 1);
        try {
          s.w.terminate?.();
        } catch {
          /* gone */
        }
        for (const j of s.jobs.values()) {
          clearTimeout(j.timer);
          here(j.path, j.bytes, j.levels).then(j.resolve, j.reject);
        }
        s.jobs.clear();
      }
      pump();
    },
  };
}

/** The page's one pool, opened on the first decode. */
let _pool = null;
export function decodeTextureOffThread(path, bytes, opts) {
  _pool ??= createTexturePool();
  return _pool.decode(path, bytes, opts);
}
export function prioritizeTextureDecode(promise) {
  _pool?.prioritize?.(promise);
}
/** Test seams: drop the page's pool (the next decode opens a fresh one), or stand one in its place. */
export function _resetTexturePool() {
  try {
    _pool?.close();
  } catch {
    /* gone */
  }
  _pool = null;
}
export function _useTexturePool(pool) {
  _resetTexturePool();
  _pool = pool;
}
