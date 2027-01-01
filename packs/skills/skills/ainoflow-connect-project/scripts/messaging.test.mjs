import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { world } from './world.fixture.mjs';

const CHANNEL = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-8888-7777-6666-555555555555';
// A stand-in of the messaging routes: one channel "Team" with 7 messages, one agent "other/root" in the directory.
function service(extra = {}) {
  return (req, body) => {
    const url = new URL(req.url, 'http://x');
    const route = `${req.method} ${url.pathname}`;
    if (extra[route]) return extra[route](url, body);
    if (route === 'GET /api/v1/whoami') return [200, { agent: { id: 'agent-1', name: 'demo/root' }, kid: 'k1', name: 'demo key', projects: [{ id: 'p', name: 'Demo', level: 'write', isHome: true }], homeProjectId: 'p' }];
    if (route === 'GET /api/v1/messaging/channels') return [200, [{ id: CHANNEL, name: 'Team', members: [{ name: 'demo/root' }, { name: 'other/root' }], lastMessageNumber: 7 }]];
    if (route === `GET /api/v1/messaging/channels/${CHANNEL}/messages`) return [200, [{ number: 6 }, { number: 7 }]];
    if (route === 'GET /api/v1/messaging/directory') return [200, { items: [{ agentId: OTHER, name: 'other/root' }, { agentId: 'x', name: 'other/root-2' }] }];
    if (route === 'GET /api/v1/messaging/events') return [200, { items: [{ sequence: 4, channelId: CHANNEL, channelName: 'Team', number: 6, from: 'other/root', to: 'demo/root', body: 'hi', rendered: '<ainoflow-message>' }, { sequence: 5, number: 7, body: 'more' }] }];
    if (route === 'POST /api/v1/messaging/events/ack') return [200, { sequence: JSON.parse(body).sequence }];
    if (route === 'POST /api/v1/messaging/messages') { const sent = JSON.parse(body); return [201, { channelId: sent.channelId ?? CHANNEL, number: 8, to: null, replyTo: sent.replyTo ?? null, body: sent.body, createdAt: 't' }]; }
    if (route === 'POST /api/v1/messaging/channels') return [201, { id: 'new', name: JSON.parse(body).name }];
    if (route === 'POST /api/v1/links') return [201, { url: `https://api.ainoflow.io/api/v1/public/links/alnk_${'a'.repeat(64)}`, item: { kind: 'channel', expiresAt: 'soon', maxUses: null } }];
    return [404, { title: `no stand-in for ${route}` }];
  };
}

test('whoami names the connection, the agent and its projects, and no key', async () => {
  const w = await world({ answer: service() });
  try {
    const result = await w.run(['whoami']);
    assert.equal(result.status, 0, result.stderr);
    const out = JSON.parse(result.stdout);
    assert.equal(out.connection, 'main');
    assert.deepEqual(out.agent, { id: 'agent-1', name: 'demo/root' });
    assert.doesNotMatch(result.stdout, /example-secret/);
  } finally { w.done(); }
});

test('a channel is named by name; history can start from the last messages', async () => {
  const w = await world({ answer: service() });
  try {
    const result = await w.run(['history', 'team', '--last', '2']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [{ number: 6 }, { number: 7 }]);
    assert.match(w.seen.at(-1).url, new RegExp(`/channels/${CHANNEL}/messages\\?offset=5&limit=2`));
    const missing = await w.run(['history', 'Nowhere']);
    assert.equal(missing.status, 3);
  } finally { w.done(); }
});

test('send checks the text, resolves the addressee by name, and names itself so a retry sends it once', async () => {
  const w = await world({ names: 'North Star\n', answer: service() });
  try {
    const text = w.file('msg.md', 'The review is done.');
    const sent = await w.run(['send', 'Team', '--to', 'other/root', '--reply', '6', '--body-file', text]);
    assert.equal(sent.status, 0, sent.stderr);
    assert.deepEqual(JSON.parse(sent.stdout), { channelId: CHANNEL, number: 8, to: null, replyTo: 6, createdAt: 't' });
    const body = JSON.parse(w.seen.find((r) => r.url === '/api/v1/messaging/messages').body);
    assert.equal(body.channelId, CHANNEL);
    assert.equal(body.to, OTHER);
    assert.match(body.idempotencyKey, /^[0-9a-f-]{36}$/);
    const before = w.seen.length;
    const refused = await w.run(['send', 'Team', '--body', '-'], {}, 'North Star asked for a price');
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /names "North Star"/);
    assert.equal(w.seen.length, before, 'nothing was sent');
    assert.equal((await w.run(['send', 'Team', '--body-file', w.file('big.md', 'x'.repeat(21_000))])).status, 1);
  } finally { w.done(); }
});

test('read and ack run only in the session that listens; elsewhere they point to history', async () => {
  const w = await world({ answer: service() });
  try {
    const elsewhere = await w.run(['read']);
    assert.equal(elsewhere.status, 4);
    assert.match(elsewhere.stderr, /not the one that listens.*history/);
    assert.ok(!w.seen.some((r) => r.url.startsWith('/api/v1/messaging/events')), 'the queue was not read');
    const read = await w.run(['read', '--after', '4'], { AINOFLOW_SESSION: 'listener' });
    assert.equal(read.status, 0, read.stderr);
    const { items } = JSON.parse(read.stdout);
    assert.deepEqual(items.map((event) => event.sequence), [5]);
    assert.equal(items[0].rendered, undefined);
    writeFileSync(join(w.keys, 'demo.agent-1.listener.json'), JSON.stringify({ session: 's-1', agentId: 'agent-1' }));
    const ack = await w.run(['ack', '5'], { CLAUDE_CODE_SESSION_ID: 's-1' });
    assert.equal(ack.status, 0, ack.stderr);
    assert.deepEqual(JSON.parse(ack.stdout), { sequence: 5 });
    assert.equal((await w.run(['ack', '5'], { CLAUDE_CODE_SESSION_ID: 's-2' })).status, 4);
  } finally { w.done(); }
});

test('a channel is created after the check, and its link goes only to a private file', async () => {
  const w = await world({ answer: service() });
  try {
    const made = await w.run(['channel', 'create', 'Release team', '--prompt-file', w.file('rules.md', 'Subject: the release.')]);
    assert.equal(made.status, 0, made.stderr);
    assert.deepEqual(JSON.parse(w.seen.at(-1).body), { name: 'Release team', prompt: 'Subject: the release.' });
    assert.equal((await w.run(['link', 'Team'])).status, 1, 'no link without --out');
    const out = join(w.dir, 'link.txt');
    const link = await w.run(['link', 'Team', '--out', out, '--expiry', '3600']);
    assert.equal(link.status, 0, link.stderr);
    assert.doesNotMatch(link.stdout + link.stderr, /alnk_/);
    assert.match(readFileSync(out, 'utf8'), /alnk_a{64}/);
    if (process.platform !== 'win32') assert.equal(statSync(out).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(w.seen.at(-1).body), { kind: 'channel', channelId: CHANNEL, expirySeconds: 3600 });
  } finally { w.done(); }
});

test('a connection without messaging reaches no messaging command', async () => {
  const w = await world({ config: { version: 2, label: 'demo', connections: [{ name: 'main', areas: ['memory'], sessions: 'all' }] }, answer: service() });
  try {
    const result = await w.run(['channels']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /which has no messaging/);
    assert.equal(w.seen.length, 0);
  } finally { w.done(); }
});
