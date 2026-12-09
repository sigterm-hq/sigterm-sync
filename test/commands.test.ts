import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { COMMANDS, helpFor, overview } from '../src/commands/index.js';
import { COMMANDS as NAMES } from '../src/commands/completions.js';
import { tailLines } from '../src/commands/control.js';
import { nodeSupportsEnvProxy, proxyEnv, proxyNamed } from '../src/proxy.js';
import { plist, unit, windowsCommand } from '../src/service.js';
import { isNewer } from '../src/update.js';

test('every command is in the overview and has help, and completions know them all', () => {
  const text = overview().replace(/\x1b\[[0-9;]*m/g, '');
  for (const command of COMMANDS) {
    assert.ok(text.includes(command.name), `${command.name} missing from the overview`);
    assert.ok(helpFor(command.name)?.includes('sigterm-sync'), `${command.name} has no help`);
    assert.ok(NAMES.includes(command.name), `${command.name} missing from completions`);
  }
  assert.equal(helpFor('nope'), undefined);
  assert.ok(helpFor('uninstall')?.includes('stop'));
});

test('versions compare as numbers, not as text', () => {
  assert.equal(isNewer('0.1.10', '0.1.9'), true);
  assert.equal(isNewer('0.2.0', '0.1.99'), true);
  assert.equal(isNewer('0.1.3', '0.1.3'), false);
  assert.equal(isNewer('0.1.2', '0.1.3'), false);
});

test('the log shows only its last lines, and a missing log is empty', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-log-'));
  const file = join(dir, 'sync.log');
  assert.deepEqual(tailLines(file, 5), []);
  writeFileSync(file, Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n') + '\n');
  assert.deepEqual(tailLines(file, 3), ['line 97', 'line 98', 'line 99']);
});

test('a proxy is carried into the service only where Node can use it', () => {
  assert.equal(proxyNamed({ HTTPS_PROXY: 'http://p:8080' }), true);
  assert.equal(proxyNamed({}), false);
  assert.equal(nodeSupportsEnvProxy('22.21.0'), true);
  assert.equal(nodeSupportsEnvProxy('22.20.9'), false);
  assert.equal(nodeSupportsEnvProxy('24.1.0'), true);
  assert.equal(nodeSupportsEnvProxy('20.11.0'), false);
  assert.deepEqual(proxyEnv({}), {});
  if (nodeSupportsEnvProxy()) {
    assert.deepEqual(proxyEnv({ HTTPS_PROXY: 'http://p:8080', FOO: 'x' }), {
      NODE_USE_ENV_PROXY: '1',
      HTTPS_PROXY: 'http://p:8080',
    });
  }
});

test('the service files carry the home folder, the log and any proxy', () => {
  const mac = plist('/usr/bin/node', '/x/cli.js', '/h/sync.log', '/h', { HTTPS_PROXY: 'http://p:1' });
  assert.ok(mac.includes('<key>SIGTERM_SYNC_HOME</key><string>/h</string>'));
  assert.ok(mac.includes('<key>HTTPS_PROXY</key><string>http://p:1</string>'));
  assert.ok(mac.includes('<key>StandardOutPath</key><string>/h/sync.log</string>'));
  const linux = unit('/usr/bin/node', '/x/cli.js', '/h', '/h/sync.log', { HTTPS_PROXY: 'http://p:1' });
  assert.ok(linux.includes('Environment="SIGTERM_SYNC_HOME=/h"'));
  assert.ok(linux.includes('Environment="HTTPS_PROXY=http://p:1"'));
  assert.ok(linux.includes('StandardOutput=append:/h/sync.log'));
  const win = windowsCommand('C:\\node\\node.exe', 'C:\\x\\cli.js');
  assert.ok(win.includes('-WindowStyle Hidden'));
  assert.ok(win.includes("'C:\\x\\cli.js' run"));
});
