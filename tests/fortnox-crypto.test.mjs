import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createCipheriv} from 'node:crypto';
import {encryptFortnox, decryptFortnox} from '../src/lib/fortnox/crypto.ts';

const key = Buffer.alloc(32, 7);
const sample = 'test-only-fortnox-credential';

test('credentials are authenticated and each write uses a different IV', () => {
  const first = encryptFortnox(sample, key);
  assert.notEqual(first, encryptFortnox(sample, key));
  assert.equal(decryptFortnox(first, key), sample);
  const changed = Buffer.from(first, 'base64');
  changed[13] ^= 1;
  assert.throws(() => decryptFortnox(changed.toString('base64'), key));
  assert.throws(() => decryptFortnox(first, Buffer.alloc(32, 8)));
});

test('existing Humla encrypted records remain readable', () => {
  const iv = Buffer.alloc(12, 4);
  const originalCipher = createCipheriv('aes-256-gcm', key, iv);
  const bytes = Buffer.concat([originalCipher.update(sample), originalCipher.final()]);
  const original = Buffer.concat([iv, originalCipher.getAuthTag(), bytes]).toString('base64');
  assert.equal(decryptFortnox(original, key), sample);
});
