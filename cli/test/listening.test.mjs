import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const key = 'akv1.example-secret-key';

// A project with its label, a key folder, and an events stand-in whose answer the test sets.
async function world() {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-listening-'));
  const project = join(dir, 'project');
  const keys = join(dir, 'keys');
  mkdirSync(join(project, '.ainoflow'), { recursive: true });
  mkdirSync(keys);
  writeFileSync(join(project, '.ainoflow', 'config.json'), JSON.stringify({ label: 'demo' }));
  writeFileSync(join(keys, 'demo.env'), `AINOFLOW_API_KEY=${key}\nAINOFLOW_AGENT_ID=agent-1\n`);
  const state = { status: 200, items: [], seen: [] };
  const http = createServer((req, res) => {
    state.seen.push({ url: req.url, headers: req.headers });
    res.writeHead(state.status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ items: state.items }));
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${http.address().port}`;
  const hook = (input) => new Promise((resolve) => {
    const child = spawn(process.execPath, [join(here, '..', 'lib', 'listening.mjs')], { cwd: project, env: { ...process.env, AINOFLOW_API_BASE: base, AINOFLOW_KEY_DIR: keys, AINOFLOW_PROJECT_DIR: project, AINOFLOW_LABEL: '' } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
  const listens = (session) => writeFileSync(join(keys, 'demo.agent-1.listener.json'), JSON.stringify({ session, agentId: 'agent-1', agent: 'demo/root' }));
  const locked = () => writeFileSync(join(keys, 'demo.agent-1.watch.lock'), String(process.pid));
  return { state, hook, listens, locked, close: () => new Promise((resolve) => http.close(resolve)), done: () => { http.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const message = (sequence) => ({ sequence, channelName: 'Team', number: sequence, from: 'other/root', body: 'SECRET BODY' });

test('a session nobody asked to listen, a broken input or a second stop in a row stop as usual, without a request', async () => {
  const w = await world();
  try {
    w.listens('session-a');
    w.state.items = [message(1)];
    for (const input of ['not json', {}, { session_id: 'session-b' }, { session_id: 'session-a', stop_hook_active: true }]) {
      const result = await w.hook(input);
      assert.equal(result.status, 0);
      assert.equal(result.stdout, '');
    }
    assert.equal(w.state.seen.length, 0);
  } finally { w.done(); }
});

test('the listening session is held when messages wait, and names who waits but no body', async () => {
  const w = await world();
  try {
    w.listens('session-a');
    w.locked();
    w.state.items = [message(1), message(2)];
    const result = await w.hook({ session_id: 'session-a', stop_hook_active: false });
    assert.equal(result.status, 0, result.stderr);
    const out = JSON.parse(result.stdout);
    assert.equal(out.decision, 'block');
    assert.match(out.reason, /2 message\(s\) wait for demo\/root/);
    assert.match(out.reason, /watch --after/);
    assert.doesNotMatch(result.stdout + result.stderr, /SECRET BODY|example-secret/);
    assert.equal(w.state.seen[0].headers['x-agent'], 'agent-1');
    assert.match(w.state.seen[0].url, /wait=0/);
  } finally { w.done(); }
});

test('the listening session is held when its listener no longer runs, and stops when it runs', async () => {
  const w = await world();
  try {
    w.listens('session-a');
    const held = await w.hook({ session_id: 'session-a' });
    assert.equal(JSON.parse(held.stdout).decision, 'block');
    assert.match(JSON.parse(held.stdout).reason, /Nobody listens for demo\/root any more.*watch --release/);
    w.locked();
    const free = await w.hook({ session_id: 'session-a' });
    assert.equal(free.status, 0);
    assert.equal(free.stdout, '');
  } finally { w.done(); }
});

test('a refusal or an unreachable service lets the session stop', async () => {
  const w = await world();
  try {
    w.listens('session-a');
    w.state.status = 500;
    const refused = await w.hook({ session_id: 'session-a' });
    assert.equal(refused.status, 0);
    assert.equal(refused.stdout, '');
    await w.close();
    const unreachable = await w.hook({ session_id: 'session-a' });
    assert.equal(unreachable.status, 0);
    assert.equal(unreachable.stdout, '');
  } finally { w.done(); }
});
