import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getBytes, keepOnlyInMemory, forgetBytes } from '../../src/scenes/dataSource.js';

test('overlapping archive consumers share bytes, with evictions and failed reads independently retryable', async t => {
  const pending = [];
  t.mock.method(globalThis, 'fetch', () => new Promise(resolve => pending.push(resolve)));
  const request = async (name, calls) => {
    const reads = calls.map(alias => getBytes(alias || name));
    await new Promise(resolve => setImmediate(resolve));
    return { reads };
  };
  const name = 'HOT-READ-TEST.BSA';
  const finish = (value, ok = true) => pending.shift()({ok, status: 404, arrayBuffer: async () => Uint8Array.of(value).buffer});
  const first = await request(name, [null, name.toLowerCase()]);
  assert.equal(pending.length, 1);
  finish(7);
  const [a,b] = await Promise.all(first.reads);
  assert.equal(a,b);
  assert.deepEqual([...a],[7]);

  forgetBytes(name);
  const obsolete = await request(name,[null]);
  forgetBytes(name);
  const replacement = await request(name,[null]);
  assert.equal(pending.length, 2);
  finish(8);
  await Promise.all(obsolete.reads);
  finish(9);
  await Promise.all(replacement.reads);
  assert.equal((await getBytes(name))[0], 9);

  forgetBytes(name);
  const failed = await request(name,[null,null]);
  const failures = Promise.allSettled(failed.reads);
  finish(0,false);
  assert.deepEqual((await failures).map(r=>r.status),['rejected','rejected']);
  const last = await request(name,[null]);
  keepOnlyInMemory(name,Uint8Array.of(11));
  finish(10);
  await Promise.all(last.reads);
  forgetBytes(name);
  assert.equal((await getBytes(name))[0], 11);
});
