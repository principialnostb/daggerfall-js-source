// Prepare deterministic PCM off the render thread. Playback can still build a requested clip immediately.
export function prepareSamples(job) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./samplePreparationWorker.js', import.meta.url), { type: 'module' });
    function failed(error) {
      worker.terminate();
      reject(error);
    }
    worker.onerror = failed;
    worker.onmessageerror = failed;
    worker.onmessage = event => {
      worker.terminate();
      resolve(event.data);
    };
    try {
      worker.postMessage(job);
    } catch (error) {
      failed(error);
    }
  });
}

export const prepareArenaSamples = voices => prepareSamples({ kind: 'arena', voices });
