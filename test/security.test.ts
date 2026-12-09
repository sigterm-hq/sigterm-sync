import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkServer, cleanVersion, isOwnServer, plain, powershellPath, systemdPath } from '../src/security.js';
import { unit, windowsCommand } from '../src/service.js';

test('the token only goes to https, or to this computer', () => {
  assert.equal(checkServer('https://api.sigtermapp.com'), undefined);
  assert.equal(checkServer('http://localhost:3000'), undefined);
  assert.equal(checkServer('http://127.0.0.1:8080'), undefined);
  assert.ok(checkServer('http://api.sigtermapp.com'));
  assert.ok(checkServer('http://evil.example'));
  assert.ok(checkServer('ftp://x'));
  assert.ok(checkServer('https://user:pass@x.example'));
  assert.ok(checkServer('not a url'));
  assert.ok(checkServer('javascript:alert(1)'));
});

test('only Sigterm\'s own server is called its own', () => {
  assert.equal(isOwnServer('https://api.sigtermapp.com'), true);
  assert.equal(isOwnServer('https://api.sigtermapp.com.evil.example'), false);
  assert.equal(isOwnServer('https://evil.example/api.sigtermapp.com'), false);
});

test('text from outside cannot carry escape sequences or control characters to a terminal', () => {
  assert.equal(plain('hello \x1b[31mred\x1b[0m world\u0007'), 'hello  [31mred [0m world');
  assert.ok(!/[\u0000-\u001f\u007f-\u009f]/.test(plain('a\u009bb\r\nc\u0000d')));
  assert.equal(plain('x'.repeat(1000)).length, 300);
});

test('a version from the registry is digits and dots or nothing', () => {
  assert.equal(cleanVersion('1.2.3'), '1.2.3');
  assert.equal(cleanVersion('1.2.3\x1b[31m'), undefined);
  assert.equal(cleanVersion('1.2.3-beta'), undefined);
  assert.equal(cleanVersion('rm -rf'), undefined);
  assert.equal(cleanVersion(42), undefined);
});

test('a path with a quote cannot break out of the Windows command', () => {
  assert.equal(powershellPath("C:\\Users\\O'Brien\\x.js"), "C:\\Users\\O''Brien\\x.js");
  const command = windowsCommand("C:\\Users\\O'Brien\\node.exe", "C:\\a'; calc; '\\cli.js");
  assert.ok(command.includes("O''Brien"));
  assert.ok(command.includes("a''; calc; ''"));
});

test('a path or a value cannot add a directive to the systemd unit', () => {
  assert.equal(systemdPath('/home/a%b/$c'), '/home/a%%b/$$c');
  const file = unit('/usr/bin/node', '/x/cli.js', '/h', '/h/sync.log', {
    HTTPS_PROXY: 'http://p:1\nExecStartPre=/bin/evil',
    GOOD: 'fine',
    'BAD KEY\nX': 'v',
  });
  assert.ok(!file.includes('ExecStartPre'));
  assert.ok(!file.includes('BAD KEY'));
  assert.ok(file.includes('Environment="GOOD=fine"'));
  // Exactly one ExecStart, whatever the paths held.
  assert.equal(file.split('\n').filter((line) => line.startsWith('ExecStart=')).length, 1);
});
