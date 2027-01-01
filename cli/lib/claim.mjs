#!/usr/bin/env node
// Claims an Ainoflow link (project, chat or channel) for this account and keeps the key in the account's private file.
//   node claim.mjs [label] --link-file <file> --open           what the link gives; changes nothing
//   node claim.mjs [label] --link-file <file> [--name <agent name>] [--remove-link-file]
// The link is read from a file, so it is never part of a command. The key is written to the file and never printed.
import { readFileSync, rmSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { agentOf, apiBase, assertWritable, fail, keyFilePath, projectLabel, readKeyFile, refusal, writeKeyFile } from './keyfile.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'link-file': { type: 'string' }, name: { type: 'string' }, 'remove-link-file': { type: 'boolean' }, open: { type: 'boolean' } },
});
if (!values['link-file']) fail('Give the file that holds the link: --link-file <file>.');

const file = keyFilePath(projectLabel(positionals[0]));
const base = apiBase();
// The file may hold the whole invitation a person pasted: the first link in it is the one claimed.
let link;
try {
  link = new URL(readFileSync(values['link-file'], 'utf8').match(/https?:\/\/[^\s"'<>)]+\/public\/links\/alnk_[0-9a-f]+/)[0]);
} catch { fail('The link file holds no Ainoflow link.'); }
if (link.origin !== base || !/^\/api\/v1\/public\/links\/alnk_[0-9a-f]+$/.test(link.pathname) || link.search || link.hash) {
  fail(`That is not an Ainoflow link of ${base}. Nothing was sent.`);
}

// --open shows what the link gives (project, level, end, claims left) and changes nothing.
if (values.open) {
  let response;
  try { response = await fetch(link, { signal: AbortSignal.timeout(30_000) }); } catch (error) { fail(`Ainoflow did not answer: ${error.message}`); }
  if (!response.ok) fail(`The link was refused: ${await refusal(response)}`);
  console.log((await response.text()).replace(/alnk_[0-9a-f]+/g, 'alnk_<hidden>'));
  process.exit(0);
}

const stored = readKeyFile(file);
const request = { method: 'POST', headers: {}, signal: AbortSignal.timeout(30_000) };
if (stored) {
  // A key of the workspace claims with itself: a project link adds its project, a chat or channel link connects the agent.
  request.headers.Authorization = `Bearer ${stored.key}`;
  const agent = agentOf(stored);
  if (agent) request.headers['X-Agent'] = agent;
} else {
  try { assertWritable(file); } catch { fail(`Cannot write ${file}. Nothing was claimed.`); }
  request.headers['Content-Type'] = 'application/json';
  request.body = JSON.stringify(values.name ? { name: values.name } : {});
}

let response;
try { response = await fetch(link, request); } catch (error) { fail(`Ainoflow did not answer: ${error.message}. Nothing was claimed.`); }
if (!response.ok) fail(`The claim was refused: ${await refusal(response)}`);
const answer = await response.json();

if (answer.apiKey) {
  if (stored) fail(`The claim issued a second key (${answer.kid}) although this account has one. It was not stored: ask a person to revoke it.`);
  try {
    writeKeyFile(file, { key: answer.apiKey, agentId: answer.agentId, agentName: answer.name });
  } catch {
    fail(`The key ${answer.kid} was issued but could not be written to ${file}. It is lost: ask a person to revoke it and send a new link.`);
  }
}
if (values['remove-link-file']) rmSync(values['link-file'], { force: true });

// kid names the key to a person (to revoke it, for example) and is no secret. keyPrefix and keySuffix stay out.
const safe = ['kind', 'kid', 'name', 'agentId', 'homeProjectId', 'projects', 'channelId', 'channel', 'talkTo', 'talkToAgentId', 'protocol', 'counted'];
const summary = Object.fromEntries(safe.filter((field) => answer[field] !== undefined && answer[field] !== null).map((field) => [field, answer[field]]));
console.log(JSON.stringify({ keyFile: file, keyStored: Boolean(answer.apiKey), ...summary }, null, 2));
