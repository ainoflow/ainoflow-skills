#!/usr/bin/env node
// Checks what a test cannot: the packs follow the Intelligence naming and frontmatter, index.yaml points at them,
// every skill a text names exists, every script has a test, and no credential, machine path or list of private names
// is in a file of this public repository.
//   node scripts/check-repo.mjs [--root <repository>]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { root: { type: 'string' } } });
const root = resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const problems = [];
const skip = new Set(['.git', 'node_modules', '.intelligence', '.claude', '.agents', '.codex', '.cursor']);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (skip.has(entry.name)) return [];
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [relative(root, path).split(sep).join('/')];
  });
}
const all = walk(root);
const read = (path) => readFileSync(join(root, path), 'utf8');
const frontmatter = (text) => {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  if (!block) return null;
  return Object.fromEntries(block.split(/\r?\n/).map((line) => line.match(/^([a-z-]+):\s*"?(.*?)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
};

// Packs: skills are <domain>-<verb>-<noun>, rules are <domain>.md, every artifact has a description.
for (const pack of readdirSync(join(root, 'packs'))) {
  const base = join(root, 'packs', pack);
  if (!statSync(base).isDirectory()) continue;
  for (const skill of existsSync(join(base, 'skills')) ? readdirSync(join(base, 'skills')) : []) {
    const file = `packs/${pack}/skills/${skill}/SKILL.md`;
    if (!existsSync(join(root, file))) { problems.push(`${file} is missing`); continue; }
    const meta = frontmatter(read(file));
    if (!/^ainoflow-[a-z]+-[a-z]+(-[a-z]+)*$/.test(skill)) problems.push(`${file}: a skill is named ainoflow-<verb>-<noun>`);
    if (meta?.name !== skill) problems.push(`${file}: name must be "${skill}"`);
    if (!meta?.description || meta.description.length > 250) problems.push(`${file}: description missing or over 250 characters`);
    if (read(file).split(/\s+/).length > 1500) problems.push(`${file}: over 1,500 words`);
  }
  for (const rule of existsSync(join(base, 'rules')) ? readdirSync(join(base, 'rules')) : []) {
    const file = `packs/${pack}/rules/${rule}`;
    if (rule !== 'ainoflow.md') problems.push(`${file}: the rule of the domain is ainoflow.md`);
    if (!frontmatter(read(file))?.description) problems.push(`${file}: description missing`);
  }
}

// index.yaml names every pack, each at a path that exists.
const index = read('index.yaml');
for (const [, name, path] of index.matchAll(/"(@ainoflow\/[a-z]+)":\s*\n\s*url:.*\n\s*path:\s*"([^"]+)"/g)) {
  if (!existsSync(join(root, path, 'skills'))) problems.push(`index.yaml: ${name} points at ${path}, which has no skills`);
}
for (const pack of readdirSync(join(root, 'packs')).filter((p) => statSync(join(root, 'packs', p)).isDirectory())) {
  if (!index.includes(`"@ainoflow/${pack}"`)) problems.push(`index.yaml does not name packs/${pack}`);
}

// Every script has its test, and no script holds an Intelligence layout token, which sync would rewrite.
// scripts/test.mjs is the runner of every test, so it has none of its own; a *.fixture.mjs is code of the tests.
// scripts/gates.mjs is the gate table verify runs, so a wrong one fails verify itself. The Operator workflow keeps its
// tests in operator/test/, one per module.
const testOf = (script) => script.startsWith('operator/')
  ? `operator/test/${script.split('/').pop().replace(/\.mjs$/, '.test.mjs')}`
  : script.replace(/\.mjs$/, '.test.mjs');
for (const script of all.filter((path) => path.endsWith('.mjs') && !path.endsWith('.test.mjs') && !path.endsWith('.fixture.mjs') && !['scripts/test.mjs', 'scripts/gates.mjs'].includes(path))) {
  if (!existsSync(join(root, testOf(script)))) problems.push(`${script} has no test`);
  if (/<(content-dir|module|manifest|sync-cmd|package-dir)>/.test(read(script))) problems.push(`${script} holds an Intelligence layout token`);
}

// Every skill a text or script names (ainoflow-<verb>-<noun>) is a skill of a pack, so a rename leaves no dead reference.
// Decision records and specifications under docs/ may name skills they only propose.
const skillNames = new Set(all.filter((path) => /^packs\/[^/]+\/skills\/[^/]+\/SKILL\.md$/.test(path)).map((path) => path.split('/')[3]));
for (const path of all.filter((p) => /\.(md|mjs)$/.test(p) && !p.startsWith('docs/'))) {
  for (const [name] of read(path).matchAll(/\bainoflow-[a-z]+-[a-z]+(?:-[a-z]+)*\b/g)) {
    if (!skillNames.has(name)) problems.push(`${path} names the skill ${name}, which no pack holds`);
  }
}

// The repository is public, so a committed list of private names would publish them: they stay on the account
// (contract section 8.5).
if (all.includes('.ainoflow/names')) problems.push('.ainoflow/names: this repository is public, so its private names stay in ~/.config/ainoflow/<label>.names');

// No credential, link or machine path in any file.
const secret = [
  ['an Ainoflow key', /akv1\.(?!example)[\w.-]{12,}/],
  ['an Ainoflow link', /\b(alnk|aonb)_[0-9a-f]{32,}/],
  ['a GitHub token', /\b(gh[pousr]_\w{20,}|github_pat_\w{20,})/],
  ['a home path', /(\/home\/[a-z][\w-]*\/|\/Users\/[A-Za-z][\w-]*\/|[A-Z]:\\Users\\)/],
];
for (const path of all.filter((p) => !/\.(png|jpg|gif|ico)$/.test(p))) {
  const text = read(path);
  for (const [what, pattern] of secret) if (pattern.test(text)) problems.push(`${path} holds ${what}`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Repository checks passed (${all.length} files).`);
