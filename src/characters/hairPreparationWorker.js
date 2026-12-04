import { prepareHair } from './hairPreparation.js';

const activeSweeps = new Map();

globalThis.onmessage = async ({ data: { id, job, cancel } }) => {
  if (cancel) {
    const sweep = activeSweeps.get(id);
    if (sweep) sweep.cancelled = true;
    return;
  }
  try {
    let result, buffers;
    if (job.kind === 'reachBounds') {
      const sweep = { cancelled: false };
      activeSweeps.set(id, sweep);
      const { calculateReachBounds } = await import('../formats/morrowind/mwReachPreparation.js');
      result = await calculateReachBounds(job, {
        budgetMs: 12,
        current: () => {
          if (!sweep.cancelled) globalThis.postMessage({ id, progress: true });
          return !sweep.cancelled;
        },
      });
    } else if (job.kind === 'armRecords') {
      const { extractArmRecordBlob } = await import('../formats/morrowind/mwArmRecords.js');
      result = await extractArmRecordBlob(job.blob);
    } else if (job.kind === 'cloakFit') {
      const { calculateCloakFit } = await import('./cloakPreparation.js');
      result = calculateCloakFit(job);
      buffers = result.changes.flatMap(({ positions, normals }) =>
        normals ? [positions.buffer, normals.buffer] : [positions.buffer]);
    } else {
      result = prepareHair(job);
      buffers = job.kind === 'tint' ? [...new Set(result.flatMap(mip => mip.rgba ? [mip.rgba.buffer] : []))] : [];
    }
    globalThis.postMessage({ id, result }, buffers);
  } catch (error) {
    globalThis.postMessage({ id, error: String(error) });
  } finally {
    activeSweeps.delete(id);
  }
};
