import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

test('tracked and unignored files contain no common live credential formats', async () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' })
    .split('\0').filter(Boolean);
  const patterns = [
    /AIza[0-9A-Za-z_-]{35}/,
    /AKIA[0-9A-Z]{16}/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /gh[pousr]_[A-Za-z0-9]{30,}/,
  ];
  const findings = [];
  for (const path of files) {
    if (/(?:^|\/)(?:node_modules|\.git)(?:\/|$)/.test(path) || /(?:\.dump|\.log)$/.test(path)) continue;
    let content;
    try { content = await readFile(path, 'utf8'); } catch { continue; }
    if (patterns.some((pattern) => pattern.test(content))) findings.push(path);
  }
  assert.deepEqual(findings, [], `Potential credentials found in: ${findings.join(', ')}`);
});
