import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { call, keyFor, retryAfter } from '../lib/client.mjs';
import { Stop } from '../lib/keyfile.mjs';

const key = 'akv1.example-secret-key';
async function server(handler) {
  const seen = [];
  const http = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => { seen.push({ method: req.method, url: req.url, headers: req.headers, body }); handler(req, res, seen.length, body); });
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  process.env.AINOFLOW_API_BASE = `http://127.0.0.1:${http.address().port}`;
  return { seen, close: () => { delete process.env.AINOFLOW_API_BASE; http.close(); } };
}
const ctx = { stored: { key, agentId: 'agent-1' } };
const noWait = async () => {};

test('the key comes from the account file, and from AINOFLOW_API_KEY only in CI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-client-'));
  process.env.AINOFLOW_KEY_DIR = dir;
  try {
    assert.throws(() => keyFor('demo', { AINOFLOW_API_KEY: key }), (error) => error instanceof Stop && /no Ainoflow key for "demo"/.test(error.message) && !error.message.includes(key));
    assert.deepEqual(keyFor('demo', { CI: 'true', AINOFLOW_API_KEY: key, AINOFLOW_AGENT: 'ci/job' }), { key, agentId: 'ci/job' });
    writeFileSync(join(dir, 'demo.env'), `AINOFLOW_API_KEY=${key}-file\nAINOFLOW_AGENT_ID=agent-1\n`);
    assert.equal(keyFor('demo', { CI: 'true', AINOFLOW_API_KEY: key }).key, `${key}-file`, 'the file wins');
  } finally { delete process.env.AINOFLOW_KEY_DIR; rmSync(dir, { recursive: true, force: true }); }
});

test('a call sends the key, the agent and the project, a query and a JSON body', async () => {
  const s = await server((req, res) => res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}'));
  try {
    const result = await call({ ...ctx, project: 'p-1' }, 'POST', '/api/v1/things', { query: { a: 'x y', list: ['1', '2'], skip: undefined }, body: { text: 'hi' } });
    assert.deepEqual(result.json, { ok: true });
    const [sent] = s.seen;
    assert.equal(sent.url, '/api/v1/things?a=x+y&list=1&list=2');
    assert.equal(sent.headers.authorization, `Bearer ${key}`);
    assert.equal(sent.headers['x-agent'], 'agent-1');
    assert.equal(sent.headers['x-project-id'], 'p-1');
    assert.equal(sent.headers['content-type'], 'application/json');
    assert.equal(sent.body, '{"text":"hi"}');
  } finally { s.close(); }
});

test('a 5xx, a 429 and a lost connection are tried again; a refusal stops with its reason and never the key', async () => {
  const s = await server((req, res, n) => {
    if (n === 1) return res.writeHead(503).end();
    if (n === 2) return res.writeHead(429, { 'Retry-After': '2' }).end();
    if (n === 3) return req.socket.destroy();
    res.writeHead(200).end('{}');
  });
  const waits = [];
  try {
    assert.equal((await call(ctx, 'GET', '/x', { wait: async (ms) => { waits.push(ms); } })).status, 200);
    assert.equal(s.seen.length, 4);
    assert.deepEqual(waits, [1000, 2000, 4000]);
  } finally { s.close(); }
  const r = await server((req, res) => res.writeHead(403, { 'Content-Type': 'application/problem+json' }).end(JSON.stringify({ title: 'X-Agent does not name an agent of this key.', status: 403 })));
  try {
    await assert.rejects(call(ctx, 'GET', '/api/v1/messaging/events', { wait: noWait }), (error) => error instanceof Stop && error.code === 1
      && /refused GET \/api\/v1\/messaging\/events: 403 X-Agent does not name/.test(error.message) && !error.message.includes(key));
    assert.equal(r.seen.length, 1, 'a refusal is not tried again');
    assert.equal((await call(ctx, 'GET', '/y', { accept: [403], wait: noWait })).status, 403);
  } finally { r.close(); }
});

test('a service that keeps failing stops after the last attempt', async () => {
  const s = await server((req, res) => res.writeHead(500).end('{"title":"transient failure"}'));
  try {
    await assert.rejects(call(ctx, 'GET', '/z', { attempts: 3, wait: noWait }), /refused GET \/z: 500 transient failure/);
    assert.equal(s.seen.length, 3);
  } finally { s.close(); }
});

test('a path that names another host is refused before any request, so the key never goes there', async () => {
  const s = await server((req, res) => res.writeHead(200).end('{}'));
  try {
    for (const path of ['https://example.com/api/v1/x', '//example.com/api/v1/x', 'api/v1/x']) {
      await assert.rejects(call(ctx, 'GET', path, { wait: noWait }), (error) => error instanceof Stop && /Not an Ainoflow path/.test(error.message));
    }
    assert.equal(s.seen.length, 0);
  } finally { s.close(); }
});

test('Retry-After is read in seconds or as a date, and kept between 1 second and 5 minutes', () => {
  assert.equal(retryAfter('7'), 7000);
  assert.equal(retryAfter('0'), 1000);
  assert.equal(retryAfter('9999'), 300_000);
  assert.equal(retryAfter(null), 30_000);
  const soon = retryAfter(new Date(Date.now() + 10_000).toUTCString());
  assert.ok(soon > 8000 && soon <= 10_000, String(soon));
});
