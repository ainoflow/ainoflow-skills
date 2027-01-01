// The outgoing check, shared by the hook (outgoing.mjs) and by every command that sends or writes: what must stay in
// this project by its form (credentials, links, addresses) or by name (the account's private list). It catches what
// has a known form or name; reading the text against the agent card stays the sender's job. Nothing here prints
// what it found, only its kind.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { namesFilePath } from './keyfile.mjs';

export const CREDENTIALS = [
  ['an Ainoflow key', /akv1\.[\w.-]{8,}/],
  ['an Ainoflow link, which is a credential', /\b(alnk|aonb)_[0-9a-zA-Z]{16,}/],
  ['a GitHub token', /\b(gh[pousr]_\w{20,}|github_pat_\w{20,})/],
  ['a model provider key', /\bsk-[\w-]{20,}/],
  ['a bot token', /\b\d{8,12}:[\w-]{30,}|\bxox[a-z]-[\w-]{10,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a bearer credential', /\bBearer\s+[\w.~+/-]{20,}/],
];
// An address ends in a top-level domain of letters, so a package and its version (name@1.2.3, cli@x.y.z) is none.
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/g;
const ALWAYS_ALLOWED = new Set(['git@github.com']);

// What in the text must stay here. secretsOnly checks credentials only; allowedEmails are addresses the owner allowed.
export function problems(text, names = [], { allowedEmails = [], secretsOnly = false } = {}) {
  const found = CREDENTIALS.filter(([, pattern]) => pattern.test(text)).map(([what]) => `holds ${what}`);
  if (secretsOnly) return found;
  const allowed = new Set([...ALWAYS_ALLOWED, ...allowedEmails.map((address) => address.toLowerCase())]);
  for (const address of text.match(EMAIL) ?? []) if (!allowed.has(address.toLowerCase())) found.push('holds an email address');
  for (const name of names) {
    const words = name.split(/[\s-]+/).filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]*');
    if (words && new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, 'iu').test(text)) found.push(`names "${name}" from the private list`);
  }
  return [...new Set(found)];
}

const lines = (text) => text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));

// The private names: printed by the project's namesCommand when the committed policy names one, else the account's
// list beside the key. null means there is no list, or the command failed: nothing passes then.
export function privateNames(label, policy = {}, cwd = process.cwd()) {
  if (policy.namesCommand) {
    const run = spawnSync(policy.namesCommand, { shell: true, cwd, encoding: 'utf8', timeout: 20_000 });
    return run.status === 0 && !run.error ? lines(run.stdout ?? '') : null;
  }
  const file = namesFilePath(label);
  if (!existsSync(file)) return null;
  return lines(readFileSync(file, 'utf8'));
}

export const noListMessage = (label) => `No private-name list for "${label}": put one name per line in ${namesFilePath(label)}, or record that there are none with \`node .ainoflow/run.mjs outgoing --names-none\`.`;

// Checks what a command is about to send or write. kind is "message" (a send, a channel, a message route of api)
// or "write" (memory, data, files and writing routes of api). Returns the reasons it must not leave, or [] when clean.
export function check(text, { label, policy = {}, kind = 'message', cwd } = {}) {
  const secretsOnly = kind === 'write' && policy.checkWrites === 'secrets';
  if (secretsOnly) return problems(text, [], { secretsOnly: true });
  let names = privateNames(label, policy, cwd);
  if (names === null) {
    if (policy.names !== 'optional') return [policy.namesCommand ? `the private names could not be read: the namesCommand of the policy failed` : noListMessage(label)];
    names = [];
  }
  return problems(text, names, { allowedEmails: policy.emailsAllowed ?? [] });
}

// The strings of a JSON value, for checking a body or a tool call as a whole.
export const strings = (value) => typeof value === 'string' ? [value]
  : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
