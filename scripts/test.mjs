#!/usr/bin/env node
// The one check of this repository: npm test. The copy in packs/full, the repository checks, then every script test.
// Tests run from packs/chat and scripts only: packs/full holds copies, and installed package stores hold others.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const node = (args) => spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' }).status;
const tests = ['packs/chat', 'scripts'].flatMap((dir) => readdirSync(join(root, dir), { recursive: true })
  .map((path) => join(dir, String(path)))
  .filter((path) => path.endsWith('.test.mjs')))
  .map((path) => relative(root, join(root, path)).split(sep).join('/'))
  .sort();

for (const step of [['scripts/build-packs.mjs', '--check'], ['scripts/check-repo.mjs'], ['--test', ...tests]]) {
  const status = node(step);
  if (status !== 0) process.exit(status ?? 1);
}
