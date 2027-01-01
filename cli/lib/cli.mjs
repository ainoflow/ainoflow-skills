#!/usr/bin/env node
// The one command of the Ainoflow skills: node .ainoflow/run.mjs <command> [arguments]. It picks the session's
// connection, its key and the policy in force, runs the command, prints JSON on stdout and notes on stderr, and
// exits 0 done, 1 error, 2 refused by a check, 3 nothing there, 4 not this session's to do. It never prints a key.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Stop, stop } from './keyfile.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// Commands that are scripts of their own, run as they were before the command existed.
const SCRIPTS = ['headers', 'watch', 'listening', 'outgoing', 'claim', 'store-key', 'setup'];
// The other commands, by the module that holds them.
export const COMMANDS = {
  api: 'api.mjs',
  ...Object.fromEntries(['whoami', 'agent', 'channels', 'directory', 'history', 'read', 'ack', 'send', 'channel', 'link'].map((name) => [name, 'messaging.mjs'])),
  memory: 'content.mjs',
  data: 'content.mjs',
  files: 'content.mjs',
  inbox: 'inbox.mjs',
};

export const usage = `Usage: node .ainoflow/run.mjs <command> [arguments]
  ${[...Object.keys(COMMANDS), ...SCRIPTS].join(', ')}
Each command says more with --help.`;

export async function main(argv = process.argv) {
  const [name] = argv.splice(2, 1);
  if (!name || name === '--help' || name === 'help') { console.log(usage); return 0; }
  if (SCRIPTS.includes(name)) { await import(pathToFileURL(join(here, `${name}.mjs`)).href); return undefined; }
  const file = COMMANDS[name];
  if (!file) stop(`Unknown command "${name}".\n${usage}`);
  const module = await import(pathToFileURL(join(here, file)).href);
  return module.run(name, argv.slice(2));
}

// Runs the command line and sets the exit code; .ainoflow/run.mjs calls it.
export async function runCli(argv = process.argv) {
  try {
    const code = await main(argv);
    if (typeof code === 'number') process.exitCode = code;
  } catch (error) {
    if (error instanceof Stop) { console.error(error.message); process.exitCode = error.code; }
    else { console.error(`Failed: ${error.message}`); process.exitCode = 1; }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await runCli();
