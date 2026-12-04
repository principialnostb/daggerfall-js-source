import test from 'node:test';
import assert from 'node:assert/strict';
import { WoodsFile } from '../../../src/formats/woodsFile.js';
import { CLIMATES } from '../../../src/formats/mapsTables.js';
import { groundWoods, registerEtherSeaWindow, zeroSeaWindowOf, dropGroundCache, SEAM_PX, BLEND_PX } from '../../../src/world/tamriel/tamrielGround.js';
import { ETHER_BOX, ETHER_MARGIN, etherWoods } from '../../../src/world/ethericSea.js';
import { landLayer, landLayerOf, setLandLayer } from '../../../src/world/land/landLayer.js';
import { createKernelSea, kernelLine } from '../../../src/world/water/kernelSea.js';

test('zero-window sea classification preserves small islands, source overrides and both geographic seams', () => {
  const previous = landLayer();
  const x = 2020, y = 260, native = 32768;
  const water = { x: x - 8, y: y - 8, w: 16, h: 16, height: 0, note: 'controlled sea' };
  const island = { x, y, height: 80, climate: CLIMATES.Woodlands, note: 'one occupied height byte' };
  function setEdits(edits) {
    const layer = landLayerOf({ edits });
    assert.deepEqual(layer.dropped, []);
    setLandLayer(layer);
    dropGroundCache();
  }
  try {
    setEdits([water]);
    const raw = new WoodsFile();
    raw.getHeightMapValue = () => 20;
    raw.getLargeMapData = () => Array.from({ length: 5 }, () => new Uint8Array(5).fill(20));
    const ground = groundWoods(raw);
    const wrapped = etherWoods(ground);
    registerEtherSeaWindow(wrapped);
    const proof = zeroSeaWindowOf(wrapped);
    assert.equal(proof(x, y), true);
    for (const seam of [-1, -SEAM_PX, -SEAM_PX - BLEND_PX]) assert.equal(proof(seam, 215), false);
    for (const cornerX of [ETHER_BOX.x0 - ETHER_MARGIN, ETHER_BOX.x1 + ETHER_MARGIN - 1]) {
      for (const cornerY of [ETHER_BOX.y0 - ETHER_MARGIN, ETHER_BOX.y1 + ETHER_MARGIN - 1]) assert.equal(proof(cornerX, cornerY), false);
    }
    let source = wrapped;
    const known = createKernelSea(() => source);
    const from = { x: (x - 4) * native, z: (499 - y) * native }, to = { x: (x + 4) * native, z: from.z };
    assert.equal(kernelLine(from, to, known), true);

    setEdits([water, island]);
    assert.equal(proof(x, y), false);
    assert.equal(proof(x + 2, y + 2), false, 'island at the furthest control point');
    const independent = Object.create(wrapped);
    assert.equal(zeroSeaWindowOf(independent), undefined, 'an inherited marker cannot certify a changed reader');
    const slow = createKernelSea(() => independent);
    const obstruction = kernelLine(from, to, slow);
    assert.notEqual(obstruction, true, 'the single authored byte makes an actual island');
    assert.deepEqual(kernelLine(from, to, known), obstruction, 'same first obstruction after rebinding the underlying geography');
    assert.deepEqual(kernelLine(to, from, known), kernelLine(to, from, slow));
    // Wrapping the sampler forces all original soundings, even across certified pixels.
    const pointwise = (wx, wz) => known(wx, wz);
    for (const offset of [-0.5, 0, 0.5, native / 2]) {
      const a = { x: from.x + offset, z: from.z - 2 * native + offset };
      const b = { x: to.x - offset, z: to.z + 2 * native };
      for (const [start, end] of [[a, b], [b, a], [a, a], [from, to], [to, from]]) {
        for (const skipA of [true, false]) for (const skipB of [true, false]) {
          assert.deepEqual(kernelLine(start, end, known, skipA, skipB), kernelLine(start, end, pointwise, skipA, skipB));
        }
      }
    }
    setEdits([water]);
    assert.equal(kernelLine(from, to, known), true);

    const original = ground.getLargeHeightMapValuesRange;
    ground.getLargeHeightMapValuesRange = (_x, _y, dim) => new Uint8Array(9 * dim * dim).fill(120);
    assert.equal(proof(x, y), false, 'a changed high-resolution depth map overrides the zero-byte relation');
    dropGroundCache();
    assert.notEqual(kernelLine(from, to, known), true);
    ground.getLargeHeightMapValuesRange = original;
    source = ground;
    assert.equal(kernelLine(from, to, known), true, 'a new reader replaces the previous kernel cache');
  } finally { setLandLayer(previous); dropGroundCache(); }
});
