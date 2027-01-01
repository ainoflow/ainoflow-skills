import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
function setup(names) {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-outgoing-'));
  if (names !== undefined) writeFileSync(join(dir, 'demo.names'), names);
  const run = (args, input) => spawnSync(process.execPath, [join(here, '..', 'lib', 'outgoing.mjs'), 'demo', ...args], { input, encoding: 'utf8', env: { ...process.env, AINOFLOW_KEY_DIR: dir, AINOFLOW_LABEL: '' } });
  const text = (body) => { const file = join(dir, 'text.md'); writeFileSync(file, body); return file; };
  return { dir, run, text, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const hook = (toolInput) => JSON.stringify({ tool_name: 'mcp__ainoflow-messaging__messaging_send', tool_input: toolInput });

test('credentials, addresses and private names are refused by kind, without repeating the secret', () => {
  const s = setup('# clients\nNorth Star Bakery\nÖrjan\n');
  try {
    const cases = [
      [`key ${'akv1.'}abcdefghijklmnop`, /an Ainoflow key/],
      [`join ${'alnk_'}${'0'.repeat(64)}`, /an Ainoflow link/],
      [`mail ${['sales', 'example.org'].join('@')}`, /an email address/],
      ['we met north-star  bakery today', /names "North Star Bakery"/],
      ['Привет, Örjan!', /names "Örjan"/],
    ];
    for (const [body, reason] of cases) {
      const result = s.run(['--check', s.text(body)]);
      assert.equal(result.status, 2, body);
      assert.match(result.stderr, reason);
      assert.doesNotMatch(result.stderr, /abcdefghijklmnop|0{64}|sales@/);
    }
    assert.equal(s.run(['--check', s.text('The release is ready; the northstar project is unrelated.')]).status, 0);
  } finally { s.done(); }
});

test('as a hook it denies the call with the reason, and stays silent on a clean text', () => {
  const s = setup('North Star Bakery\n');
  try {
    const denied = s.run([], hook({ channelId: 'c-1', body: 'North Star Bakery asked for a quote' }));
    assert.equal(denied.status, 0);
    const out = JSON.parse(denied.stdout).hookSpecificOutput;
    assert.equal(out.hookEventName, 'PreToolUse');
    assert.equal(out.permissionDecision, 'deny');
    assert.match(out.permissionDecisionReason, /North Star Bakery/);
    const prompt = s.run([], hook({ name: 'Team', prompt: { nested: `token ${'ghp_'}${'a'.repeat(30)}` } }));
    assert.match(JSON.parse(prompt.stdout).hookSpecificOutput.permissionDecisionReason, /GitHub token/);
    const clean = s.run([], hook({ body: 'The schema changed; can you update the client?' }));
    assert.equal(clean.status, 0);
    assert.equal(clean.stdout, '');
  } finally { s.done(); }
});

test('without a list nothing passes, until the owner records that there are none', () => {
  const s = setup();
  try {
    const blocked = s.run([], hook({ body: 'hello' }));
    assert.match(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecisionReason, /No private-name list/);
    assert.equal(s.run(['--check', s.text('hello')]).status, 2);
    const none = s.run(['--names-none']);
    assert.equal(none.status, 0, none.stderr);
    assert.match(readFileSync(join(s.dir, 'demo.names'), 'utf8'), /None, as the owner decided/);
    assert.equal(s.run([], hook({ body: 'hello' })).stdout, '');
    assert.equal(s.run(['--names-none']).status, 1, 'an existing list is never replaced');
    assert.equal(existsSync(join(s.dir, 'demo.names')), true);
  } finally { s.done(); }
});

test('--check on a file that is not there says so, without a stack trace', () => {
  const s = setup('North Star Bakery\n');
  try {
    const result = s.run(['--check', join(s.dir, 'missing.txt')]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Cannot read .*missing\.txt: save the text to that file first/);
    assert.doesNotMatch(result.stderr, /at .*\.mjs:\d+/);
  } finally { s.done(); }
});

test('as a hook, a missing label exits 2, which blocks the call', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-outgoing-'));
  try {
    const result = spawnSync(process.execPath, [join(here, '..', 'lib', 'outgoing.mjs')], { cwd: dir, input: hook({ body: 'hello' }), encoding: 'utf8', env: { ...process.env, AINOFLOW_KEY_DIR: dir, AINOFLOW_LABEL: '', AINOFLOW_PROJECT_DIR: '' } });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /label/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
