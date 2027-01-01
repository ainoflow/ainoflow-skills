import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
function run(text, { args = ['demo'], env = {}, cwd } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-headers-'));
  try {
    if (text !== undefined) writeFileSync(join(dir, 'demo.env'), text);
    return spawnSync(process.execPath, [join(here, '..', 'lib', 'headers.mjs'), ...args], { cwd, encoding: 'utf8', env: { ...process.env, AINOFLOW_KEY_DIR: dir, AINOFLOW_LABEL: '', AINOFLOW_AGENT: '', AINOFLOW_PROJECT_DIR: '', ...env } });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the stored key and agent become the two headers, with either line ending', () => {
  for (const end of ['\n', '\r\n']) {
    const result = run(['# note', 'AINOFLOW_API_KEY=example-key', 'AINOFLOW_AGENT_ID=example-agent', ''].join(end));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { Authorization: 'Bearer example-key', 'X-Agent': 'example-agent' });
  }
});

test('a session agent replaces the stored one, and the key in the environment is ignored', () => {
  const result = run('AINOFLOW_API_KEY=example-key\nAINOFLOW_AGENT_ID=example-agent\n', { env: { AINOFLOW_AGENT: 'demo/t2', AINOFLOW_API_KEY: 'other-key' } });
  assert.deepEqual(JSON.parse(result.stdout), { Authorization: 'Bearer example-key', 'X-Agent': 'demo/t2' });
});

test('the label comes from the project config when none is given', () => {
  const project = mkdtempSync(join(tmpdir(), 'ainoflow-project-'));
  try {
    mkdirSync(join(project, '.ainoflow'));
    writeFileSync(join(project, '.ainoflow', 'config.json'), '{ "label": "demo" }');
    const result = run('AINOFLOW_API_KEY=example-key\nAINOFLOW_AGENT_ID=example-agent\n', { args: [], cwd: project });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).Authorization, 'Bearer example-key');
  } finally { rmSync(project, { recursive: true, force: true }); }
});

test('without a key nothing is printed, and the error shows no stored value', () => {
  for (const text of [undefined, '', 'AINOFLOW_AGENT_ID=example-agent\n']) {
    const result = run(text);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /example-/);
    assert.match(result.stderr, /ainoflow-connect-project/);
  }
});
