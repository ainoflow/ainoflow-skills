import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'build-packs.mjs');
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'ainoflow-build-'));
  const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  const run = (...args) => spawnSync(process.execPath, [script, '--root', root, ...args], { encoding: 'utf8' });
  return { root, put, run, read: (path) => readFileSync(join(root, path), 'utf8'), done: () => rmSync(root, { recursive: true, force: true }) };
}

test('full gets an exact copy of chat, keeps its own files, and loses what chat dropped', () => {
  const r = repo();
  try {
    r.put('packs/chat/README.md', 'chat readme');
    r.put('packs/chat/rules/ainoflow.md', 'rule');
    r.put('packs/chat/skills/ainoflow-connect-project/pack.json', '{"areas":["messaging"]}');
    r.put('packs/chat/skills/ainoflow-connect-project/scripts/a.mjs', 'a');
    r.put('packs/full/README.md', 'full readme');
    r.put('packs/full/skills/ainoflow-connect-project/pack.json', '{"areas":["messaging","memory"]}');
    r.put('packs/full/skills/ainoflow-use-memory/SKILL.md', 'memory');
    r.put('packs/full/skills/ainoflow-old-skill/SKILL.md', 'stale');
    assert.equal(r.run('--check').status, 1);
    assert.equal(r.run().status, 0);
    assert.equal(r.read('packs/full/rules/ainoflow.md'), 'rule');
    assert.equal(r.read('packs/full/skills/ainoflow-connect-project/scripts/a.mjs'), 'a');
    assert.equal(r.read('packs/full/README.md'), 'full readme');
    assert.match(r.read('packs/full/skills/ainoflow-connect-project/pack.json'), /memory/);
    assert.equal(r.read('packs/full/skills/ainoflow-use-memory/SKILL.md'), 'memory');
    assert.equal(existsSync(join(r.root, 'packs/full/skills/ainoflow-old-skill/SKILL.md')), false);
    assert.equal(r.run('--check').status, 0);
    r.put('packs/full/rules/ainoflow.md', 'edited by hand');
    const drift = r.run('--check');
    assert.equal(drift.status, 1);
    assert.match(drift.stderr, /differs: packs\/full\/rules\/ainoflow.md/);
  } finally { r.done(); }
});
