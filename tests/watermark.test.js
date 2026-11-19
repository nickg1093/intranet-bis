import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint, compareFingerprint } from '../public/js/report-watermark.js';

test('fingerprint riproducibile e confronto su tessera integra', async () => {
  const bytes = await fingerprint('sessione-test');
  assert.deepEqual(bytes, await fingerprint('sessione-test'));
  assert.notDeepEqual(bytes, await fingerprint('altra-sessione'));
  const bits = Array.from({ length: 64 }, (_, i) => (bytes[i >> 3] >> (7 - (i & 7))) & 1);
  assert.equal(await compareFingerprint(bits, 'sessione-test'), 1);
  bits[0] ^= 1;
  assert.equal(await compareFingerprint(bits, 'sessione-test'), 63 / 64);
  await assert.rejects(compareFingerprint([], 'sessione-test'));
});
