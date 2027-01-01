#!/usr/bin/env node
// Connects this project to Ainoflow after its key is stored: adds what is missing and changes nothing that exists.
//   node setup.mjs [label] [--servers all|opt-in] [--dir <project root>] [--no-claude] [--no-codex]
// Writes, each only when missing:
//   .ainoflow/config.json   the project's label, which names its key file, and which sessions get the servers
//   .ainoflow/run.mjs       one fixed command for the installed scripts, whichever tool renders the skills
//   .ainoflow/card.md       the agent card, from the template
//   .mcp.json               Claude Code: one server per area, headers from run.mjs; every session of the project loads it
//   .ainoflow/mcp.json      the same servers instead, with --servers opt-in: only a session started with
//                           `claude --mcp-config .ainoflow/mcp.json` loads them, so automated runs never do
// A server setup wrote in the place the mode does not use (same address and the headers command of run.mjs) is
// taken away there; every other server, hook and line is left as it is.
//   .claude/settings.json   Claude Code: the check of outgoing messages before messaging_send and messaging_create_channel;
//                           an older form of that check setup wrote is brought up to date
//   .codex/config.toml      Codex: the same servers
// The areas come from the pack (pack.json beside this folder) and the addresses from whoami, never from this file.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { LABEL, fail, keyFilePath, namesFilePath, readKeyFile, whoami } from './keyfile.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { servers: { type: 'string' }, dir: { type: 'string' }, 'no-claude': { type: 'boolean' }, 'no-codex': { type: 'boolean' } },
});
const root = resolve(values.dir ?? process.env.AINOFLOW_PROJECT_DIR ?? process.cwd());
const at = (...parts) => join(root, ...parts);
const report = [];
const MARK = 'ainoflow-connect-project: written by';
const HELPER = 'node .ainoflow/run.mjs headers';
// The hook names run.mjs from the project root, so it works from a subfolder, and turns every failure into
// exit 2, the code with which Claude Code blocks the call: a check that cannot run never lets a message pass.
const CHECK = 'node "$CLAUDE_PROJECT_DIR/.ainoflow/run.mjs" outgoing || exit 2';
const OLD_CHECKS = ['node .ainoflow/run.mjs outgoing'];

function writeText(path, text, what) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  report.push(`${what}: ${path.slice(root.length + 1).replaceAll('\\', '/')}`);
}
function readJson(path) {
  if (!existsSync(path)) return {};
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { fail(`${path} is not valid JSON. Nothing was changed; fix it and run setup again.`); }
}

// The label: the project's own, or the one given for the first setup.
const configPath = at('.ainoflow', 'config.json');
const config = readJson(configPath);
const label = positionals[0] ?? config.label;
if (!LABEL.test(label ?? '')) fail('Give the project label: lowercase letters, digits, ".", "_" or "-", such as the repository name.');
if (config.label && config.label !== label) fail(`.ainoflow/config.json names the label "${config.label}". Change it there by hand if that is intended.`);
// Which sessions get the servers: every session (all), or only those started with the opt-in file. Kept in the config.
if (values.servers && !['all', 'opt-in'].includes(values.servers)) fail('--servers is "all" (every session of the project) or "opt-in" (only a session started with the opt-in file).');
const servers = values.servers ?? config.servers ?? 'all';
if (!config.label || (config.servers ?? 'all') !== servers) {
  const next = { ...config, label };
  if (servers === 'all') delete next.servers; else next.servers = servers;
  writeText(configPath, `${JSON.stringify(next, null, 2)}\n`, config.label ? 'updated' : 'added');
}
const optIn = servers === 'opt-in';
const mcpFile = optIn ? join('.ainoflow', 'mcp.json') : '.mcp.json';
const mcpShown = mcpFile.replaceAll('\\', '/');

const runPath = at('.ainoflow', 'run.mjs');
const run = readFileSync(join(here, 'project-run.mjs'), 'utf8');
if (!existsSync(runPath)) writeText(runPath, run, 'added');
else if (readFileSync(runPath, 'utf8') !== run) {
  if (readFileSync(runPath, 'utf8').includes(MARK)) writeText(runPath, run, 'updated');
  else report.push('kept: .ainoflow/run.mjs is not the one setup writes; compare it with scripts/project-run.mjs');
}

const cardPath = at('.ainoflow', 'card.md');
if (!existsSync(cardPath)) writeText(cardPath, readFileSync(join(here, '..', 'templates', 'agent-card.md'), 'utf8').replaceAll('<project>', label), 'added, to be filled with the owner');

// Which areas, at which addresses. A key at level chat reaches messaging only.
const stored = readKeyFile(keyFilePath(label));
if (!stored) fail(`This account has no Ainoflow key for "${label}" yet: claim a project link first (claim.mjs). ${report.join('; ')}`);
const me = await whoami(stored);
const level = me.projects?.find((project) => project.isHome)?.level;
let wanted = JSON.parse(readFileSync(join(here, '..', 'pack.json'), 'utf8')).areas;
if (level === 'chat' && wanted.some((area) => area !== 'messaging')) {
  wanted = ['messaging'];
  report.push('note: the key is at level chat, so only messaging is connected');
}
const areas = wanted.map((area) => me.areas?.find((entry) => entry.area === area)).filter(Boolean);
if (!areas.length) fail('whoami named none of the areas of this pack.');

// Every address the key knows, so that a server setup wrote for an area the pack no longer connects is found too.
const known = (me.areas ?? []).map((entry) => entry.mcp).filter(Boolean);
const shownPath = (file) => file.replaceAll('\\', '/');
function dropOurs(file) {
  const path = at(file);
  if (!existsSync(path)) return;
  const data = readJson(path);
  const names = Object.entries(data.mcpServers ?? {}).filter(([, server]) => known.includes(server?.url) && server?.headersHelper === HELPER).map(([name]) => name);
  if (!names.length) return;
  for (const name of names) delete data.mcpServers[name];
  // A file left holding nothing but an empty server list is deleted, whoever made it: it configured nothing.
  if (!Object.keys(data.mcpServers).length && Object.keys(data).length === 1) rmSync(path);
  else writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
  report.push(`removed from ${shownPath(file)}: ${names.map((name) => `"${name}"`).join(', ')}, written by setup, since the servers are now ${servers === 'opt-in' ? 'opt-in' : 'for every session'}`);
}

// Claude Code: the servers, in .mcp.json or the opt-in file, and the outgoing check.
let messagingName = 'ainoflow-messaging';
if (!values['no-claude']) {
  const path = at(mcpFile);
  const mcp = readJson(path);
  mcp.mcpServers ??= {};
  let changed = false;
  for (const { area, mcp: url } of areas) {
    const name = `ainoflow-${area}`;
    const same = Object.entries(mcp.mcpServers).find(([, server]) => server?.url === url);
    if (same) {
      if (area === 'messaging') messagingName = same[0];
      if (same[1].headers?.Authorization || same[1].headers?.authorization) report.push(`warning: ${mcpShown} server "${same[0]}" holds a key itself; replace its headers with "headersHelper": "${HELPER}"`);
      else report.push(`kept: ${mcpShown} server "${same[0]}" for ${area}`);
    } else if (mcp.mcpServers[name]) {
      report.push(`skipped: ${mcpShown} has "${name}" with another address; ${area} is not connected`);
    } else {
      mcp.mcpServers[name] = { type: 'http', url, headersHelper: HELPER };
      changed = true;
      report.push(`added: ${mcpShown} server "${name}"`);
    }
  }
  if (changed) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `${JSON.stringify(mcp, null, 2)}\n`); }
  dropOurs(optIn ? '.mcp.json' : join('.ainoflow', 'mcp.json'));
  if (optIn) {
    const shared = Object.entries(readJson(at('.mcp.json')).mcpServers ?? {}).filter(([, server]) => known.includes(server?.url));
    if (shared.length) report.push(`warning: .mcp.json still gives every session ${shared.map(([name]) => `"${name}"`).join(', ')}, which setup did not write; remove them there to keep the servers opt-in`);
  }

  const settingsPath = at('.claude', 'settings.json');
  const settings = readJson(settingsPath);
  const matcher = `mcp__${messagingName}__messaging_(send|create_channel)`;
  const hooks = ((settings.hooks ??= {}).PreToolUse ??= []);
  const ours = hooks.flatMap((entry) => entry?.hooks ?? []).filter((hook) => hook?.command === CHECK || OLD_CHECKS.includes(hook?.command));
  if (!ours.length) {
    hooks.push({ matcher, hooks: [{ type: 'command', command: CHECK }] });
    writeText(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'added the outgoing check to');
  } else if (ours.some((hook) => hook.command !== CHECK)) {
    for (const hook of ours) hook.command = CHECK;
    writeText(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'updated the outgoing check in');
  } else report.push('kept: .claude/settings.json outgoing check');
}

// Codex: .codex/config.toml, appended to and never rewritten. It is loaded by every Codex session, so opt-in writes
// none, and takes away the blocks setup wrote there, exactly as it wrote them.
if (optIn && !values['no-codex']) {
  const path = at('.codex', 'config.toml');
  if (existsSync(path)) {
    let text = readFileSync(path, 'utf8');
    const removed = [];
    for (const url of known) {
      const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const block = new RegExp(`(?:\\r?\\n)?\\[mcp_servers\\.(ainoflow-[a-z]+)\\]\\r?\\nurl = "${escape(url)}"\\r?\\nhttp_headers_helper = "${escape(HELPER)}"\\r?\\n?`);
      const match = text.match(block);
      if (match) { removed.push(match[1]); text = text.replace(block, '\n'); }
    }
    if (removed.length) {
      text = text.replace(/^\s+/, '').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '\n');
      if (text.trim()) writeFileSync(path, text); else rmSync(path);
      report.push(`removed from .codex/config.toml: ${removed.map((name) => `"${name}"`).join(', ')}, written by setup, since the servers are now opt-in`);
    }
  }
  report.push('note: with --servers opt-in no Codex servers are written, since every Codex session of the project would load them');
}
if (!values['no-codex'] && !optIn) {
  const path = at('.codex', 'config.toml');
  let text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const before = text;
  for (const { area, mcp: url } of areas) {
    const name = `ainoflow-${area}`;
    if (text.includes(`"${url}"`)) report.push(`kept: .codex/config.toml server for ${area}`);
    else if (new RegExp(`^\\[mcp_servers\\.("?)${name}\\1\\]`, 'm').test(text)) report.push(`skipped: .codex/config.toml has "${name}" with another address`);
    else {
      text += `${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}[mcp_servers.${name}]\nurl = "${url}"\nhttp_headers_helper = "${HELPER}"\n`;
      report.push(`added: .codex/config.toml server "${name}"`);
    }
  }
  if (text !== before) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); }
  const ignored = spawnSync('git', ['check-ignore', '-q', '.codex/config.toml'], { cwd: root });
  if (ignored.status === 0) report.push('note: Git ignores .codex/config.toml here, so run setup again in every new clone; it only adds');
}

if (!existsSync(namesFilePath(label))) report.push(`to do: the private-name list ${namesFilePath(label)}, or outgoing.mjs --names-none; until then no message passes the check`);
report.push(optIn
  ? 'next: start the session that talks through Ainoflow from the project root with `claude --mcp-config .ainoflow/mcp.json`; a request to it goes before the flag, `claude "<request>" --mcp-config .ainoflow/mcp.json`. Other sessions do not load these servers.'
  : 'next: restart the session from the project root so the servers load. Claude Code asks once to approve the project servers; Codex reads .codex/config.toml only in a trusted project.');
console.log(report.join('\n'));
