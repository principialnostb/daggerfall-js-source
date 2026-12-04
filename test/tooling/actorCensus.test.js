import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installActorControl } from '../../tools/provingGround/actorCensus.mjs';

test('actor census masks and counts indexed and expanded player, crowd and shadow draws', t => {
  const sent = [];
  const mesh = { vao: {}, skin: true }, peer = { vao: {}, skin: true };
  const gl = {
    drawArrays(mode, first, count) { sent.push(['arrays', mode, first, count]); },
    drawArraysInstanced(...args) { sent.push(['instances', ...args]); },
    drawElementsInstanced(...args) { sent.push(['indexedInstances', ...args]); },
    drawElements(mode, count, type, offset) { sent.push(['elements', mode, count, type, offset]); },
  };
  function draw() { gl.drawArrays(4, 3, 6); gl.drawElements(4, 9, 5125, 12); gl.drawArraysInstanced(4, 3, 6, 2); gl.drawElementsInstanced(4, 9, 5125, 12, 3); }
  const renderer = { gl, drawCharacter: draw, _lastVao: mesh.vao, _shadows: { render: draw, recordCharacter() {} } };
  const page = { __renderer: renderer, __perfArm: { thirdMesh: () => mesh, mesh: () => null } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: page });
  t.after(() => { delete globalThis.window; });
  installActorControl();
  const run = [
    ['player', () => renderer.drawCharacter(mesh)],
    ['others', () => renderer.drawCharacter(peer)],
    ['playerShadows', () => renderer._shadows.render()],
  ];
  for (const [group, render] of run) {
    for (const mask of ['current', group]) {
      page.__perfActorControl.reset();
      page.__perfActorControl.select(mask);
      sent.length = 0;
      render();
      assert.deepEqual(sent, [['arrays', 4, 3, group === mask ? 0 : 6], ['elements', 4, group === mask ? 0 : 9, 5125, 12],
        ['instances', 4, 3, group === mask ? 0 : 6, 2], ['indexedInstances', 4, group === mask ? 0 : 9, 5125, 12, 3]]);
      assert.deepEqual(page.__perfActorControl.counts()[group], { submissions: group === 'playerShadows' ? 0 : 1, draws: 4, vertices: 54 });
    }
  }
});
