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
const mailKey = 'akv1.example-inbox-key';
const mcp = (area) => `https://mcp.example.test/mcp/v1/${area === 'storage' ? 'storage/json' : area}`;
const areas = ['storage', 'files', 'memory', 'inbox', 'messaging', 'guard'].map((area) => ({ area, mcp: mcp(area) }));
const HELPER = 'node .ainoflow/run.mjs headers';
const CHAT = { chat: { areas: ['messaging'], level: 'chat' } };
const SMALL = { chat: { areas: ['messaging'], level: 'chat' }, data: { areas: ['memory'], level: 'read' } };
const PACK = JSON.parse(readFileSync(join(skill, 'pack.json'), 'utf8')).groups;
const servers = (w, file) => Object.keys(JSON.parse(w.read(file)).mcpServers);

// A copy of this skill with chosen groups, a project folder, a key folder and a whoami stand-in that answers each key.
async function world({ groups = CHAT, level = 'write' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-setup-'));
  const copy = join(dir, 'skill');
  cpSync(skill, copy, { recursive: true });
  writeFileSync(join(copy, 'pack.json'), JSON.stringify({ groups }));
  const project = join(dir, 'project');
  const keys = join(dir, 'keys');
  mkdirSync(project);
  mkdirSync(keys);
  writeFileSync(join(keys, 'demo.env'), `AINOFLOW_API_KEY=${key}\nAINOFLOW_AGENT_ID=agent-1\n`);
  const answers = { [`Bearer ${key}`]: { kid: 'kid-main', agent: { id: 'agent-1' }, projects: [{ id: 'p', name: 'Demo', level, isHome: true }], areas } };
  const seen = [];
  const http = createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    const answer = answers[req.headers.authorization];
    res.writeHead(answer ? 200 : 401, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer ?? { title: 'unknown key' }));
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const run = (args = ['demo']) => new Promise((resolve) => {
    const child = spawn(process.execPath, [join(copy, 'scripts', 'setup.mjs'), ...args], { cwd: project, env: { ...process.env, AINOFLOW_API_BASE: `http://127.0.0.1:${http.address().port}`, AINOFLOW_KEY_DIR: keys, AINOFLOW_LABEL: '', AINOFLOW_AGENT: '', AINOFLOW_PROJECT_DIR: '' } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
  // An inbox key of this account, whose projects the test chooses.
  const mailbox = (label, projects = [{ id: 'm', name: 'Mailbox', level: 'read', isHome: true }]) => {
    writeFileSync(join(keys, `${label}.env`), `AINOFLOW_API_KEY=${mailKey}\nAINOFLOW_AGENT_ID=agent-m\n`);
    answers[`Bearer ${mailKey}`] = { kid: 'kid-inbox', agent: { id: 'agent-m' }, projects, areas };
  };
  const at = (...parts) => join(project, ...parts);
  return { seen, run, at, keys, copy, mailbox, read: (...parts) => readFileSync(at(...parts), 'utf8'), done: () => { http.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('a fresh project gets the config, run.mjs, the card and settings for both tools, and no key', async () => {
  const w = await world();
  try {
    const result = await w.run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo' });
    assert.match(w.read('.ainoflow', 'run.mjs'), /ainoflow-connect-project: written by/);
    assert.match(w.read('.ainoflow', 'card.md'), /# Agent card of demo/);
    assert.deepEqual(JSON.parse(w.read('.mcp.json')), { mcpServers: { 'ainoflow-messaging': { type: 'http', url: mcp('messaging'), headersHelper: HELPER } } });
    const hook = JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse[0];
    assert.equal(hook.matcher, 'mcp__ainoflow-messaging__messaging_(send|create_channel)');
    assert.equal(hook.hooks[0].command, 'node "$CLAUDE_PROJECT_DIR/.ainoflow/run.mjs" outgoing || exit 2');
    assert.deepEqual(JSON.parse(w.read('.claude', 'settings.json')).hooks.Stop, [{ hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/.ainoflow/run.mjs" listening || true' }] }]);
    assert.match((await w.run()).stdout, /kept: \.claude\/settings\.json listening check/);
    assert.equal(JSON.parse(w.read('.claude', 'settings.json')).hooks.Stop.length, 1, 'a second run adds no second listening check');
    assert.equal(w.read('.codex', 'config.toml'), `[mcp_servers.ainoflow-messaging]\nurl = "${mcp('messaging')}"\nhttp_headers_helper = "${HELPER}"\n`);
    for (const file of ['.mcp.json', '.codex/config.toml', '.claude/settings.json', '.ainoflow/config.json']) assert.doesNotMatch(w.read(file), /akv1|example-secret/);
    assert.match(result.stdout, /groups: chat \(every session\), all the key allows/);
    assert.match(result.stdout, /to do: the private-name list/);
    assert.equal(w.seen[0].headers['x-agent'], 'agent-1');
  } finally { w.done(); }
});

test('existing settings are kept: same address under another name, a taken name, foreign hooks and servers', async () => {
  const w = await world({ groups: { chat: { areas: ['messaging'] }, data: { areas: ['memory', 'storage'], level: 'read' } } });
  try {
    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { own: { command: 'x' }, 'ainoflow-data': { type: 'http', url: mcp('storage'), headersHelper: 'node scripts/own.mjs' }, 'ainoflow-memory': { url: 'https://elsewhere.test/mcp' } }, other: true }));
    mkdirSync(w.at('.claude'));
    writeFileSync(w.at('.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node guard.mjs' }] }] } }));
    mkdirSync(w.at('.codex'));
    writeFileSync(w.at('.codex', 'config.toml'), 'model = "x"\n[mcp_servers.ainoflow-memory]\nurl = "https://elsewhere.test/mcp"');
    const result = await w.run();
    assert.equal(result.status, 0, result.stderr);
    const json = JSON.parse(w.read('.mcp.json'));
    assert.equal(json.other, true);
    assert.deepEqual(json.mcpServers.own, { command: 'x' });
    assert.equal(json.mcpServers['ainoflow-data'].headersHelper, 'node scripts/own.mjs');
    assert.equal(json.mcpServers['ainoflow-storage'], undefined);
    assert.equal(json.mcpServers['ainoflow-memory'].url, 'https://elsewhere.test/mcp');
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

test('without --features every group the key allows is connected, and a chat key gets chat only', async () => {
  const full = await world({ groups: PACK });
  try {
    const result = await full.run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(servers(full, '.mcp.json'), ['ainoflow-messaging', 'ainoflow-memory', 'ainoflow-storage', 'ainoflow-files']);
    assert.doesNotMatch(full.read('.codex', 'config.toml'), /inbox/);
    assert.match(result.stdout, /groups: chat \(every session\), data \(every session\), all the key allows; narrow them with --features chat,data/);
    assert.match(result.stdout, /inbox: not connected; it connects only on a key of its own, with --inbox <label>/);
  } finally { full.done(); }
  const chat = await world({ groups: PACK, level: 'chat' });
  try {
    const result = await chat.run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(servers(chat, '.mcp.json'), ['ainoflow-messaging']);
    assert.match(result.stdout, /not connected: data, which needs a key above level chat/);
    assert.equal((await chat.run(['demo', '--features', 'data'])).status, 1, 'no chosen group the key allows');
  } finally { chat.done(); }
});

test('--features records a narrower choice, takes away what setup wrote for the rest, and "all" returns to the pack', async () => {
  const w = await world({ groups: PACK });
  try {
    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { tool: { command: 'node' }, 'ainoflow-inbox': { type: 'http', url: mcp('inbox'), headersHelper: HELPER } } }));
    assert.equal((await w.run()).status, 0);
    assert.equal(JSON.parse(w.read('.mcp.json')).mcpServers['ainoflow-inbox'], undefined, 'the inbox on the project key, written by an older setup, is taken away');
    const narrow = await w.run(['demo', '--features', 'chat']);
    assert.equal(narrow.status, 0, narrow.stderr);
    assert.deepEqual(servers(w, '.mcp.json'), ['tool', 'ainoflow-messaging']);
    assert.match(narrow.stdout, /removed from \.mcp\.json: "ainoflow-memory", "ainoflow-storage", "ainoflow-files", written by setup/);
    assert.match(narrow.stdout, /removed from \.codex\/config\.toml: .*"ainoflow-memory"/);
    assert.doesNotMatch(w.read('.codex', 'config.toml'), /memory|storage|files/);
    assert.match(narrow.stdout, /groups: chat \(every session\), as chosen with --features/);
    assert.match(narrow.stdout, /the key also allows: data \(--features chat,data\)/);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo', features: ['chat'] });
    assert.deepEqual(servers(w, '.mcp.json'), ['tool', 'ainoflow-messaging']);
    assert.match((await w.run()).stdout, /as chosen with --features/, 'a rerun keeps the choice');

    for (const bad of ['inbox', 'chat,nothing', '']) {
      const refused = await w.run(['demo', '--features', bad]);
      assert.equal(refused.status, 1, bad);
    }
    assert.match((await w.run(['demo', '--features', 'inbox'])).stderr, /inbox connects only on a key of its own: --inbox <label>/);

    const all = await w.run(['demo', '--features', 'all']);
    assert.equal(all.status, 0, all.stderr);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo' });
    assert.deepEqual(servers(w, '.mcp.json'), ['tool', 'ainoflow-messaging', 'ainoflow-memory', 'ainoflow-storage', 'ainoflow-files']);
  } finally { w.done(); }
});

test('--servers sets a mode per group: data for every session, chat only for the session that opts in', async () => {
  const w = await world({ groups: SMALL });
  try {
    const result = await w.run(['demo', '--servers', 'chat=opt-in']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(servers(w, '.mcp.json'), ['ainoflow-memory']);
    assert.deepEqual(servers(w, '.ainoflow/mcp.json'), ['ainoflow-messaging']);
    assert.match(w.read('.codex', 'config.toml'), /ainoflow-memory/);
    assert.doesNotMatch(w.read('.codex', 'config.toml'), /ainoflow-messaging/);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo', servers: { chat: 'opt-in' } });
    assert.match(result.stdout, /groups: chat \(opt-in\), data \(every session\)/);
    assert.match(result.stdout, /claude --mcp-config \.ainoflow\/mcp\.json/);
    assert.match(result.stdout, /restart the session from the project root/);
    assert.equal(JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse[0].matcher, 'mcp__ainoflow-messaging__messaging_(send|create_channel)');

    for (const bad of ['chat=maybe', 'nothing=all', 'chat=all=all', 'some']) assert.equal((await w.run(['demo', '--servers', bad])).status, 1, bad);

    const even = await w.run(['demo', '--servers', 'chat=all,data=all']);
    assert.equal(even.status, 0, even.stderr);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo' });
    assert.deepEqual(servers(w, '.mcp.json'), ['ainoflow-memory', 'ainoflow-messaging']);
    assert.equal(existsSync(w.at('.ainoflow', 'mcp.json')), false);
  } finally { w.done(); }
});

test('the inbox connects only on a key of its own that reaches none of the project key\'s projects', async () => {
  const w = await world({ groups: PACK });
  try {
    assert.match((await w.run(['demo', '--inbox', 'demo'])).stderr, /a key of its own under another label/);
    const missing = await w.run(['demo', '--inbox', 'demo-inbox']);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /no key for the inbox label "demo-inbox"/);
    assert.equal(existsSync(w.at('.ainoflow', 'config.json')), false, 'a refused choice is not recorded');

    w.mailbox('demo-inbox', [{ id: 'm', name: 'Mailbox', level: 'read', isHome: true }, { id: 'p', name: 'Demo', level: 'read' }]);
    const shared = await w.run(['demo', '--inbox', 'demo-inbox']);
    assert.equal(shared.status, 1);
    assert.match(shared.stderr, /reaches Demo too/);
    assert.equal(existsSync(w.at('.ainoflow', 'inbox.mcp.json')), false);

    w.mailbox('demo-inbox');
    const result = await w.run(['demo', '--inbox', 'demo-inbox']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'inbox.mcp.json')), { mcpServers: { 'ainoflow-inbox': { type: 'http', url: mcp('inbox'), headersHelper: `${HELPER} demo-inbox` } } });
    assert.doesNotMatch(w.read('.mcp.json'), /inbox/);
    assert.doesNotMatch(w.read('.codex', 'config.toml'), /inbox/);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo', inbox: { label: 'demo-inbox' } });
    assert.match(result.stdout, /claude --strict-mcp-config --mcp-config \.ainoflow\/inbox\.mcp\.json/);
    assert.doesNotMatch(result.stdout + result.stderr, /example-(secret|mail)/);
    assert.match((await w.run()).stdout, /kept: \.ainoflow\/inbox\.mcp\.json server "ainoflow-inbox"/);

    const off = await w.run(['demo', '--no-inbox']);
    assert.equal(off.status, 0, off.stderr);
    assert.equal(existsSync(w.at('.ainoflow', 'inbox.mcp.json')), false);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo' });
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
  const w = await world({ groups: SMALL });
  try {
    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { tool: { command: 'node' } } }));
    const result = await w.run(['demo', '--servers', 'opt-in']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(servers(w, '.mcp.json'), ['tool'], '.mcp.json is not touched');
    const opt = JSON.parse(w.read('.ainoflow', 'mcp.json')).mcpServers;
    assert.deepEqual(Object.keys(opt), ['ainoflow-messaging', 'ainoflow-memory']);
    assert.equal(opt['ainoflow-messaging'].headersHelper, HELPER);
    assert.equal(existsSync(w.at('.codex', 'config.toml')), false);
    assert.match(result.stdout, /Codex gets no servers of opt-in groups/);
    assert.match(result.stdout, /claude --mcp-config \.ainoflow\/mcp\.json/);
    assert.deepEqual(JSON.parse(w.read('.ainoflow', 'config.json')), { label: 'demo', servers: 'opt-in' });
    assert.equal(JSON.parse(w.read('.claude', 'settings.json')).hooks.PreToolUse.length, 1, 'the outgoing check is there for the session that opts in');

    const again = await w.run();
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /kept: \.ainoflow\/mcp\.json server "ainoflow-messaging"/);
    assert.deepEqual(servers(w, '.mcp.json'), ['tool'], 'a rerun follows the remembered choice');

    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { old: { type: 'http', url: mcp('messaging') } } }));
    assert.match((await w.run()).stdout, /\.mcp\.json still gives every session "old"/);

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
    assert.deepEqual(servers(w, '.ainoflow/mcp.json'), ['ainoflow-messaging']);
  } finally { w.done(); }
});

test('a change of mode moves only what setup wrote, both ways, and leaves other servers alone', async () => {
  const w = await world({ groups: SMALL });
  try {
    mkdirSync(w.at('.codex'));
    writeFileSync(w.at('.codex', 'config.toml'), 'model = "x"\n\n[mcp_servers.tool]\ncommand = "node"\n');
    writeFileSync(w.at('.mcp.json'), JSON.stringify({ mcpServers: { tool: { command: 'node' }, mine: { type: 'http', url: mcp('memory'), headers: { 'X-Agent': 'a' } } } }));
    assert.equal((await w.run()).status, 0);
    assert.deepEqual(servers(w, '.mcp.json'), ['tool', 'mine', 'ainoflow-messaging']);
    assert.match(w.read('.codex', 'config.toml'), /\[mcp_servers\.ainoflow-messaging\]/);

    const opt = await w.run(['demo', '--servers', 'opt-in']);
    assert.equal(opt.status, 0, opt.stderr);
    assert.match(opt.stdout, /removed from \.mcp\.json: "ainoflow-messaging", written by setup/);
    assert.match(opt.stdout, /removed from \.codex\/config\.toml: "ainoflow-memory", "ainoflow-messaging", written by setup/);
    assert.match(opt.stdout, /still gives every session "mine", which setup did not write/);
    assert.deepEqual(servers(w, '.mcp.json'), ['tool', 'mine']);
    assert.equal(w.read('.codex', 'config.toml'), 'model = "x"\n\n[mcp_servers.tool]\ncommand = "node"\n');
    assert.deepEqual(servers(w, '.ainoflow/mcp.json'), ['ainoflow-messaging', 'ainoflow-memory']);

    const back = await w.run(['demo', '--servers', 'all']);
    assert.equal(back.status, 0, back.stderr);
    assert.match(back.stdout, /removed from \.ainoflow\/mcp\.json: "ainoflow-messaging", "ainoflow-memory"/);
    assert.equal(existsSync(w.at('.ainoflow', 'mcp.json')), false, 'an opt-in file left empty is deleted');
    assert.deepEqual(servers(w, '.mcp.json'), ['tool', 'mine', 'ainoflow-messaging']);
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
