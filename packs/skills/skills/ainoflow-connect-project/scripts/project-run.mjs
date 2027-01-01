#!/usr/bin/env node
// ainoflow-connect-project: written by the setup of the ainoflow-connect-project skill, which replaces it. Keep it under Git.
// Runs a script of the Ainoflow skills installed in this checkout, whichever pack and tool holds them:
//   node .ainoflow/run.mjs <command> [args]      node .ainoflow/run.mjs help lists the commands
// "headers" prints the key for the MCP connections: never run it where its output is shown.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const name = process.argv[2];
if (name !== undefined && !/^[a-z][a-z-]*$/.test(name)) {
  console.error('Usage: node .ainoflow/run.mjs <command> [args]; node .ainoflow/run.mjs help lists the commands.');
  process.exit(1);
}
const folder = join('skills', 'ainoflow-connect-project', 'scripts');
const dirs = (path) => {
  try { return readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(path, entry.name)); } catch { return []; }
};
// The package store first, then the skill folders the tools read.
const places = dirs(join(root, '.intelligence', 'packages')).flatMap(dirs).map((pack) => join(pack, folder));
places.push(join(root, '.claude', folder), join(root, '.claude', 'skills', 'intelligence', folder), join(root, '.agents', folder));
process.env.AINOFLOW_PROJECT_DIR = root;
// The command line of the installed skills; an older installation has a script per command instead.
const cli = places.map((dir) => join(dir, 'cli.mjs')).find((path) => existsSync(path));
if (cli) {
  const { runCli } = await import(pathToFileURL(cli).href);
  await runCli(process.argv);
} else {
  const script = name && places.map((dir) => join(dir, `${name}.mjs`)).find((path) => existsSync(path));
  if (!script) {
    console.error('The Ainoflow skills are not installed in this checkout: run intelligence sync, then try again.');
    process.exit(1);
  }
  process.argv.splice(2, 1);
  await import(pathToFileURL(script).href);
}
