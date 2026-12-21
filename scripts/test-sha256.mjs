import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { sha256Hex } from '../src/utils/sha256.js';

const samples = ['', 'a', 'abc', 'صيدليتي', 'x'.repeat(64), 'x'.repeat(65), 'ي'.repeat(200), JSON.stringify({ a: 1, b: 'ع' })];

for (const s of samples) {
  const node = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
  const mine = sha256Hex(s);
  assert.equal(mine, node, `mismatch for ${JSON.stringify(s.slice(0, 20))}`);
}

const long = 'abcdefghij'.repeat(10000);
assert.equal(sha256Hex(long), crypto.createHash('sha256').update(long, 'utf8').digest('hex'));

console.log('✅ sha256Hex matches node:crypto for', samples.length + 1, 'samples');
