import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isText, segment } from '../lib/content.mjs';
import { world } from './world.fixture.mjs';

const secret = `${'akv1.'}abcdefghijklmnop`;

test('a slash in a category or key travels encoded once; binary is told from text', () => {
  assert.equal(segment('decisions/2027-01'), 'decisions%2F2027-01');
  assert.equal(isText(Buffer.from('plain text')), true);
  assert.equal(isText(Buffer.from([0x89, 0x50, 0x00, 0x47])), false);
});

test('memory: a note is written after the check, read back with its version, searched, and missing is 3', async () => {
  const w = await world({ answer: (req, body) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'PUT') return [201, { category: 'main', key: 'decisions/a', version: 1, etag: 'e1' }];
    if (req.method === 'POST' && url.pathname.endsWith('/search')) return [200, [{ key: 'decisions/a', title: 'A', q: JSON.parse(body).q }]];
    if (req.method === 'GET' && url.pathname === '/api/v1/memory/main/decisions%2Fa') return [200, '# A\nDecided.'];
    return [404, { title: 'Not found' }];
  } });
  try {
    const put = await w.run(['memory', 'put', 'decisions/a', '--body', '-'], {}, '# A\nDecided.');
    assert.equal(put.status, 0, put.stderr);
    assert.equal(w.seen[0].url, '/api/v1/memory/main/decisions%2Fa');
    assert.equal(w.seen[0].headers['content-type'], 'text/markdown');
    assert.equal(w.seen[0].body, '# A\nDecided.');
    const got = JSON.parse((await w.run(['memory', 'get', 'decisions/a'])).stdout);
    assert.equal(got.content, '# A\nDecided.');
    const hits = JSON.parse((await w.run(['memory', 'search', 'release', 'date'])).stdout);
    assert.equal(hits[0].q, 'release date');
    assert.equal((await w.run(['memory', 'get', 'nothing'])).status, 3);
    const before = w.seen.length;
    assert.equal((await w.run(['memory', 'put', 'x', '--body', '-'], {}, `key ${secret}`)).status, 2);
    assert.equal(w.seen.length, before);
  } finally { w.done(); }
});

test('data: a record must be JSON, is checked by its strings, and put with If-Match', async () => {
  const w = await world({ names: 'North Star\n', answer: (req) => req.method === 'GET' ? [200, { status: 'open' }] : [200, { category: 'tasks', key: 'k', version: 2, etag: 'e2' }] });
  try {
    const put = await w.run(['data', 'put', 'tasks', 'k', '--if-match', 'e1', '--body', '-'], {}, '{"status":"open"}');
    assert.equal(put.status, 0, put.stderr);
    assert.equal(w.seen[0].method, 'PUT');
    assert.equal(w.seen[0].url, '/api/v1/storage/json/tasks/k');
    assert.equal(w.seen[0].headers['if-match'], '"e1"');
    assert.equal((await w.run(['data', 'patch', 'tasks', 'k', '--body', '-'], {}, 'not json')).status, 1);
    assert.equal((await w.run(['data', 'put', 'tasks', 'k', '--body', '-'], {}, '{"client":"North Star"}')).status, 2);
    assert.deepEqual(JSON.parse((await w.run(['data', 'get', 'tasks', 'k'])).stdout), { status: 'open' });
    await w.run(['data', 'list', 'tasks', '--where', 'status:open', '--prefix', 'a/']);
    assert.equal(w.seen.at(-1).url, '/api/v1/storage/json/tasks?prefix=a%2F&where=status%3Aopen&limit=100');
  } finally { w.done(); }
});

test('files: a text file is checked, a binary one by name; a download goes to a file; a link only to a private file', async () => {
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]);
  const w = await world({ answer: (req) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST') return [201, { category: 'docs', key: 'a', size: 7, downloadUrl: 'https://signed.example/x' }];
    if (url.pathname.endsWith('/url')) return [200, { downloadUrl: 'https://signed.example/y', downloadUrlExpiresAt: 't' }];
    return [404, {}];
  } });
  try {
    const image = w.file('a.png', '');
    writeFileSync(image, bytes);
    const put = await w.run(['files', 'put', 'docs', 'a', image, '--type', 'image/png']);
    assert.equal(put.status, 0, put.stderr);
    assert.match(put.stderr, /binary, so only its name was checked/);
    assert.doesNotMatch(put.stdout, /signed\.example/, 'the signed URL of the answer is not printed');
    assert.match(w.seen[0].headers['content-type'], /^multipart\/form-data; boundary=/);
    assert.match(w.seen[0].body, /filename="a\.png"/);
    const text = w.file('notes.txt', `the key ${secret}`);
    assert.equal((await w.run(['files', 'put', 'docs', 'b', text])).status, 2);
    assert.equal((await w.run(['files', 'get', 'docs', 'a'])).status, 1, 'no download without --out');
    const out = join(w.dir, 'link.txt');
    const link = await w.run(['files', 'link', 'docs', 'a', '--out', out]);
    assert.equal(link.status, 0, link.stderr);
    assert.doesNotMatch(link.stdout, /signed\.example/);
    assert.equal(readFileSync(out, 'utf8'), 'https://signed.example/y\n');
    if (process.platform !== 'win32') assert.equal(statSync(out).mode & 0o777, 0o600);
  } finally { w.done(); }
});

test('a connection without the area reaches none of its commands', async () => {
  const w = await world({ config: { version: 2, label: 'demo', connections: [{ name: 'main', areas: ['messaging'], sessions: 'all' }] } });
  try {
    for (const args of [['memory', 'list'], ['data', 'list'], ['files', 'list']]) assert.equal((await w.run(args)).status, 1, args.join(' '));
    assert.equal(w.seen.length, 0);
  } finally { w.done(); }
});
