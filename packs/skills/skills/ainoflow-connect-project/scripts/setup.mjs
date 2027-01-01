#!/usr/bin/env node
// Connects this project to Ainoflow after its key is stored: adds what is missing, and changes only what it wrote itself.
//   node setup.mjs [label] [--features <group,...> | all] [--servers all | opt-in | <group>=all|opt-in,...]
//                  [--mail <mail label> | --no-mail] [--dir <project root>] [--no-claude] [--no-codex]
// The groups of areas are the pack's (pack.json beside this folder); the addresses come from whoami, never from here.
//   Without --features every group the key's level allows is connected, and a group a later version adds joins at the
//   next setup. --features records a narrower choice, which later versions keep. A group marked ownKey (mail) connects
//   only with --mail, on a key of its own whose projects share none with the project key's.
// Writes, each only when missing:
//   .ainoflow/config.json    the label, and every choice above that differs from the default
//   .ainoflow/run.mjs        one fixed command for the installed scripts, whichever tool renders the skills
//   .ainoflow/card.md        the agent card, from the template
//   .mcp.json                Claude Code: the servers of the groups every session gets (mode all)
//   .ainoflow/mcp.json       the servers of the opt-in groups, for a session started with
//                            `claude --mcp-config .ainoflow/mcp.json`
//   .ainoflow/mail.mcp.json  the mail server, for a session started with
//                            `claude --strict-mcp-config --mcp-config .ainoflow/mail.mcp.json`, which loads nothing else
//   .claude/settings.json    Claude Code: the check of outgoing messages before messaging_send and messaging_create_channel
//   .codex/config.toml       Codex: the servers of the groups every session gets
// A server setup wrote (an Ainoflow address and a headers command of run.mjs) where the choices no longer put it is
// taken away there, and an older form of its outgoing check is brought up to date. Every other server, hook and line
// is left as it is.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { LABEL, fail, keyFilePath, namesFilePath, readKeyFile, whoami } from './keyfile.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    features: { type: 'string' }, servers: { type: 'string' }, mail: { type: 'string' }, 'no-mail': { type: 'boolean' },
    dir: { type: 'string' }, 'no-claude': { type: 'boolean' }, 'no-codex': { type: 'boolean' },
  },
});
const root = resolve(values.dir ?? process.env.AINOFLOW_PROJECT_DIR ?? process.cwd());
const at = (file) => join(root, ...file.split('/'));
const report = [];
const MARK = 'ainoflow-connect-project: written by';
const HELPER = 'node .ainoflow/run.mjs headers';
// The hook names run.mjs from the project root, so it works from a subfolder, and turns every failure into
// exit 2, the code with which Claude Code blocks the call: a check that cannot run never lets a message pass.
const CHECK = 'node "$CLAUDE_PROJECT_DIR/.ainoflow/run.mjs" outgoing || exit 2';
const OLD_CHECKS = ['node .ainoflow/run.mjs outgoing'];
const LEVELS = ['chat', 'read', 'write', 'admin'];
const MODES = ['all', 'opt-in'];
const FILE_OF = { all: '.mcp.json', 'opt-in': '.ainoflow/mcp.json' };
const MAIL_FILE = '.ainoflow/mail.mcp.json';

function writeText(file, text, what) {
  mkdirSync(dirname(at(file)), { recursive: true });
  writeFileSync(at(file), text);
  report.push(`${what}: ${file}`);
}
function readJson(file) {
  if (!existsSync(at(file))) return {};
  try { return JSON.parse(readFileSync(at(file), 'utf8')); } catch { fail(`${file} is not valid JSON. Nothing was changed; fix it and run setup again.`); }
}
const list = (text) => [...new Set(text.split(',').map((part) => part.trim()).filter(Boolean))];
const rank = (level) => LEVELS.indexOf(level);
const quoted = (names) => names.map((name) => `"${name}"`).join(', ');

// The groups of the pack, and the choices: given now, else kept in the config, else the default.
const groups = JSON.parse(readFileSync(join(here, '..', 'pack.json'), 'utf8')).groups;
const shared = Object.keys(groups).filter((group) => !groups[group].ownKey);
const config = readJson('.ainoflow/config.json');
const label = positionals[0] ?? config.label;
if (!LABEL.test(label ?? '')) fail('Give the project label: lowercase letters, digits, ".", "_" or "-", such as the repository name.');
if (config.label && config.label !== label) fail(`.ainoflow/config.json names the label "${config.label}". Change it there by hand if that is intended.`);
const next = { ...config, label };
if (values.features !== undefined) {
  if (values.features === 'all') delete next.features;
  else {
    const chosen = list(values.features);
    const own = chosen.filter((group) => groups[group]?.ownKey);
    if (!chosen.length || chosen.some((group) => !shared.includes(group))) {
      fail(`--features takes groups of this pack, ${shared.join(', ')}, or "all".${own.length ? ` ${own.join(', ')} connects only on a key of its own: --mail <label>.` : ''}`);
    }
    next.features = chosen;
  }
}
if (values.servers !== undefined) {
  if (MODES.includes(values.servers)) {
    if (values.servers === 'all') delete next.servers; else next.servers = values.servers;
  } else {
    const modes = {};
    for (const part of list(values.servers)) {
      const [group, mode, extra] = part.split('=');
      if (!shared.includes(group) || !MODES.includes(mode) || extra !== undefined) {
        fail(`--servers is "all", "opt-in", or a mode per group such as chat=opt-in,data=all (groups: ${shared.join(', ')}).`);
      }
      modes[group] = mode;
    }
    if (Object.values(modes).every((mode) => mode === 'all')) delete next.servers; else next.servers = modes;
  }
}
if (values.mail !== undefined && values['no-mail']) fail('Give --mail <label> or --no-mail, not both.');
if (values.mail !== undefined) {
  if (!groups.mail) fail('This pack has no mail group.');
  if (!LABEL.test(values.mail)) fail('--mail names the label of the mail key, such as <label>-mail.');
  if (values.mail === label) fail('Mail needs a key of its own under another label, such as <label>-mail: a session that reads mail never holds the project key.');
  next.mail = { label: values.mail };
}
if (values['no-mail']) delete next.mail;
const modeOf = (group) => (typeof next.servers === 'object' ? next.servers[group] ?? 'all' : next.servers ?? 'all');

const runPath = '.ainoflow/run.mjs';
const run = readFileSync(join(here, 'project-run.mjs'), 'utf8');
if (!existsSync(at(runPath))) writeText(runPath, run, 'added');
else if (readFileSync(at(runPath), 'utf8') !== run) {
  if (readFileSync(at(runPath), 'utf8').includes(MARK)) writeText(runPath, run, 'updated');
  else report.push('kept: .ainoflow/run.mjs is not the one setup writes; compare it with scripts/project-run.mjs');
}
if (!existsSync(at('.ainoflow/card.md'))) {
  writeText('.ainoflow/card.md', readFileSync(join(here, '..', 'templates', 'agent-card.md'), 'utf8').replaceAll('<project>', label), 'added, to be filled with the owner');
}

// Which groups the project key reaches, at which addresses.
const stored = readKeyFile(keyFilePath(label));
if (!stored) fail(`This account has no Ainoflow key for "${label}" yet: claim a project link first (claim.mjs). ${report.join('; ')}`);
const me = await whoami(stored);
const level = me.projects?.find((project) => project.isHome)?.level;
const chosen = next.features ?? shared;
const connected = chosen.filter((group) => rank(level) >= rank(groups[group].level ?? 'chat'));
const tooLow = chosen.filter((group) => !connected.includes(group));
if (!connected.length) fail(`The key of "${label}" is at level ${level}, which none of the chosen groups (${chosen.join(', ')}) allows.`);
const areaOf = (who, area) => who.areas?.find((entry) => entry.area === area);
const want = { all: [], 'opt-in': [] };
for (const group of connected) {
  for (const area of groups[group].areas) {
    const entry = areaOf(me, area);
    if (entry?.mcp) want[modeOf(group)].push(entry);
    else report.push(`note: whoami names no address for ${area}, so it is not connected`);
  }
}

// Mail: a key of its own, whose projects share none with the project key's, and a file no other session loads.
let mail = null;
if (next.mail) {
  const mailStored = readKeyFile(keyFilePath(next.mail.label));
  if (!mailStored) fail(`This account has no key for the mail label "${next.mail.label}": claim the mailbox project's link with claim.mjs ${next.mail.label} first.`);
  const mailMe = await whoami(mailStored);
  const reach = new Set((me.projects ?? []).map((project) => project.id));
  const overlap = (mailMe.projects ?? []).filter((project) => reach.has(project.id));
  if (overlap.length || (mailMe.kid && mailMe.kid === me.kid)) {
    fail(`The key of "${next.mail.label}" reaches ${overlap.map((project) => project.name ?? project.id).join(', ') || 'the project key\'s projects'} too. Mail needs a key of an Ainoflow project that holds only the mailbox, so that a session reading mail never reaches the project's data. Nothing was changed.`);
  }
  const mailLevel = mailMe.projects?.find((project) => project.isHome)?.level;
  if (rank(mailLevel) < rank(groups.mail.level ?? 'chat')) fail(`The key of "${next.mail.label}" is at level ${mailLevel}; mail needs ${groups.mail.level}.`);
  mail = { label: next.mail.label, entries: groups.mail.areas.map((area) => areaOf(mailMe, area)).filter((entry) => entry?.mcp), known: (mailMe.areas ?? []).map((entry) => entry.mcp) };
}

if (JSON.stringify(next) !== JSON.stringify(config)) writeText('.ainoflow/config.json', `${JSON.stringify(next, null, 2)}\n`, config.label ? 'updated' : 'added');

// Every Ainoflow address either key knows: a server of setup's at one of them is recognised wherever it is.
const known = new Set([...(me.areas ?? []).map((entry) => entry.mcp), ...(mail?.known ?? [])].filter(Boolean));
const oursAt = (helper) => (server) => known.has(server?.url) && (helper ? server?.headersHelper === helper : String(server?.headersHelper ?? '').startsWith(`${HELPER} `));

// Brings one server file to exactly the wanted servers of setup's, next to whatever else it holds.
let messagingName = 'ainoflow-messaging';
function syncJson(file, entries, helper, ours) {
  const data = readJson(file);
  data.mcpServers ??= {};
  const wanted = new Set(entries.map((entry) => entry.mcp));
  const removed = Object.entries(data.mcpServers).filter(([, server]) => ours(server) && !(wanted.has(server.url) && server.headersHelper === helper)).map(([name]) => name);
  for (const name of removed) delete data.mcpServers[name];
  let changed = removed.length > 0;
  for (const { area, mcp: url } of entries) {
    const name = `ainoflow-${area}`;
    const same = Object.entries(data.mcpServers).find(([, server]) => server?.url === url);
    if (same) {
      if (area === 'messaging') messagingName = same[0];
      if (same[1].headers?.Authorization || same[1].headers?.authorization) report.push(`warning: ${file} server "${same[0]}" holds a key itself; replace its headers with "headersHelper": "${helper}"`);
      else report.push(`kept: ${file} server "${same[0]}" for ${area}`);
    } else if (data.mcpServers[name]) {
      report.push(`skipped: ${file} has "${name}" with another address; ${area} is not connected there`);
    } else {
      data.mcpServers[name] = { type: 'http', url, headersHelper: helper };
      if (area === 'messaging') messagingName = name;
      changed = true;
      report.push(`added: ${file} server "${name}"`);
    }
  }
  if (removed.length) report.push(`removed from ${file}: ${quoted(removed)}, written by setup, which the chosen groups and modes no longer put there`);
  if (!changed) return;
  // A file left holding nothing but an empty server list is deleted, whoever made it: it configured nothing.
  if (!Object.keys(data.mcpServers).length && Object.keys(data).length === 1) { if (existsSync(at(file))) rmSync(at(file)); }
  else { mkdirSync(dirname(at(file)), { recursive: true }); writeFileSync(at(file), `${JSON.stringify(data, null, 2)}\n`); }
}

if (!values['no-claude']) {
  for (const mode of MODES) syncJson(FILE_OF[mode], want[mode], HELPER, oursAt(HELPER));
  syncJson(MAIL_FILE, mail?.entries ?? [], mail ? `${HELPER} ${mail.label}` : '', oursAt(null));
  const foreign = Object.entries(readJson('.mcp.json').mcpServers ?? {}).filter(([, server]) => want['opt-in'].some((entry) => entry.mcp === server?.url) && !oursAt(HELPER)(server));
  if (foreign.length) report.push(`warning: .mcp.json still gives every session ${quoted(foreign.map(([name]) => name))}, which setup did not write; remove them there to keep those servers opt-in`);

  const settings = readJson('.claude/settings.json');
  const matcher = `mcp__${messagingName}__messaging_(send|create_channel)`;
  const hooks = ((settings.hooks ??= {}).PreToolUse ??= []);
  const checks = hooks.flatMap((entry) => entry?.hooks ?? []).filter((hook) => hook?.command === CHECK || OLD_CHECKS.includes(hook?.command));
  if (!checks.length) {
    hooks.push({ matcher, hooks: [{ type: 'command', command: CHECK }] });
    writeText('.claude/settings.json', `${JSON.stringify(settings, null, 2)}\n`, 'added the outgoing check to');
  } else if (checks.some((hook) => hook.command !== CHECK)) {
    for (const hook of checks) hook.command = CHECK;
    writeText('.claude/settings.json', `${JSON.stringify(settings, null, 2)}\n`, 'updated the outgoing check in');
  } else report.push('kept: .claude/settings.json outgoing check');
}

// Codex: .codex/config.toml is loaded by every Codex session, so it gets only the groups of mode all. Blocks are
// appended, and a block setup wrote is taken away exactly as it was written.
if (!values['no-codex']) {
  const file = '.codex/config.toml';
  let text = existsSync(at(file)) ? readFileSync(at(file), 'utf8') : '';
  const before = text;
  const wanted = new Set(want.all.map((entry) => entry.mcp));
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const removed = [];
  for (const url of known) {
    if (wanted.has(url)) continue;
    const block = new RegExp(`(?:\\r?\\n)?\\[mcp_servers\\.(ainoflow-[a-z]+)\\]\\r?\\nurl = "${escape(url)}"\\r?\\nhttp_headers_helper = "${escape(HELPER)}"\\r?\\n?`);
    const match = text.match(block);
    if (match) { removed.push(match[1]); text = text.replace(block, '\n'); }
  }
  if (removed.length) {
    text = text.replace(/^\s+/, '').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '\n');
    report.push(`removed from ${file}: ${quoted(removed)}, written by setup, which the chosen groups and modes no longer put there`);
  }
  if (!text.trim()) text = '';
  for (const { area, mcp: url } of want.all) {
    const name = `ainoflow-${area}`;
    if (text.includes(`"${url}"`)) report.push(`kept: ${file} server for ${area}`);
    else if (new RegExp(`^\\[mcp_servers\\.("?)${name}\\1\\]`, 'm').test(text)) report.push(`skipped: ${file} has "${name}" with another address`);
    else {
      text += `${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}[mcp_servers.${name}]\nurl = "${url}"\nhttp_headers_helper = "${HELPER}"\n`;
      report.push(`added: ${file} server "${name}"`);
    }
  }
  if (text !== before) {
    if (text.trim()) { mkdirSync(dirname(at(file)), { recursive: true }); writeFileSync(at(file), text); } else rmSync(at(file));
  }
  if (want['opt-in'].length || mail) report.push('note: Codex gets no servers of opt-in groups or of mail, since every Codex session of the project would load them');
  if (want.all.length && spawnSync('git', ['check-ignore', '-q', file], { cwd: root }).status === 0) report.push(`note: Git ignores ${file} here, so run setup again in every new clone; it only adds`);
}

// What is connected, and what else could be.
const how = connected.map((group) => `${group} (${modeOf(group) === 'all' ? 'every session' : 'opt-in'})`).join(', ');
report.push(next.features
  ? `groups: ${how}, as chosen with --features; "--features all" follows the pack`
  : `groups: ${how}, all the key allows; narrow them with --features ${connected.join(',')}`);
if (tooLow.length) report.push(`not connected: ${tooLow.join(', ')}, which needs a key above level ${level}`);
const more = shared.filter((group) => !chosen.includes(group) && rank(level) >= rank(groups[group].level ?? 'chat'));
if (more.length) report.push(`the key also allows: ${more.join(', ')} (--features ${[...chosen, ...more].join(',')})`);
if (groups.mail) report.push(mail ? `mail: the key of "${mail.label}", in ${MAIL_FILE}` : 'mail: not connected; it connects only on a key of its own, with --mail <label>');
if (!existsSync(namesFilePath(label))) report.push(`to do: the private-name list ${namesFilePath(label)}, or outgoing.mjs --names-none; until then no message passes the check`);
if (want.all.length) report.push('next: restart the session from the project root so the servers load. Claude Code asks once to approve the project servers; Codex reads .codex/config.toml only in a trusted project.');
if (want['opt-in'].length) report.push('next: start the session that works through the opt-in groups from the project root with `claude --mcp-config .ainoflow/mcp.json`; a request to it goes before the flag, `claude "<request>" --mcp-config .ainoflow/mcp.json`.');
if (mail) report.push(`next: start the one session that handles mail with \`claude --strict-mcp-config --mcp-config ${MAIL_FILE}\`; it loads no other server.`);
console.log(report.join('\n'));
