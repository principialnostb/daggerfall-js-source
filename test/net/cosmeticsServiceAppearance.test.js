import assert from 'node:assert/strict';
import test from 'node:test';
import { createCosmeticsHost } from '../../app/lib/cosmeticsServer.mjs';

test('embedded host round-trips each appearance, clears it, and accepts legacy profiles', async (t) => {
  const host = createCosmeticsHost(0);
  const { url } = await host('start');
  t.after(() => host('stop'));
  const endpoint = url + '/v1/' + 'a'.repeat(64) + '/player-one';
  let token;
  async function publish(profile) {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    const response = await fetch(endpoint, { method: 'PUT', headers, body: JSON.stringify(profile) });
    assert.equal(response.status, 200);
    const published = await response.json();
    if (token) assert.equal(published.token, token);
    token = published.token;
    const received = await fetch(endpoint);
    assert.equal(received.status, 200);
    return received.json();
  }
  const legacy = { version: 1, slots: [], body: { identity: { race: 'nord' } } };
  assert.deepEqual(await publish(legacy), legacy);
  for (const appearanceSet of ['pixal-barbarian', 'pixal-barbarian-brown', 'pixal-barbarian-black', null]) {
    const profile = { ...legacy, appearanceSet };
    assert.deepEqual(await publish(profile), profile);
  }
  assert.deepEqual(await publish({ ...legacy, appearanceSet: 'unknown' }), { ...legacy, appearanceSet: null });
  await publish({ ...legacy, appearanceSet: 'pixal-barbarian' });
  assert.deepEqual(await publish(legacy), legacy);
});
