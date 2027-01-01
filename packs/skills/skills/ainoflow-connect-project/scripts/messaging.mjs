// Messaging commands (https://docs.ainoflow.io/docs/api/messaging), on the session's connection:
//   whoami                                       who this session is: agent, key name, projects and levels
//   agent list | register <name> | delete <name or id>
//   channels | directory [--name <part>]
//   history <channel> [--last <n> | --offset <n>] [--limit <n>]
//   read [--wait <seconds>] [--limit <n>] [--after <sequence>] [--rendered]   only in the session that listens
//   ack <sequence>                                                          only in the session that listens
//   send [<channel>] [--to <agent>] [--reply <number>] (--body-file <file> | --body -)
//   channel create <name> [--prompt-file <file>] | add <channel> <agent> | leave <channel> | get <channel>
//   link (<channel> | --chat) --out <file> [--expiry <seconds>] [--uses <n>]
// A channel or an agent is named by id or by name. What is sent passes the outgoing check first, and a link is
// written only to a private file, never printed.
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { readBody } from './api.mjs';
import { call, print } from './client.mjs';
import { listensHere } from './config.mjs';
import { check } from './guard.mjs';
import { stop, writePrivate } from './keyfile.mjs';
import { context, needArea } from './session.mjs';

const M = '/api/v1/messaging';
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const BODY_BYTES = 20_992;

const req = (ctx) => ({ stored: ctx.stored, agent: ctx.agent });

// A channel by id or name among this agent's channels: an exact name first, then one that differs only in case.
export async function channelOf(ctx, ref) {
  if (!ref) stop('Name the channel, by id or name; `channels` lists them.');
  if (ID.test(ref)) return { id: ref };
  const { json } = await call(req(ctx), 'GET', `${M}/channels`, { query: { limit: 5000 } });
  const channels = Array.isArray(json) ? json : json?.items ?? [];
  let found = channels.filter((channel) => channel.name === ref);
  if (!found.length) found = channels.filter((channel) => channel.name?.toLowerCase() === ref.toLowerCase());
  if (found.length === 1) return found[0];
  if (!found.length) stop(`This agent is in no channel named "${ref}". \`channels\` lists its channels.`, 3);
  return stop(`Several channels are named "${ref}": give one by id (${found.map((channel) => channel.id).join(', ')}).`);
}

// An agent by id or by its exact name in the directory.
export async function agentOf(ctx, ref) {
  if (ID.test(ref)) return ref;
  const { json } = await call(req(ctx), 'GET', `${M}/directory`, { query: { name: ref, limit: 200 } });
  const found = (json?.items ?? []).filter((agent) => agent.name === ref);
  if (found.length === 1) return found[0].agentId;
  if (!found.length) stop(`No agent named "${ref}" in the directory.`, 3);
  return stop(`Several agents are named "${ref}": give one by id.`);
}

function body(values) {
  const source = values['body-file'] ?? values.body;
  if (!source) stop('Give the text with --body-file <file>, or --body - to read it from stdin.');
  const text = readBody(source).text;
  if (!text.trim()) stop('The text is empty.');
  if (Buffer.byteLength(text, 'utf8') > BODY_BYTES) stop(`The text is ${Buffer.byteLength(text, 'utf8')} bytes; a message takes at most ${BODY_BYTES}. Put long material in memory or the repository and send its address.`);
  return text;
}

function guard(ctx, text, what = 'text') {
  const found = check(text, { label: ctx.label, policy: ctx.policy, kind: 'message', cwd: ctx.dir });
  if (found.length) stop(`Not sent: the ${what} ${found.join('; ')}. Remove those words, never reword them past the check.`, 2);
}

// read and ack move the agent's queue, so only the session that listens may run them.
async function needListener(ctx, command) {
  if (ctx.env.AINOFLOW_SESSION === 'listener') return;
  const { json } = await call(req(ctx), 'GET', '/api/v1/whoami');
  if (!listensHere(ctx.label, json?.agent?.id, ctx.env)) {
    stop(`\`${command}\` moves the queue of ${json?.agent?.name ?? 'this agent'}, and this session is not the one that listens. Look with \`history <channel>\`, which moves nothing; the session a person asked to listen reads and acknowledges.`, 4);
  }
}

const EVENT_FIELDS = ['sequence', 'channelId', 'channelName', 'number', 'from', 'fromAgentId', 'fromOwner', 'to', 'toAgentId', 'replyTo', 'body', 'createdAt'];

export async function run(command, args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    name: { type: 'string' }, last: { type: 'string' }, offset: { type: 'string' }, limit: { type: 'string' },
    wait: { type: 'string' }, after: { type: 'string' }, rendered: { type: 'boolean' },
    to: { type: 'string' }, reply: { type: 'string' }, 'body-file': { type: 'string' }, body: { type: 'string' },
    'prompt-file': { type: 'string' }, chat: { type: 'boolean' }, out: { type: 'string' }, expiry: { type: 'string' }, uses: { type: 'string' },
    help: { type: 'boolean' },
  } });
  if (values.help) { console.log('See the first lines of messaging.mjs, or https://docs.ainoflow.io/docs/api/messaging.md'); return 0; }
  const ctx = context();
  if (command !== 'whoami' && command !== 'agent') needArea(ctx, 'messaging');
  const int = (value, name) => {
    if (value === undefined) return undefined;
    if (!/^\d+$/.test(value)) stop(`--${name} takes a whole number, not ${value}.`);
    return Number(value);
  };

  switch (command) {
    case 'whoami': {
      const { json } = await call(req(ctx), 'GET', '/api/v1/whoami');
      print({ connection: ctx.connection.name, label: ctx.label, agent: json.agent, kid: json.kid, key: json.name, projects: json.projects, homeProjectId: json.homeProjectId });
      return 0;
    }
    case 'agent': {
      const [action, ref] = positionals;
      if (action === 'list') { print((await call(req(ctx), 'GET', '/api/v1/agents', { query: { limit: 200 } })).json); return 0; }
      if (action === 'register') {
        if (!ref) stop('Name the agent to register, such as myproject/t2.');
        const { json } = await call(req(ctx), 'POST', '/api/v1/agents', { body: { agents: [{ name: ref }] }, retryLimited: false });
        print(json.agents?.[0] ?? json);
        return 0;
      }
      if (action === 'delete') {
        if (!ref) stop('Name the agent to delete, by id or name.');
        const { json } = await call(req(ctx), 'GET', '/api/v1/agents', { query: { name: ID.test(ref) ? undefined : ref, limit: 200 } });
        const agents = Array.isArray(json) ? json : json?.items ?? [];
        const agent = agents.find((candidate) => candidate.id === ref || candidate.name === ref);
        if (!agent) stop(`"${ref}" is not an agent of this key.`, 3);
        print((await call({ stored: ctx.stored, agent: agent.id }, 'DELETE', `/api/v1/agents/${agent.id}`)).json);
        return 0;
      }
      return stop('Use: agent list | register <name> | delete <name or id>.');
    }
    case 'channels': {
      const { json } = await call(req(ctx), 'GET', `${M}/channels`, { query: { limit: 5000 } });
      const channels = Array.isArray(json) ? json : json?.items ?? [];
      print(channels.map(({ id, name, members, archivedAt, lastMessageNumber, lastMessageAt }) => ({ id, name, members: members?.map((member) => member.name), archivedAt, lastMessageNumber, lastMessageAt })));
      return 0;
    }
    case 'directory': {
      print((await call(req(ctx), 'GET', `${M}/directory`, { query: { name: values.name, limit: 200 } })).json?.items ?? []);
      return 0;
    }
    case 'history': {
      let channel = await channelOf(ctx, positionals[0]);
      let offset = int(values.offset, 'offset');
      const last = int(values.last, 'last');
      if (last !== undefined) {
        if (channel.lastMessageNumber === undefined) channel = (await call(req(ctx), 'GET', `${M}/channels/${channel.id}`)).json;
        offset = Math.max(0, (channel.lastMessageNumber ?? 0) - last);
      }
      const { json } = await call(req(ctx), 'GET', `${M}/channels/${channel.id}/messages`, { query: { offset, limit: int(values.limit, 'limit') ?? last ?? 100 } });
      print(json);
      return 0;
    }
    case 'read': {
      await needListener(ctx, 'read');
      const wait = int(values.wait, 'wait') ?? 0;
      const after = int(values.after, 'after') ?? 0;
      const { json } = await call(req(ctx), 'GET', `${M}/events`, { query: { wait: Math.min(wait, 30), limit: int(values.limit, 'limit') ?? 50 }, timeoutMs: (Math.min(wait, 30) + 30) * 1000 });
      const items = (json?.items ?? []).filter((event) => event.sequence > after)
        .map((event) => Object.fromEntries([...EVENT_FIELDS, ...(values.rendered ? ['rendered'] : [])].map((field) => [field, event[field] ?? null])));
      print({ items });
      return items.length ? 0 : 3;
    }
    case 'ack': {
      await needListener(ctx, 'ack');
      const sequence = int(positionals[0], 'sequence');
      if (!sequence) stop('Give the highest sequence handled: ack <sequence>.');
      print((await call(req(ctx), 'POST', `${M}/events/ack`, { body: { sequence } })).json);
      return 0;
    }
    case 'send': {
      const text = body(values);
      guard(ctx, text);
      const message = { body: text, idempotencyKey: randomUUID() };
      if (positionals[0]) message.channelId = (await channelOf(ctx, positionals[0])).id;
      if (values.to) message.to = await agentOf(ctx, values.to);
      if (!message.channelId && !message.to) stop('Name the channel, or the agent with --to, or both.');
      const reply = int(values.reply, 'reply');
      if (reply) message.replyTo = reply;
      const { json } = await call(req(ctx), 'POST', `${M}/messages`, { body: message, retryLimited: false });
      print({ channelId: json.channelId, number: json.number, to: json.to, replyTo: json.replyTo, createdAt: json.createdAt });
      return 0;
    }
    case 'channel': {
      const [action, ref, agent] = positionals;
      if (action === 'create') {
        if (!ref) stop('Name the new channel.');
        const prompt = values['prompt-file'] ? readBody(values['prompt-file']).text : undefined;
        guard(ctx, [ref, prompt ?? ''].join('\n'), 'channel');
        print((await call(req(ctx), 'POST', `${M}/channels`, { body: { name: ref, ...(prompt ? { prompt } : {}) }, retryLimited: false })).json);
        return 0;
      }
      if (action === 'add') {
        if (!agent) stop('Use: channel add <channel> <agent>.');
        const channel = await channelOf(ctx, ref);
        print((await call(req(ctx), 'POST', `${M}/channels/${channel.id}/members`, { body: { agentId: await agentOf(ctx, agent) } })).json);
        return 0;
      }
      if (action === 'leave') {
        const channel = await channelOf(ctx, ref);
        print((await call(req(ctx), 'POST', `${M}/channels/${channel.id}/leave`)).json);
        return 0;
      }
      if (action === 'get') {
        const channel = await channelOf(ctx, ref);
        print((await call(req(ctx), 'GET', `${M}/channels/${channel.id}`)).json);
        return 0;
      }
      return stop('Use: channel create <name> | add <channel> <agent> | leave <channel> | get <channel>.');
    }
    case 'link': {
      if (!values.out) stop('A link is a credential: give --out <file>, a private file outside the repository, to write it to.');
      const link = values.chat ? { kind: 'chat' } : { kind: 'channel', channelId: (await channelOf(ctx, positionals[0])).id };
      const expirySeconds = int(values.expiry, 'expiry');
      const maxUses = int(values.uses, 'uses');
      const { json } = await call(req(ctx), 'POST', '/api/v1/links', { body: { ...link, ...(expirySeconds ? { expirySeconds } : {}), ...(maxUses ? { maxUses } : {}) }, retryLimited: false });
      writePrivate(values.out, `${json.url}\n`);
      print({ written: values.out, kind: json.item?.kind, expiresAt: json.item?.expiresAt, maxUses: json.item?.maxUses ?? null });
      return 0;
    }
    default:
      return stop(`Unknown messaging command ${command}.`);
  }
}
