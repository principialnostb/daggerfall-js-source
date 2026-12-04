// PERF6 (2026-09-11). PERF5's batch for the building INTERIOR: the room's
// static placements merged into one mesh for the main view, doors and
// machinery drawn as before, the automap walking the whole list. Text
// pins; the builder is executed by test/world/perf4.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { individualStaticDraws } from '../../src/render/staticBatch.js';
import { createBaseRoom } from '../../src/scenes/decor/decorBase.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('PERF6 pins: the interior context remaps every model before the list, adds each placement beside its entry, uploads on the first read, frees in destroy; the host draws the merge before the loop and skips the batched entries, doors and rotors as before (mutant: any one dropped)', () => {
  const c = read('src/scenes/interiorContext.js');
  const remapAt = c.indexOf('await remapSubMeshes(cpuModels.get(id)?.subMeshes, texRemap, climateArchive, deps);');
  const listAt = c.indexOf('const drawList = [];');
  assert.ok(remapAt > 0 && remapAt < listAt, 'every model\'s remap is awaited before the list is built, so the keys resolve as drawMesh\'s do');
  assert.match(c, /const texRemap = new Map\(\);\n\s+const resolveTexKey = keyResolver\(texRemap\);/);
  assert.match(c, /let staticBatch = null, staticBuilt = false;\n\s+const staticBuilder = new StaticBatchBuilder\(\{ pieces: true \}\);/);   // RW1: with its pieces (render/staticBatch.js) - the view out is cropped to the window's own model
  assert.match(c, /drawList\.push\(\{ mesh: gpu, matrix, key, aabb \}\);\n\s+\/\/ PERF6[^\n]*\n\s+if \(!baseKey && !isStreetFountain\(p\.modelIdNum\) && cpu\.normals && cpu\.uvs\) \{ staticBuilder\.add\(cpu, matrix, resolveTexKey\); drawList\[drawList\.length - 1\]\._batched = true; \}/);   // BASE-HIDE re-aim: a furnishable room's own pieces stand one by one, never the merge (test/server/basehide.test.js)
  assert.match(c, /get staticBatch\(\) \{[^\n]*\n\s+if \(!staticBuilt\) \{ staticBuilt = true; const m = staticBuilder\.finish\(\); staticBatch = m \? renderer\.createMesh\(m\) : null; \}/);
  assert.match(c, /if \(staticBatch\) \{ renderer\.destroyMesh\(staticBatch\); staticBatch = null; \}/);
  assert.match(c, /dynamicDraws\.push\(\{ gpu, object: actions\.addDoor\(cpu, parent\(d\.matrix\)\) \}\);/, 'the doors stay dynamic');
  assert.match(c, /const individualDraws = individualStaticDraws\(drawList\);\s+base\?\.trackIndividualDraws\(individualDraws\);/, 'editable furniture tracks the prepared list');
  const preview = read('src/scenes/interior.js');
  assert.match(preview, /if \(ctx\.staticBatch\) renderer\.drawMesh\(ctx\.staticBatch, BATCH_IDENTITY, null\);\s+for \(const d of ctx\.individualDraws\) renderer\.drawMesh\(d\.mesh, d\.matrix, ctx\.texRemap\);/);
  assert.ok(preview.includes('drawList: ctx.drawList, dynamicDraws: ctx.dynamicDraws'), 'the automap keeps individual placements');
  const w = read('src/scenes/worldModes.js');
  assert.match(w, /if \(interiorCtx\.staticBatch\) renderer\.drawMesh\(interiorCtx\.staticBatch, BATCH_IDENTITY, null\);[^\n]*\n\s+for \(const d of interiorCtx\.individualDraws\) if \(!d\._batched\) renderer\.drawMesh\(d\.mesh, d\.matrix, interiorCtx\.texRemap\);/);
  assert.match(w, /for \(const r of interiorCtx\.rotors\) \{/, 'the machinery turns as before');
  assert.match(w, /for \(const d of interiorCtx\.dynamicDraws\) renderer\.drawMesh\(d\.gpu, d\.object\.matrix, interiorCtx\.texRemap\);/, 'the doors draw as before');
});

test('editable furniture keeps the submitted placements in automap order when hidden and restored', () => {
  for (const batchedShell of [true, false]) {
    const chair = { key: 'm0:41100' }, table = { key: 'm1:41032' };
    const shell = { _batched: batchedShell };
    const drawList = [chair, shell, table];
    const base = createBaseRoom({ drawList, batches: () => [], lights: () => [], collider: null });
    for (const draw of [chair, table]) base.addModel(draw.key, { draw });
    const individual = individualStaticDraws(drawList);
    base.trackIndividualDraws(individual);

    function check(expected) {
      assert.deepEqual(drawList, expected);
      const visible = expected.filter((draw) => !draw._batched);
      assert.equal(individual.length, visible.length);
      for (let i = 0; i < visible.length; i++) assert.equal(individual[i], visible[i]);
    }

    check([chair, shell, table]);
    base.setHidden([chair.key, table.key]);
    check([shell]);
    assert.equal(base.hide(table.key), false);
    base.show(table.key);
    check([shell, table]);
    base.setHidden([]);
    check([shell, table, chair]);
    assert.equal(base.show(chair.key), false);
    check([shell, table, chair]);
  }
});
