#!/usr/bin/env node
// Intelligence packages cannot depend on each other, so @ainoflow/full carries a copy of everything in
// @ainoflow/chat. This script writes that copy; --check only compares and fails when the copy drifted.
//   node scripts/build-packs.mjs [--check] [--root <repository>]
// Edit packs/chat by hand. In packs/full, only its own files are edited by hand: README.md,
// skills/ainoflow-connect-project/pack.json and the skills/ainoflow-use-* skills.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { check: { type: 'boolean' }, root: { type: 'string' } } });
const root = resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const chat = join(root, 'packs', 'chat');
const full = join(root, 'packs', 'full');

export const ownToFull = (path) => path === 'README.md' || path === 'skills/ainoflow-connect-project/pack.json' || path.startsWith('skills/ainoflow-use-');

function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath ?? entry.path, entry.name)).split(sep).join('/'))
    .sort();
}

const wanted = files(chat).filter((path) => !ownToFull(path));
const present = files(full).filter((path) => !ownToFull(path));
const drift = [];
for (const path of wanted) {
  const source = readFileSync(join(chat, path));
  const target = join(full, path);
  if (existsSync(target) && source.equals(readFileSync(target))) continue;
  drift.push(`${existsSync(target) ? 'differs' : 'missing'}: packs/full/${path}`);
  if (!values.check) { mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, source); }
}
for (const path of present.filter((path) => !wanted.includes(path))) {
  drift.push(`not in packs/chat: packs/full/${path}`);
  if (!values.check) rmSync(join(full, path));
}

if (values.check && drift.length) {
  console.error(`packs/full is not a copy of packs/chat. Run npm run build.\n${drift.join('\n')}`);
  process.exit(1);
}
console.log(values.check ? 'packs/full holds an exact copy of packs/chat.' : drift.length ? `Updated packs/full:\n${drift.join('\n')}` : 'packs/full was up to date.');
