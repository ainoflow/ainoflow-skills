#!/usr/bin/env node
// Claude Code Stop hook: keeps the session a person asked to listen at it, when it forgot the listener.
//   node listening.mjs [label]      the hook input arrives on stdin: { session_id, stop_hook_active }
// It acts only in the session watch.mjs recorded as the one that listens for an agent of this project. There, when
// messages wait, or no listener runs any more, it blocks the stop once with the reason, so the session reads them or
// starts the listener again. When a Stop hook already kept this turn going (stop_hook_active), it lets it stop, so it
// never loops. Every other session, and every failure, stops as usual: this is a reminder, not a gate.
// It prints no message body and never the key.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABEL, apiBase, keyDir, keyFilePath, listenerPath, lockHolder, lockPath, projectDir, readKeyFile } from './keyfile.mjs';

const stop = () => process.exit(0);
let input;
try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { stop(); }
if (!input?.session_id || input.stop_hook_active) stop();

let label = process.argv[2] || process.env.AINOFLOW_LABEL;
if (!label) {
  try { label = JSON.parse(readFileSync(join(projectDir() ?? '.', '.ainoflow', 'config.json'), 'utf8')).label; } catch { stop(); }
}
if (!LABEL.test(label ?? '')) stop();

// Which agent of this project this session listens for, if any.
let listener;
try {
  for (const file of readdirSync(keyDir()).filter((name) => name.startsWith(`${label}.`) && name.endsWith('.listener.json'))) {
    const entry = JSON.parse(readFileSync(join(keyDir(), file), 'utf8'));
    if (entry.session === input.session_id && listenerPath(label, entry.agentId) === join(keyDir(), file)) { listener = entry; break; }
  }
} catch { stop(); }
if (!listener) stop();
const stored = readKeyFile(keyFilePath(label));
if (!stored) stop();

const block = (reason) => {
  console.log(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
};
const name = listener.agent ?? listener.agentId;
let items;
try {
  const response = await fetch(`${apiBase()}/api/v1/messaging/events?wait=0&limit=50`, {
    headers: { Authorization: `Bearer ${stored.key}`, 'X-Agent': listener.agentId },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) stop();
  items = (await response.json()).items ?? [];
} catch { stop(); }

if (items.length) {
  block(`${items.length} message(s) wait for ${name}, and this session was asked to listen. Read, answer and acknowledge them (ainoflow-handle-chat), then start the listener again in the background: node .ainoflow/run.mjs watch --after <the highest sequence handled>.`);
}
if (!lockHolder(lockPath(label, listener.agentId))) {
  block(`Nobody listens for ${name} any more, and this session was asked to. Start the listener again in the background: node .ainoflow/run.mjs watch. If the person ended the listening, run node .ainoflow/run.mjs watch --release instead.`);
}
stop();
