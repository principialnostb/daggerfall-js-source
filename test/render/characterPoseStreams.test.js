import test from 'node:test';
import assert from 'node:assert/strict';
import { packFpArm } from '../../src/combat/fpArm.js';
import { Renderer } from '../../src/render/renderer.js';
import { drawCharacterTriangles, drawCharacterInstances } from '../../src/render/characterTriangles.js';
import { boundsOf } from '../../src/render/bounds.js';

function recordingRenderer() {
  let vao, buffer;
  const transfers = [], deleted = [];
  const gl = {
    FLOAT: 5126, STATIC_DRAW: 35044, DYNAMIC_DRAW: 35048, ARRAY_BUFFER: 34962,
    createBuffer() { return {}; },
    createVertexArray() { return new Map(); },
    bindBuffer(_target, next) { buffer = next; },
    bufferData(_target, data) {
      buffer.data = typeof data === 'number' ? new Uint8Array(data) : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    },
    bufferSubData(_target, offset, data) {
      buffer.data.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), offset);
      transfers.push([buffer, offset, data.byteLength]);
    },
    enableVertexAttribArray() {},
    vertexAttribPointer(attribute, size, type, normalized, stride, offset) {
      assert.equal(type, this.FLOAT);
      assert.equal(normalized, false);
      vao.set(attribute, { size, offset, stride, buffer });
    },
    deleteBuffer(b) { deleted.push(b); },
    deleteVertexArray(v) { deleted.push(v); },
  };
  return { renderer: Object.assign(Object.create(Renderer.prototype), { gl, _bindVao(v) { vao = v; } }), transfers, deleted };
}

function piece(slot) {
  return { slot, positions: Float32Array.of(-0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 4),
    normals: Float32Array.of(0, 0, 1, 0, 0, 0, -1, 0, 0, 0, 1, 0),
    indices: Uint16Array.of(0, 1, 2, 3, 2, 1, 2, 2, 2),
    material: { textureFile: 'metal.dds', diffuse: [0.2, 0.7, 1], emissive: [0.9, 0.4, 0.1] },
    uvs: Float32Array.of(0, 0, 0.25, 0.5, 1, 0.3, 0.9, 1) };
}

function compareAttributes(mesh, pieces) {
  const reference = packFpArm(pieces).packed;
  const expected = new Uint32Array(reference.buffer);
  const assembled = [];
  for (let corner = 0; corner < mesh.count; corner++) {
    for (const loc of [0, 1, 2, 3, 4]) {
      const { size, buffer, offset, stride } = mesh.vao.get(loc);
      assembled.push(...new Uint32Array(buffer.data.buffer, corner * stride + offset, size));
    }
  }
  assert.deepEqual(Uint32Array.from(assembled), expected);
  if (mesh.bounds) assert.deepEqual(mesh.bounds, boundsOf(reference, null, 0, -1, 14));
}

test('CPU pose streams preserve every vertex attribute and upload only changed data', () => {
  const { renderer, transfers, deleted } = recordingRenderer();
  const drawn = piece('body'), mirror = piece('left');
  mirror.normals = null;
  mirror.mirrored = true;
  const pieces = [drawn, mirror];
  const pose = packFpArm(pieces, null, true);
  const mesh = renderer.createPosedCharacterMesh(pose, true);
  const initialRanges = pose.ranges;
  compareAttributes(mesh, pieces);
  transfers.length = 0;
  drawn.positions[0] = 3;
  const again = packFpArm(pieces, pose, true);
  assert.equal(again, pose);
  assert.equal(again.ranges, initialRanges);
  renderer.updatePosedCharacterMesh(mesh, again);
  assert.deepEqual(transfers, [[mesh.vbo, 0, mesh.count * 24]]);
  assert.equal(mesh._poseGen, 1);
  compareAttributes(mesh, pieces);
  transfers.length = 0;
  mirror.uvs = Float32Array.from(mirror.uvs, u => u + .25);
  renderer.updatePosedCharacterMesh(mesh, packFpArm(pieces, pose, true));
  assert.deepEqual(transfers, [[mesh.materialBuffer, drawn.indices.length * 32, mirror.indices.length * 32],
    [mesh.vbo, 0, mesh.count * 24]]);
  compareAttributes(mesh, pieces);
  renderer.destroyMesh(mesh);
  assert.deepEqual(deleted, [mesh.vbo, mesh.materialBuffer, mesh.vao]);
  drawn.material = { ...drawn.material, textureFile: 'leather.dds', diffuse: [1, 0.2, 0.1], emissive: [0, 0.3, 0.9] };
  mirror.indices = Uint16Array.of(1, 2, 3);
  const replaced = packFpArm(pieces, pose, true);
  assert.notEqual(replaced.ranges, initialRanges);
  assert.equal(replaced.ranges[0].textureFile, 'leather.dds');
  const bodyMesh = renderer.createPosedCharacterMesh(replaced, false);
  assert.equal(bodyMesh.bounds, null);
  compareAttributes(bodyMesh, pieces);
});

test('recolouring an untextured piece refreshes its material stream at the existing vertex offsets', () => {
  const { renderer, transfers } = recordingRenderer();
  const body = piece('body'), glove = piece('glove');
  body.material = { diffuse: [.1, .2, .3], emissive: [.4, .5, .6] };
  const pieces = [glove, body];
  const pose = packFpArm(pieces, null, true);
  const mesh = renderer.createPosedCharacterMesh(pose, false);
  const originalRanges = pose.ranges;
  transfers.length = 0;
  body.material = { diffuse: [.7, .5, .3], emissive: [.8, .6, .4] };
  packFpArm(pieces, pose, true);
  assert.equal(pose.ranges, originalRanges);
  assert.equal(pose.materialsChanged, true);
  renderer.updatePosedCharacterMesh(mesh, pose);
  compareAttributes(mesh, pieces);
  assert.deepEqual(transfers, [[mesh.materialBuffer, glove.indices.length * 32, body.indices.length * 32], [mesh.vbo, 0, mesh.count * 24]]);

  transfers.length = 0;
  body.indices = Uint16Array.from(body.indices).reverse();
  renderer.updatePosedCharacterMesh(mesh, packFpArm(pieces, pose, true));
  assert.deepEqual(transfers, [[mesh.materialBuffer, glove.indices.length * 32, body.indices.length * 32], [mesh.vbo, 0, mesh.count * 24]]);
  compareAttributes(mesh, pieces);
  glove.material.textureFile = 'enchanted.dds';
  packFpArm(pieces, pose, true);
  assert.notEqual(pose.ranges, originalRanges);
  assert.equal(pose.ranges[0].textureFile, 'enchanted.dds');
});

test('Skinned mesh owns its element buffer and all passes address the same triangle ranges', () => {
  const { renderer, deleted } = recordingRenderer();
  const { gl } = renderer;
  const calls = [];
  gl.TRIANGLES = 4;
  gl.UNSIGNED_INT = 5125;
  gl.ELEMENT_ARRAY_BUFFER = 34963;
  let vao = null;
  const bind = renderer._bindVao.bind(renderer), bindBuffer = gl.bindBuffer;
  renderer._bindVao = next => { vao = next; bind(next); };
  gl.bindBuffer = (type, buffer) => {
    if (type === gl.ELEMENT_ARRAY_BUFFER) vao.set('elements', buffer);
    bindBuffer(type, buffer);
  };
  for (const name of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']) {
    gl[name] = (...args) => calls.push([name, ...args]);
  }
  renderer.createSkinPalette = () => ({ tex: null });
  const indices = Uint32Array.of(0, 1, 2, 2, 1, 3);
  const stream = new Float32Array(4 * 23);
  for (const indexed of [true, false]) {
    const mesh = renderer.createSkinnedCharacterMesh(stream, { floats: 23, pairs: 1, indices: indexed ? indices : null });
    assert.equal(mesh.count, indexed ? 6 : 4);
    drawCharacterTriangles(gl, mesh, 3, 3);
    drawCharacterInstances(gl, mesh, 3, 3, 7);
    if (indexed) {
      const elements = mesh.vao.get('elements');
      assert.deepEqual(new Uint32Array(elements.data.buffer), indices);
      assert.ok(mesh.buffers.includes(elements));
    }
    const buffers = [...mesh.buffers];
    renderer.destroyMesh(mesh);
    assert.ok(buffers.every(buffer => deleted.includes(buffer)));
  }
  assert.deepEqual(calls, [
    ['drawElements', 4, 3, 5125, 12], ['drawElementsInstanced', 4, 3, 5125, 12, 7],
    ['drawArrays', 4, 3, 3], ['drawArraysInstanced', 4, 3, 3, 7],
  ]);
});
