import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { agentOf, projectDir, readKeyFile, writeKeyFile } from '../lib/keyfile.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), 'ainoflow-keyfile-'));

test('a key file round-trips, is private, and reads with either line ending', () => {
  const dir = temp();
  try {
    const file = join(dir, 'keys', 'demo.env');
    writeKeyFile(file, { key: 'akv1.example-key', agentId: 'agent-1', agentName: 'demo/root' });
    assert.deepEqual(readKeyFile(file), { key: 'akv1.example-key', agentId: 'agent-1', agentName: 'demo/root' });
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
    writeFileSync(file, '# note\r\nAINOFLOW_API_KEY=akv1.example-key\r\nAINOFLOW_AGENT_ID=agent-1\r\n');
    assert.equal(readKeyFile(file).agentId, 'agent-1');
    assert.equal(readKeyFile(join(dir, 'none.env')), null);
    writeKeyFile(file, { key: 'akv1.example-next', agentId: 'agent-2' });
    assert.deepEqual(readKeyFile(file), { key: 'akv1.example-next', agentId: 'agent-2', agentName: undefined });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the session agent wins over the stored one', () => {
  assert.equal(agentOf({ agentId: 'agent-1' }, { AINOFLOW_AGENT: 'demo/t2' }), 'demo/t2');
  assert.equal(agentOf({ agentId: 'agent-1', agentName: 'demo/root' }, {}), 'agent-1');
});

test('the project folder is found from a subfolder, and the label comes from its config', () => {
  const dir = temp();
  try {
    mkdirSync(join(dir, '.ainoflow'));
    mkdirSync(join(dir, 'src', 'deep'), { recursive: true });
    writeFileSync(join(dir, '.ainoflow', 'config.json'), '{ "label": "demo" }');
    assert.equal(projectDir(join(dir, 'src', 'deep')), dir);
    const script = `import { projectLabel } from ${JSON.stringify(pathToFileURL(join(here, '..', 'lib', 'keyfile.mjs')).href)}; console.log(projectLabel(process.argv[1]));`;
    const label = (args, env = {}) => spawnSync(process.execPath, ['--input-type=module', '-e', script, ...args], { cwd: join(dir, 'src'), encoding: 'utf8', env: { ...process.env, AINOFLOW_LABEL: '', AINOFLOW_PROJECT_DIR: '', ...env } });
    assert.equal(label([]).stdout.trim(), 'demo');
    assert.equal(label(['other']).stdout.trim(), 'other');
    assert.equal(label([], { AINOFLOW_LABEL: 'demo-chat' }).stdout.trim(), 'demo-chat');
    const bad = label(['Bad Label']);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /label/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
