import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRegisteredUrl } from '../../src/sources/registry.mjs';

const registeredUrl = 'https://pib.gov.in/PressReleasePage.aspx?PRID=1983548&lang=2&reg=48';
const registry = [{
  publisher: 'Press Information Bureau',
  domain: 'pib.gov.in',
  allowedPathPrefix: '/PressReleasePage.aspx',
  topic: 'road accident causes',
  sourceType: 'official_press_release',
  urls: [registeredUrl],
}];

test('a registered official URL with an exact query string is allowed', () => {
  assert.equal(resolveRegisteredUrl(registeredUrl, registry), registry[0]);
});

test('query changes, added query keys, fragments, and alternate paths remain rejected', () => {
  assert.equal(resolveRegisteredUrl(registeredUrl.replace('PRID=1983548', 'PRID=1983549'), registry), null);
  assert.equal(resolveRegisteredUrl(`${registeredUrl}&unapproved=true`, registry), null);
  assert.equal(resolveRegisteredUrl(`${registeredUrl}#section`, registry), null);
  assert.equal(resolveRegisteredUrl('https://pib.gov.in/OtherRelease.aspx?PRID=1983548&lang=2&reg=48', registry), null);
});
