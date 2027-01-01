// node .ainoflow/run.mjs api <METHOD> <path> [--query name=value]... [--body-file <file> | --body -] [--project <id>] [--out <file>]
// Any route of the Ainoflow REST API (https://docs.ainoflow.io/docs/api) that no other command covers, on the
// session's connection: a route of an area needs a connection that holds the area. A body that is sent or written
// passes the outgoing check first. An answer that holds a credential (a key or a link) is written only to a private
// file given with --out, never printed.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { context, needArea } from './session.mjs';
import { call, print } from './client.mjs';
import { CREDENTIALS, check, strings } from './guard.mjs';
import { stop, writePrivate } from './keyfile.mjs';

const AREA_OF = [['/api/v1/messaging', 'messaging'], ['/api/v1/memory', 'memory'], ['/api/v1/storage', 'storage'], ['/api/v1/files', 'files'], ['/api/v1/inbox', 'inbox']];
export const areaOf = (path) => AREA_OF.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`))?.[1];

// A body read from a file or stdin, parsed as JSON when it is JSON.
export function readBody(source) {
  let text;
  try { text = readFileSync(source === '-' ? 0 : source, 'utf8'); } catch { stop(`Cannot read the body from ${source === '-' ? 'stdin' : source}.`); }
  try { return { json: JSON.parse(text), text }; } catch { return { text }; }
}

// Writes the answer to a private file when it holds a credential, or when asked; else prints it.
export function deliver(result, out) {
  const text = result.text ?? '';
  const secret = CREDENTIALS.some(([, pattern]) => pattern.test(text));
  if (out) { writePrivate(out, text); print({ status: result.status, written: out }); return; }
  if (secret) stop('The answer holds a credential (a key or a link). Give --out <file> to write it to a private file; it is not printed.', 2);
  print(result.json ?? (text || { status: result.status }));
}

export async function run(command, args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    query: { type: 'string', multiple: true }, 'body-file': { type: 'string' }, body: { type: 'string' },
    project: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help || positionals.length !== 2) { console.log('Usage: node .ainoflow/run.mjs api <GET|POST|PUT|PATCH|DELETE> <path> [--query name=value]... [--body-file <file> | --body -] [--project <id>] [--out <file>]'); return values.help ? 0 : 1; }
  const method = positionals[0].toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) stop(`Unknown method ${positionals[0]}.`);
  const path = positionals[1];
  if (!path.startsWith('/api/')) stop(`Give a path of the REST API, such as /api/v1/whoami, not ${path}.`);
  const ctx = context();
  const area = areaOf(path);
  if (area) needArea(ctx, area);
  const query = Object.fromEntries((values.query ?? []).map((pair) => {
    const at = pair.indexOf('=');
    if (at < 1) stop(`--query takes name=value, not ${pair}.`);
    return [pair.slice(0, at), pair.slice(at + 1)];
  }));
  const source = values['body-file'] ?? values.body;
  const body = source ? readBody(source) : undefined;
  if (body && method !== 'GET') {
    const found = check(body.json !== undefined ? strings(body.json).join('\n') : body.text, { label: ctx.label, policy: ctx.policy, kind: area === 'messaging' ? 'message' : 'write', cwd: ctx.dir });
    if (found.length) stop(`Not sent: the body ${found.join('; ')}. Remove those words, never reword them past the check.`, 2);
  }
  const result = await call({ stored: ctx.stored, agent: ctx.agent, project: values.project }, method, path, {
    query, ...(body ? (body.json !== undefined ? { body: body.json } : { raw: body.text, contentType: 'text/plain' }) : {}), accept: [404],
  });
  if (result.status === 404) { console.error(`Nothing there: ${method} ${path} answered 404.`); return 3; }
  deliver(result, values.out);
  return 0;
}
