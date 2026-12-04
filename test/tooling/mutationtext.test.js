import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMutation } from '../../tools/lib/mutationText.mjs';

test('a multi-line mutation preserves the checkout and targets the first exact occurrence', () => {
  for (const eol of ['\n', '\r\n']) {
    const source = ['prefix', 'a', '  b', 'a', '  b', 'suffix'].join(eol);
    const result = applyMutation(source, 'a\n  b', 'x\r\n$& $1');
    assert.equal(result, ['prefix', 'x', '$& $1', 'a', '  b', 'suffix'].join(eol));
    assert.equal(applyMutation(source, 'a\nb', 'x'), null);
  }
  assert.equal(applyMutation('keep\r\nx\na\r\nb\ntail\r\n', 'a\nb', 'z\nw'), 'keep\r\nx\nz\r\nw\ntail\r\n');
  assert.equal(applyMutation('a\rb', 'a\nb', 'z'), null);
});
