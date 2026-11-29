import { hairMaterialCanTint, normalizeHairColor } from './hairColor.js';
import { makeReachJob } from '../formats/morrowind/mwReachPreparation.js';
import { prepareHair } from './hairPreparation.js';
import { makeCloakFitJob, calculateCloakFit } from './cloakPreparation.js';
import { prepareArmRecordsLocally, setArmRecordWorker } from './armRecordPreparation.js';

const pending = new Map();
const cloakCounts = { worker: 0, fallback: 0 };

export const getCloakPreparationCounts = () => ({ ...cloakCounts });
let worker, idle, sequence = 0, unavailable = false;

function close() {
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
  setArmRecordWorker(null);
}

function runLocal(job) {
  return Promise.resolve().then(() => {
    if (job.kind === 'armRecords') return prepareArmRecordsLocally(job.blob);
    if (job.kind !== 'cloakFit') return prepareHair(job);
    const result = calculateCloakFit(job);
    cloakCounts.fallback++;
    return result;
  });
}

function run(job, fallback = () => runLocal(job), current = null) {
  if (unavailable || typeof Worker === 'undefined') return fallback();
  clearTimeout(idle);
  if (!worker) {
    try {
      worker = new Worker(new URL('./hairPreparationWorker.js', import.meta.url), { type: 'module' });
      setArmRecordWorker(blob => run({ kind: 'armRecords', blob }));
    } catch {
      unavailable = true;
      return fallback();
    }
    const active = worker;
    worker.onmessage = ({ data }) => {
      if (worker !== active) return;
      const task = pending.get(data.id);
      if (!task) return;
      if (data.progress) {
        if (!task.cancelled && task.current && !task.current()) {
          task.cancelled = true;
          active.postMessage({ id: data.id, cancel: true });
        }
        return;
      }
      pending.delete(data.id);
      if (task.cancelled) task.resolve(null);
      else if (data.error && ['reachBounds', 'cloakFit', 'armRecords'].includes(task.job.kind)) task.resolve(task.fallback());
      else if (data.error) task.reject(new Error(data.error));
      else {
        if (task.job.kind === 'cloakFit') cloakCounts.worker++;
        task.resolve(data.result);
      }
      if (!pending.size) idle = setTimeout(close, 10000);
    };
    worker.onerror = worker.onmessageerror = () => {
      if (worker !== active) return;
      unavailable = true;
      close();
      for (const task of pending.values()) task.resolve(task.cancelled ? null : task.fallback());
      pending.clear();
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { job, resolve, reject, fallback, current, cancelled: false });
    try {
      // An archive view may share its buffer with the entire BSA.
      if (job.kind === 'geometry') {
        const bytes = new Uint8Array(job.bytes);
        worker.postMessage({ id, job: { ...job, bytes } }, [bytes.buffer]);
      } else worker.postMessage({ id, job });
    } catch {
      pending.delete(id);
      if (!pending.size) idle = setTimeout(close, 10000);
      resolve(fallback());
    }
  });
}

export function prepareReachBounds(arm, tracks, sweep, accumRoot, current, fallback) {
  if (!current()) return Promise.resolve(null);
  if (unavailable || typeof Worker === 'undefined' || globalThis.__mwPoseAssemblyEdit || globalThis.__mwPoseAssemblyProbe) return fallback();
  return run(makeReachJob(arm, tracks, sweep, accumRoot), fallback, current);
}

export function prepareCloakFit(arm, options) {
  const job = makeCloakFitJob(arm, options);
  return job ? run(job) : Promise.resolve({ fit: null, changes: [] });
}

export const prepareHairGeometry = bytes => run({ kind: 'geometry', bytes });

const tintCache = new WeakMap();
export async function prepareHairTints(pieces, textures, color) {
  const result = new Map();
  color = normalizeHairColor(color);
  if (!color) return result;
  for (const piece of pieces) {
    if (piece.slot !== 'hair' || !hairMaterialCanTint(piece.material)) continue;
    const mips = textures.get(piece.material?.textureFile)?.image?.mips;
    if (!mips || result.has(mips)) continue;
    let colors = tintCache.get(mips);
    if (!colors) tintCache.set(mips, colors = new Map());
    const cached = colors.get(color);
    let tinted = cached instanceof WeakRef ? cached.deref() : cached;
    if (!tinted) {
      for (const [key, entry] of colors) {
        if (entry instanceof WeakRef && !entry.deref()) colors.delete(key);
      }
      tinted = run({ kind: 'tint', mips, color }).then(value => {
        colors.set(color, new WeakRef(value));
        return value;
      }, error => {
        colors.delete(color);
        throw error;
      });
      colors.set(color, tinted);
    }
    result.set(mips, await tinted);
  }
  return result;
}
