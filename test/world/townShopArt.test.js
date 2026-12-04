import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { Arch3dFile } from '../../src/formats/arch3dFile.js';
import { localAabb } from '../../src/render/frustum.js';
import { trs } from '../../src/world/mat4.js';
import { dfMeshToModel } from '../../src/world/meshReader.js';
import { sightMarksOf } from '../../src/world/signSolid.js';
import { customModelFor } from '../../src/world/customModels.js';
import { preloadTextureArchive, decodedTexture } from '../../src/systems/textureReplacement.js';
import { isHelbenarShopCart, shopSignArtRecord, townShopSignArt, helbenarShopCart, HELBENAR_CART_MODEL } from '../../src/world/townShopArt.js';

const textureSize = () => ({ width: 64, height: 32 });
const parts = record => [
  { textureArchive: 333, textureRecord: record, startIndex: 0, primitiveCount: 1 },
  { textureArchive: 67, textureRecord: 14, startIndex: 3, primitiveCount: 1 },
];
const meshFixture = {
  positions: new Float32Array([-.05,.5,-.8, .05,1.3,.8, -.05,1.3,.8, -.1,-1.6,-1.1, .1,1.6,1.1, -.1,1.6,1.1]),
  indices: new Uint32Array([0,1,2,3,4,5]),
  normals: new Float32Array(18), uvs: new Float32Array(12),
  subMeshes: parts(0),
};

function materialVertices(mesh, archive) {
  const group = mesh.subMeshes.find(part => part.textureArchive === archive);
  return new Set(mesh.indices.subarray(group.startIndex, group.startIndex + 3 * group.primitiveCount));
}

function assertBounds(model, original) {
  assert.equal(model.length, original.length);
  for (const [i, a] of model.entries()) assert.ok(Math.abs(a - original[i]) < 1e-5, `${a} vs ${original[i]}`);
}

test('building sign art covers all original faces and keeps each model on its ground datum', async t => {
  const meshFile = new URL('../../src/assets/buildings/shop-props/shop-props.mesh.gz', import.meta.url);
  const cartAtlasFile = new URL('../../src/assets/buildings/shop-props/cart-materials.png', import.meta.url);
  const bytes = await readFile(meshFile);
  const authored = JSON.parse(gunzipSync(bytes).toString());
  t.mock.method(globalThis, 'fetch', async url => {
    if (String(url) === cartAtlasFile.href) return new Response(await readFile(cartAtlasFile));
    assert.equal(String(url), meshFile.href);
    return new Response(bytes);
  });
  const fixtures = new Map(Array.from({ length: 19 }, (_, i) => [i, { ...meshFixture, subMeshes: parts(i) }]));
  const archive = new URL('../../ARENA2/ARCH3D.BSA', import.meta.url);
  const vanilla = await readFile(archive).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  const seen = new Set();
  if (vanilla) {
    const classic = new Arch3dFile();
    classic.load(new Uint8Array(vanilla));
    for (let id = 43700; id <= 43755; id++) {
      const i = classic.getRecordIndex(id);
      assert.notEqual(i, -1, String(id));
      const original = dfMeshToModel(classic.getMesh(i), textureSize);
      const record = shopSignArtRecord(id, original.subMeshes);
      seen.add(record);
      fixtures.set(id, original);
    }
    assert.equal(seen.size, 19);
  }
  for (const [id, original] of fixtures) {
    const model = await townShopSignArt(id >= 43700 ? id : 43700, original);
    assert.ok(model, String(id));
    const record = shopSignArtRecord(43700, original.subMeshes);
    const boardIndexCount = authored[record][5];
    assert.ok(boardIndexCount > 0 && model.indices.length > boardIndexCount, `sign ${id} includes the authored mount`);
    assert.ok(model.subMeshes.every(part => part.textureArchive === 38419));
    assert.ok(Math.abs(localAabb(model.positions)[1] - localAabb(original.positions)[1]) < 1e-5);
    const board = new Set(model.indices.subarray(0, boardIndexCount));
    const nativeBoard = materialVertices(original, 333);
    const boardBounds = (mesh, indices) => localAabb([...indices].flatMap(v => [...mesh.positions.subarray(v * 3, v * 3 + 3)]));
    assertBounds(boardBounds(model, board), boardBounds(original, nativeBoard));
    assert.equal(model.pixelKind, 'objects');
    assert.ok(model.pixelFootprint.bounds.extent.every(n => n > 0));
    assert.ok(model.indices.every(i => i < model.positions.length / 3), String(id));
    assert.deepEqual(new Set(sightMarksOf(43712, model.collision)), new Set([0, 1]), String(id));
    const slots = new Set();
    const lettering = [[], []];
    for (const v of board) {
      const i = v * 2;
      const col = Math.floor(model.uvs[i] * 5), row = Math.floor((1 - model.uvs[i + 1]) * 5);
      const slot = row * 5 + col;
      slots.add(slot);
      const vertex = i / 2 * 3, facing = model.normals[vertex];
      if (record === 13 && slot === record && Math.abs(facing) > .9) {
        lettering[Number(facing > 0)].push({ u: model.uvs[i], z: model.positions[vertex + 2] });
      }
    }
    assert.deepEqual([...slots].filter(slot => slot < 20), [record], `sign ${id} atlas tile`);
    if (record === 13) {
      for (const [positiveX, face] of lettering.entries()) {
        face.sort((a, b) => a.u - b.u);
        assert.ok(face.length > 10);
        // The world projection puts +Z on the right when facing the positive-X face.
        assert.ok((face.at(-1).z - face[0].z) * (positiveX ? 1 : -1) > 0, `sign ${id} lettering reads left to right`);
      }
    }
  }
  assert.equal(await townShopSignArt(41214, meshFixture), null);
  assert.equal(await townShopSignArt(43700, { ...meshFixture, subMeshes: parts(19) }), null);
  const cart = await helbenarShopCart();
  assert.equal(cart.modelId, HELBENAR_CART_MODEL);
  assert.ok(cart.collision.indices.length && cart.collision.sight.every(n => n === 0));
  const [cartMaterial] = customModelFor(cart.modelId).subMeshes;
  assert.notEqual(cartMaterial.textureArchive, 38419, 'visiting a sign does not have to load the cart atlas');
  assert.equal(await preloadTextureArchive(cartMaterial.textureArchive, { decode: async bytes => {
    const png = Buffer.from(bytes);
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1920, 384]);
    return { width: 1, height: 1, data: Uint8ClampedArray.of(105, 76, 49, 255) };
  } }), 1, 'a mesh archive preload must decode the cart texture before its synchronous upload');
  assert.ok(decodedTexture(cartMaterial.textureArchive, cartMaterial.textureRecord));
});

test('the parked cart selector is restricted to the placed shop cart record', () => {
  const parked = { modelIdNum: 41214, matrix: trs(38.275, .675, 48.15, 0, 0, 0) };
  const block = { blockName: 'GENRAS00.RMB' };
  assert.equal(isHelbenarShopCart(parked, block), true);
  assert.equal(isHelbenarShopCart(parked, { blockName: 'GENRAS01.RMB' }), false);
  assert.equal(isHelbenarShopCart({ ...parked, recordIndex: 0 }, block), false);
  assert.equal(isHelbenarShopCart({ ...parked, matrix: trs(58, .675, 48.15, 0, 0, 0) }, block), false);
});

