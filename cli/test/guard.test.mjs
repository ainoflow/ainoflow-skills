import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { check, privateNames, problems, strings } from '../lib/guard.mjs';

const key = `${'akv1.'}abcdefghijklmnop`;
function keys(names) {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-guard-'));
  process.env.AINOFLOW_KEY_DIR = dir;
  if (names !== undefined) writeFileSync(join(dir, 'demo.names'), names);
  return { dir, done: () => { delete process.env.AINOFLOW_KEY_DIR; rmSync(dir, { recursive: true, force: true }); } };
}

test('credentials, addresses and names are found by kind; allowed addresses and secrets-only pass what they should', () => {
  assert.deepEqual(problems(`the key ${key}`), ['holds an Ainoflow key']);
  assert.deepEqual(problems('write to help@example.com'), ['holds an email address']);
  assert.deepEqual(problems('write to Help@Example.com', [], { allowedEmails: ['help@example.com'] }), []);
  assert.deepEqual(problems('git@github.com:org/repo.git'), []);
  assert.deepEqual(problems('install @ainoflow/cli@1.2.3 or @ainoflow/cli@x.y.z'), [], 'a package with its version is no address');
  assert.deepEqual(problems('write to ops@mail.example.co.uk'), ['holds an email address']);
  assert.deepEqual(problems('North Star Bakery asked', ['North Star Bakery']), ['names "North Star Bakery" from the private list']);
  assert.deepEqual(problems('the northstar project', ['North Star']), ['names "North Star" from the private list'], 'a name written without its space is still the name');
  assert.deepEqual(problems('a northern star', ['North Star']), []);
  assert.deepEqual(problems(`North Star and ${key} and a@b.io`, ['North Star'], { secretsOnly: true }), ['holds an Ainoflow key']);
});

test('names come from the account list, or from the committed names command; a failing command gives no list', () => {
  const k = keys('# clients\nNorth Star\n\n');
  try {
    assert.deepEqual(privateNames('demo'), ['North Star']);
    assert.deepEqual(privateNames('demo', { namesCommand: 'node -e "console.log(\'Acme\\n# note\\nBeta Ltd\')"' }), ['Acme', 'Beta Ltd']);
    assert.equal(privateNames('demo', { namesCommand: 'node -e "process.exit(3)"' }), null);
    assert.equal(privateNames('other'), null);
  } finally { k.done(); }
});

test('without a list nothing passes unless the policy makes names optional; writes can be limited to secrets', () => {
  const k = keys();
  try {
    assert.match(check('a clean text', { label: 'demo' })[0], /No private-name list for "demo"/);
    assert.deepEqual(check('a clean text', { label: 'demo', policy: { names: 'optional' } }), []);
    assert.deepEqual(check('mail help@example.com', { label: 'demo', policy: { names: 'optional' } }), ['holds an email address']);
    assert.deepEqual(check('mail help@example.com', { label: 'demo', kind: 'write', policy: { checkWrites: 'secrets' } }), []);
    assert.deepEqual(check(`x ${key}`, { label: 'demo', kind: 'write', policy: { checkWrites: 'secrets' } }), ['holds an Ainoflow key']);
    assert.deepEqual(check('mail help@example.com', { label: 'demo', kind: 'message', policy: { checkWrites: 'secrets', names: 'optional' } }), ['holds an email address'], 'secrets-only applies to writes, never to messages');
    assert.match(check('x', { label: 'demo', policy: { namesCommand: 'node -e "process.exit(1)"' } })[0], /namesCommand of the policy failed/);
  } finally { k.done(); }
});

test('strings collects every text of a nested value', () => {
  assert.deepEqual(strings({ a: 'x', b: [1, 'y', { c: 'z' }], d: null }), ['x', 'y', 'z']);
});
