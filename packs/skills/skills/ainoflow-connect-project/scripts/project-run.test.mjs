import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
function project() {
  const root = mkdtempSync(join(tmpdir(), 'ainoflow-run-'));
  mkdirSync(join(root, '.ainoflow'));
  copyFileSync(join(here, 'project-run.mjs'), join(root, '.ainoflow', 'run.mjs'));
  const install = (...parts) => {
    const dir = join(root, ...parts, 'skills', 'ainoflow-connect-project', 'scripts');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'headers.mjs'), `console.log(JSON.stringify({ from: ${JSON.stringify(parts.join('/'))}, args: process.argv.slice(2), dir: process.env.AINOFLOW_PROJECT_DIR }));`);
  };
  const run = (args, cwd = root) => spawnSync(process.execPath, [join(root, '.ainoflow', 'run.mjs'), ...args], { cwd, encoding: 'utf8' });
  return { root, install, run, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('it runs the script of the installed package store first, with the arguments and the project folder', () => {
  const p = project();
  try {
    p.install('.claude');
    p.install('.intelligence', 'packages', '@ainoflow', 'skills');
    mkdirSync(join(p.root, 'sub'));
    const result = p.run(['headers', 'demo'], join(p.root, 'sub'));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { from: '.intelligence/packages/@ainoflow/skills', args: ['demo'], dir: p.root });
  } finally { p.done(); }
});

test('the skill folders of the tools are used when no package store is there', () => {
  const p = project();
  try {
    p.install('.agents');
    assert.equal(JSON.parse(p.run(['headers']).stdout).from, '.agents');
  } finally { p.done(); }
});

test('before a sync it says what to do, and it runs only a named script', () => {
  const p = project();
  try {
    const missing = p.run(['headers']);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /run intelligence sync/);
    assert.equal(p.run(['../x']).status, 1);
    assert.equal(p.run([]).status, 1);
  } finally { p.done(); }
});

test('an installation with the command line runs it with every argument; the package store still comes first', () => {
  const p = project();
  try {
    p.install('.claude');
    const cli = (parts) => writeFileSync(join(p.root, ...parts, 'skills', 'ainoflow-connect-project', 'scripts', 'cli.mjs'),
      `export async function runCli(argv) { console.log(JSON.stringify({ from: ${JSON.stringify(parts.join('/'))}, args: argv.slice(2), dir: process.env.AINOFLOW_PROJECT_DIR })); }`);
    cli(['.claude']);
    assert.deepEqual(JSON.parse(p.run(['send', 'Team', '--to', 'x']).stdout), { from: '.claude', args: ['send', 'Team', '--to', 'x'], dir: p.root });
    p.install('.intelligence', 'packages', '@ainoflow', 'skills');
    cli(['.intelligence', 'packages', '@ainoflow', 'skills']);
    assert.equal(JSON.parse(p.run(['help']).stdout).from, '.intelligence/packages/@ainoflow/skills');
  } finally { p.done(); }
});
