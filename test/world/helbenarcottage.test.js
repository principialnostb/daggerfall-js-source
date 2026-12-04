import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Collider } from '../../src/player/collider.js';
import { EXIT_DOOR_OFFSET } from '../../src/player/enterExit.js';
import { customModelFor } from '../../src/world/customModels.js';
import { trs } from '../../src/world/mat4.js';
import { cottageLandingCells } from '../../src/world/tamriel/helbenarCottageLots.js';
import {
  helbenarCottageExterior,
  helbenarExteriorFor,
  isHelbenarLitFacade,
} from '../../src/world/tamriel/helbenarStore.js';

test('only the two Helbenar cottage landings reserve their rotated approach in the town grid', () => {
  // The actual RESIAS06 placements in the town's north-west block. Its
  // origin is measured from the town, just as townFabricFor lays the walls.
  const block = {
    blockName: 'RESIAS06.RMB',
    originX: 0,
    originZ: 102.4,
    layout: {
      models: [
        { modelIdNum: 205, recordIndex: 4, matrix: trs(25.45247, 0, 71.22745, 0, -90.17578125, 0) },
        { modelIdNum: 205, recordIndex: 5, matrix: trs(87.2, 0, 40.3, 0, 90, 0) },
      ],
    },
  };
  const cells = cottageLandingCells([block], 128);
  assert.ok(cells.has(11701) && cells.has(11829), 'the wall from the real town plan beside door 5');
  assert.ok(cells.has(104 * 128 + 17), 'the opposite-facing entrance of door 4');
  assert.ok(!cells.has(2035), 'the separate dead-end wall on the south side of town');
  assert.equal(cottageLandingCells([{ ...block, blockName: 'GENRAS00.RMB' }], 128).size, 0);
});

test('both Helbenar cottage records use the same local artwork', async (t) => {
  const block = { blockName: 'RESIAS06.RMB', dfBlock: { rmbBlock: { fldHeader: { buildingDataList: [] } } } };
  const select = (recordIndex, site = block) => helbenarExteriorFor({ modelIdNum: 205, recordIndex }, site);
  assert.equal(select(4), helbenarCottageExterior);
  assert.equal(select(5), helbenarCottageExterior);
  assert.equal(select(3), null);
  assert.equal(select(4, { ...block, blockName: 'GENRAS00.RMB' }), null);

  t.mock.method(globalThis, 'fetch', async (url) => new Response(await readFile(url)));
  const waiting = select(4)();
  assert.equal(waiting, select(5)());
  const { modelId, collision } = await waiting;
  assert.equal(modelId, 9120205);
  const mesh = customModelFor(modelId);
  assert.deepEqual(
    mesh.subMeshes.map((s) => [s.textureArchive, s.textureRecord]),
    [[8205, 0]],
  );
  assert.equal(isHelbenarLitFacade(8205, 0), true);

  const visual = new Collider(() => 0),
    solid = new Collider(() => 0);
  const local = trs(0, 0, 0, 0, 0, 0);
  visual.addMesh('finish', mesh.positions, mesh.indices, local);
  solid.addMesh('structure', collision.positions, collision.indices, local);
  // ARCH3D 205 has two pitched wings and a recessed street entrance.
  for (const [eye, direction, distance] of [
    [[-9.4, 1, -12], [0, 0, 1], 11.2],
    [[3.5, 1, -12], [0, 0, 1], 4.8],
    [[-3, 1, -4], [1, 0, 0], 5.4],
    [[-16, 1, 1], [1, 0, 0], 5.6],
    [[19, 1, 1], [-1, 0, 0], 7],
    [[0, 1, 15], [0, 0, -1], 6.2],
  ]) {
    assert.ok(Math.abs(solid.raycast(eye, direction, 18) - distance) < 0.01, 'native wall plane');
    assert.ok(Math.abs(visual.raycast(eye, direction, 18) - distance) < 0.16, 'wall finish');
  }
  for (const [x, z] of [
    [-6, 4],
    [0, 4],
    [7.2, 0],
    [7.2, -4],
  ]) {
    assert.ok(Math.abs(12 - solid.raycast([x, 12, z], [0, -1, 0], 15) - 8.45) < 0.01, 'native ridge');
    assert.ok(Math.abs(12 - visual.raycast([x, 12, z], [0, -1, 0], 15) - 8.45) < 0.13, 'thatch ridge');
  }
  assert.equal(solid.sphereOverlaps([-6.225, 0.35, -0.8 - EXIT_DOOR_OFFSET], 0.35), false, 'exit clearance');
  assert.equal(solid.sphereOverlaps([-2, 0.9, -4], 0.35), false, 'open corner of the L');
  assert.ok(
    Math.abs(visual.raycast([-6.225, 1.4, -2], [0, 0, 1], 4) - 1.2) < 0.14,
    'door leaf at the recorded entrance',
  );

  // The climate texture repeats two or four arched panes across some faces.
  // Cast from inside the overhang so the upper windows can be tested too.
  for (const [axis, plane, sign, height, centres] of [
    [2, -0.8, -1, 1.85, [-3.2, -1.6]],
    [2, -7.2, -1, 1.85, [6.4, 8]],
    [0, -10.4, -1, 1.85, [3.2, 4.8]],
    [0, 12, 1, 1.85, [-3.2, -1.6]],
    [2, 8.8, 1, 1.85, [-6.4, -1.6, 0, 1.6, 3.2]],
    [0, -10.4, -1, 5.1, [3.18, 4.82]],
    [2, -7.2, -1, 5.1, [6.38, 8.02]],
  ]) {
    for (const centre of centres) {
      const eye = [0, height, 0],
        direction = [0, 0, 0];
      eye[axis] = plane + sign * 0.35;
      eye[2 - axis] = centre + 0.15;
      direction[axis] = -sign;
      assert.ok(Math.abs(visual.raycast(eye, direction, 1) - 0.444) < 0.002, 'recessed cottage glazing');
    }
  }
});
