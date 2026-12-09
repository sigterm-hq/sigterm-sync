import { bold, dim, grey } from '../ui/term.js';
import { VERSION } from '../version.js';
import { doCompletions } from './completions.js';
import { doInstall, doLogs, doPause, doResume, doStop, doUnpair } from './control.js';
import { doDoctor, doStatus } from './inspect.js';
import { doPair } from './pair.js';
import { doAgents, doExclude, doInclude } from './privacy.js';
import { doRun, doSync } from './sync.js';
import { doUpdate } from './update.js';

export interface Command {
  name: string;
  summary: string;
  usage: string;
  /** Longer help, shown by `sigterm-sync help <command>`. */
  details?: string[];
  run: (args: string[]) => Promise<void> | void;
}

export const COMMANDS: Command[] = [
  {
    name: 'pair',
    summary: 'Pair this computer and start syncing',
    usage: 'sigterm-sync pair <code> [--yes] [--name NAME] [--no-service] [--server URL]',
    details: [
      'The code is shown in the Sigterm app: Settings, Sync. It lasts ten minutes and works once.',
      '--yes        agree to the upload without being asked (for scripts)',
      '--no-service pair only; start syncing yourself with `sigterm-sync run`',
    ],
    run: doPair,
  },
  {
    name: 'status',
    summary: 'What is syncing, and how it is going',
    usage: 'sigterm-sync status [--json]',
    details: ['--json  the same, for scripts'],
    run: doStatus,
  },
  {
    name: 'doctor',
    summary: 'Check everything and say how to fix what is wrong',
    usage: 'sigterm-sync doctor',
    run: () => doDoctor(),
  },
  { name: 'sync', summary: 'Sync once now, with progress', usage: 'sigterm-sync sync', run: () => doSync() },
  {
    name: 'run',
    summary: 'Sync in the foreground until stopped',
    usage: 'sigterm-sync run',
    details: ['This is what the background service runs.'],
    run: () => doRun(),
  },
  { name: 'install', summary: 'Start syncing in the background and at login', usage: 'sigterm-sync install', run: () => doInstall() },
  {
    name: 'stop',
    summary: 'Stop syncing and do not start it at login',
    usage: 'sigterm-sync stop',
    details: ['Alias: uninstall. Sessions already synced stay in the app.'],
    run: () => doStop(),
  },
  {
    name: 'pause',
    summary: 'Pause sending, keep the pairing',
    usage: 'sigterm-sync pause',
    details: ['Nothing is sent while paused. `sigterm-sync resume` carries on.'],
    run: () => doPause(),
  },
  { name: 'resume', summary: 'Carry on after a pause', usage: 'sigterm-sync resume', run: () => doResume() },
  {
    name: 'logs',
    summary: 'Show the sync log',
    usage: 'sigterm-sync logs [-f] [--lines N]',
    details: ['-f  keep showing new lines as they arrive'],
    run: doLogs,
  },
  {
    name: 'exclude',
    summary: 'Never send sessions from a folder',
    usage: 'sigterm-sync exclude [folder]',
    details: [
      'Everything inside the folder is left out. With no folder, lists what is left out.',
      'Sessions already uploaded stay in Sigterm until you remove them in the app.',
    ],
    run: doExclude,
  },
  { name: 'include', summary: 'Send a folder again', usage: 'sigterm-sync include <folder>', run: doInclude },
  {
    name: 'agents',
    summary: 'Switch an agent on or off',
    usage: 'sigterm-sync agents [on|off <claude|codex|opencode>]',
    run: doAgents,
  },
  {
    name: 'update',
    summary: 'Install the newest version and restart the background sync',
    usage: 'sigterm-sync update [--no-service]',
    details: [
      'Works from a global install or from npx (which it replaces with a global install).',
      'A global install also updates itself in the background after `npm install -g`.',
    ],
    run: doUpdate,
  },
  { name: 'unpair', summary: "Forget this computer's pairing", usage: 'sigterm-sync unpair', details: ['Also remove the computer in the app (Settings, Sync).'], run: () => doUnpair() },
  { name: 'completions', summary: 'Shell completions', usage: 'sigterm-sync completions <bash|zsh|fish>', run: doCompletions },
];

/** The overview, with every command in two columns. */
export function overview(): string {
  const width = Math.max(...COMMANDS.map((command) => command.name.length)) + 2;
  const rows = COMMANDS.map((command) => `  ${bold(command.name.padEnd(width))}${grey(command.summary)}`);
  return [
    '',
    `  ${bold('sigterm')} sync  ${dim(VERSION)}`,
    '  Read and continue your coding-agent sessions on your phone.',
    '',
    ...rows,
    '',
    `  ${grey('sigterm-sync help <command> for more, --version for the version.')}`,
    '',
  ].join('\n');
}

export function helpFor(name: string): string | undefined {
  const command = COMMANDS.find((entry) => entry.name === name || (name === 'uninstall' && entry.name === 'stop'));
  if (!command) return undefined;
  return ['', `  ${bold(command.usage)}`, `  ${command.summary}.`, ...(command.details?.map((line) => `  ${grey(line)}`) ?? []), ''].join('\n');
}
