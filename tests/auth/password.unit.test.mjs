import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../../src/auth/password.mjs';

test('password hashes are salted and verify without storing plaintext', async () => {
  const first = await hashPassword('correct horse battery staple');
  const second = await hashPassword('correct horse battery staple');

  assert.notEqual(first, second);
  assert.ok(!first.includes('correct horse battery staple'));
  assert.equal(await verifyPassword('correct horse battery staple', first), true);
  assert.equal(await verifyPassword('wrong password', first), false);
});

test('malformed password hashes fail closed', async () => {
  assert.equal(await verifyPassword('any password', 'not-a-password-hash'), false);
  assert.equal(await verifyPassword('any password', ''), false);
});
