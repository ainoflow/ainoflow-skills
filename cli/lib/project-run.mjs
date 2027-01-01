#!/usr/bin/env node
// ainoflow-connect-project: written by `ainoflow setup`, which replaces it. Keep it under Git.
// Starts the ainoflow command installed on this machine (the npm package @ainoflow/cli) with the arguments given,
// so the project's settings and CI can name one fixed path. It holds no code of the command:
//   node .ainoflow/run.mjs <command> [args]        the same as: ainoflow <command> [args]
// AINOFLOW_CLI names the command's lib/cli.mjs when it is somewhere else, as in a checkout of its repository.
import { existsSync, realpathSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const PACKAGE = join('node_modules', '@ainoflow', 'cli', 'lib', 'cli.mjs');

// Where npm puts a global package: beside the command on Windows, in ../lib on Linux and macOS; or the command's link.
export function installed(env = process.env) {
  if (env.AINOFLOW_CLI) return existsSync(env.AINOFLOW_CLI) ? env.AINOFLOW_CLI : null;
  for (const dir of (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)) {
    for (const candidate of [join(dir, PACKAGE), join(dir, '..', 'lib', PACKAGE)]) if (existsSync(candidate)) return candidate;
    try {
      const cli = join(dirname(realpathSync(join(dir, 'ainoflow'))), '..', 'lib', 'cli.mjs');
      if (existsSync(cli)) return cli;
    } catch { /* not here */ }
  }
  return null;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.env.AINOFLOW_PROJECT_DIR = root;
  const cli = installed();
  if (!cli) {
    console.error('The ainoflow command is not installed on this machine: npm install -g @ainoflow/cli, or ask whoever maintains the machine.');
    process.exit(1);
  }
  const { runCli } = await import(pathToFileURL(cli).href);
  await runCli(process.argv);
}
