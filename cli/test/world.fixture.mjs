// Test fixture, no product code: a project with its settings, the account's key folder, a stand-in service that
// answers what a test sets, and a runner of the command line in that project.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const key = 'akv1.example-secret-key';

export async function world({ config = { version: 2, label: 'demo' }, names = '# none\n', answer } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ainoflow-cli-'));
  const project = join(dir, 'project');
  const keys = join(dir, 'keys');
  mkdirSync(join(project, '.ainoflow'), { recursive: true });
  mkdirSync(keys);
  writeFileSync(join(project, '.ainoflow', 'config.json'), JSON.stringify(config));
  writeFileSync(join(keys, 'demo.env'), `AINOFLOW_API_KEY=${key}\nAINOFLOW_AGENT_ID=agent-1\nAINOFLOW_AGENT_NAME=demo/root\n`);
  if (names !== null) writeFileSync(join(keys, 'demo.names'), names);
  const seen = [];
  const http = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const [status, reply] = answer ? answer(req, body) : [200, {}];
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(typeof reply === 'string' ? reply : JSON.stringify(reply));
    });
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  const env = { ...process.env, AINOFLOW_API_BASE: `http://127.0.0.1:${http.address().port}`, AINOFLOW_KEY_DIR: keys, AINOFLOW_PROJECT_DIR: project,
    AINOFLOW_LABEL: '', AINOFLOW_AGENT: '', AINOFLOW_CONNECTION: '', AINOFLOW_SESSION: '', CLAUDE_CODE_SESSION_ID: '', CI: '' };
  const run = (args, extra = {}, input) => new Promise((resolve) => {
    const child = spawn(process.execPath, [join(here, '..', 'lib', 'cli.mjs'), ...args], { cwd: project, env: { ...env, ...extra } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input ?? '');
  });
  const file = (name, text) => { const path = join(dir, name); writeFileSync(path, text); return path; };
  return { dir, project, keys, seen, run, file, done: () => { http.close(); rmSync(dir, { recursive: true, force: true }); } };
}

