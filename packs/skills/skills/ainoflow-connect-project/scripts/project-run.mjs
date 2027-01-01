#!/usr/bin/env node
// ainoflow-connect-project: written by the setup of the ainoflow-connect-project skill, which replaces it. Keep it under Git.
// Runs a script of the Ainoflow skills installed in this checkout, whichever pack and tool holds them:
//   node .ainoflow/run.mjs headers|watch|listening|outgoing|claim|store-key|setup [args]
// "headers" prints the key for the MCP connections: never run it where its output is shown.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const [name] = process.argv.splice(2, 1);
if (!/^[a-z][a-z-]*$/.test(name ?? '')) {
  console.error('Usage: node .ainoflow/run.mjs headers|watch|listening|outgoing|claim|store-key|setup [args]');
  process.exit(1);
}
const tail = join('skills', 'ainoflow-connect-project', 'scripts', `${name}.mjs`);
const dirs = (path) => {
  try { return readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(path, entry.name)); } catch { return []; }
};
// The package store first, then the skill folders the tools read.
const places = dirs(join(root, '.intelligence', 'packages')).flatMap(dirs).map((pack) => join(pack, tail));
places.push(join(root, '.claude', tail), join(root, '.claude', 'skills', 'intelligence', tail), join(root, '.agents', tail));
const script = places.find((path) => existsSync(path));
if (!script) {
  console.error('The Ainoflow skills are not installed in this checkout: run intelligence sync, then try again.');
  process.exit(1);
}
process.env.AINOFLOW_PROJECT_DIR = root;
await import(pathToFileURL(script).href);
