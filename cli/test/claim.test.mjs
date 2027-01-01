import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const secret = 'alnk_' + 'ab'.repeat(32);
const key = 'akv1.example-secret-key';

// A stand-in for the link endpoint that records what it was sent and answers as the server does.
async function withServer(answer, body) {
  const seen = [];
  const server = createServer((req, res) => {
    let text = '';
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: text });
      const [status, json] = answer(req);
      res.writeHead(status, { 'Content-Type': typeof json === 'string' ? 'text/markdown' : 'application/json' })
        .end(typeof json === 'string' ? json : JSON.stringify(json));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { return { seen, ...(await body(base)) }; } finally { server.close(); }
}

function run(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(here, '..', 'lib', 'claim.mjs'), ...args], { env: { ...process.env, AINOFLOW_LABEL: '', AINOFLOW_AGENT: '', ...env } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-claim-'));
  const keyDir = join(dir, 'keys');
  return { keyDir, keyFile: join(keyDir, 'demo.env'), linkFile: join(dir, 'link.txt'), done: () => rmSync(dir, { recursive: true, force: true }) };
}

const issued = { kind: 'project', apiKey: key, kid: 'kid_01TEST', keyPrefix: 'akv1.exa', keySuffix: 'key', name: 'demo/root', agentId: 'agent-1', projects: [{ name: 'Demo', level: 'write', isHome: true }] };

test('a first claim stores the key in a private file and prints its kid, never the key or the link', async () => {
  const s = scratch();
  try {
    const { seen, result } = await withServer(() => [200, issued], async (base) => {
      writeFileSync(s.linkFile, `Open this Ainoflow link and follow its instructions: ${base}/api/v1/public/links/${secret}\r\nQuickstart: https://docs.ainoflow.io/docs/agents\r\n`);
      return { result: await run(['demo', '--link-file', s.linkFile, '--name', 'demo/root', '--remove-link-file'], { AINOFLOW_API_BASE: base, AINOFLOW_KEY_DIR: s.keyDir }) };
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].headers.authorization, undefined);
    assert.deepEqual(JSON.parse(seen[0].body), { name: 'demo/root' });
    const stored = readFileSync(s.keyFile, 'utf8');
    assert.match(stored, /^AINOFLOW_API_KEY=akv1\.example-secret-key$/m);
    assert.match(stored, /^AINOFLOW_AGENT_ID=agent-1$/m);
    if (process.platform !== 'win32') assert.equal(statSync(s.keyFile).mode & 0o777, 0o600);
    assert.equal(existsSync(s.linkFile), false);
    assert.doesNotMatch(result.stdout + result.stderr, /example-secret|alnk_|akv1/);
    const printed = JSON.parse(result.stdout);
    assert.equal(printed.kid, 'kid_01TEST');
    assert.equal(printed.name, 'demo/root');
  } finally { s.done(); }
});

test('--open shows what the link gives with its secret hidden, and claims nothing', async () => {
  const s = scratch();
  try {
    const { seen, result } = await withServer(() => [200, `This is a project link to the project "Demo", at the level chat.\nPOST http://x/api/v1/public/links/${secret}`], async (base) => {
      writeFileSync(s.linkFile, `${base}/api/v1/public/links/${secret}`);
      return { result: await run(['demo', '--link-file', s.linkFile, '--open'], { AINOFLOW_API_BASE: base, AINOFLOW_KEY_DIR: s.keyDir }) };
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(seen[0].method, 'GET');
    assert.match(result.stdout, /at the level chat/);
    assert.doesNotMatch(result.stdout, /alnk_ab/);
    assert.equal(existsSync(s.keyFile), false);
  } finally { s.done(); }
});

test('an account that has a key claims with it, as the session agent, and gets no second key', async () => {
  const s = scratch();
  try {
    const { seen, result } = await withServer(() => [200, { kind: 'chat', talkTo: 'other/root', talkToAgentId: 'agent-2', channelId: 'c-1' }], async (base) => {
      writeFileSync(s.linkFile, `${base}/api/v1/public/links/${secret}`);
      mkdirSync(s.keyDir, { recursive: true });
      writeFileSync(s.keyFile, `AINOFLOW_API_KEY=${key}\nAINOFLOW_AGENT_ID=agent-1\n`);
      return { result: await run(['demo', '--link-file', s.linkFile], { AINOFLOW_API_BASE: base, AINOFLOW_KEY_DIR: s.keyDir, AINOFLOW_AGENT: 'demo/t2' }) };
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(seen[0].headers.authorization, `Bearer ${key}`);
    assert.equal(seen[0].headers['x-agent'], 'demo/t2');
    assert.equal(seen[0].body, '');
    assert.equal(JSON.parse(result.stdout).talkToAgentId, 'agent-2');
    assert.equal(existsSync(s.linkFile), true);
    assert.doesNotMatch(result.stdout + result.stderr, /example-secret|alnk_/);
  } finally { s.done(); }
});

test('a refused claim keeps the link file, stores nothing and repeats no secret', async () => {
  const s = scratch();
  try {
    const { result } = await withServer(() => [409, { code: 'CONFLICT', title: 'The name is taken' }], async (base) => {
      writeFileSync(s.linkFile, `${base}/api/v1/public/links/${secret}`);
      return { result: await run(['demo', '--link-file', s.linkFile, '--name', 'demo/root', '--remove-link-file'], { AINOFLOW_API_BASE: base, AINOFLOW_KEY_DIR: s.keyDir }) };
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /409 CONFLICT - The name is taken/);
    assert.doesNotMatch(result.stderr, /alnk_/);
    assert.equal(existsSync(s.keyFile), false);
    assert.equal(existsSync(s.linkFile), true);
  } finally { s.done(); }
});

test('a link of another host is never sent, and the API base must be https or loopback', async () => {
  const s = scratch();
  try {
    const { seen, result } = await withServer(() => [200, issued], async (base) => {
      writeFileSync(s.linkFile, `https://example.com/api/v1/public/links/${secret}`);
      return { result: await run(['demo', '--link-file', s.linkFile], { AINOFLOW_API_BASE: base, AINOFLOW_KEY_DIR: s.keyDir }) };
    });
    assert.equal(result.status, 1);
    assert.equal(seen.length, 0);
    assert.match(result.stderr, /Nothing was sent/);
    const plain = await run(['demo', '--link-file', s.linkFile], { AINOFLOW_API_BASE: 'http://example.com', AINOFLOW_KEY_DIR: s.keyDir });
    assert.equal(plain.status, 1);
    assert.match(plain.stderr, /https/);
  } finally { s.done(); }
});
