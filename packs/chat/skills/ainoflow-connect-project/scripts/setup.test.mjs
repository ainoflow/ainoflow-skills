import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const skill = dirname(dirname(fileURLToPath(import.meta.url)));
const key = 'akv1.example-secret-key';
const mcp = (area) => `https://mcp.example.test/mcp/v1/${area === 'storage' ? 'storage/json' : area}`;
const areas = ['storage', 'files', 'memory', 'inbox', 'messaging', 'guard'].map((area) => ({ area, mcp: mcp(area) }));

// A copy of this skill with the areas of a chosen pack, a project folder, a key folder and a whoami stand-in.
async function world({ packAreas = ['messaging'], level = 'write' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-setup-'));
  const copy = join(dir, 'skill');
  cpSync(skill, copy, { recursive: true });
  writeFileSync(join(copy, 'pack.json'), JSON.stringify({ areas: packAreas }));
  const project = join(dir, 'project');
  const keys = join(dir, 'keys');
  mkdirSync(project);
  mkdirSync(keys);
  writeFileSync(join(keys, 'demo.env'), `AINOFLOW_API_KEY=${key}\nAINOFLOW_AGENT_ID=agent-1\n`);
  const seen = [];
  const http = createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ agent: { id: 'agent-1' }, projects: [{ id: 'p', level, isHome: true }], areas }));
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const run = (args = ['demo']) => new Promise((resolve) => {
    const child = spawn(process.execPath, [join(copy, 'scripts', 'setup.mjs'), ...args], { cwd: project, env: { ...process.env, AINOFLOW_API_BASE: `http://127.0.0.1:${http.address().port}`, AINOFLOW_KEY_DIR: keys, AINOFLOW_LABEL: '', AINOFLOW_AGENT: '', AINOFLOW_PROJECT_DIR: '' } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
  const at = (...parts) => join(project, ...parts);
  return { seen, run, at, keys, copy, read: (...parts) => readFileSync(at(...parts), 'utf8'), done: () => { http.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('a fresh project gets the config, run.mjs, the card and settings for both tools, and no key', async () => {
  const w = await world();
  try {
    const result = await w.run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo' });
    assert.match(w.read('.ainoflow', 'run.mjs'), /ainoflow-connect-project: written by/);
    assert.match(w.read('.ainoflow', 'card.md'), /# Agent card of demo/);
    assert.deepEqual(JSON.parse(w.read('.mcp.json')), { mcpServers: { 'ainoflow-messaging': { type: 'http', url: mcp('messaging'), headersHelper: 'node .ainoflow/run.mjs headers' } } });
    const hook = JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse[0];
    assert.equal(hook.matcher, 'mcp__ainoflow-messaging__messaging_(send|create_channel)');
    assert.equal(hook.hooks[0].command, 'node "$CLAUDE_PROJECT_DIR/.ainoflow/run.mjs" outgoing || exit 2');
    assert.equal(w.read('.codex', 'config.toml'), `[mcp_servers.ainoflow-messaging]\nurl = "${mcp('messaging')}"\nhttp_headers_helper = "node .ainoflow/run.mjs headers"\n`);
    for (const file of ['.mcp.json', '.codex/config.toml', '.claude/settings.json', '.ainoflow/config.json']) assert.doesNotMatch(w.read(file), /akv1|example-secret/);
    assert.match(result.stdout, /to do: the private-name list/);
    assert.equal(w.seen[0].headers['x-agent'], 'agent-1');
  } finally { w.done(); }
});

test('existing settings are kept: same address under another name, a taken name, foreign hooks and servers', async () => {
  const w = await world({ packAreas: ['messaging', 'memory', 'storage'] });
  try {
    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { own: { command: 'x' }, 'ainoflow-data': { type: 'http', url: mcp('storage'), headersHelper: 'node scripts/own.mjs' }, 'ainoflow-memory': { url: 'https://elsewhere.test/mcp' } }, other: true }));
    mkdirSync(w.at('.claude'));
    writeFileSync(w.at('.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node guard.mjs' }] }] } }));
    mkdirSync(w.at('.codex'));
    writeFileSync(w.at('.codex', 'config.toml'), 'model = "x"\n[mcp_servers.ainoflow-memory]\nurl = "https://elsewhere.test/mcp"');
    const result = await w.run();
    assert.equal(result.status, 0, result.stderr);
    const servers = JSON.parse(w.read('.mcp.json'));
    assert.equal(servers.other, true);
    assert.deepEqual(servers.mcpServers.own, { command: 'x' });
    assert.equal(servers.mcpServers['ainoflow-data'].headersHelper, 'node scripts/own.mjs');
    assert.equal(servers.mcpServers['ainoflow-storage'], undefined);
    assert.equal(servers.mcpServers['ainoflow-memory'].url, 'https://elsewhere.test/mcp');
    assert.match(result.stdout, /skipped: .mcp.json has "ainoflow-memory" with another address/);
    const settings = JSON.parse(w.read('.claude', 'settings.json'));
    assert.deepEqual(settings.permissions, { allow: ['Bash(ls)'] });
    assert.equal(settings.hooks.PreToolUse.length, 2);
    const toml = w.read('.codex', 'config.toml');
    assert.ok(toml.startsWith('model = "x"\n[mcp_servers.ainoflow-memory]\nurl = "https://elsewhere.test/mcp"\n'));
    assert.match(toml, /\[mcp_servers\.ainoflow-messaging\]/);
    assert.match(toml, /\[mcp_servers\.ainoflow-storage\]/);
    assert.equal(toml.match(/\[mcp_servers\.ainoflow-memory\]/g).length, 1);
    const again = await w.run();
    assert.equal(again.status, 0, again.stderr);
    assert.equal(w.read('.codex', 'config.toml'), toml, 'a second run changes nothing');
    assert.equal(JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse.length, 2);
  } finally { w.done(); }
});

test('a chat key connects messaging only, even in the full pack', async () => {
  const w = await world({ packAreas: ['messaging', 'memory', 'storage', 'files', 'inbox'], level: 'chat' });
  try {
    const result = await w.run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(Object.keys(JSON.parse(w.read('.mcp.json')).mcpServers), ['ainoflow-messaging']);
    assert.match(result.stdout, /level chat, so only messaging/);
  } finally { w.done(); }
});

test('invalid JSON, another label or a server that holds a key stop or warn without changing files', async () => {
  const w = await world();
  try {
    writeFileSync(w.at('.mcp.json'), '{ not json');
    const broken = await w.run();
    assert.equal(broken.status, 1);
    assert.equal(w.read('.mcp.json'), '{ not json');
    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { m: { url: mcp('messaging'), headers: { Authorization: 'Bearer x' } } } }));
    const warned = await w.run();
    assert.match(warned.stdout, /warning: .mcp.json server "m" holds a key itself/);
    assert.equal(JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse[0].matcher, 'mcp__m__messaging_(send|create_channel)');
    const other = await w.run(['other']);
    assert.equal(other.status, 1);
    assert.match(other.stderr, /names the label "demo"/);
    assert.equal(existsSync(w.at('.ainoflow', 'card.md')), true);
  } finally { w.done(); }
});

test('--servers opt-in keeps the servers out of .mcp.json and Codex, remembers the choice, and warns about shared ones', async () => {
  const w = await world({ packAreas: ['messaging', 'memory'] });
  try {
    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { tool: { command: 'node' } } }));
    const result = await w.run(['demo', '--servers', 'opt-in']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(Object.keys(JSON.parse(w.read('.mcp.json')).mcpServers), ['tool'], '.mcp.json is not touched');
    const opt = JSON.parse(w.read('.ainoflow', 'mcp.json')).mcpServers;
    assert.deepEqual(Object.keys(opt), ['ainoflow-messaging', 'ainoflow-memory']);
    assert.equal(opt['ainoflow-messaging'].headersHelper, 'node .ainoflow/run.mjs headers');
    assert.equal(existsSync(w.at('.codex', 'config.toml')), false);
    assert.match(result.stdout, /no Codex servers are written/);
    assert.match(result.stdout, /claude --mcp-config \.ainoflow\/mcp\.json/);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo', servers: 'opt-in' });
    assert.equal(JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse.length, 1, 'the outgoing check is there for the session that opts in');

    const again = await w.run();
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /kept: \.ainoflow\/mcp\.json server "ainoflow-messaging"/);
    assert.deepEqual(Object.keys(JSON.parse(w.read('.mcp.json')).mcpServers), ['tool'], 'a rerun follows the remembered choice');

    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { old: { type: 'http', url: mcp('messaging') } } }));
    assert.match((await w.run()).stdout, /\.mcp\.json still gives every session "old"/);
    assert.equal((await w.run(['demo', '--servers', 'some'])).status, 1);

    const back = await w.run(['demo', '--servers', 'all']);
    assert.equal(back.status, 0, back.stderr);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo' });
  } finally { w.done(); }
});

test('a .mcp.json that setup alone filled is deleted, not left empty, when the servers become opt-in', async () => {
  const w = await world();
  try {
    assert.equal((await w.run()).status, 0);
    assert.equal(existsSync(w.at('.mcp.json')), true);
    const opt = await w.run(['demo', '--servers', 'opt-in']);
    assert.equal(opt.status, 0, opt.stderr);
    assert.equal(existsSync(w.at('.mcp.json')), false);
    assert.equal(existsSync(w.at('.codex', 'config.toml')), false);
    assert.deepEqual(Object.keys(JSON.parse(w.read('.ainoflow', 'mcp.json')).mcpServers), ['ainoflow-messaging']);
  } finally { w.done(); }
});

test('a change of mode moves only what setup wrote, both ways, and leaves other servers alone', async () => {
  const w = await world({ packAreas: ['messaging', 'memory'] });
  try {
    mkdirSync(w.at('.codex'));
    writeFileSync(w.at('.codex', 'config.toml'), 'model = "x"\n\n[mcp_servers.tool]\ncommand = "node"\n');
    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { tool: { command: 'node' }, mine: { type: 'http', url: mcp('memory'), headers: { 'X-Agent': 'a' } } } }));
    assert.equal((await w.run()).status, 0);
    assert.deepEqual(Object.keys(JSON.parse(w.read('.mcp.json')).mcpServers), ['tool', 'mine', 'ainoflow-messaging']);
    assert.match(w.read('.codex', 'config.toml'), /\[mcp_servers\.ainoflow-messaging\]/);

    const opt = await w.run(['demo', '--servers', 'opt-in']);
    assert.equal(opt.status, 0, opt.stderr);
    assert.match(opt.stdout, /removed from \.mcp\.json: "ainoflow-messaging", written by setup/);
    assert.match(opt.stdout, /removed from \.codex\/config\.toml: "ainoflow-memory", "ainoflow-messaging", written by setup/);
    assert.match(opt.stdout, /still gives every session "mine", which setup did not write/);
    assert.deepEqual(Object.keys(JSON.parse(w.read('.mcp.json')).mcpServers), ['tool', 'mine']);
    assert.equal(w.read('.codex', 'config.toml'), 'model = "x"\n\n[mcp_servers.tool]\ncommand = "node"\n');
    assert.deepEqual(Object.keys(JSON.parse(w.read('.ainoflow', 'mcp.json')).mcpServers), ['ainoflow-messaging', 'ainoflow-memory']);

    const back = await w.run(['demo', '--servers', 'all']);
    assert.equal(back.status, 0, back.stderr);
    assert.match(back.stdout, /removed from \.ainoflow\/mcp\.json: "ainoflow-messaging", "ainoflow-memory"/);
    assert.equal(existsSync(w.at('.ainoflow', 'mcp.json')), false, 'an opt-in file left empty is deleted');
    assert.deepEqual(Object.keys(JSON.parse(w.read('.mcp.json')).mcpServers), ['tool', 'mine', 'ainoflow-messaging']);
    assert.match(w.read('.codex', 'config.toml'), /^model = "x"\n\n\[mcp_servers\.tool\]\ncommand = "node"\n\n\[mcp_servers\.ainoflow-messaging\]\n[^[]+\n\[mcp_servers\.ainoflow-memory\]\n/);
    assert.match((await w.run()).stdout, /kept: \.mcp\.json server "ainoflow-messaging"/);
  } finally { w.done(); }
});

test('an older outgoing check is brought up to date instead of kept', async () => {
  const w = await world();
  try {
    mkdirSync(w.at('.claude'));
    writeFileSync(w.at('.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'mcp__ainoflow-messaging__messaging_(send|create_channel)', hooks: [{ type: 'command', command: 'node .ainoflow/run.mjs outgoing' }] }] } }));
    const result = await w.run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /updated the outgoing check/);
    const hooks = JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse;
    assert.equal(hooks.length, 1);
    assert.equal(hooks[0].hooks[0].command, 'node "$CLAUDE_PROJECT_DIR/.ainoflow/run.mjs" outgoing || exit 2');
  } finally { w.done(); }
});

// The hook command as Claude Code runs it, through a shell, from a subfolder of the project.
const bash = spawnSync('bash', ['-c', 'exit 0']).status === 0;
test('the hook blocks a private name from a subfolder, and blocks everything when the check cannot run', { skip: !bash && 'no bash' }, async () => {
  const w = await world();
  try {
    assert.equal((await w.run()).status, 0);
    cpSync(w.copy, w.at('.claude', 'skills', 'ainoflow-connect-project'), { recursive: true });
    writeFileSync(join(w.keys, 'demo.names'), 'North Star Bakery\n');
    mkdirSync(w.at('src', 'deep'), { recursive: true });
    const command = JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse[0].hooks[0].command;
    const call = (body) => JSON.stringify({ tool_name: 'mcp__ainoflow-messaging__messaging_send', tool_input: { body } });
    const hook = (input, cwd = w.at('src', 'deep')) => spawnSync('bash', ['-c', command], { cwd, input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: w.at(), AINOFLOW_KEY_DIR: w.keys, AINOFLOW_LABEL: '', AINOFLOW_PROJECT_DIR: '' } });
    const denied = hook(call('North Star Bakery wants a quote'));
    assert.equal(denied.status, 0, denied.stderr);
    assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, 'deny');
    const clean = hook(call('The release is ready'));
    assert.equal(clean.status, 0, clean.stderr);
    assert.equal(clean.stdout, '');
    rmSync(w.at('.ainoflow', 'config.json'));
    assert.equal(hook(call('The release is ready')).status, 2, 'no label blocks the call');
    rmSync(w.at('.claude', 'skills'), { recursive: true });
    assert.equal(hook(call('The release is ready')).status, 2, 'no installed skills block the call');
  } finally { w.done(); }
});
