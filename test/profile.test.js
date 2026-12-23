import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeProfile, encodeProfile } from '../src/profile.js';

test('profile codes preserve empty, partial and complete collections', () => {
  const all = Array.from({ length: 1025 }, (_, index) => index + 1);
  for (const ids of [[], [1, 8, 9, 25, 1024, 1025], all]) {
    const owned = new Set(ids);
    const code = encodeProfile(owned);
    assert.match(code, /^[A-Za-z0-9_-]+$/);
    assert.deepEqual(decodeProfile(code), owned);
  }
});

test('unknown versions, truncated codes and copying errors are rejected', () => {
  const code = encodeProfile(new Set([1, 25]));
  for (const invalid of ['', code.replace('dex1', 'dex2'), code.slice(1), code.slice(0, -1),
    code.slice(0, 10) + 'X' + code.slice(11), code + '!']) {
    assert.equal(decodeProfile(invalid), null);
  }
});
