import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redact } from '../src/adapters/redact.js';

const json = (text: string) => JSON.stringify({ message: { content: text } });

test('well-known secret shapes are taken out and the line is still JSON', () => {
  const secrets = [
    'AKIAIOSFODNN7EXAMPLE',
    'ghp_' + 'a'.repeat(36),
    'github_pat_' + 'B'.repeat(50),
    'xoxb-1234567890-abcdefghij',
    'sk-ant-api03-' + 'c'.repeat(40),
    'sk-' + 'd'.repeat(40),
    'sk_live_' + 'e'.repeat(24),
    'AIza' + 'f'.repeat(35),
    'npm_' + 'g'.repeat(36),
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk',
  ];
  for (const secret of secrets) {
    const out = redact(json(`export KEY=${secret} and more`));
    assert.ok(!out.includes(secret), `${secret.slice(0, 8)} still there`);
    assert.ok(out.includes('[redacted]'));
    assert.doesNotThrow(() => JSON.parse(out));
  }
});

test('a private key block and a connection-string password go, the rest stays', () => {
  const key = '-----BEGIN RSA PRIVATE KEY-----\\nMIIEowIBAAKCAQEA\\nabc\\n-----END RSA PRIVATE KEY-----';
  const out = redact(`{"text":"${key} then keep this"}`);
  assert.ok(!out.includes('MIIEow'));
  assert.ok(out.includes('then keep this'));
  assert.doesNotThrow(() => JSON.parse(out));
  const url = redact(json('psql postgres://admin:hunter2pass@db.example.com:5432/app'));
  assert.ok(!url.includes('hunter2pass'));
  assert.ok(url.includes('postgres://admin:[redacted]@db.example.com'));
  assert.ok(redact(json('curl -H "Authorization: Bearer ' + 'x'.repeat(30) + '"')).includes('Bearer [redacted]'));
});

test('ordinary text is left exactly as it was', () => {
  for (const text of [
    'sk-learn is a library, not a key',
    'the user is hunter2',
    'git push origin main && npm test',
    'https://example.com/path?x=1',
    'ssh://git@github.com/org/repo.git',
    'a-very-long-hyphenated-word-that-is-not-a-secret-at-all',
  ]) {
    const line = json(text);
    assert.equal(redact(line), line);
  }
});
