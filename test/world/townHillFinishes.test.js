import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTownHill, townHillGrass, holdTownHillGround, townHillFor } from '../../src/world/townHillFinishes.js';
import { RMBRP_HILL_SHAPES } from '../../src/world/rmbrpHillShapes.js';
import { trs } from '../../src/world/mat4.js';

test('town hills keep their crests and seed grass over earth and turf', () => {
  for (const id of [52018, 52058, 52725, 52973]) {
    const shape = RMBRP_HILL_SHAPES[id];
    const hill = buildTownHill(id);
    const parts = hill.subMeshes;
    assert.ok(parts.some(part => part.textureRecord === 0));
    assert.ok(parts.some(part => part.textureRecord === 2));
    const heights = hill.positions.filter((_, i) => i % 3 === 1);
    assert.ok(Math.max(...heights) >= shape.top - 1e-5);
    assert.ok(Math.min(...heights) < -.35);
    const seat = townHillGrass([{modelIdNum: id, matrix: trs(0, 0, 0, 0, 0, 0)}], new Map([[id, hill]]), 120, 10, 200);
    const nearCrest = seat(120 + shape.c[0], 200 + shape.c[1]);
    assert.ok(nearCrest.grows);
    assert.ok(Math.abs(nearCrest.y - shape.top - 10) < 1e-4);
    assert.equal(seat(380, 600), null);
    const stone = parts.find(part => part.textureRecord === 2);
    let exposedStone = false;
    for (let i = stone.startIndex; i < stone.startIndex + stone.primitiveCount * 3; i += 3) {
      const corners = [...hill.indices.subarray(i, i + 3)];
      const x = corners.reduce((sum, vertex) => sum + hill.positions[vertex * 3] / 3, 0);
      const z = corners.reduce((sum, vertex) => sum + hill.positions[vertex * 3 + 2] / 3, 0);
      if (seat(120 + x, 200 + z)?.grows === false) { exposedStone = true; break; }
    }
    assert.ok(exposedStone, `grass stays off the exposed stone on hill ${id}`);
  }
});

test('the same placed hill can wear two settlements’ ground sets in one session', () => {
  const tile = { width: 1, height: 1, colors: Uint8Array.of(58, 68, 45, 255) };
  holdTownHillGround('lands:helbernar:302', [null, tile, tile]);
  holdTownHillGround(402, [null, tile, tile]);
  const hills = ['lands:helbernar:302', 402].map(key => townHillFor(52973, key)());
  assert.notEqual(hills[0].modelId, hills[1].modelId);
  assert.notEqual(hills[0].hill.subMeshes[0].textureArchive, hills[1].hill.subMeshes[0].textureArchive);
  assert.deepEqual(hills[0].hill.positions, hills[1].hill.positions);
  assert.equal(townHillFor(53039, 402), null);
});
