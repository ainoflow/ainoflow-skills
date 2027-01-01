import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Stop } from '../lib/keyfile.mjs';
import { context, needArea } from '../lib/session.mjs';

function project(config) {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-session-'));
  mkdirSync(join(dir, 'project', '.ainoflow'), { recursive: true });
  mkdirSync(join(dir, 'keys'));
  writeFileSync(join(dir, 'project', '.ainoflow', 'config.json'), JSON.stringify(config));
  writeFileSync(join(dir, 'keys', 'demo.env'), 'AINOFLOW_API_KEY=akv1.example-secret-key\nAINOFLOW_AGENT_ID=agent-1\n');
  process.env.AINOFLOW_KEY_DIR = join(dir, 'keys');
  process.env.AINOFLOW_PROJECT_DIR = join(dir, 'project');
  return () => { delete process.env.AINOFLOW_KEY_DIR; delete process.env.AINOFLOW_PROJECT_DIR; rmSync(dir, { recursive: true, force: true }); };
}

test('the context holds the connection, its key, the agent and the policy in force', () => {
  const done = project({ version: 2, label: 'demo', policy: { names: 'optional' } });
  try {
    const ctx = context({});
    assert.equal(ctx.connection.name, 'main');
    assert.equal(ctx.stored.agentId, 'agent-1');
    assert.equal(ctx.agent, 'agent-1');
    assert.equal(context({ AINOFLOW_AGENT: 'demo/t2' }).agent, 'demo/t2');
    assert.deepEqual(ctx.policy, { names: 'optional' }, 'outside Git the file is all there is');
  } finally { done(); }
});

test('an area the connection lacks stops with the way to get it', () => {
  const done = project({ version: 2, label: 'demo', connections: [{ name: 'main', areas: ['messaging'], sessions: 'all' }] });
  try {
    const ctx = context({});
    needArea(ctx, 'messaging');
    assert.throws(() => needArea(ctx, 'files'), (error) => error instanceof Stop && /connection "main", which has no files/.test(error.message));
  } finally { done(); }
});
