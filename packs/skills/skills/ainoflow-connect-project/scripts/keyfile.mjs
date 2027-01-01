// Shared by the connect scripts: which project label applies, where this account keeps its Ainoflow key,
// and how the key is read and written. Nothing here prints the key.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const LABEL = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const API_BASE = 'https://api.ainoflow.io';

// A hook sets 2, the code with which Claude Code blocks a tool call, so that any failure blocks it too.
let failCode = 1;
export function failWith(code) { failCode = code; }
export function fail(message, code = failCode) {
  console.error(message);
  process.exit(code);
}

// A stop a library function throws, so a test can catch it; the command line prints its message and exits with its code.
export class Stop extends Error {
  constructor(message, code = 1) { super(message); this.code = code; }
}
export const stop = (message, code = 1) => { throw new Stop(message, code); };

// Who the key's agent is, by id and name, as the service knows it.
export async function whoami(stored, agent = agentOf(stored)) {
  const headers = { Authorization: `Bearer ${stored.key}` };
  if (agent) headers['X-Agent'] = agent;
  let response;
  try {
    response = await fetch(`${apiBase()}/api/v1/whoami`, { headers, signal: AbortSignal.timeout(30_000) });
  } catch (error) { fail(`Ainoflow did not answer whoami: ${error.message}`); }
  if (!response.ok) fail(`whoami was refused: ${await refusal(response)}`);
  return response.json();
}

// The project's folder of Ainoflow settings: the one .ainoflow/run.mjs names, else found from the working directory upwards.
export function projectDir(start = process.env.AINOFLOW_PROJECT_DIR || process.cwd()) {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.ainoflow', 'config.json'))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

// The label names this project's key file. The project sets it in .ainoflow/config.json, under Git,
// so two projects of one account never take each other's key. An argument wins, for the first setup, and
// AINOFLOW_LABEL starts one session on another key of the project, such as its chat key.
export function projectLabel(given, env = process.env) {
  let label = given || env.AINOFLOW_LABEL;
  if (!label) {
    const dir = projectDir();
    if (dir) {
      try { label = JSON.parse(readFileSync(join(dir, '.ainoflow', 'config.json'), 'utf8')).label; } catch { /* reported below */ }
    }
  }
  if (!LABEL.test(label ?? '')) fail('No project label: run setup with one, or give it (lowercase letters, digits, ".", "_", "-").');
  return label;
}

// The account's private folder: ~/.config/ainoflow. AINOFLOW_KEY_DIR moves it, for tests.
export function keyDir(env = process.env) {
  return env.AINOFLOW_KEY_DIR || join(homedir(), '.config', 'ainoflow');
}
export const keyFilePath = (label) => join(keyDir(), `${label}.env`);
export const namesFilePath = (label) => join(keyDir(), `${label}.names`);

export function readKeyFile(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { return null; }
  const value = (name) => text.match(new RegExp(`^${name}=(\\S+)\\s*$`, 'm'))?.[1];
  const key = value('AINOFLOW_API_KEY');
  if (!key) return null;
  return { key, agentId: value('AINOFLOW_AGENT_ID'), agentName: value('AINOFLOW_AGENT_NAME') };
}

// Checks that the file can be written before a claim spends a link: a key is shown only once.
export function assertWritable(file) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const probe = `${file}.probe-${process.pid}`;
  writeFileSync(probe, '', { mode: 0o600, flag: 'wx' });
  rmSync(probe);
}

export function writePrivate(file, text) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.tmp-${process.pid}`;
  writeFileSync(temp, text, { mode: 0o600, flag: 'wx' });
  renameSync(temp, file);
  try { chmodSync(file, 0o600); } catch { /* Windows keeps the profile's own access rules */ }
}

export function writeKeyFile(file, { key, agentId, agentName }) {
  const lines = ['# Ainoflow key of this account. Never copy it to another account, a chat or a repository.',
    `AINOFLOW_API_KEY=${key}`, `AINOFLOW_AGENT_ID=${agentId}`];
  if (agentName) lines.push(`AINOFLOW_AGENT_NAME=${agentName}`);
  writePrivate(file, `${lines.join('\n')}\n`);
}

// The agent a request acts as: AINOFLOW_AGENT for a session of its own, else the agent the key was issued with.
export function agentOf(stored, env = process.env) {
  return env.AINOFLOW_AGENT || stored.agentId || stored.agentName;
}

// The stored key of a label, or a stop that says how to get one.
export function requireKey(label) {
  const stored = readKeyFile(keyFilePath(label));
  if (!stored) fail(`This account has no Ainoflow key for "${label}". The ainoflow-connect-project skill says how it gets one.`);
  return stored;
}

// REST base. Only https, or a loopback address for tests, so a key is never sent elsewhere.
export function apiBase(env = process.env) {
  const base = new URL(env.AINOFLOW_API_BASE ?? API_BASE);
  const loopback = base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
  if (base.protocol !== 'https:' && !loopback) fail('AINOFLOW_API_BASE must be an https address.');
  return base.origin;
}

// The text of a refusal, without anything the request carried.
export async function refusal(response) {
  let detail = '';
  try {
    const body = await response.json();
    detail = [body.code, body.title, body.detail, body.message].filter((part) => typeof part === 'string').join(' - ');
  } catch { /* no JSON body */ }
  return `${response.status}${detail ? ` ${detail.slice(0, 500)}` : ''}`;
}

// The listener of one agent: its lock (the listening process, touched every beat) and the record of the Claude Code
// session a person asked to listen, which the Stop hook keeps at it.
const safe = (id) => String(id).replace(/[^A-Za-z0-9._-]/g, '_');
export const LOCK_STALE_MS = 120_000;
export const lockPath = (label, agentId) => join(keyDir(), `${label}.${safe(agentId)}.watch.lock`);
export const listenerPath = (label, agentId) => join(keyDir(), `${label}.${safe(agentId)}.listener.json`);
const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
};
// The process that holds the lock and keeps it fresh, or 0.
export function lockHolder(path, self = process.pid) {
  try {
    const holder = Number(readFileSync(path, 'utf8'));
    const fresh = Date.now() - statSync(path).mtimeMs < LOCK_STALE_MS;
    return holder && holder !== self && fresh && alive(holder) ? holder : 0;
  } catch { return 0; }
}
