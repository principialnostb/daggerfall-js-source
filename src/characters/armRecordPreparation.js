// A live character preparation worker can consume the Blob without copying a full master across threads.
// A first master avoids starting a worker and loading hair/cloth code solely to parse one file.
let activeWorker = null;
let queue = Promise.resolve();

export function setArmRecordWorker(prepare) {
  activeWorker = prepare;
}

export const yieldPreparationTurn = () => new Promise((resolve) => {
  if (typeof globalThis.MessageChannel !== 'function') {
    setTimeout(resolve, 0);
    return;
  }
  const { port1, port2 } = new globalThis.MessageChannel();
  port1.onmessage = () => {
    port1.close();
    port2.close();
    resolve();
  };
  port2.postMessage(0);
});

export async function prepareArmRecordsLocally(blob) {
  const { extractArmRecordBlob } = await import('../formats/morrowind/mwArmRecords.js');
  return extractArmRecordBlob(blob, yieldPreparationTurn);
}

// Attached masters can be tens of megabytes. Permit one full-file read at a time, on either path.
export function prepareArmRecords(blob) {
  const records = queue.then(async () => {
    if (activeWorker) return activeWorker(blob);
    return prepareArmRecordsLocally(blob);
  });
  queue = records.then(() => {}, () => {});
  return records;
}
