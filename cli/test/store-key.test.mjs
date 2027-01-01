import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const key = 'akv1.example-secret-key';

async function world() {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-store-'));
  const seen = [];
  const http = createServer((req, res) => {
    seen.push(req.headers);
    const known = req.headers.authorization === `Bearer ${key}` && ['demo/root', 'agent-1'].includes(req.headers['x-agent']);
    res.writeHead(req.headers.authorization === `Bearer ${key}` ? 200 : 401, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ kid: 'kid-1', agent: known ? { id: 'agent-1', name: 'demo/root' } : null, projects: [{ id: 'p', name: 'Demo', level: 'chat', isHome: true }] }));
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const run = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [join(here, '..', 'lib', 'store-key.mjs'), 'demo', ...args], { env: { ...process.env, AINOFLOW_API_BASE: `http://127.0.0.1:${http.address().port}`, AINOFLOW_KEY_DIR: join(dir, 'keys'), AINOFLOW_LABEL: '', AINOFLOW_AGENT: '' } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
  const source = (text) => { const file = join(dir, '.env.local'); writeFileSync(file, text); return file; };
  return { seen, run, source, keyFile: join(dir, 'keys', 'demo.env'), done: () => { http.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('a key from a project file moves into the private file with its confirmed agent, and is never printed', async () => {
  const w = await world();
  try {
    const from = w.source(`OTHER=1\r\nexport AINOFLOW_CHAT_API_KEY="${key}"\r\n`);
    const result = await w.run(['--from', from, '--var', 'AINOFLOW_CHAT_API_KEY', '--agent', 'demo/root']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(w.seen[0].authorization, `Bearer ${key}`);
    const stored = readFileSync(w.keyFile, 'utf8');
    assert.match(stored, /^AINOFLOW_API_KEY=akv1\.example-secret-key$/m);
    assert.match(stored, /^AINOFLOW_AGENT_ID=agent-1$/m);
    assert.match(stored, /^AINOFLOW_AGENT_NAME=demo\/root$/m);
    assert.doesNotMatch(result.stdout + result.stderr, /example-secret/);
    assert.match(JSON.parse(result.stdout).next, /Delete the AINOFLOW_CHAT_API_KEY line/);
    assert.equal(JSON.parse(result.stdout).kid, 'kid-1');
    assert.equal(readFileSync(from, 'utf8').includes(key), true, 'the source file is left to the person');
  } finally { w.done(); }
});

test('--field reads the key from a JSON file', async () => {
  const w = await world();
  try {
    const from = w.source(JSON.stringify({ ainoflow: { apiKey: key, agent: 'demo/root' } }));
    const notString = await w.run(['--from', from, '--field', 'ainoflow', '--agent', 'demo/root']);
    assert.equal(notString.status, 1);
    assert.match(notString.stderr, /holds no ainoflow\./);
    const notJson = await w.run(['--from', w.source('AINOFLOW_API_KEY=x\n'), '--field', 'apiKey', '--agent', 'demo/root']);
    assert.match(notJson.stderr, /is not JSON/);
    const both = await w.run(['--from', from, '--field', 'a', '--var', 'B', '--agent', 'demo/root']);
    assert.match(both.stderr, /not both/);
    assert.equal(existsSync(w.keyFile), false);
    const jsonFrom = w.source(JSON.stringify({ ainoflow: { apiKey: key } }));
    const result = await w.run(['--from', jsonFrom, '--field', 'ainoflow.apiKey', '--agent', 'demo/root']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(w.keyFile, 'utf8'), /^AINOFLOW_API_KEY=akv1\.example-secret-key$/m);
    assert.match(JSON.parse(result.stdout).next, /Delete the field ainoflow\.apiKey from .*, unless another program still reads the key there/);
    for (const out of [notString, notJson, both, result]) assert.doesNotMatch(out.stdout + out.stderr, /example-secret/);
  } finally { w.done(); }
});

test('an existing private file, a missing variable or a foreign agent change nothing', async () => {
  const w = await world();
  try {
    const from = w.source(`AINOFLOW_API_KEY=${key}\n`);
    const foreign = await w.run(['--from', from, '--agent', 'other/root']);
    assert.equal(foreign.status, 1);
    assert.match(foreign.stderr, /not an agent of that key/);
    assert.equal(existsSync(w.keyFile), false);
    const missing = await w.run(['--from', w.source('NOTHING=1\n'), '--agent', 'demo/root']);
    assert.match(missing.stderr, /holds no AINOFLOW_API_KEY/);
    assert.equal((await w.run(['--from', w.source(`AINOFLOW_API_KEY=${key}\n`), '--agent', 'demo/root'])).status, 0);
    const again = await w.run(['--from', from, '--agent', 'demo/root']);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /exists already/);
    for (const out of [foreign, missing, again]) assert.doesNotMatch(out.stdout + out.stderr, /example-secret/);
  } finally { w.done(); }
});
