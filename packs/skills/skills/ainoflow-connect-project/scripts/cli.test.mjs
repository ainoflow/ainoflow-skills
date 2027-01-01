import assert from 'node:assert/strict';
import test from 'node:test';
import { key, world } from './world.fixture.mjs';

test('help lists the commands, and an unknown command says so', async () => {
  const w = await world();
  try {
    const help = await w.run(['help']);
    assert.equal(help.status, 0);
    for (const name of ['api', 'send', 'read', 'headers', 'watch', 'setup']) assert.ok(help.stdout.split(/[\s,]+/).includes(name), name);
    const unknown = await w.run(['nothing']);
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /Unknown command "nothing"/);
  } finally { w.done(); }
});

test('a command works on the session connection and its key; a session without one reaches nothing', async () => {
  const w = await world({ config: { version: 2, label: 'demo', connections: [{ name: 'chat', areas: ['messaging'], sessions: 'chat' }] } });
  try {
    const plain = await w.run(['api', 'GET', '/api/v1/whoami']);
    assert.equal(plain.status, 1);
    assert.match(plain.stderr, /No connection serves every session/);
    assert.equal(w.seen.length, 0);
    const named = await w.run(['api', 'GET', '/api/v1/whoami'], { AINOFLOW_CONNECTION: 'chat' });
    assert.equal(named.status, 0, named.stderr);
    assert.equal(w.seen[0].headers.authorization, `Bearer ${key}`);
    assert.equal(w.seen[0].headers['x-agent'], 'agent-1');
    const memory = await w.run(['api', 'GET', '/api/v1/memory/notes/a'], { AINOFLOW_CONNECTION: 'chat' });
    assert.equal(memory.status, 1);
    assert.match(memory.stderr, /connection "chat", which has no memory/);
  } finally { w.done(); }
});

test('the account has no key for the label: it says how to get one and prints no key', async () => {
  const w = await world({ config: { version: 2, label: 'other' } });
  try {
    const result = await w.run(['api', 'GET', '/api/v1/whoami']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no Ainoflow key for "other"/);
    assert.doesNotMatch(result.stdout + result.stderr, /example-secret/);
  } finally { w.done(); }
});
