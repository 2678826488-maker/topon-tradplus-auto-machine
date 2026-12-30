import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sealWithKey, openWithKey, loadVaultKey } from '../src/linux-vault.mjs';

test('synthetic credential round trips and each sealing uses a fresh nonce', () => {
  const key = randomBytes(32), input = { token: 'synthetic-value' };
  const a = sealWithKey(input, key), b = sealWithKey(input, key);
  assert.notEqual(a, b);
  assert.deepEqual(openWithKey(a, key), input);
  assert.deepEqual(openWithKey(b, key), input);
});

test('wrong key and tampered ciphertext fail closed', () => {
  const key = randomBytes(32), value = sealWithKey({ token: 'synthetic' }, key);
  assert.throws(() => openWithKey(value, randomBytes(32)), /VAULT_INVALID/);
  const pieces = value.split(':');
  const bytes = Buffer.from(pieces[3], 'base64'); bytes[0] ^= 1; pieces[3] = bytes.toString('base64');
  assert.throws(() => openWithKey(pieces.join(':'), key), /VAULT_INVALID/);
});

test('missing key configuration fails closed', async () => {
  await assert.rejects(() => loadVaultKey(''), /VAULT_UNAVAILABLE/);
});
