import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const key = 'akv1.example-secret-key';

// Answers whoami for the two agents of the key, and hands the events route to `reply`, so a test can hold a read open.
const agents = { 'agent-1': 'demo/root', 'demo/root': 'demo/root', 'demo/t2': 'demo/t2' };
async function server(reply) {
  const seen = [];
  const http = createServer((req, res) => {
    if (req.url.startsWith('/api/v1/whoami')) {
      const name = agents[req.headers['x-agent']];
      return json(res, 200, { agent: name ? { id: name === 'demo/root' ? 'agent-1' : 'agent-2', name } : null });
    }
    seen.push({ url: req.url, headers: req.headers });
    reply(req, res, seen.length);
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  return { seen, base: `http://127.0.0.1:${http.address().port}`, close: () => { http.closeAllConnections(); http.close(); } };
}
const json = (res, status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
const message = (sequence, extra = {}) => ({ sequence, from: 'other/root', fromOwner: false, channelId: 'c-1', channelName: 'Release', number: sequence + 10, body: 'May I merge? secret plan', ...extra });

function keys() {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-watch-'));
  writeFileSync(join(dir, 'demo.env'), `AINOFLOW_API_KEY=${key}\nAINOFLOW_AGENT_ID=agent-1\n`);
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}
function start(args, env) {
  const child = spawn(process.execPath, [join(here, '..', 'lib', 'watch.mjs'), 'demo', ...args], { env: { ...process.env, AINOFLOW_LABEL: '', AINOFLOW_AGENT: '', CLAUDE_CODE_SESSION_ID: '', CLAUDECODE: '', ...env } });
  let stdout = '', stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  const ended = new Promise((resolve) => child.on('close', (status) => resolve({ status, stdout, stderr })));
  return { child, ended };
}

test('it ends when a message waits, names who wrote where, and prints no body and no key', async () => {
  const k = keys();
  const s = await server((req, res, n) => json(res, 200, { items: n === 1 ? [] : [message(7), message(8, { fromOwner: true, from: null })] }));
  try {
    const { status, stdout, stderr } = await start([], { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir }).ended;
    assert.equal(status, 0, stderr);
    assert.match(stdout, /2 message\(s\) wait for demo\/root/);
    assert.match(stdout, /sequence 7: "Release" #17 from other\/root/);
    assert.match(stdout, /sequence 8: .* from THE OWNER/);
    assert.doesNotMatch(stdout + stderr, /secret plan|example-secret/);
    assert.equal(s.seen[0].headers.authorization, `Bearer ${key}`);
    assert.equal(s.seen[0].headers['x-agent'], 'agent-1');
    assert.match(s.seen[0].url, /wait=30/);
    assert.deepEqual(readdirSync(k.dir).filter((f) => f.endsWith('.lock')), [], 'the lock is gone after it ends');
  } finally { s.close(); k.done(); }
});

test('--after skips what was handled, and --once answers 3 when nothing waits', async () => {
  const k = keys();
  const s = await server((req, res) => json(res, 200, { items: [message(5)] }));
  try {
    const result = await start(['--once', '--after', '5'], { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir }).ended;
    assert.equal(result.status, 3);
    assert.match(s.seen[0].url, /wait=0/);
    assert.match(result.stdout, /No message arrived/);
  } finally { s.close(); k.done(); }
});

test('a second listener of the same agent is refused while the first lives, and a dead lock is taken over', async () => {
  const k = keys();
  const s = await server(() => { /* holds every read open */ });
  const env = { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir };
  const first = start([], env);
  try {
    for (let i = 0; i < 100 && !readdirSync(k.dir).some((f) => f.endsWith('.lock')); i++) await new Promise((r) => setTimeout(r, 20));
    const second = await start([], env).ended;
    assert.equal(second.status, 4);
    assert.match(second.stderr, new RegExp(`Another session listens as demo/root \\(process ${first.child.pid}\\)`));
    const byName = await start([], { ...env, AINOFLOW_AGENT: 'demo/root' }).ended;
    assert.equal(byName.status, 4, 'the same agent named by its name shares the lock');
    const other = start([], { ...env, AINOFLOW_AGENT: 'demo/t2' });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(other.child.exitCode, null, 'another agent of the same key may listen');
    other.child.kill();
    await other.ended;
  } finally { first.child.kill(); await first.ended; s.close(); }
  try {
    const lock = readdirSync(k.dir).find((f) => f.includes('agent-1') && f.endsWith('.lock'));
    if (lock) rmSync(join(k.dir, lock));
    writeFileSync(join(k.dir, 'demo.agent-1.watch.lock'), '999999');
    const s2 = await server((req, res) => json(res, 200, { items: [message(1)] }));
    try {
      const result = await start([], { AINOFLOW_API_BASE: s2.base, AINOFLOW_KEY_DIR: k.dir }).ended;
      assert.equal(result.status, 0, result.stderr);
      assert.equal(existsSync(join(k.dir, 'demo.agent-1.watch.lock')), false);
    } finally { s2.close(); }
  } finally { k.done(); }
});

test('a lock untouched for two minutes is abandoned even when its process id is alive, and a listener keeps its own fresh', async () => {
  const k = keys();
  const lock = join(k.dir, 'demo.agent-1.watch.lock');
  const old = new Date(Date.now() - 180_000);
  const s = await server((req, res) => json(res, 200, { items: [message(1)] }));
  try {
    writeFileSync(lock, String(process.pid));
    utimesSync(lock, old, old);
    const result = await start([], { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir }).ended;
    assert.equal(result.status, 0, result.stderr);
  } finally { s.close(); }
  const held = await server(() => { /* holds every read open */ });
  const env = { AINOFLOW_API_BASE: held.base, AINOFLOW_KEY_DIR: k.dir, AINOFLOW_WATCH_BEAT_MS: '50' };
  const first = start([], env);
  try {
    for (let i = 0; i < 100 && !existsSync(lock); i++) await new Promise((r) => setTimeout(r, 20));
    utimesSync(lock, old, old);
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(Date.now() - statSync(lock).mtimeMs < 5_000, 'the listener touched its lock');
    assert.equal((await start([], env).ended).status, 4);
  } finally { first.child.kill(); await first.ended; held.close(); k.done(); }
});

test('started in a Claude Code session it records that session as the listener; --once does not, and --release forgets it', async () => {
  const k = keys();
  const s = await server((req, res) => json(res, 200, { items: [message(1)] }));
  try {
    const file = join(k.dir, 'demo.agent-1.listener.json');
    const env = { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir };
    assert.equal((await start(['--once'], { ...env, CLAUDE_CODE_SESSION_ID: 'session-a' }).ended).status, 0);
    assert.equal(existsSync(file), false);
    assert.equal((await start([], env).ended).status, 0);
    assert.equal(existsSync(file), false, 'outside Claude Code nothing is recorded');
    const unnamed = await start([], { ...env, CLAUDECODE: '1' }).ended;
    assert.match(unnamed.stderr, /passes no session id to commands, so no Stop hook keeps this session listening/);
    assert.equal(existsSync(file), false);
    assert.equal((await start([], { ...env, CLAUDE_CODE_SESSION_ID: 'session-a' }).ended).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { session: 'session-a', agentId: 'agent-1', agent: 'demo/root' });
    assert.doesNotMatch((await start([], { ...env, CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-a' }).ended).stderr, /no session id/);
    const released = await start(['--release'], env).ended;
    assert.equal(released.status, 0, released.stderr);
    assert.match(released.stdout, /No session is kept listening as demo\/root/);
    assert.equal(existsSync(file), false);
  } finally { s.close(); k.done(); }
});

test('a listener whose lock another took over ends with code 4 within a beat', async () => {
  const k = keys();
  const s = await server(() => { /* holds every read open */ });
  const lock = join(k.dir, 'demo.agent-1.watch.lock');
  const first = start([], { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir, AINOFLOW_WATCH_BEAT_MS: '50' });
  try {
    for (let i = 0; i < 100 && !existsSync(lock); i++) await new Promise((r) => setTimeout(r, 20));
    writeFileSync(lock, String(process.pid));
    const result = await first.ended;
    assert.equal(result.status, 4);
    assert.match(result.stderr, /Another session took over listening as demo\/root/);
    assert.equal(readFileSync(lock, 'utf8'), String(process.pid), 'the new holder keeps its lock');
    rmSync(lock);
    const second = start([], { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir, AINOFLOW_WATCH_BEAT_MS: '50' });
    for (let i = 0; i < 100 && !existsSync(lock); i++) await new Promise((r) => setTimeout(r, 20));
    rmSync(lock);
    const removed = await second.ended;
    assert.equal(removed.status, 4);
    assert.match(removed.stderr, /The listener lock of demo\/root was removed/);
  } finally { first.child.kill(); s.close(); k.done(); }
});

test('a 429 with Retry-After as a date waits, instead of asking again at once', async () => {
  const k = keys();
  const times = [];
  const s = await server((req, res, n) => {
    times.push(Date.now());
    if (n === 1) return res.writeHead(429, { 'Retry-After': new Date(Date.now() + 1000).toUTCString() }).end();
    json(res, 200, { items: [message(1)] });
  });
  try {
    const result = await start([], { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir }).ended;
    assert.equal(result.status, 0, result.stderr);
    assert.equal(times.length, 2);
    assert.ok(times[1] - times[0] >= 900, `waited ${times[1] - times[0]} ms`);
  } finally { s.close(); k.done(); }
});

test('an agent the key does not have is refused before it listens', async () => {
  const k = keys();
  const s = await server((req, res) => json(res, 200, { items: [] }));
  try {
    const result = await start([], { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir, AINOFLOW_AGENT: 'other/root' }).ended;
    assert.equal(result.status, 1);
    assert.match(result.stderr, /other\/root is not an agent of this key/);
    assert.equal(s.seen.length, 0);
  } finally { s.close(); k.done(); }
});

test('a refusal stops it with the reason and no key', async () => {
  const k = keys();
  const s = await server((req, res) => json(res, 403, { code: 'FORBIDDEN', title: 'X-Agent does not name an agent of this key.' }));
  try {
    const result = await start([], { AINOFLOW_API_BASE: s.base, AINOFLOW_KEY_DIR: k.dir }).ended;
    assert.equal(result.status, 1);
    assert.match(result.stderr, /403 FORBIDDEN/);
    assert.doesNotMatch(result.stderr, /example-secret/);
  } finally { s.close(); k.done(); }
});
