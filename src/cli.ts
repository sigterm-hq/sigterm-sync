#!/usr/bin/env node
import { ApiError } from './api.js';
import { COMMANDS, helpFor, overview } from './commands/index.js';
import { restartForProxy } from './proxy.js';
import { red } from './ui/term.js';
import { VERSION } from './version.js';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === undefined || command === 'help' || command === '--help' || command === '-h') {
    const topic = args[0];
    const text = topic ? helpFor(topic) : overview();
    console.log(text ?? `${overview()}\nNo command called "${topic}".`);
    return;
  }
  if (command === '--version' || command === '-v' || command === 'version') {
    console.log(VERSION);
    return;
  }
  const name = command === 'uninstall' ? 'stop' : command === 'doctor' ? 'doctor' : command;
  const found = COMMANDS.find((entry) => entry.name === name);
  if (!found) {
    console.error(`${red('✗')} Unknown command "${command}".`);
    console.error(overview());
    process.exit(1);
  }
  if (args.includes('--help') || args.includes('-h')) {
    console.log(helpFor(found.name));
    return;
  }
  // A proxy in the environment is used by every network command; the background service has its own.
  if (found.name !== 'completions' && found.name !== 'logs') restartForProxy();
  await found.run(args);
}

main().catch((error) => {
  if ((error as { shown?: boolean } | null)?.shown) process.exit(1);
  const failed = error instanceof ApiError || error instanceof Error;
  console.error(`${red('✗')} ${failed ? (error as Error).message : String(error)}`);
  process.exit(1);
});
