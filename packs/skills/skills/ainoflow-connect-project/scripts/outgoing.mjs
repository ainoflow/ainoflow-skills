#!/usr/bin/env node
// Stops a message that holds what must stay in this project: credentials, email addresses, and the names in the
// account's private list (<label>.names beside the key: clients, people, products). It catches what has a known
// form or name; reading the text against the agent card stays the sender's job.
//   node outgoing.mjs [label]                  Claude Code PreToolUse hook: the tool call arrives on stdin;
//                                              it denies, or exits 2 on any failure, which blocks the call too
//   node outgoing.mjs [label] --check <file>   check a text; exit 0 clean, 2 refused
//   node outgoing.mjs [label] --names-none     record that this project has no private names
// Without a list nothing passes: an owner who has no private names says so once with --names-none.
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fail, failWith, namesFilePath, projectLabel, writePrivate } from './keyfile.mjs';

const CREDENTIALS = [
  ['an Ainoflow key', /akv1\.[\w.-]{8,}/],
  ['an Ainoflow link, which is a credential', /\b(alnk|aonb)_[0-9a-zA-Z]{16,}/],
  ['a GitHub token', /\b(gh[pousr]_\w{20,}|github_pat_\w{20,})/],
  ['a model provider key', /\bsk-[\w-]{20,}/],
  ['a bot token', /\b\d{8,12}:[\w-]{30,}|\bxox[a-z]-[\w-]{10,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a bearer credential', /\bBearer\s+[\w.~+/-]{20,}/],
];
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;

export function problems(text, names) {
  const found = CREDENTIALS.filter(([, pattern]) => pattern.test(text)).map(([what]) => `holds ${what}`);
  for (const address of text.match(EMAIL) ?? []) if (address !== 'git@github.com') found.push('holds an email address');
  for (const name of names) {
    const words = name.split(/[\s-]+/).filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]*');
    if (words && new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, 'iu').test(text)) found.push(`names "${name}" from the private list`);
  }
  return [...new Set(found)];
}

function privateNames(label) {
  const file = namesFilePath(label);
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
}

const strings = (value) => typeof value === 'string' ? [value]
  : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];

const { values, positionals } = parseArgs({ allowPositionals: true, options: { check: { type: 'string' }, 'names-none': { type: 'boolean' } } });
// As a hook, every failure exits 2, so a broken setup blocks the message instead of letting it pass.
if (!values.check && !values['names-none']) failWith(2);
const label = projectLabel(positionals[0]);

if (values['names-none']) {
  const file = namesFilePath(label);
  if (existsSync(file)) fail(`${file} exists already; edit it instead.`);
  writePrivate(file, `# Private names of "${label}", one per line. None, as the owner decided on ${new Date().toISOString().slice(0, 10)}.\n`);
  console.log(`Recorded: "${label}" has no private names. Add a line to ${file} when that changes.`);
  process.exit(0);
}

const names = privateNames(label);
const missing = `No private-name list for "${label}": put one name per line in ${namesFilePath(label)}, or record that there are none with outgoing.mjs --names-none.`;

if (values.check) {
  if (!names) fail(missing, 2);
  let text;
  try { text = readFileSync(values.check, 'utf8'); } catch { fail(`Cannot read ${values.check}: save the text to that file first.`); }
  const found = problems(text, names);
  if (found.length) fail(`Not to be sent: the text ${found.join('; ')}. Remove those words, never reword them past the check.`, 2);
  console.log('Nothing found that must stay here. Still read the text against the agent card.');
  process.exit(0);
}

// Hook mode: deny the tool call, with the reason, when a text of its input must stay here.
let input = '';
for await (const chunk of process.stdin) input += chunk;
let call;
try { call = JSON.parse(input); } catch { fail('The hook received no tool call.', 2); }
const found = names ? problems(strings(call.tool_input).join('\n'), names) : [missing];
if (found.length) {
  const reason = names ? `Not sent: the text ${found.join('; ')}. Remove those words, never reword them past the check.` : missing;
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
}
