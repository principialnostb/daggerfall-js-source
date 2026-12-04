import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compactOpaqueMipLevels} from '../../../src/formats/morrowind/mwTextureStorage.js';

function fixture() {
  const mips = [];
  // Odd-width levels exercise unpack alignment on every row.
  for (let w = 131, h = 65; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) {
    const rgba = new Uint8Array(w * h * 4);
    for (let p = 0; p < w * h; p++) {
      rgba.set([p & 255, ((p / w | 0) * 11 + 3) & 255, (p * 137 + 19) & 255, 255], p * 4);
    }
    mips.push({width: w, height: h, rgba});
    if (w === 1 && h === 1) break;
  }
  return {width: mips[0].width, height: mips[0].height, mips};
}

test('opaque character mips preserve every channel and writable CPU access', () => {
  const image = fixture();
  const original = image.mips.map(m => m.rgba.slice());
  const packed = compactOpaqueMipLevels(image) ?? image;
  assert.ok(packed.mips.some(m => ArrayBuffer.isView(m.rgb)), 'uses compact storage for the opaque image');
  assert.equal(packed.mips.length, original.length);
  for (let i = 0; i < original.length; i++) {
    const rgba = packed.mips[i].rgba;
    assert.deepEqual(rgba, original[i]);
    rgba[0] ^= 0xff;
    rgba[3] = 71;
    assert.equal(packed.mips[i].rgba[0], original[i][0] ^ 0xff);
    assert.equal(packed.mips[i].rgba[3], 71);
  }
});

test('sparse alpha in a lower level survives texture-cache packing', () => {
  const image = fixture();
  image.mips[1].rgba[image.mips[1].rgba.length - 1] = 254;
  image.mips[2].rgba[3] = 0;
  const original = image.mips.map(m => m.rgba.slice());
  const packed = compactOpaqueMipLevels(image) ?? image;
  for (let i = 0; i < original.length; i++) assert.deepEqual(packed.mips[i].rgba, original[i]);
});


test('character Worker transfers compact pixels and a CPU edit retires the old buffer', async () => {
  const {handleDecode} = await import('../../../src/formats/morrowind/mwTextureWorker.js');
  const {createTexturePool} = await import('../../../src/formats/morrowind/mwTextureClient.js');
  const {decodeTextureImage} = await import('../../../src/formats/morrowind/mwTexture.js');
  const file = 'textures/compact-test.tga', width = 33, height = 32;
  const bytes = new Uint8Array(18 + width * height * 3);
  bytes[2] = 2; bytes[12] = width; bytes[14] = height; bytes[16] = 24; bytes[17] = 32;
  for (let i = 18; i < bytes.length; i++) bytes[i] = i % 251;
  const original = decodeTextureImage(file, bytes);
  let transferredBytes = 0;
  const factory = () => {
    const worker = {
      postMessage(message, transfers) {
        const job = structuredClone(message, {transfer: transfers});
        queueMicrotask(() => handleDecode(job, (reply, buffers) => {
          transferredBytes = buffers.reduce((n, b) => n + b.byteLength, 0);
          worker.onmessage({data: structuredClone(reply, {transfer: buffers})});
        }));
      },
      terminate() {},
    };
    return worker;
  };
  const pool = createTexturePool({workerFactory: factory, size: 1});
  try {
    const level = (await pool.decode(file, bytes, {compactOpaque: true})).mips[0];
    assert.equal(transferredBytes, width * height * 3);
    assert.equal(level.rgb.byteLength, transferredBytes);
    assert.deepEqual(level.rgba, original.mips[0].rgba);
    assert.equal(level.rgb, undefined);
    level.rgba[3] = 0;
    assert.equal(level.rgba[3], 0);
    assert.equal(bytes.byteLength, 18 + width * height * 3);
  } finally { pool.close(); }
});

test('the character preload keeps RGBA in normal play and opts into RGB in the proving ground', async () => {
  const { _useTexturePool, _resetTexturePool } = await import('../../../src/formats/morrowind/mwTextureClient.js');
  const requests = [];
  const file = 'proof.tga';
  const sources = [{has: path => path === 'textures/' + file, get: () => new Uint8Array(24)}];
  const previous = Object.getOwnPropertyDescriptor(globalThis, '__pgCompactCharacterTextures');
  _useTexturePool({decode: (_path, _bytes, options) => {
    requests.push(options.compactOpaque);
    return Promise.resolve({mips: []});
  }});
  try {
    for (const enabled of [false, true]) {
      if (enabled) globalThis.__pgCompactCharacterTextures = true;
      else delete globalThis.__pgCompactCharacterTextures;
      const {preloadArmTextures} = await import('../../../src/combat/fpArm.js?storage-test=' + enabled);
      await preloadArmTextures([{material: {textureFile: file}}], sources, 'storage-gate');
    }
    assert.deepEqual(requests, [false, true]);
  } finally {
    _resetTexturePool();
    if (previous) Object.defineProperty(globalThis, '__pgCompactCharacterTextures', previous);
    else delete globalThis.__pgCompactCharacterTextures;
  }
});
