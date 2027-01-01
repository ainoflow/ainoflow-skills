// The REST client every command uses: the key of a label, the headers of a request, retries of what may pass, and
// a refusal as a Stop. The key goes only into the Authorization header of an https (or loopback) request; no
// message, error or output here ever holds it.
import { agentOf, apiBase, keyFilePath, readKeyFile, stop } from './keyfile.mjs';

// The key of a label: the account's file; in CI only (the service sets CI), AINOFLOW_API_KEY when there is no file.
export function keyFor(label, env = process.env) {
  const stored = readKeyFile(keyFilePath(label));
  if (stored) return stored;
  if (env.CI && env.AINOFLOW_API_KEY) return { key: env.AINOFLOW_API_KEY, agentId: env.AINOFLOW_AGENT };
  return stop(`This account has no Ainoflow key for "${label}". The ainoflow-connect-project skill says how it gets one${env.CI ? '; in CI, store it as the secret AINOFLOW_API_KEY' : ''}.`);
}

// Retry-After in seconds or as an HTTP date, kept between 1 second and 5 minutes; 30 seconds when it says neither.
export function retryAfter(value) {
  const seconds = /^\d+$/.test(value ?? '') ? Number(value) : (Date.parse(value ?? '') - Date.now()) / 1000;
  return Math.min(300, Math.max(1, Number.isFinite(seconds) ? seconds : 30)) * 1000;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The text of a refusal from its body, without anything the request carried.
function refusalText(status, body) {
  let detail = '';
  try {
    const parsed = JSON.parse(body);
    detail = [parsed.code, parsed.title, parsed.detail, parsed.message].filter((part) => typeof part === 'string').join(' - ');
  } catch { /* no JSON body */ }
  return `${status}${detail ? ` ${detail.slice(0, 500)}` : ''}`;
}

// One call. ctx: { stored, agent, project }. A 5xx, 429 or lost connection is tried again with growing pauses,
// up to `attempts`; with retryLimited false a 429 stops at once (a creation limit or a conversation guard can last an
// hour). Any other answer is returned as it is when `accept` lists its status, else it stops.
// The result: { status, headers, text, json }, or { status, headers, bytes } with binary.
export async function call(ctx, method, path, { query, body, raw, contentType, headers = {}, accept = [], attempts = 5, retryLimited = true, binary = false, timeoutMs = 60_000, wait = pause } = {}) {
  const base = apiBase();
  const url = new URL(path, base);
  // Only the service's own address: a path that names another host never takes the key there.
  if (url.origin !== base || !path.startsWith('/') || path.startsWith('//')) stop(`Not an Ainoflow path: ${path}. Give a path such as /api/v1/whoami.`);
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    for (const item of [value].flat()) url.searchParams.append(name, String(item));
  }
  const sent = { Authorization: `Bearer ${ctx.stored.key}`, Accept: 'application/json', ...headers };
  const agent = ctx.agent ?? agentOf(ctx.stored);
  if (agent) sent['X-Agent'] = agent;
  if (ctx.project) sent['X-Project-Id'] = ctx.project;
  let payload;
  if (raw !== undefined) { payload = raw; if (contentType) sent['Content-Type'] = contentType; }
  else if (body !== undefined) { payload = JSON.stringify(body); sent['Content-Type'] = contentType ?? 'application/json'; }
  let delay = 1000;
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(url, { method, headers: sent, body: payload, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      if (attempt >= attempts) stop(`Ainoflow did not answer ${method} ${url.pathname}: ${error.message}`);
      await wait(delay); delay = Math.min(delay * 2, 30_000); continue;
    }
    if (binary && response.ok) return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
    const text = await response.text();
    if ((response.status >= 500 || (response.status === 429 && retryLimited)) && attempt < attempts) {
      await wait(response.status === 429 ? retryAfter(response.headers.get('retry-after')) : delay);
      delay = Math.min(delay * 2, 30_000);
      continue;
    }
    let json;
    try { json = text ? JSON.parse(text) : undefined; } catch { /* not JSON */ }
    if (response.ok || accept.includes(response.status)) return { status: response.status, headers: response.headers, text, json };
    stop(`Ainoflow refused ${method} ${url.pathname}: ${refusalText(response.status, text)}`);
  }
}

// What a command prints: one JSON value on stdout.
export const print = (value) => console.log(JSON.stringify(value ?? null, null, 2));
