import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'check-repo.mjs');
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'ainoflow-check-'));
  const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  put('index.yaml', 'packages:\n  "@ainoflow/skills":\n    url: "https://github.com/x/y.git"\n    path: "packs/skills"\n');
  put('packs/skills/rules/ainoflow.md', '---\ndescription: Keys kept safe\n---\n# Rule\n');
  put('packs/skills/skills/ainoflow-connect-project/SKILL.md', '---\nname: ainoflow-connect-project\ndescription: "Connects a project"\n---\n# Skill\n');
  put('packs/skills/skills/ainoflow-connect-project/scripts/a.mjs', 'export {};\n');
  put('packs/skills/skills/ainoflow-connect-project/scripts/a.test.mjs', 'export {};\n');
  const run = () => spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
  return { put, run, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('a well-formed repository passes', () => {
  const r = repo();
  try { assert.equal(r.run().status, 0, r.run().stderr); } finally { r.done(); }
});

test('a test fixture needs no test of its own', () => {
  const r = repo();
  try {
    r.put('packs/skills/skills/ainoflow-connect-project/scripts/world.fixture.mjs', 'export const x = 1;\n');
    const result = r.run();
    assert.equal(result.status, 0, result.stderr);
  } finally { r.done(); }
});

test('a specification may name a skill it only proposes', () => {
  const r = repo();
  try {
    r.put('docs/specs/next.md', `A later ${'ainoflow-plan'}-work skill.\n`);
    const result = r.run();
    assert.equal(result.status, 0, result.stderr);
  } finally { r.done(); }
});

test('names, frontmatter, the index, missing tests, layout tokens and secrets are reported', () => {
  const cases = [
    ['packs/skills/skills/ainoflow-chat/SKILL.md', '---\nname: ainoflow-chat\ndescription: "x"\n---\n', /named ainoflow-<verb>-<noun>/],
    ['packs/skills/skills/ainoflow-join-channel/SKILL.md', '---\nname: other\ndescription: "x"\n---\n', /name must be "ainoflow-join-channel"/],
    ['packs/skills/rules/ainoflow-security.md', '---\ndescription: x\n---\n', /the rule of the domain is ainoflow.md/],
    ['packs/other/skills/ainoflow-use-data/SKILL.md', '---\nname: ainoflow-use-data\ndescription: "x"\n---\n', /index.yaml does not name packs\/other/],
    ['packs/skills/skills/ainoflow-connect-project/scripts/b.mjs', 'export {};\n', /b.mjs has no test/],
    ['packs/skills/skills/ainoflow-connect-project/scripts/c.mjs', `// ${'<'}package-dir>\n`, /layout token/],
    ['README.md', `Listen with ${'ainoflow-handle'}-messages.\n`, /names the skill ainoflow-handle-\w+, which no pack holds/],
    ['notes.md', `key ${'akv1.'}abcdefghijklmnop`, /holds an Ainoflow key/],
    ['notes.md', `see ${'/home/'}someone/work`, /holds a home path/],
  ];
  for (const [path, text, reason] of cases) {
    const r = repo();
    try {
      r.put(path, text);
      const result = r.run();
      assert.equal(result.status, 1, path);
      assert.match(result.stderr, reason);
    } finally { r.done(); }
  }
});

test('an Operator module has its test in operator/test, and the gate table needs none', () => {
  const r = repo();
  try {
    r.put('scripts/gates.mjs', 'export default [];\n');
    r.put('operator/lib/route.mjs', 'export {};\n');
    const missing = r.run();
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /operator\/lib\/route\.mjs has no test/);
    assert.doesNotMatch(missing.stderr, /gates\.mjs/);
    r.put('operator/test/route.test.mjs', 'export {};\n');
    const found = r.run();
    assert.equal(found.status, 0, found.stderr);
  } finally { r.done(); }
});

test('a committed list of private names is refused in this public repository', () => {
  const r = repo();
  try {
    r.put('.ainoflow/names', '# private names\nexample client\n');
    const result = r.run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /\.ainoflow\/names: this repository is public/);
  } finally { r.done(); }
});
