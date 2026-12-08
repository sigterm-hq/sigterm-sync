#!/usr/bin/env node
import { hostname, platform } from 'node:os';
import { allAdapters } from './adapters/index.js';
import { ApiError, pair } from './api.js';
import { run } from './daemon.js';
import { syncOnce } from './engine.js';
import { healthOf } from './health.js';
import { install, uninstall } from './service.js';
import { loadConfig, loadState, saveConfig, saveState, configPath } from './state.js';
import { DEFAULT_SERVER, VERSION } from './version.js';

const HELP = `sigterm-sync ${VERSION}: sync your coding-agent sessions to Sigterm

  sigterm-sync pair <code> [--server URL] [--name NAME] [--no-service]
      Pair this computer with the code shown in the Sigterm app, then start syncing in the background.
  sigterm-sync status        What can be read here, and how syncing is going (alias: doctor)
  sigterm-sync sync          Sync once now and exit
  sigterm-sync run           Sync in the foreground until stopped (the background service runs this)
  sigterm-sync install       Start syncing in the background and at login
  sigterm-sync uninstall     Stop the background service
  sigterm-sync unpair        Forget this computer's pairing (also remove it in the app)
`;

const flag = (args: string[], name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};

function need() {
  const config = loadConfig();
  if (!config) {
    console.error('Not paired yet. Open Sigterm, go to Settings, Sync, and run `npx @sigterm-hq/sync pair <code>`.');
    process.exit(1);
  }
  return config;
}

async function doPair(args: string[]) {
  const code = args[0];
  if (!code || code.startsWith('--')) {
    console.error('Usage: sigterm-sync pair <code>');
    process.exit(1);
  }
  const server = (flag(args, 'server') ?? DEFAULT_SERVER).replace(/\/+$/, '');
  const name = flag(args, 'name') ?? hostname();
  const paired = await pair(server, code, name, platform());
  saveConfig({ server, token: paired.token, machineId: paired.machine_id, name, backfillDays: 30 });
  console.log(`Paired as "${name}".`);
  if (!args.includes('--no-service')) console.log(install());
}

async function doStatus() {
  const adapters = await allAdapters();
  const config = loadConfig();
  const state = loadState();
  console.log(`sigterm-sync ${VERSION}`);
  console.log(config ? `Paired as "${config.name}" with ${config.server}` : `Not paired (config: ${configPath()})`);
  for (const [i, adapter] of adapters.entries()) {
    const probe = adapter.probe();
    const health = healthOf(adapters)[i];
    const what = !probe.installed
      ? 'not installed'
      : probe.readable
        ? `${probe.sessions} session(s)`
        : `CANNOT READ (${probe.problem ?? 'unknown'})`;
    console.log(`  ${adapter.agent.padEnd(9)} ${(health?.agent_version ?? '').padEnd(14)} ${what}`);
  }
  const last = state.lastSyncAt ? new Date(state.lastSyncAt).toLocaleString() : 'never';
  console.log(`Last sync: ${last}${state.lastError ? `  (last error: ${state.lastError})` : ''}`);
}

async function doSync() {
  const config = need();
  const { connect } = await import('./api.js');
  const state = loadState();
  const pass = await syncOnce(await allAdapters(), connect(config.server, config.token), state, {
    backfillDays: config.backfillDays,
  });
  state.lastSyncAt = Date.now();
  saveState(state);
  console.log(`Synced ${pass.sessions} session(s), ${pass.uploaded} bytes.`);
  if (pass.paused > 0) console.log(`${pass.paused} session(s) wait: Sigterm has paused syncing for that agent.`);
  for (const refused of pass.refused) console.log(`Refused: ${refused}`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'pair':
      return doPair(args);
    case 'status':
    case 'doctor':
      return doStatus();
    case 'sync':
      return doSync();
    case 'run':
      return run(need(), await allAdapters());
    case 'install':
      need();
      return console.log(install());
    case 'uninstall':
      return console.log(uninstall());
    case 'unpair': {
      console.log(uninstall());
      const { rmSync } = await import('node:fs');
      rmSync(configPath(), { force: true });
      return console.log('Forgot this computer. Remove it in the app too (Settings, Sync).');
    }
    default:
      console.log(HELP);
      process.exit(command ? 1 : 0);
  }
}

main().catch((error) => {
  console.error(error instanceof ApiError ? `Error: ${error.message}` : error);
  process.exit(1);
});
