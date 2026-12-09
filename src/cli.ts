#!/usr/bin/env node
import { hostname, platform } from 'node:os';
import { join } from 'node:path';
import { allAdapters } from './adapters/index.js';
import { ApiError, pair } from './api.js';
import { run } from './daemon.js';
import { syncOnce } from './engine.js';
import { healthOf } from './health.js';
import { install, uninstall } from './service.js';
import { launch, type Step } from './ui/launch.js';
import { bold, dim, green, grey, red, yellow } from './ui/term.js';
import { loadConfig, loadState, saveConfig, saveState, configPath } from './state.js';
import { stateDir } from './paths.js';
import { DEFAULT_SERVER, VERSION } from './version.js';

const HELP = `sigterm-sync ${VERSION}: sync your coding-agent sessions to Sigterm

  sigterm-sync pair <code> [--server URL] [--name NAME] [--no-service]
      Pair this computer with the code shown in the Sigterm app, then start syncing in the background.
  sigterm-sync status        What can be read here, and how syncing is going (alias: doctor)
  sigterm-sync sync          Sync once now and exit
  sigterm-sync run           Sync in the foreground until stopped (the background service runs this)
  sigterm-sync install       Start syncing in the background and at login
  sigterm-sync stop          Stop syncing and do not start it at login (alias: uninstall)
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

/** The scene both `pair` and `install` play: the mark turning while the background sync starts. */
async function playLaunch(first: Step[]) {
  await launch({
    title: 'sync',
    subtitle: VERSION,
    steps: [
      ...first,
      { doing: 'Starting background sync', done: `${bold('Syncing')} ${dim('in the background')}`, run: () => void install() },
    ],
    outro: [
      grey('Your sessions will show up in the app.'),
      `${grey('Stop anytime:')} ${bold('sigterm-sync stop')}`,
    ],
  });
}

async function doPair(args: string[]) {
  const code = args[0];
  if (!code || code.startsWith('--')) {
    console.error('Usage: sigterm-sync pair <code>');
    process.exit(1);
  }
  const server = (flag(args, 'server') ?? DEFAULT_SERVER).replace(/\/+$/, '');
  const name = flag(args, 'name') ?? hostname();
  const connect: Step = {
    doing: 'Pairing with Sigterm',
    done: `${bold('Paired')} ${dim(name)}`,
    run: async () => {
      const paired = await pair(server, code, name, platform());
      saveConfig({ server, token: paired.token, machineId: paired.machine_id, name, backfillDays: 30 });
    },
  };
  if (args.includes('--no-service')) {
    return launch({ title: 'sync', subtitle: VERSION, steps: [connect], outro: [grey('Run `sigterm-sync run` to sync.')] });
  }
  await playLaunch([connect]);
}

async function doInstall() {
  need();
  await playLaunch([]);
}

function doStop() {
  uninstall();
  console.log(`${green('✓')} Stopped. ${grey('Sessions already synced stay in the app.')}`);
  console.log(`  ${grey('Start again:')} ${bold('sigterm-sync install')}`);
}

const ago = (at: number): string => {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86_400)} d ago`;
};

async function doStatus() {
  const adapters = await allAdapters();
  const config = loadConfig();
  const state = loadState();
  console.log(`\n  ${bold('sigterm')} sync  ${dim(VERSION)}\n`);
  console.log(
    config
      ? `  ${green('●')} Paired as ${bold(config.name)}`
      : `  ${yellow('○')} Not paired  ${grey('(run `npx @sigterm-hq/sync pair <code>`)')}`,
  );
  console.log('');
  for (const [i, adapter] of adapters.entries()) {
    const probe = adapter.probe();
    const version = healthOf(adapters)[i]?.agent_version ?? '';
    const what = !probe.installed
      ? grey('not installed')
      : probe.readable
        ? `${probe.sessions} session${probe.sessions === 1 ? '' : 's'}`
        : red(`cannot read (${probe.problem ?? 'unknown'})`);
    console.log(`  ${adapter.agent.padEnd(10)} ${grey(version.padEnd(9))} ${what}`);
  }
  console.log('');
  const last = state.lastSyncAt ? ago(state.lastSyncAt) : 'never';
  console.log(`  ${grey('Last sync')}  ${last}`);
  if (state.lastError) console.log(`  ${red('Last error')} ${state.lastError}`);
  console.log(`  ${grey(`Log        ${join(stateDir(), 'sync.log')}`)}\n`);
}

async function doSync() {
  const config = need();
  const { connect } = await import('./api.js');
  const state = loadState();
  const pass = await syncOnce(await allAdapters(), connect(config.server, config.token), state, {
    backfillDays: config.backfillDays,
    persist: () => saveState(state),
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
      return doInstall();
    case 'stop':
    case 'uninstall':
      return doStop();
    case 'unpair': {
      uninstall();
      const { rmSync } = await import('node:fs');
      rmSync(configPath(), { force: true });
      return console.log(`${green('✓')} Forgot this computer. ${grey('Remove it in the app too (Settings, Sync).')}`);
    }
    default:
      console.log(HELP);
      process.exit(command ? 1 : 0);
  }
}

main().catch((error) => {
  if ((error as { shown?: boolean } | null)?.shown) process.exit(1);
  const failed = error instanceof ApiError || error instanceof Error;
  console.error(`${red('✗')} ${failed ? (error as Error).message : String(error)}`);
  process.exit(1);
});
