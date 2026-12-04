import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { surfaceCells } from '../../src/combat/blood/bloodSurface.js';
import { bloodAtlas } from '../../src/combat/blood/bloodArt.js';

test('surface cells cover the supplied variants and line up with the fallback while loading', () => {
  const width = 512, height = 224;
  const bytes = gunzipSync(readFileSync(new URL('../../src/assets/blood/surface-material.bin', import.meta.url)));
  assert.equal(bytes.length, width * height * 4);
  const fallback = bloodAtlas();
  assert.deepEqual(surfaceCells.cells.slice(0, fallback.cells.length), fallback.cells);
  assert.equal(surfaceCells.cells.length, 52);
  for (const cell of surfaceCells.cells) {
    const x = Math.floor(cell.u0 * width / 2);
    const y = Math.floor(cell.v0 * height * 5 / 7);
    let covered = 0, dense = 0;
    for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) {
      const offset = 4 * ((y + j) * width + x + i);
      const alpha = bytes[offset + 3];
      if (i < 1 || j < 1 || i >= 31 || j >= 31) assert.equal(alpha, 0);
      if (alpha > 128) {
        covered++;
        if (bytes[offset + 4 * width / 2] > 64) dense++;
      }
    }
    assert.ok(covered > 0, cell.kind);
    assert.ok(dense > 0, cell.kind);
  }
});
