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
import { noListMessage, privateNames, problems, strings } from './guard.mjs';
import { fail, failWith, namesFilePath, projectLabel, writePrivate } from './keyfile.mjs';

export { problems };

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
const missing = noListMessage(label);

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
