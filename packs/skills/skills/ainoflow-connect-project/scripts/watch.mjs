#!/usr/bin/env node
// Waits until a message waits for this agent, then ends, so the session that started it in the background wakes up.
//   node watch.mjs [label] [--minutes 50] [--after <sequence>] [--once]
//   node watch.mjs [label] --release      this session stops being the one that listens
// One listener per agent and account, among listeners started with this script: a lock beside the key holds the
// listener's process id, and a second
// listener of the same agent is refused while that process lives and keeps the lock fresh. The listener touches
// the lock every 20 seconds, so a lock untouched for two minutes is abandoned even when its process id now
// belongs to another program. AINOFLOW_WATCH_BEAT_MS shortens the beat, for tests.
// Started in a Claude Code session, it records that session as the one asked to listen (listener.json beside the
// key), so the Stop hook (listening.mjs) keeps it reading and listening; --release ends that.
// It acknowledges nothing and prints who wrote where, never a message body and never the key.
// Exit: 0 a message waits or the time ran out, 3 nothing waits (--once), 4 another session listens, 1 an error.
import { readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { agentOf, apiBase, fail, listenerPath, lockHolder, lockPath, projectLabel, refusal, requireKey, whoami, writePrivate } from './keyfile.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { minutes: { type: 'string', default: '50' }, after: { type: 'string', default: '0' }, once: { type: 'boolean' }, release: { type: 'boolean' } },
});
const label = projectLabel(positionals[0]);
const stored = requireKey(label);
const agent = agentOf(stored);
if (!agent) fail('The key file names no agent. Set AINOFLOW_AGENT or claim again.');
// The service says who the agent is, so one agent named by id or by name has one lock, and output shows its name.
const me = (await whoami(stored, agent)).agent;
if (!me?.id) fail(`${agent} is not an agent of this key.`);
const shown = me.name ?? me.id;

if (values.release) {
  rmSync(listenerPath(label, me.id), { force: true });
  console.log(`No session is kept listening as ${shown} any more. A listener that still runs ends at its next message or after its time.`);
  process.exit(0);
}

const lock = lockPath(label, me.id);
const BEAT_MS = Number(process.env.AINOFLOW_WATCH_BEAT_MS) || 20_000;
function takeLock() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 }); return 0; } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const holder = lockHolder(lock);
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
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  if (session) writePrivate(listenerPath(label, me.id), `${JSON.stringify({ session, agentId: me.id, agent: shown })}\n`);
  else if (process.env.CLAUDECODE) console.error('note: this Claude Code passes no session id to commands, so no Stop hook keeps this session listening: start the listener again yourself after each wake.');
  // Each beat keeps the lock fresh, and ends this listener when another took the lock over: two listeners that took
  // an abandoned lock at the same moment are one again within a beat.
  setInterval(() => {
    let holder = null;
    try { holder = readFileSync(lock, 'utf8'); } catch { /* gone */ }
    if (holder === null) fail(`The listener lock of ${shown} was removed, so this listener ended. Start it again if this session still listens.`, 4);
    if (holder !== String(process.pid)) fail(`Another session took over listening as ${shown}. This session does not read the queue: look with messaging_history.`, 4);
    const now = new Date();
    try { utimesSync(lock, now, now); } catch { /* gone between the read and the touch */ }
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
// Retry-After in seconds or as an HTTP date, kept between 1 second and 5 minutes; 30 seconds when it says neither.
function retryAfter(value) {
  const seconds = /^\d+$/.test(value ?? '') ? Number(value) : (Date.parse(value ?? '') - Date.now()) / 1000;
  return Math.min(300, Math.max(1, Number.isFinite(seconds) ? seconds : 30)) * 1000;
}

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
  if (response.status === 429) { await pause(retryAfter(response.headers.get('retry-after'))); continue; }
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
