import test from 'node:test';
import assert from 'node:assert/strict';
import { healthOk, readHealth, runEloProba } from './elo-proba.mjs';

const origin = 'https://websuli.vip';
const sha = 'a'.repeat(40);
const old = 'b'.repeat(40);
const media = 'c'.repeat(32);
const health = { status: 'ok', revision: sha };
const mediaPath = '/api/lesson-clips/media/' + media;
const workerPath = '/pdfjs/pdf.worker.min.mjs';
const probeText = '# WebSuli\n/api/health|"status":"ok"\r\n/api/rt/status|"enabled":true\n' + origin + workerPath + '|@licstart';
const clip = { sectionIndex: 0, clip: { v: 2, scenes: [{ video: media }] } };

function setup(overrides = {}) {
  const calls = [];
  const routes = {
    '/api/health': () => Response.json(health),
    '/api/rt/status': () => Response.json({ mode: 'on', enabled: true, activeMatches: 0 }),
    '/api/lessons': () => Response.json({ lessons: [{ id: 'newest' }, { id: 'ready' }] }),
    '/api/lessons/newest/clips': () => Response.json({ pending: true, clips: [] }),
    '/api/lessons/ready/clips': () => Response.json({ pending: false, clips: [clip] }),
    [mediaPath]: () => new Response('123', { status: 206, headers: { 'Content-Type': 'video/mp4' } }),
    [workerPath]: () => new Response('/* @licstart */'),
    ...overrides,
  };
  const fetchImpl = async (url, opts) => {
    const u = new URL(url);
    calls.push({ u, opts });
    return routes[u.pathname]();
  };
  return { calls, fetchImpl, run: (extra = {}) => runEloProba({ origin, sha, probeText, fetchImpl, ...extra }) };
}

test('health requires a real expected commit, healthy JSON and exactly HTTP 200', () => {
  assert.ok(healthOk(200, health, sha.toUpperCase()));
  for (const bad of [null, undefined, '', '0'.repeat(40), sha.slice(0, 7), 'z'.repeat(40), 123]) {
    assert.equal(healthOk(200, { status: 'ok', revision: bad }, bad), false);
  }
  for (const status of [204, 301, 503, '200']) assert.equal(healthOk(status, health, sha), false);
  assert.equal(healthOk(200, { revision: sha }, sha), false);
  assert.equal(healthOk(200, { status: 'error', revision: sha }, sha), false);
});

test('readHealth reports a valid but different revision separately, never trusts malformed responses', async () => {
  const { fetchImpl } = setup();
  const result = await readHealth({ sha: old, origin, fetchImpl });
  assert.equal(result.ok, false);
  assert.equal(result.revision, sha);
  for (const reply of [
    () => new Response('bad json'), () => Response.json({ status: 'error', revision: sha }),
    () => Response.json(health, { status: 503 }), () => Response.redirect('https://example.invalid/'),
    () => new Response('x'.repeat(8193)), () => { throw new Error('private data'); },
  ]) {
    const r = await readHealth({ sha, origin, fetchImpl: reply });
    assert.equal(r.ok, false);
    assert.equal(r.revision, null);
    assert.doesNotMatch(r.detail, /private data/);
  }
});

test('public GET only, fresh health at both ends, pending lesson skips to existing media, current worker', async () => {
  const { calls, run } = setup();
  assert.equal((await run()).code, 0);
  assert.deepEqual(calls.map(({ u }) => u.pathname), [
    '/api/health', '/api/rt/status', '/api/lessons', '/api/lessons/newest/clips', '/api/lessons/ready/clips',
    mediaPath, workerPath, '/api/health',
  ]);
  assert.notEqual(calls[0].u.href, calls.at(-1).u.href);
  for (const { u, opts } of calls) {
    assert.equal(u.origin, origin);
    assert.equal(opts.method, 'GET');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.cache, 'no-store');
    assert.match(opts.headers['Cache-Control'], /no-cache/);
    assert.ok(opts.signal instanceof AbortSignal);
    assert.equal(opts.headers.Authorization, undefined);
  }
  assert.equal(calls.find(({ u }) => u.pathname === mediaPath).opts.headers.Range, 'bytes=0-1023');
});

test('code clips use an existing audio step and accept a 200 response when Range is ignored', async () => {
  const { run } = setup({
    '/api/lessons/newest/clips': () => Response.json({ pending: false, clips: [{ clip: { v: 3, steps: [{ audio: media }] } }] }),
    [mediaPath]: () => new Response('mp3', { headers: { 'Content-Type': 'audio/mpeg' } }),
  });
  assert.equal((await run({ probeText: '' })).code, 0);
});

test('HTTP and content failures do not produce success', async () => {
  for (const overrides of [
    { '/api/health': () => Response.json(health, { status: 503 }) },
    { '/api/rt/status': () => Response.json({ mode: 'on', enabled: false, activeMatches: 0 }) },
    { '/api/rt/status': () => Response.json({ mode: 'on', enabled: true, activeMatches: null }) },
    { '/api/lessons': () => Response.json({ lessons: [] }) },
    { '/api/lessons/newest/clips': () => Response.json({ clips: null }) },
    { [mediaPath]: () => new Response('not a film') },
    { [mediaPath]: () => new Response('', { headers: { 'Content-Type': 'video/mp4' } }) },
    { [workerPath]: () => new Response('not a PDF worker') },
    { [workerPath]: () => new Response('offline', { status: 503 }) },
  ]) assert.equal((await setup(overrides).run()).code, 1);
  assert.equal((await setup().run({ probeText: '/api/health|missing' })).code, 1);
});

test('no media, revision change or redirect is uncertain and network failures are retryable', async () => {
  const absent = setup({ '/api/lessons/ready/clips': () => Response.json({ pending: true, clips: [] }) });
  assert.equal((await absent.run()).code, 3);
  let count = 0;
  const changed = setup({ '/api/health': () => Response.json(++count === 1 ? health : { ...health, revision: old }) });
  assert.equal((await changed.run()).code, 3);
  const redirect = setup({ [workerPath]: () => Response.redirect('https://example.invalid/') });
  assert.equal((await redirect.run()).code, 3);
  assert.ok(redirect.calls.every(({ u }) => u.origin === origin));
  const offline = setup({ '/api/lessons': () => { throw new Error('private data'); } });
  const result = await offline.run();
  assert.equal(result.code, 2);
  assert.doesNotMatch(result.line, /private data/);
});

test('unknown probes, LOG, untrusted origins, credentials and invalid SHA do not start network calls', async () => {
  const { calls, run } = setup();
  for (const row of ['LOG|abc|5', '/api/admin/x|ok', 'https://other.invalid/api/health|ok', 'malformed',
    'https://name@websuli.vip/api/health|ok', '//other.invalid/api/health|ok', '/api/health|', '/api/health|a|b']) {
    assert.equal((await run({ probeText: row })).code, 3);
  }
  assert.equal((await run({ origin: 'https://other.invalid' })).code, 2);
  assert.equal((await run({ sha: old.slice(0, 8) })).code, 2);
  assert.deepEqual(calls, []);
});
