import test from 'node:test';
import assert from 'node:assert/strict';
import { formatUiError } from '../../web/ui.mjs';

test('invalid login credentials show the authentication error instead of an expired-session message', () => {
  assert.equal(formatUiError({ status: 401, message: 'Email or password is incorrect.' }, 'login'), 'Email or password is incorrect.');
});

test('a 401 from an authenticated request still reports an ended session', () => {
  assert.equal(formatUiError({ status: 401, message: 'Authentication is required.' }), 'Your session ended. Sign in again to continue.');
});

test('non-authentication errors retain their API message', () => {
  assert.equal(formatUiError({ status: 429, message: 'Too many write requests.' }, 'login'), 'Too many write requests.');
});
