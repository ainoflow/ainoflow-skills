#!/usr/bin/env node
// Waits until a message waits for this agent, then ends, so the session that started it in the background wakes up.
//   node watch.mjs [label] [--minutes 50] [--after <sequence>] [--once]
// One listener per agent and account, among listeners started with this script: a lock beside the key holds the
// listener's process id, and a second
// listener of the same agent is refused while that process lives and keeps the lock fresh. The listener touches
// the lock every 20 seconds, so a lock untouched for two minutes is abandoned even when its process id now
// belongs to another program. AINOFLOW_WATCH_BEAT_MS shortens the beat, for tests.
// It acknowledges nothing and prints who wrote where, never a message body and never the key.
// Exit: 0 a message waits or the time ran out, 3 nothing waits (--once), 4 another session listens, 1 an error.
import { readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { agentOf, apiBase, fail, keyDir, projectLabel, refusal, requireKey, whoami } from './keyfile.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { minutes: { type: 'string', default: '50' }, after: { type: 'string', default: '0' }, once: { type: 'boolean' } },
});
const label = projectLabel(positionals[0]);
const stored = requireKey(label);
const agent = agentOf(stored);
if (!agent) fail('The key file names no agent. Set AINOFLOW_AGENT or claim again.');
// The service says who the agent is, so one agent named by id or by name has one lock, and output shows its name.
const me = (await whoami(stored, agent)).agent;
if (!me?.id) fail(`${agent} is not an agent of this key.`);
const shown = me.name ?? me.id;

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
};
const lock = join(keyDir(), `${label}.${me.id.replace(/[^A-Za-z0-9._-]/g, '_')}.watch.lock`);
const BEAT_MS = Number(process.env.AINOFLOW_WATCH_BEAT_MS) || 20_000;
const STALE_MS = 120_000;
function holderOf() {
  try {
    const holder = Number(readFileSync(lock, 'utf8'));
    const fresh = Date.now() - statSync(lock).mtimeMs < STALE_MS;
    return holder && holder !== process.pid && fresh && alive(holder) ? holder : 0;
  } catch { return 0; }
}
function takeLock() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 }); return 0; } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const holder = holderOf();
    if (holder) return holder;
    rmSync(lock, { force: true });
  }
  return -1;
}
if (!values.once) {
  const holder = takeLock();
  if (holder) {
    fail(holder > 0
      ? `Another session listens as ${shown} (process ${holder}). This session does not read the queue: look with messaging_history.`
      : 'Could not take the listener lock.', 4);
  }
  setInterval(() => {
    try { if (readFileSync(lock, 'utf8') === String(process.pid)) { const now = new Date(); utimesSync(lock, now, now); } } catch { /* taken over */ }
  }, BEAT_MS).unref();
  process.on('exit', () => {
    try { if (readFileSync(lock, 'utf8') === String(process.pid)) rmSync(lock); } catch { /* already gone */ }
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(130));
}

const base = apiBase();
const after = Number(values.after);
const until = Date.now() + Number(values.minutes) * 60_000;
const headers = { Authorization: `Bearer ${stored.key}`, 'X-Agent': me.id };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let failures = 0;
do {
  const wait = values.once ? 0 : Math.max(0, Math.min(30, Math.floor((until - Date.now()) / 1000)));
  let response;
  try {
    response = await fetch(`${base}/api/v1/messaging/events?wait=${wait}&limit=50`, { headers, signal: AbortSignal.timeout((wait + 15) * 1000) });
  } catch {
    if (++failures >= 5) fail('Ainoflow did not answer five times in a row. Start the listener again later.');
    await pause(Math.min(60_000, 2 ** failures * 1000));
    continue;
  }
  if (response.status === 429) { await pause(Number(response.headers.get('retry-after') ?? 30) * 1000); continue; }
  if (!response.ok) fail(`Ainoflow refused the listener: ${await refusal(response)}`);
  failures = 0;
  const items = ((await response.json()).items ?? []).filter((item) => item.sequence > after);
  if (items.length) {
    console.log(`${items.length} message(s) wait for ${shown}. The session asked to listen reads them with messaging_read and acknowledges with messaging_ack; any other session looks with messaging_history.`);
    for (const item of items) {
      const where = item.channelName ? `"${item.channelName}"` : `channel ${item.channelId}`;
      console.log(`- sequence ${item.sequence}: ${where} #${item.number} from ${item.fromOwner ? 'THE OWNER' : item.from}`);
    }
    process.exit(0);
  }
} while (!values.once && Date.now() < until);

console.log(`No message arrived for ${shown}. Start the listener again to keep listening.`);
process.exit(values.once ? 3 : 0);
