import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { areaOf } from '../lib/api.mjs';
import { world } from './world.fixture.mjs';

test('a route belongs to the area of its prefix', () => {
  assert.equal(areaOf('/api/v1/messaging/events'), 'messaging');
  assert.equal(areaOf('/api/v1/storage/json/c/k'), 'storage');
  assert.equal(areaOf('/api/v1/memoryx'), undefined);
  assert.equal(areaOf('/api/v1/whoami'), undefined);
});

test('any route with a query and a JSON body; 404 is nothing there', async () => {
  const w = await world({ answer: (req) => req.url.startsWith('/api/v1/none') ? [404, { title: 'Not found' }] : [201, { id: 'x-1' }] });
  try {
    const body = w.file('body.json', JSON.stringify({ text: 'a note' }));
    const made = await w.run(['api', 'post', '/api/v1/memory/notes/a', '--query', 'mode=create', '--body-file', body]);
    assert.equal(made.status, 0, made.stderr);
    assert.deepEqual(JSON.parse(made.stdout), { id: 'x-1' });
    assert.equal(w.seen[0].method, 'POST');
    assert.equal(w.seen[0].url, '/api/v1/memory/notes/a?mode=create');
    assert.equal(w.seen[0].body, '{"text":"a note"}');
    const stdin = await w.run(['api', 'PUT', '/api/v1/storage/json/c/k', '--body', '-'], {}, '{"n":1}');
    assert.equal(stdin.status, 0, stdin.stderr);
    assert.equal(w.seen[1].body, '{"n":1}');
    const none = await w.run(['api', 'GET', '/api/v1/none']);
    assert.equal(none.status, 3);
  } finally { w.done(); }
});

test('a body that holds what must stay here is refused before it is sent, as a message or as a write', async () => {
  const w = await world({ names: 'North Star\n' });
  try {
    const message = w.file('m.json', JSON.stringify({ body: 'North Star asked for a quote' }));
    const sent = await w.run(['api', 'POST', '/api/v1/messaging/channels/c-1/messages', '--body-file', message]);
    assert.equal(sent.status, 2);
    assert.match(sent.stderr, /names "North Star" from the private list/);
    const write = w.file('w.json', JSON.stringify({ text: `key ${'akv1.'}abcdefghijklmnop` }));
    assert.equal((await w.run(['api', 'PUT', '/api/v1/memory/notes/a', '--body-file', write])).status, 2);
    assert.equal(w.seen.length, 0);
  } finally { w.done(); }
});

test('an answer that holds a link is written to a private file, never printed', async () => {
  const link = `https://api.ainoflow.io/api/v1/public/links/alnk_${'0'.repeat(32)}`;
  const w = await world({ answer: () => [201, { url: link }] });
  try {
    const printed = await w.run(['api', 'POST', '/api/v1/links']);
    assert.equal(printed.status, 2);
    assert.doesNotMatch(printed.stdout + printed.stderr, /alnk_/);
    const out = join(w.dir, 'link.json');
    const written = await w.run(['api', 'POST', '/api/v1/links', '--out', out]);
    assert.equal(written.status, 0, written.stderr);
    assert.doesNotMatch(written.stdout, /alnk_/);
    assert.ok(existsSync(out));
    assert.match(readFileSync(out, 'utf8'), /alnk_/);
    if (process.platform !== 'win32') assert.equal(statSync(out).mode & 0o777, 0o600);
  } finally { w.done(); }
});

test('only a path of the REST API, and only on the service itself', async () => {
  const w = await world();
  try {
    assert.match((await w.run(['api', 'GET', 'https://example.com/api/v1/x'])).stderr, /Give a path of the REST API/);
    assert.match((await w.run(['api', 'TRACE', '/api/v1/x'])).stderr, /Unknown method/);
    assert.equal(w.seen.length, 0);
  } finally { w.done(); }
});
