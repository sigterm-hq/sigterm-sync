import { hostname, platform } from 'node:os';
import { pair } from '../api.js';
import { install } from '../service.js';
import { loadState, saveConfig, saveState } from '../state.js';
import { launch, type Step } from '../ui/launch.js';
import { bold, dim, grey } from '../ui/term.js';
import { updateAvailable } from '../update.js';
import { DEFAULT_SERVER, VERSION } from '../version.js';
import { confirm, flag, has } from './shared.js';
import { checkServer, isOwnServer } from '../security.js';

const CONSENT = `
  Sigterm Sync uploads your coding-agent sessions (Claude Code, Codex, opencode) from the last
  30 days, and new ones as you work, so you can read and continue them in the Sigterm app. Your
  computer's name and which agents it has are sent too.

  Sessions can contain code and secrets. Likely keys and tokens are removed before upload, and
  you can leave folders out with  sigterm-sync exclude <folder>.
`;

/** The scene `pair` and `install` play: the mark turning while the background sync starts. */
export async function playLaunch(first: Step[]): Promise<void> {
  await launch({
    title: 'sync',
    subtitle: VERSION,
    steps: [
      ...first,
      { doing: 'Starting background sync', done: `${bold('Syncing')} ${dim('in the background')}`, run: () => install() },
    ],
    outro: [
      grey('Your sessions will show up in the app.'),
      `${grey('Watch it:')} ${bold('sigterm-sync status')}   ${grey('Stop:')} ${bold('sigterm-sync stop')}`,
    ],
  });
}

export async function doPair(args: string[]): Promise<void> {
  const code = args[0];
  if (!code || code.startsWith('--')) {
    console.error('Usage: sigterm-sync pair <code>');
    process.exit(1);
  }
  const server = (flag(args, 'server') ?? DEFAULT_SERVER).replace(/\/+$/, '');
  const refusal = checkServer(server);
  if (refusal) {
    console.error(`✗ ${refusal}`);
    process.exit(1);
  }
  if (!isOwnServer(server)) {
    console.log(`\n  ! This is not Sigterm's own server: ${bold(server)}\n    Your sessions would be sent there. Only go on if you run that server yourself.`);
  }
  if (!has(args, 'yes')) {
    if (!process.stdin.isTTY) {
      console.error('Pairing uploads your sessions to Sigterm. Run it in a terminal, or add --yes to agree.');
      process.exit(1);
    }
    console.log(CONSENT);
    if (!(await confirm('  Continue?'))) {
      console.log('\n  Nothing was paired.');
      return;
    }
    console.log('');
  }
  const name = flag(args, 'name') ?? hostname();
  const connect: Step = {
    doing: 'Pairing with Sigterm',
    done: `${bold('Paired')} ${dim(name)}`,
    run: async () => {
      const paired = await pair(server, code, name, platform());
      saveConfig({ server, token: paired.token, machineId: paired.machine_id, name, backfillDays: 30 });
    },
  };
  if (has(args, 'no-service')) {
    await launch({ title: 'sync', subtitle: VERSION, steps: [connect], outro: [grey('Run `sigterm-sync run` to sync.')] });
  } else {
    await playLaunch([connect]);
  }
  const state = loadState();
  const newer = await updateAvailable(state);
  saveState(state);
  if (newer) console.log(`  ${grey(`A newer version is out (${newer}): npm install -g @sigterm-hq/sync`)}\n`);
}
