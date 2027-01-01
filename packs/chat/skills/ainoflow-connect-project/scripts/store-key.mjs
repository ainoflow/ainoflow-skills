#!/usr/bin/env node
// Moves a key this account already holds, in a file such as a project's .env.local, into the account's private file
// <label>.env, without printing it. The service confirms the key and its agent first. The source file is left as it
// is: delete the line there afterwards.
//   node store-key.mjs [label] --from <file> --agent <agent id or name> [--var AINOFLOW_API_KEY]
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fail, keyFilePath, projectLabel, whoami, writeKeyFile } from './keyfile.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { from: { type: 'string' }, agent: { type: 'string' }, var: { type: 'string', default: 'AINOFLOW_API_KEY' } },
});
if (!values.from || !values.agent) fail('Give the file that holds the key and the agent of that key: --from <file> --agent <id or name>.');
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(values.var)) fail('--var names an environment variable, such as AINOFLOW_API_KEY.');

const file = keyFilePath(projectLabel(positionals[0]));
if (existsSync(file)) fail(`${file} exists already. Nothing was changed.`);
let text;
try { text = readFileSync(values.from, 'utf8'); } catch { fail(`Cannot read ${values.from}.`); }
const key = text.match(new RegExp(`^[ \\t]*(?:export[ \\t]+)?${values.var}[ \\t]*=[ \\t]*(.*?)[ \\t]*\\r?$`, 'm'))?.[1]?.replace(/^(['"])(.*)\1$/, '$2');
if (!key) fail(`${values.from} holds no ${values.var}.`);

const me = await whoami({ key }, values.agent);
if (!me.agent?.id) fail(`${values.agent} is not an agent of that key. Nothing was changed.`);
writeKeyFile(file, { key, agentId: me.agent.id, agentName: me.agent.name });
console.log(JSON.stringify({
  keyFile: file,
  agent: me.agent,
  projects: (me.projects ?? []).map(({ name, level, isHome }) => ({ name, level, isHome })),
  next: `Delete the ${values.var} line from ${values.from}; the key now lives only in the private file.`,
}, null, 2));
