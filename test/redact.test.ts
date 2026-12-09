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

test('a secret assigned to a secret-sounding name goes, code and placeholders stay', () => {
  const secrets = [
    'export API_KEY=abcdef1234567890abcd and go',
    '{"password": "hunter2hunter2hunter2"}',
    'DATABASE_PASSWORD=s3cr3tvalue12345\\nnext',
  ];
  for (const text of secrets) {
    const out = redact(json(text));
    assert.ok(out.includes('[redacted]'), text);
    assert.doesNotThrow(() => JSON.parse(out));
  }
  for (const text of [
    'const callback_token = crypto.randomBytes(32).toString("hex")',
    'const QASE_TOKEN = process.env.QASE_API_TOKEN',
    'GITHUB_TOKEN=${{ secrets.GITHUB_TOKEN }}',
    'api_key = <your-api-key-here-123456>',
    'TOKEN_LIMIT=1000000000000',
    'password=xxxxxxxxxxxxxxxx',
    'native_token_address: "0x1111111111111111111111111111111111111111"',
    'the secret_key is stored in vault',
  ]) {
    const line = json(text);
    assert.equal(redact(line), line, text);
  }
});

test('a line that is one enormous blob is handled in linear time', () => {
  const blob = 'a1'.repeat(1_500_000);
  for (const line of [
    blob,
    `token=${blob}`,
    `://${blob}`,
    `${blob}://${blob}`,
    `${'x'.repeat(900_000)}TOKEN${'='.repeat(100)}`,
    `-----BEGIN PRIVATE KEY-----${blob}`,
  ]) {
    const started = Date.now();
    redact(line);
    assert.ok(Date.now() - started < 2000, `slow on a ${line.length}-character line`);
  }
});
