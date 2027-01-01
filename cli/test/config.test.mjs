import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { areasOf, committedPolicy, connectionFor, effectivePolicy, fromV1, listensHere, normalize, readConfig } from '../lib/config.mjs';
import { Stop } from '../lib/keyfile.mjs';

const stops = (fn, pattern) => assert.throws(fn, (error) => error instanceof Stop && pattern.test(error.message));

test('format 1 never widens access: opt-in groups get a session of their own, the inbox its own key', () => {
  assert.deepEqual(fromV1({ label: 'p' }).connections, [{ name: 'main', label: 'p', areas: 'all', sessions: 'all' }]);
  const chatOnly = fromV1({ label: 'p', features: ['chat'], servers: 'opt-in' });
  assert.deepEqual(chatOnly.connections, [{ name: 'chat', label: 'p', areas: ['messaging'], sessions: 'chat' }]);
  assert.equal(chatOnly.mcp, true);
  stops(() => connectionFor(normalize(chatOnly), {}), /No connection serves every session/);
  const mixed = fromV1({ label: 'p', servers: { chat: 'opt-in', data: 'all' }, inbox: { label: 'p-inbox' } });
  assert.deepEqual(mixed.connections, [
    { name: 'main', label: 'p', areas: ['memory', 'storage', 'files'], sessions: 'all' },
    { name: 'chat', label: 'p', areas: ['messaging'], sessions: 'chat' },
    { name: 'inbox', label: 'p-inbox', areas: ['inbox'], sessions: 'inbox', untrusted: true },
  ]);
  assert.deepEqual(fromV1({ label: 'p', servers: 'opt-in' }).connections, [{ name: 'opt-in', label: 'p', areas: ['messaging', 'memory', 'storage', 'files'], sessions: 'opt-in' }]);
});

test('format 2 gets its defaults and is checked', () => {
  const config = normalize({ version: 2, label: 'p' });
  assert.deepEqual(config.connections, [{ name: 'main', label: 'p', areas: 'all', sessions: 'all' }]);
  assert.deepEqual(config.policy, {});
  assert.equal(config.mcp, false);
  assert.deepEqual(areasOf(config.connections[0]), ['messaging', 'memory', 'storage', 'files'], '"all" leaves the inbox out');
  stops(() => normalize({ version: 2, label: 'P!' }), /no valid label/);
  stops(() => normalize({ version: 2, label: 'p', connections: [{ name: 'a' }, { name: 'a', sessions: 'x' }] }), /a name of its own/);
  stops(() => normalize({ version: 2, label: 'p', connections: [{ name: 'a' }, { name: 'b' }] }), /only one connection can serve every session/);
  stops(() => normalize({ version: 2, label: 'p', connections: [{ name: 'a', areas: ['mail'] }] }), /use "all" or some of/);
});

test('a session works on the connection it was started with, or on the one for every session', () => {
  const config = normalize({ version: 2, label: 'p', connections: [
    { name: 'main', areas: 'all', sessions: 'all' },
    { name: 'intake', label: 'p-intake', areas: ['inbox', 'storage'], sessions: 'intake', untrusted: true },
  ] });
  assert.equal(connectionFor(config, {}).name, 'main');
  assert.equal(connectionFor(config, { AINOFLOW_CONNECTION: 'intake' }).label, 'p-intake');
  stops(() => connectionFor(config, { AINOFLOW_CONNECTION: 'other' }), /names "other", which this project does not have/);
});

test('a relaxation counts only once committed, a tightening at once; outside Git the file is all there is', () => {
  const relaxed = { names: 'optional', checkWrites: 'secrets', emailsAllowed: ['a@example.com', 'b@example.com'], namesCommand: 'node names.mjs' };
  assert.deepEqual(effectivePolicy(relaxed, null).policy, relaxed);
  const uncommitted = effectivePolicy(relaxed, {});
  assert.deepEqual(uncommitted.policy, { emailsAllowed: [] });
  assert.equal(uncommitted.ignored.length, 5);
  const committed = effectivePolicy(relaxed, { names: 'optional', emailsAllowed: ['A@example.com'], namesCommand: 'node names.mjs' });
  assert.deepEqual(committed.policy, { names: 'optional', namesCommand: 'node names.mjs', emailsAllowed: ['a@example.com'] });
  assert.deepEqual(committed.ignored, ['checkWrites: "secrets"', 'emailsAllowed: b@example.com']);
  assert.deepEqual(effectivePolicy({}, { names: 'optional' }).policy, {}, 'removing a relaxation tightens at once');
});

test('the committed policy is read from HEAD, and a file that is not committed relaxes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-config-'));
  try {
    mkdirSync(join(dir, '.ainoflow'));
    const write = (policy) => writeFileSync(join(dir, '.ainoflow', 'config.json'), JSON.stringify({ version: 2, label: 'p', policy }));
    write({ names: 'optional' });
    assert.equal(committedPolicy(dir), null, 'not a Git repository yet');
    const git = (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } });
    git('init', '-q');
    assert.deepEqual(committedPolicy(dir), {});
    git('add', '.');
    git('commit', '-q', '-m', 'x');
    assert.deepEqual(committedPolicy(dir), { names: 'optional' });
    write({ names: 'optional', checkWrites: 'secrets' });
    assert.deepEqual(effectivePolicy(readConfig(dir).policy, committedPolicy(dir)).ignored, ['checkWrites: "secrets"']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('only the session started to listen, or the one the listener recorded, listens', () => {
  const keys = mkdtempSync(join(tmpdir(), 'ainoflow-configkeys-'));
  process.env.AINOFLOW_KEY_DIR = keys;
  try {
    assert.equal(listensHere('p', 'agent-1', { AINOFLOW_SESSION: 'listener' }), true);
    assert.equal(listensHere('p', 'agent-1', { CLAUDE_CODE_SESSION_ID: 's-1' }), false);
    writeFileSync(join(keys, 'p.agent-1.listener.json'), JSON.stringify({ session: 's-1', agentId: 'agent-1' }));
    assert.equal(listensHere('p', 'agent-1', { CLAUDE_CODE_SESSION_ID: 's-1' }), true);
    assert.equal(listensHere('p', 'agent-1', { CLAUDE_CODE_SESSION_ID: 's-2' }), false);
  } finally { delete process.env.AINOFLOW_KEY_DIR; rmSync(keys, { recursive: true, force: true }); }
});
