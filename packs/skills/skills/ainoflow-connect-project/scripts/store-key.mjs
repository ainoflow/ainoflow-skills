#!/usr/bin/env node
// Moves a key this account already holds, in a file such as a project's .env.local, into the account's private file
// <label>.env, without printing it. The service confirms the key and its agent first. The source file is left as it
// is: delete the line there afterwards.
//   node store-key.mjs [label] --from <file> --agent <agent id or name> [--var AINOFLOW_API_KEY | --field <json.path>]
// --var reads a NAME=value line; --field reads a JSON file's field, such as apiKey or ainoflow.apiKey.
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fail, keyFilePath, projectLabel, whoami, writeKeyFile } from './keyfile.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { from: { type: 'string' }, agent: { type: 'string' }, var: { type: 'string' }, field: { type: 'string' } },
});
if (!values.from || !values.agent) fail('Give the file that holds the key and the agent of that key: --from <file> --agent <id or name>.');
if (values.var && values.field) fail('Give --var for a NAME=value file or --field for a JSON file, not both.');
const name = values.field ?? values.var ?? 'AINOFLOW_API_KEY';
if (!values.field && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) fail('--var names an environment variable, such as AINOFLOW_API_KEY.');

const file = keyFilePath(projectLabel(positionals[0]));
if (existsSync(file)) fail(`${file} exists already. Nothing was changed.`);
let text;
try { text = readFileSync(values.from, 'utf8'); } catch { fail(`Cannot read ${values.from}.`); }
let key;
if (values.field) {
  let data;
  try { data = JSON.parse(text); } catch { fail(`${values.from} is not JSON. Nothing was changed.`); }
  key = values.field.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), data);
  if (typeof key !== 'string') key = undefined;
} else {
  key = text.match(new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=[ \\t]*(.*?)[ \\t]*\\r?$`, 'm'))?.[1]?.replace(/^(['"])(.*)\1$/, '$2');
}
if (!key) fail(`${values.from} holds no ${name}.`);

const me = await whoami({ key }, values.agent);
if (!me.agent?.id) fail(`${values.agent} is not an agent of that key. Nothing was changed.`);
writeKeyFile(file, { key, agentId: me.agent.id, agentName: me.agent.name });
console.log(JSON.stringify({
  keyFile: file,
  kid: me.kid,
  agent: me.agent,
  projects: (me.projects ?? []).map(({ name, level, isHome }) => ({ name, level, isHome })),
  next: `Delete ${values.field ? `the field ${name}` : `the ${name} line`} from ${values.from}, unless another program still reads the key there; only then does it live in the private file alone.`,
}, null, 2));
