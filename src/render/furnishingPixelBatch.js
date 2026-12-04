// Pending geometry is limited to one synchronous furnishing pass and its known destination.
export function withFurnishingPixelBatch(renderer, draw) {
  if (!renderer._worldFixtureDestination || renderer._panelSaved || renderer._studioDepth || renderer._rwOutside) return draw();
  const previous = renderer._furnishingPixelBatch;
  if (previous) flushFurnishingPixels(renderer);
  const batch = { entries: [], block: 0, meshOnly: false, flush: null };
  renderer._furnishingPixelBatch = batch;
  try {
    return draw();
  } finally {
    try { flushFurnishingPixels(renderer); }
    finally { renderer._furnishingPixelBatch = previous; }
  }
}

export function flushFurnishingPixels(renderer) {
  const batch = renderer._furnishingPixelBatch;
  if (batch?.entries.length) {
    try { batch.flush(renderer, batch); }
    finally { batch.entries.length = 0; }
  }
}
