// The local app server (backend/server.mjs and backend/routes.mjs) on 127.0.0.1 with the fixture
// upstream: static allowlist, request checks, body limits and every /api route. No network.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { startAppServer, staticFile, allowedHostsFor, portBusyMessage, photoVisionFrom, DEFAULT_PORT, PORT_FALLBACKS } from '../../backend/server.mjs';
import { lookupProduct } from '../../backend/routes.mjs';
import { createUpstream } from '../../backend/net.mjs';
import { createClaudeVision } from '../../backend/claude-vision.mjs';
import { fixtureUpstream, fixtureTransport, fixtureImage, FIXTURE } from '../fixtures/web/upstream.mjs';

const SENTENCE = /^[A-Z][\s\S]*\.$/;
let app;
let upstream;
const reasons = [];

test('photo search explains a browser-verification requirement instead of suggesting a transient outage', async () => {
  const transport = fixtureTransport();
  const originalSend = transport.send;
  transport.send = async (req) => req.url.pathname === '/images'
    ? { status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.from('<html><title>Bing Images</title><form action="/images/kblob" data-kblobpowmode></form></html>') }
    : originalSend(req);
  const checked = await startAppServer({ port: 0, upstream: createUpstream({ transport, minIntervalMs: 0 }) });
  try {
    const response = await send({ port: checked.port, method: 'POST', path: '/api/lens', headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1' }, body: fixtureImage('/court-classic-white.jpg') });
    assert.equal(response.status, 200);
    assert.equal(response.json.status, 'unavailable');
    assert.match(response.json.reason, /browser verification/);
    assert.match(response.json.reason, /Open Bing Visual Search/);
    assert.match(response.json.reason, /ANTHROPIC_API_KEY/, 'the reason says how to turn photo search back on');
    assert.match(response.json.reason, /OLLAMA_PHOTO_MODEL/, 'including the free way');
    assert.doesNotMatch(response.json.reason, /Try again in a minute|Check the internet/);
  } finally {
    await checked.close();
  }
});

test('POST /api/lens with Claude: it names the item, then Bing is searched for that name; status says claude', async () => {
  const KEY = 'sk-ant-test-not-a-real-key';
  const asked = [];
  class APIError extends Error {}
  class Anthropic {
    constructor({ apiKey }) {
      assert.equal(apiKey, KEY);
      this.beta = {
        messages: {
          create: async (body) => {
            asked.push(body);
            const search = asked.length === 1 ? 'Court Classic White' : '';
            return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ found: asked.length === 1, brand: 'Court', name: 'Classic', color: 'White', kind: 'sneaker', search }) }] };
          },
        },
      };
    }
  }
  Object.assign(Anthropic, { APIError, APIConnectionError: class extends APIError {}, APIConnectionTimeoutError: class extends APIError {}, AuthenticationError: class extends APIError {}, PermissionDeniedError: class extends APIError {}, RateLimitError: class extends APIError {}, BadRequestError: class extends APIError {} });
  const vision = createClaudeVision({ apiKey: KEY, loadSdk: async () => ({ default: Anthropic }) });
  const bingUpstream = fixtureUpstream();
  const claude = await startAppServer({ port: 0, upstream: bingUpstream, vision });
  const lens = (body, engine = 'claude') => send({ method: 'POST', path: '/api/lens', port: claude.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': engine }, body });
  try {
    const status = await send({ path: '/api/status.json', port: claude.port });
    assert.deepEqual(status.json, { live: true, version: 1, engines: { lookup: 'page', search: 'bing', photo: 'claude', outfits: null } });

    const photo = fixtureImage('/court-classic-white.jpg');
    const found = await lens(photo);
    assert.equal(found.status, 200);
    assert.equal(found.json.status, 'ok');
    assert.equal(found.json.engine, 'claude');
    assert.equal(found.json.query, 'Court Classic White');
    assert.equal(found.json.shopping.length, 2, 'Bing Shopping listings for the name Claude gave');
    assert.equal(found.json.results[0].url, FIXTURE.productUrl);
    assert.equal(bingUpstream.requests.some((r) => r.url.includes('/images')), false, "Bing's photo upload is never used");
    assert.equal(found.body.toString('utf8').includes(KEY), false, 'the key never reaches the browser');

    assert.deepEqual((await lens(photo)).json, found.json);
    assert.equal(asked.length, 1, 'the same photo is answered from the cache, without asking Claude again');

    const other = Buffer.concat([photo, Buffer.from([0])]);
    const none = await lens(other);
    assert.equal(none.json.status, 'no_match');
    assert.match(none.json.reason, /^Claude couldn't name/);
    assert.match(none.json.reason, SENTENCE);

    // A page opened while photos went to Bing said so: the server won't send its photo to Claude.
    const before = asked.length;
    for (const shown of [null /* no header */, 'bing']) {
      const stale = await lens(Buffer.concat([photo, Buffer.from([1])]), shown);
      assert.equal(stale.status, 409);
      assert.equal(stale.json.status, 'unavailable');
      assert.match(stale.json.reason, /Reload Rotation/);
    }
    assert.equal(asked.length, before, 'nothing was sent to Claude');
  } finally {
    await claude.close();
  }
});

test('POST /api/lens with Claude: when Bing fails after Claude named it, the answer says so and a retry asks only Bing', async () => {
  let identified = 0;
  const vision = { model: 'claude-opus-5-5', identify: async () => ((identified += 1), { ok: true, query: 'Court Classic White', brand: 'Court', name: 'Classic', color: 'White', kind: 'sneaker' }) };
  const transport = fixtureTransport();
  const originalSend = transport.send;
  let bingDown = true;
  transport.send = async (req) => {
    if (bingDown && /bing\.com$/.test(req.url.hostname)) throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    return originalSend(req);
  };
  const server = await startAppServer({ port: 0, upstream: createUpstream({ transport, minIntervalMs: 0 }), vision });
  const lens = () => send({ method: 'POST', path: '/api/lens', port: server.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': 'claude' }, body: fixtureImage('/court-classic-white.jpg') });
  try {
    const failed = await lens();
    assert.equal(failed.json.status, 'unavailable', 'not an empty "ok"');
    assert.match(failed.json.reason, SENTENCE);
    bingDown = false;
    const retried = await lens();
    assert.equal(retried.json.status, 'ok', 'the failure was not cached');
    assert.equal(retried.json.shopping.length, 2);
    assert.equal(identified, 1, "Claude's name was kept, so the photo wasn't sent to Claude again");
  } finally {
    await server.close();
  }
});

test('POST /api/lens/name: the photo engine names the photo without searching, and /api/lens then reuses that name', async () => {
  let identified = 0;
  const vision = { engine: 'claude', model: 'claude-haiku-5-5', identify: async (bytes) => ((identified += 1), bytes.at(-1) === 7 ? { ok: false, status: 'no_match' } : { ok: true, query: 'Court Classic White', brand: 'Court', name: 'Classic', color: 'White', kind: 'sneaker' }) };
  const bingUpstream = fixtureUpstream();
  const server = await startAppServer({ port: 0, upstream: bingUpstream, vision });
  const post = (path, body, engine = 'claude') => send({ method: 'POST', path, port: server.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': engine }, body });
  try {
    const photo = fixtureImage('/court-classic-white.jpg');
    const named = await post('/api/lens/name', photo);
    assert.equal(named.status, 200);
    assert.deepEqual(named.json, { status: 'named', engine: 'claude', query: 'Court Classic White' });
    assert.equal(bingUpstream.requests.some((r) => /bing\.com/.test(r.url)), false, 'naming alone searches nothing');

    const found = await post('/api/lens', photo);
    assert.equal(found.json.status, 'ok');
    assert.equal(found.json.query, 'Court Classic White');
    assert.equal(identified, 1, 'the search reused the name instead of sending the photo again');

    const none = await post('/api/lens/name', Buffer.concat([photo, Buffer.from([7])]));
    assert.equal(none.json.status, 'no_match');
    assert.match(none.json.reason, /^Claude couldn't name/);

    const stale = await post('/api/lens/name', Buffer.concat([photo, Buffer.from([1])]), 'bing');
    assert.equal(stale.status, 409, 'a page that told the person Bing gets the photo is refused');
    assert.equal(identified, 2);
  } finally {
    await server.close();
  }

  const bingOnly = await startAppServer({ port: 0, upstream: fixtureUpstream() });
  try {
    const res = await send({ method: 'POST', path: '/api/lens/name', port: bingOnly.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1' }, body: fixtureImage('/court-classic-white.jpg') });
    assert.equal(res.status, 404, 'without a photo engine there is no separate naming step');
  } finally {
    await bingOnly.close();
  }
});

test('POST /api/lens with Claude: a refused key or a missing SDK says what to fix, as a sentence', async () => {
  const failing = (code) => ({ model: 'claude-opus-5-5', identify: async () => ({ ok: false, status: 'unavailable', code }) });
  for (const [code, words] of [['key', /ANTHROPIC_API_KEY/], ['sdk_missing', /npm install/], ['local_limit', /60 photos/], ['rejected', /billing/], ['model', /ANTHROPIC_PHOTO_MODEL/], ['bad_response', /couldn't be read/]]) {
    const server = await startAppServer({ port: 0, upstream: fixtureUpstream(), vision: failing(code) });
    try {
      const res = await send({ method: 'POST', path: '/api/lens', port: server.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': 'claude' }, body: fixtureImage('/court-classic-white.jpg') });
      assert.equal(res.json.status, 'unavailable', code);
      assert.match(res.json.reason, words, code);
      assert.match(res.json.reason, SENTENCE, code);
    } finally {
      await server.close();
    }
  }
});

test('POST /api/lens with the local model: it names the item, then Bing is searched for that name; status says local', async () => {
  const asked = [];
  const vision = {
    engine: 'local',
    model: 'qwen3-vl:8b-instruct',
    identify: async () => (asked.push(1), asked.length === 1 ? { ok: true, query: 'Court Classic White', brand: 'Court', name: 'Classic', color: 'White', kind: 'sneaker' } : { ok: false, status: 'no_match', code: 'not_found' }),
  };
  const bingUpstream = fixtureUpstream();
  const local = await startAppServer({ port: 0, upstream: bingUpstream, vision });
  const lens = (body, engine = 'local') => send({ method: 'POST', path: '/api/lens', port: local.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': engine }, body });
  try {
    const status = await send({ path: '/api/status.json', port: local.port });
    assert.deepEqual(status.json, { live: true, version: 1, engines: { lookup: 'page', search: 'bing', photo: 'local', outfits: null } });

    const photo = fixtureImage('/court-classic-white.jpg');
    const found = await lens(photo);
    assert.equal(found.json.status, 'ok');
    assert.equal(found.json.engine, 'local');
    assert.equal(found.json.query, 'Court Classic White');
    assert.equal(found.json.shopping.length, 2, 'Bing Shopping listings for the name the model gave');
    assert.equal(bingUpstream.requests.some((r) => r.url.includes('/images')), false, "Bing's photo upload is never used");

    const none = await lens(Buffer.concat([photo, Buffer.from([0])]));
    assert.equal(none.json.status, 'no_match');
    assert.match(none.json.reason, /^The local model couldn't name/);
    assert.match(none.json.reason, SENTENCE);

    // A page that said the photo goes to Claude or Bing must not have it named here instead.
    const before = asked.length;
    for (const shown of [null /* no header */, 'bing', 'claude']) {
      const stale = await lens(Buffer.concat([photo, Buffer.from([1])]), shown);
      assert.equal(stale.status, 409, String(shown));
      assert.match(stale.json.reason, /Reload Rotation/);
    }
    assert.equal(asked.length, before, 'nothing was sent to the model');
  } finally {
    await local.close();
  }
});

test('POST /api/lens with the local model: Ollama not running, a missing model or a slow answer says what to do, as a sentence', async () => {
  const failing = (code) => ({ engine: 'local', model: 'qwen3-vl:8b-instruct', identify: async () => ({ ok: false, status: 'unavailable', code }) });
  for (const [code, words] of [['not_running', /ollama serve/], ['model', /ollama pull qwen3-vl:8b-instruct/], ['timeout', /took too long/], ['network', /Ollama/], ['http_error', /Ollama/], ['bad_response', /couldn't be read/]]) {
    const server = await startAppServer({ port: 0, upstream: fixtureUpstream(), vision: failing(code) });
    try {
      const res = await send({ method: 'POST', path: '/api/lens', port: server.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': 'local' }, body: fixtureImage('/court-classic-white.jpg') });
      assert.equal(res.json.status, 'unavailable', code);
      assert.match(res.json.reason, words, code);
      assert.match(res.json.reason, SENTENCE, code);
      assert.doesNotMatch(res.json.reason, /Claude|ANTHROPIC/, code);
    } finally {
      await server.close();
    }
  }
});

test('the photo engine: Claude with ANTHROPIC_API_KEY, else the local model with OLLAMA_PHOTO_MODEL, else Bing', () => {
  assert.equal(photoVisionFrom({}), null);
  assert.equal(photoVisionFrom({ OLLAMA_PHOTO_MODEL: ' ' }), null);
  const local = photoVisionFrom({ OLLAMA_PHOTO_MODEL: 'qwen3-vl:8b-instruct' });
  assert.equal(local.engine, 'local');
  assert.equal(local.model, 'qwen3-vl:8b-instruct');
  const claude = photoVisionFrom({ ANTHROPIC_API_KEY: 'sk-ant-test-not-a-real-key', OLLAMA_PHOTO_MODEL: 'qwen3-vl:8b-instruct' });
  assert.equal(claude.engine, 'claude', 'a Claude key wins');
  const google = photoVisionFrom({ GOOGLE_VISION_API_KEY: 'AIza-test-not-a-real-key', ANTHROPIC_API_KEY: 'sk-ant-test-not-a-real-key', OLLAMA_PHOTO_MODEL: 'qwen3-vl:8b-instruct' });
  assert.equal(google.engine, 'google-claude', 'Google and Claude keys together: Google searches by the photo, Claude names it');
  const googleOnly = photoVisionFrom({ GOOGLE_VISION_API_KEY: 'AIza-test-not-a-real-key', OLLAMA_PHOTO_MODEL: 'qwen3-vl:8b-instruct' });
  assert.equal(googleOnly.engine, 'google', 'a Google Vision key wins over the local model: it is the reverse image search');
});

test('POST /api/lens with Google: pages with a matching image come first, then Bing results for its best guess; status says google', async () => {
  const pages = [{ id: 'web_1', title: 'Court Classic White | Shop', url: 'https://shop.example/court-classic-white', host: 'shop.example', snippet: 'Shows the same image as your photo.', productPage: true }];
  const vision = { engine: 'google', model: 'web-detection', identify: async () => ({ ok: true, query: 'court classic white sneaker', brand: null, name: 'court classic white sneaker', color: null, kind: 'other', pages }) };
  const google = await startAppServer({ port: 0, upstream: fixtureUpstream(), vision });
  const post = (path) => send({ method: 'POST', path, port: google.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': 'google' }, body: fixtureImage('/court-classic-white.jpg') });
  try {
    assert.equal((await send({ path: '/api/status.json', port: google.port })).json.engines.photo, 'google');
    assert.deepEqual((await post('/api/lens/name')).json, { status: 'named', engine: 'google', query: 'court classic white sneaker', matches: 1 });
    const found = await post('/api/lens');
    assert.equal(found.json.status, 'ok');
    assert.equal(found.json.engine, 'google');
    assert.equal(found.json.results[0].url, 'https://shop.example/court-classic-white', 'the reverse image match leads');
    assert.equal(found.json.results[1].url, FIXTURE.productUrl, 'then Bing web results for the best guess');
    assert.deepEqual(found.json.results.map((r) => r.id), found.json.results.map((_, i) => `web_${i + 1}`));
    assert.equal(found.json.shopping.length, 2);
  } finally {
    await google.close();
  }
});

test('POST /api/lens with Google: matching pages still show when Bing is down; failures say what to fix', async () => {
  const pages = [{ id: 'web_1', title: 'Court Classic White | Shop', url: 'https://shop.example/court-classic-white', host: 'shop.example', snippet: 'Shows the same image as your photo.', productPage: true }];
  const vision = { engine: 'google', identify: async () => ({ ok: true, query: 'court classic white sneaker', kind: 'other', pages }) };
  const transport = fixtureTransport();
  transport.send = async () => { throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }); };
  const server = await startAppServer({ port: 0, upstream: createUpstream({ transport, minIntervalMs: 0 }), vision });
  const headers = { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': 'google' };
  try {
    const found = await send({ method: 'POST', path: '/api/lens', port: server.port, headers, body: fixtureImage('/court-classic-white.jpg') });
    assert.equal(found.json.status, 'ok');
    assert.deepEqual(found.json.results.map((r) => r.url), ['https://shop.example/court-classic-white']);
    assert.deepEqual(found.json.shopping, []);
  } finally {
    await server.close();
  }
  for (const [code, words] of [['key', /GOOGLE_VISION_API_KEY/], ['rejected', /Cloud Vision API.*billing/], ['local_limit', /60 photos/], ['timeout', /too long/]]) {
    const failing = await startAppServer({ port: 0, upstream: fixtureUpstream(), vision: { engine: 'google', identify: async () => ({ ok: false, status: 'unavailable', code }) } });
    try {
      const res = await send({ method: 'POST', path: '/api/lens', port: failing.port, headers, body: fixtureImage('/court-classic-white.jpg') });
      assert.equal(res.json.status, 'unavailable', code);
      assert.match(res.json.reason, words, code);
      assert.match(res.json.reason, SENTENCE, code);
    } finally {
      await failing.close();
    }
  }
  const none = await startAppServer({ port: 0, upstream: fixtureUpstream(), vision: { engine: 'google', identify: async () => ({ ok: false, status: 'no_match', code: 'not_found' }) } });
  try {
    const res = await send({ method: 'POST', path: '/api/lens', port: none.port, headers, body: fixtureImage('/court-classic-white.jpg') });
    assert.equal(res.json.status, 'no_match');
    assert.match(res.json.reason, /^Google couldn't find/);
  } finally {
    await none.close();
  }
});

before(async () => {
  upstream = fixtureUpstream();
  app = await startAppServer({ port: 0, upstream });
});
after(() => app.close());

/**
 * A raw request, so tests can set Host, Origin and Sec-Fetch-Site themselves. Headers set to
 * undefined are left out; Host: null sends no Host header at all.
 */
function send({ method = 'GET', path = '/', headers = {}, body = null, port = app.port } = {}) {
  const all = Object.fromEntries(Object.entries({ Host: `127.0.0.1:${port}`, ...headers }).filter(([, v]) => v !== undefined && v !== null));
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, setHost: headers.Host !== null }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const json = /json/.test(res.headers['content-type'] ?? '') && buffer.length ? JSON.parse(buffer.toString('utf8')) : null;
        if (json?.reason) reasons.push(json.reason);
        resolve({ status: res.statusCode, headers: res.headers, body: buffer, json });
      });
    });
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}

const api = (path, value, headers = {}) =>
  send({ method: 'POST', path, headers: { 'Content-Type': 'application/json', 'X-Rotation': '1', Origin: `http://127.0.0.1:${app.port}`, ...headers }, body: Buffer.from(JSON.stringify(value)) });

test('serves only the app: allowlisted files with their types, everything else 404', async () => {
  const ok = {
    '/': 'text/html; charset=utf-8',
    '/index.html': 'text/html; charset=utf-8',
    '/sw.js': 'text/javascript; charset=utf-8',
    '/manifest.webmanifest': 'application/manifest+json; charset=utf-8',
    '/css/tokens.css': 'text/css; charset=utf-8',
    '/js/app.js': 'text/javascript; charset=utf-8',
    '/js/server/urlsafety.js': 'text/javascript; charset=utf-8',
    '/icons/icon.svg': 'image/svg+xml',
    '/dev/components.html': 'text/html; charset=utf-8',
  };
  for (const [path, type] of Object.entries(ok)) {
    const res = await send({ path });
    assert.equal(res.status, 200, path);
    assert.equal(res.headers['content-type'], type, path);
    assert.equal(res.headers['cache-control'], 'no-store', path);
  }
  const head = await send({ method: 'HEAD', path: '/index.html' });
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);

  const hidden = [
    '/package.json',
    '/package-lock.json',
    '/ARCHITECTURE.md',
    '/.env.example',
    '/docs/production.env.example',
    '/.git/config',
    '/node_modules/playwright/package.json',
    '/tests/helpers.mjs',
    '/tests/fixtures/web/upstream.mjs',
    '/backend/server.mjs',
    '/supabase/schema.sql',
    '/docs/PLAN.md',
    '/api/status.json.bak',
    '/js/',
    '/css',
    '/favicon.ico',
    '/js/../package.json',
    '/js/%2e%2e/package.json',
    '/js/..%2fpackage.json',
    '/js/%2e%2e%2f%2e%2e%2f..%2fetc%2fpasswd',
    '/%2e%2e/%2e%2e/etc/passwd',
    '//etc/passwd',
    '/js/\\..\\package.json',
    '/js/.hidden.js',
    '/js/app.js%00.png',
    '/js/%E0%A4%A.js',
  ];
  for (const path of hidden) {
    const res = await send({ path });
    assert.ok(res.status === 404 || (path.startsWith('/api/') && res.status === 403), `${path} -> ${res.status}`);
    assert.ok(!res.body.toString().includes('"devDependencies"'), path);
  }
  assert.equal((await send({ method: 'POST', path: '/index.html' })).status, 405);
  assert.equal(staticFile('/js/../../etc/passwd'), null);
  assert.ok(staticFile('/js/app.js').endsWith('/js/app.js'));
});

test('GET /api/status.json says live, while the committed file says demo mode', async () => {
  const res = await send({ path: '/api/status.json' });
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(res.json, { live: true, version: 1, engines: { lookup: 'page', search: 'bing', photo: 'bing', outfits: null } });
  const committed = JSON.parse(await readFile(new URL('../../api/status.json', import.meta.url), 'utf8'));
  assert.deepEqual(committed, { live: false });
});

test('API requests need POST, X-Rotation: 1, our own Host and Origin, and not a cross-site fetch', async () => {
  const body = { url: FIXTURE.productUrl };
  assert.equal((await api('/api/lookup', body)).json.status, 'found');
  assert.equal((await api('/api/lookup', body, { Origin: undefined })).json.status, 'found', 'no Origin is fine');
  assert.equal((await api('/api/lookup', body, { Host: `localhost:${app.port}`, Origin: `http://localhost:${app.port}` })).json.status, 'found');
  assert.equal((await api('/api/lookup', body, { 'Sec-Fetch-Site': 'same-origin' })).json.status, 'found');

  const refused = [
    { 'X-Rotation': undefined },
    { 'X-Rotation': '0' },
    { Origin: 'https://evil.example' },
    { Origin: 'null' },
    { Origin: `http://localhost:${app.port}` },
    { Host: `evil.example:${app.port}` },
    { Host: `127.0.0.1:${app.port + 1}`, Origin: undefined },
    { 'Sec-Fetch-Site': 'cross-site' },
  ];
  for (const headers of refused) {
    const res = await send({
      method: 'POST',
      path: '/api/lookup',
      headers: { 'Content-Type': 'application/json', 'X-Rotation': '1', Origin: `http://127.0.0.1:${app.port}`, ...headers },
      body: Buffer.from(JSON.stringify(body)),
    });
    assert.equal(res.status, 403, JSON.stringify(headers));
    assert.equal(res.json.status, 'forbidden');
    assert.match(res.json.reason, SENTENCE);
  }
  // Node itself answers 400 to an HTTP/1.1 request without a Host header.
  const noHost = await send({ method: 'POST', path: '/api/lookup', headers: { Host: null, 'Content-Type': 'application/json', 'X-Rotation': '1' }, body: Buffer.from(JSON.stringify(body)) });
  assert.equal(noHost.status, 400);
  const get = await send({ path: '/api/lookup', headers: { 'X-Rotation': '1' } });
  assert.equal(get.status, 403);

  const options = await send({ method: 'OPTIONS', path: '/api/lookup', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-rotation' } });
  assert.equal(options.status, 405);
  assert.ok(!Object.keys(options.headers).some((h) => h.startsWith('access-control-')), 'no CORS headers');
  const missing = await api('/api/nope', {});
  assert.deepEqual([missing.status, missing.json.status], [404, 'not_found']);
});

test('body limits and types: JSON up to 16 KB, photos up to 6 MB and sniffed', async () => {
  const big = await api('/api/lookup', { url: `https://shop.fixture.alt/?q=${'x'.repeat(17 * 1024)}` });
  assert.deepEqual([big.status, big.json.status], [413, 'invalid']);
  const headers = { 'X-Rotation': '1', Host: `127.0.0.1:${app.port}` };
  const text = await send({ method: 'POST', path: '/api/lookup', headers: { ...headers, 'Content-Type': 'text/plain' }, body: Buffer.from('{"url":"x"}') });
  assert.equal(text.status, 415);
  const broken = await send({ method: 'POST', path: '/api/search', headers: { ...headers, 'Content-Type': 'application/json' }, body: Buffer.from('{"query":') });
  assert.equal(broken.status, 400);
  const list = await send({ method: 'POST', path: '/api/search', headers: { ...headers, 'Content-Type': 'application/json' }, body: Buffer.from('["Court Classic"]') });
  assert.equal(list.status, 400);

  const photo = (body, type = 'image/jpeg') => send({ method: 'POST', path: '/api/lens', headers: { ...headers, 'Content-Type': type }, body });
  const tooBig = Buffer.alloc(6 * 1024 * 1024 + 1);
  tooBig.set([0xff, 0xd8, 0xff]);
  assert.deepEqual([(await photo(tooBig)).status, (await photo(tooBig)).json.status], [413, 'invalid']);
  assert.equal((await photo(Buffer.alloc(0))).status, 400);
  const pdf = await photo(Buffer.from('%PDF-1.7 not a photo'));
  assert.deepEqual([pdf.status, pdf.json.status], [415, 'invalid']);
  assert.equal((await photo(fixtureImage('/court-classic-white.jpg'), 'application/octet-stream')).status, 415);
  assert.equal((await photo(fixtureImage('/court-classic-white.jpg'), 'image/heic')).status, 415);
});

test('POST /api/lookup: found, blocked with a cooldown, not a product, and unsafe links refused', async () => {
  const found = await api('/api/lookup', { url: FIXTURE.productShortUrl });
  assert.equal(found.status, 200);
  assert.equal(found.json.status, 'found');
  const { page } = found.json;
  assert.deepEqual(Object.keys(page), ['url', 'requestedUrl', 'host', 'siteName', 'name', 'brand', 'description', 'images', 'price', 'availability', 'condition', 'color', 'sku', 'gtin', 'mpn', 'sizes', 'via', 'fetchedAt']);
  assert.equal(page.url, FIXTURE.productUrl, 'the canonical URL after the redirect');
  assert.equal(page.requestedUrl, FIXTURE.productShortUrl);
  assert.equal(page.host, 'shop.fixture.alt');
  assert.equal(page.name, FIXTURE.product.name);
  assert.equal(page.brand, FIXTURE.product.brand);
  assert.equal(page.siteName, FIXTURE.product.siteName);
  assert.deepEqual(page.price, FIXTURE.product.price);
  assert.equal(page.availability, 'in_stock');
  assert.equal(page.color, FIXTURE.product.color);
  assert.deepEqual(page.sizes, FIXTURE.product.sizes);
  assert.deepEqual(page.images, [FIXTURE.productImageUrl]);
  assert.deepEqual(page.via, ['json-ld', 'meta']);
  assert.ok(!Number.isNaN(Date.parse(page.fetchedAt)));

  const shopify = await api('/api/lookup', { url: FIXTURE.shopifyUrl });
  assert.deepEqual([shopify.json.status, shopify.json.page.price.amountMinor, shopify.json.page.sizes.join(',')], ['found', 6500, '9,10']);
  assert.ok(upstream.requests.some((r) => r.url === `${FIXTURE.shopifyUrl}.js`), 'one Shopify follow-up');

  const blocked = await api('/api/lookup', { url: FIXTURE.blockedUrl });
  assert.deepEqual(blocked.json, { status: 'blocked', host: 'blocked.fixture.alt', reason: blocked.json.reason });
  assert.match(blocked.json.reason, /^Automated lookups aren't allowed on blocked\.fixture\.alt\./);
  const sent = upstream.requests.length;
  assert.equal((await api('/api/lookup', { url: 'https://blocked.fixture.alt/products/other' })).json.status, 'blocked');
  assert.equal(upstream.requests.length, sent, 'the blocked store is not contacted again during its cooldown');

  const home = await api('/api/lookup', { url: FIXTURE.homeUrl });
  assert.deepEqual([home.json.status, home.json.host, home.json.page.name], ['not_product', 'shop.fixture.alt', 'Fixture Shoe Co. | Shoes for every day']);
  const missing = await api('/api/lookup', { url: FIXTURE.missingUrl });
  assert.deepEqual([missing.json.status, missing.json.page], ['not_product', null]);
  const unknown = await api('/api/lookup', { url: 'https://nowhere.fixture.alt/products/1' });
  assert.deepEqual([unknown.json.status, unknown.json.host], ['unavailable', 'nowhere.fixture.alt']);

  const before = upstream.requests.length;
  const unsafe = {
    'http://127.0.0.1/': 'private_address',
    'http://localtest.me/': 'private_address',
    [FIXTURE.privateDnsUrl]: 'private_address',
    [FIXTURE.privateRedirectUrl]: 'private_address',
    'http://169.254.169.254/latest/meta-data/': 'private_address',
    'http://localhost:8130/api/status.json': 'local_host',
    'ftp://shop.fixture.alt/file': 'scheme',
    '': 'empty',
  };
  for (const [url, code] of Object.entries(unsafe)) {
    const res = await api('/api/lookup', { url });
    assert.deepEqual([res.json.status, res.json.code], ['invalid_url', code], url);
  }
  assert.equal(upstream.requests.length - before, 1, 'only the redirecting fixture page was contacted; its private target never was');
});

test('POST /api/search: Bing web results and free Shopping listings; short queries are invalid', async () => {
  const res = await api('/api/search', { query: '  Court   Classic White ' });
  assert.equal(res.json.status, 'ok');
  assert.equal(res.json.engine, 'bing');
  assert.equal(res.json.query, 'Court Classic White');
  assert.deepEqual(
    res.json.shopping.map((l) => [l.id, l.seller, l.price, l.source]),
    [
      ['shop_1', 'Fixture Shoe Co.', { amountMinor: 8900, currency: 'USD' }, 'bing_shopping'],
      ['shop_2', 'Second Street Fixture', { amountMinor: 7499, currency: 'USD' }, 'bing_shopping'],
    ],
  );
  assert.deepEqual(
    res.json.results.map((r) => [r.id, r.host, r.productPage]),
    [
      ['web_1', 'shop.fixture.alt', true],
      ['web_2', 'blocked.fixture.alt', true],
      ['web_3', 'wiki.fixture.alt', false],
    ],
  );
  assert.equal((await api('/api/search', { query: 'a' })).json.status, 'invalid');
  assert.equal((await api('/api/search', { query: 'x'.repeat(201) })).json.status, 'invalid');
  assert.equal((await api('/api/search', {})).json.status, 'invalid');
});

test('POST /api/lens: Bing visual search for the photo, cached by its hash; no name is no_match', async () => {
  const photo = fixtureImage('/court-classic-white.jpg');
  const lens = (body, port = app.port) => send({ method: 'POST', path: '/api/lens', port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', Host: `127.0.0.1:${port}` }, body });
  const first = await lens(photo);
  assert.equal(first.status, 200);
  assert.equal(first.json.status, 'ok');
  assert.equal(first.json.query, FIXTURE.lensQuery);
  assert.equal(first.json.shopping.length, 2);
  assert.equal(first.json.results[0].url, FIXTURE.productUrl);
  const uploads = upstream.requests.filter((r) => r.url.includes('/images/kblob')).length;
  assert.deepEqual((await lens(photo)).json, first.json);
  assert.equal(upstream.requests.filter((r) => r.url.includes('/images/kblob')).length, uploads, 'the same photo is answered from the cache');

  const other = await startAppServer({ port: 0, upstream: fixtureUpstream({ lensQuery: null }) });
  try {
    const none = await lens(photo, other.port);
    assert.equal(none.json.status, 'no_match');
    assert.match(none.json.reason, SENTENCE);
  } finally {
    await other.close();
  }
});

test('POST /api/image: the image bytes with their sniffed type, or a JSON error', async () => {
  const image = await api('/api/image', { url: FIXTURE.productImageUrl });
  assert.equal(image.status, 200);
  assert.equal(image.headers['content-type'], 'image/jpeg');
  assert.equal(image.headers['x-final-url'], FIXTURE.productImageUrl);
  assert.equal(image.headers['cache-control'], 'no-store');
  assert.ok(image.body.equals(fixtureImage('/court-classic-white.jpg')));

  const notImage = await api('/api/image', { url: FIXTURE.notImageUrl });
  assert.deepEqual([notImage.status, notImage.json.status], [415, 'unsupported']);
  const local = await api('/api/image', { url: 'http://127.0.0.1/secret.png' });
  assert.deepEqual([local.status, local.json.status, local.json.code], [400, 'invalid_url', 'private_address']);
  const gone = await api('/api/image', { url: 'https://cdn.fixture.alt/missing.jpg' });
  assert.deepEqual([gone.status, gone.json.status], [502, 'unavailable']);
  const blocked = await api('/api/image', { url: 'https://blocked.fixture.alt/image.jpg' });
  assert.deepEqual([blocked.status, blocked.json.status], [502, 'blocked']);
});

test('every reason the API gave is a sentence that can be shown, with no apology', () => {
  assert.ok(reasons.length > 20);
  for (const reason of reasons) {
    assert.match(reason, SENTENCE, reason);
    assert.doesNotMatch(reason, /sorry|apolog/i, reason);
  }
});

test('LAN binding adds the bound address to the allowed Host values', () => {
  assert.deepEqual([...allowedHostsFor('127.0.0.1', 8130)], ['127.0.0.1:8130', 'localhost:8130']);
  assert.ok(allowedHostsFor('192.168.1.20', 8130).has('192.168.1.20:8130'));
  assert.ok(allowedHostsFor('::1', 8130).has('[::1]:8130'));
  assert.ok(allowedHostsFor('0.0.0.0', 8130).has('127.0.0.1:8130'));
});

test('the service worker leaves api/ to the network and uses a new cache name', async () => {
  const source = await readFile(new URL('../../sw.js', import.meta.url), 'utf8');
  const listeners = {};
  const self = { location: new URL('https://ttakita.example/ist300-sandbox/closet-advisor/sw.js'), addEventListener: (type, fn) => (listeners[type] = fn), skipWaiting() {}, clients: { claim() {} } };
  const opened = [];
  const added = [];
  const fetchInits = [];
  const caches = { open: async (name) => (opened.push(name), { match: async () => undefined, put: async () => {}, addAll: async (requests) => added.push(...requests) }), keys: async () => [] };
  // A worker resolves relative URLs against its own location.
  const WorkerRequest = class extends Request {
    constructor(url, init) {
      super(new URL(url, self.location), init);
    }
  };
  vm.runInNewContext(source, { self, caches, URL, Request: WorkerRequest, fetch: async (request, init) => (fetchInits.push(init), new Response('ok')) });
  const handled = (url, method = 'GET') => {
    let responded = false;
    listeners.fetch({ request: { url, method, mode: 'cors' }, respondWith: () => (responded = true) });
    return responded;
  };
  assert.equal(handled('https://ttakita.example/ist300-sandbox/closet-advisor/api/status.json'), false);
  assert.equal(handled('https://ttakita.example/ist300-sandbox/closet-advisor/api/lookup', 'POST'), false);
  assert.equal(handled('https://ttakita.example/ist300-sandbox/closet-advisor/js/app.js'), true);
  assert.equal(handled('https://cdn.jsdelivr.net/npm/tesseract.js'), false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(opened, ['rotation-v6']);
  // Refreshes and the install skip the browser's HTTP cache, so old and new modules can't mix.
  assert.deepEqual(fetchInits.map((init) => init?.cache), ['no-cache']);
  let installed;
  listeners.install({ waitUntil: (promise) => (installed = promise) });
  await installed;
  assert.ok(added.length > 5 && added.every((r) => r instanceof Request && r.cache === 'reload'));
});

test('the port: a busy one falls back to the next free port only when fallbacks are allowed', async (t) => {
  // The test picks its own base port (a free one from the OS, then held), never 8130.
  const blocker = http.createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  t.after(() => blocker.close());
  const base = blocker.address().port;

  const moved = await startAppServer({ port: base, portFallbacks: 9, upstream: fixtureUpstream() });
  try {
    assert.ok(moved.port > base && moved.port <= base + 9, `bound ${moved.port} for base ${base}`);
    assert.equal(moved.requestedPort, base);
    assert.equal(moved.url, `http://127.0.0.1:${moved.port}/`);
    const status = await send({ path: '/api/status.json', port: moved.port });
    assert.equal(status.json.live, true, 'the Host check uses the port that was bound');
  } finally {
    await moved.close();
  }
  // A port that was asked for is used or nothing is.
  await assert.rejects(startAppServer({ port: base, upstream: fixtureUpstream() }), { code: 'EADDRINUSE' });
  await assert.rejects(startAppServer({ port: base, portFallbacks: 0, upstream: fixtureUpstream() }), { code: 'EADDRINUSE' });

  assert.deepEqual([DEFAULT_PORT, PORT_FALLBACKS], [8130, 9]);
  assert.equal(portBusyMessage(8130), 'Port 8130 is already in use. Pick another port: PORT=8140 npm start, or npm start -- --port 8140.');
  assert.equal(portBusyMessage(8130, 9), 'Ports 8130 to 8139 are all in use. Pick another port: PORT=8140 npm start, or npm start -- --port 8140.');
  assert.equal(portBusyMessage(9000), 'Port 9000 is already in use. Pick another port: PORT=9001 npm start, or npm start -- --port 9001.');
});

test('reasons say what happened when Bing answers unexpectedly; OPTIONS on status.json names GET', async () => {
  const base = fixtureTransport();
  const transport = {
    resolve: base.resolve,
    async send(req) {
      if (req.url.pathname === '/search' || req.url.pathname === '/shop') return { status: 500, headers: { 'content-type': 'text/html' }, body: Buffer.from('<html><body>Server error</body></html>') };
      if (req.url.pathname === '/images/kblob') return { status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.from('<html><body>A new upload page</body></html>') };
      return base.send(req);
    },
  };
  const odd = await startAppServer({ port: 0, upstream: createUpstream({ transport, minIntervalMs: 0 }) });
  try {
    const search = await send({ method: 'POST', path: '/api/search', port: odd.port, headers: { 'Content-Type': 'application/json', 'X-Rotation': '1' }, body: Buffer.from(JSON.stringify({ query: FIXTURE.query })) });
    assert.equal(search.json.status, 'unavailable');
    assert.match(search.json.reason, /^Bing answered with an error\./);
    const lens = await send({ method: 'POST', path: '/api/lens', port: odd.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1' }, body: fixtureImage('/court-classic-white.jpg') });
    assert.equal(lens.json.status, 'unavailable');
    assert.match(lens.json.reason, /doesn't understand/);
    for (const reason of [search.json.reason, lens.json.reason]) {
      assert.match(reason, SENTENCE);
      assert.doesNotMatch(reason, /internet connection/, reason);
    }
    const options = await send({ method: 'OPTIONS', path: '/api/status.json', port: odd.port });
    assert.deepEqual([options.status, options.headers.allow], [405, 'GET, HEAD']);
    assert.match(options.json.reason, /only answers GET requests/);
    assert.equal((await send({ method: 'PUT', path: '/api/status.json', port: odd.port })).status, 405);
  } finally {
    await odd.close();
  }
});

test('a lookup answered from the cache reports when the page was really fetched', async () => {
  let t = Date.parse('2026-10-15T12:00:00Z');
  const now = () => t;
  const cached = fixtureUpstream({ now });
  const first = await lookupProduct(cached, FIXTURE.productUrl, { now });
  t += 14 * 60 * 1000;
  const second = await lookupProduct(cached, FIXTURE.productUrl, { now });
  assert.equal(first.status, 'found');
  assert.equal(first.page.fetchedAt, '2026-10-15T12:00:00.000Z');
  assert.equal(second.page.fetchedAt, '2026-10-15T12:00:00.000Z', 'not "checked just now" for a 14-minute-old answer');
  assert.equal(cached.requests.filter((r) => r.url === FIXTURE.productUrl).length, 1);
});

test('Google and Claude together: Claude names the item, Google pages lead, and either alone still answers', async () => {
  const { createCombinedVision } = await import('../../backend/combined-vision.mjs');
  const pages = [{ title: 'Court Classic | Fixture', url: 'https://shop.fixture.alt/p/court-classic-white', host: 'shop.fixture.alt' }];
  const googleOk = { engine: 'google', identify: async () => ({ ok: true, query: 'white sneaker', brand: null, name: 'white sneaker', color: null, kind: 'other', pages }) };
  const googleNone = { engine: 'google', identify: async () => ({ ok: false, status: 'no_match', code: 'not_found' }) };
  const claudeOk = { engine: 'claude', model: 'claude-haiku-5-5', identify: async () => ({ ok: true, query: 'Fixture Court Classic white leather sneaker', brand: 'Fixture', name: 'Court Classic', color: 'white', kind: 'sneaker' }) };
  const claudeDown = { engine: 'claude', model: 'claude-haiku-5-5', identify: async () => { throw new Error('network'); } };
  const both = createCombinedVision(googleOk, claudeOk);
  assert.equal(both.engine, 'google-claude');
  assert.equal(both.model, 'web-detection + claude-haiku-5-5');
  const named = await both.identify(new Uint8Array([1]), 'image/jpeg');
  assert.equal(named.query, 'Fixture Court Classic white leather sneaker', "Claude's name is searched");
  assert.deepEqual(named.pages, pages, "Google's pages come along");
  assert.equal((await createCombinedVision(googleOk, claudeDown).identify(new Uint8Array([1]), 'image/jpeg')).query, 'white sneaker', "Google's guess when Claude fails");
  const claudeOnly = await createCombinedVision(googleNone, claudeOk).identify(new Uint8Array([1]), 'image/jpeg');
  assert.equal(claudeOnly.ok, true);
  assert.equal(claudeOnly.pages, undefined, 'no pages at all when Google failed (not "found none")');
  assert.equal((await createCombinedVision(googleNone, claudeDown).identify(new Uint8Array([1]), 'image/jpeg')).ok, false);
});

test('ROTATION_PUBLIC_URL: the server also answers at that one https address and accepts its origin', async () => {
  const { publicAddress } = await import('../../backend/server.mjs');
  assert.deepEqual(publicAddress('https://abc-def.trycloudflare.com'), { host: 'abc-def.trycloudflare.com', origin: 'https://abc-def.trycloudflare.com', url: 'https://abc-def.trycloudflare.com/' });
  assert.equal(publicAddress(''), null);
  assert.throws(() => publicAddress('http://abc.trycloudflare.com'), /https/);
  assert.throws(() => publicAddress('https://user:pw@abc.trycloudflare.com'), /https/);
  const app = await startAppServer({ port: 0, upstream: fixtureUpstream(), publicUrl: 'https://abc-def.trycloudflare.com' });
  try {
    const search = (headers) => send({ method: 'POST', path: '/api/search', port: app.port, headers: { 'Content-Type': 'application/json', 'X-Rotation': '1', ...headers }, body: JSON.stringify({ query: 'court classic' }) });
    assert.notEqual((await search({ Host: 'abc-def.trycloudflare.com', Origin: 'https://abc-def.trycloudflare.com' })).status, 403, 'the public address is accepted');
    assert.equal((await search({ Host: 'abc-def.trycloudflare.com', Origin: 'https://evil.example' })).status, 403, 'other sites are still refused');
    assert.equal((await search({ Host: 'other.trycloudflare.com', Origin: 'https://other.trycloudflare.com' })).status, 403, 'other tunnel addresses are refused');
  } finally {
    await app.close();
  }
});

test('POST /api/lens in exact mode (Rotation Lite): only Google\'s own matches with their pictures, and Bing is never asked', async () => {
  const pages = [
    { id: 'web_1', title: 'Court Classic White | Shop', url: 'https://shop.example/court-classic-white', host: 'shop.example', snippet: 'Shows the same image as your photo.', match: 'exact', imageUrl: 'https://shop.example/img/court.jpg' },
    { id: 'web_2', title: 'Best white sneakers', url: 'https://blog.example/best', host: 'blog.example', snippet: 'Shows part of an image like your photo.', match: 'partial', imageUrl: 'https://blog.example/a.jpg' },
  ];
  let found = pages;
  const vision = { engine: 'google-claude', model: 'web-detection + fake', identify: async () => ({ ok: true, query: 'court classic white sneaker', brand: null, name: 'court classic white sneaker', color: 'white', kind: 'sneaker', pages: found }) };
  const upstream = fixtureUpstream();
  const server = await startAppServer({ port: 0, upstream, vision });
  const post = (body, exact = true) =>
    send({ method: 'POST', path: '/api/lens', port: server.port, headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': 'google-claude', ...(exact ? { 'X-Rotation-Photo-Mode': 'exact' } : {}) }, body });
  try {
    const answer = (await post(fixtureImage('/court-classic-white.jpg'))).json;
    assert.equal(answer.status, 'ok');
    assert.equal(answer.mode, 'exact');
    assert.equal(answer.query, 'court classic white sneaker', 'the name still comes back to fill in the form');
    assert.deepEqual(answer.shopping, [], 'no Bing Shopping listings');
    assert.deepEqual(answer.results.map((r) => [r.url, r.match, r.imageUrl]), pages.map((p) => [p.url, p.match, p.imageUrl]));
    assert.equal(upstream.requests.length, 0, 'nothing is searched for the name');

    // No exact match (or Google couldn't answer: no pages at all): similar items for the name instead.
    for (const pagesNow of [[], undefined]) {
      found = pagesNow;
      const before = upstream.requests.length;
      const similar = (await post(Buffer.concat([fixtureImage('/court-classic-white.jpg'), Buffer.from([pagesNow ? 0 : 1])]))).json;
      assert.equal(similar.status, 'ok');
      assert.equal(similar.mode, 'similar', 'marked as not exact');
      assert.equal(similar.query, 'court classic white sneaker');
      assert.ok(similar.shopping.length + similar.results.length > 0, 'similar items come back');
      // The second time, the same name is answered from the 15-minute search cache.
      if (pagesNow) assert.ok(upstream.requests.length > before, 'Bing was searched for the name');
    }
  } finally {
    await server.close();
  }
});

test('POST /api/outfits: Rotation AI outfits from a fake generator; status says so; without a key there is no route', async () => {
  const calls = [];
  const outfits = {
    engine: 'claude',
    model: 'fake',
    perHour: 7, // ROTATION_OUTFITS_PER_HOUR=7, not the default 60
    suggest: async (items, opts) => {
      calls.push({ items, opts });
      return { ok: true, outfits: [{ name: 'Weekend', itemIds: ['a', 'b'], why: 'Navy and white always work.' }] };
    },
  };
  const server = await startAppServer({ port: 0, upstream: fixtureUpstream(), outfits });
  const post = (port, body) => send({ method: 'POST', path: '/api/outfits', port, headers: { 'Content-Type': 'application/json', 'X-Rotation': '1' }, body: JSON.stringify(body) });
  try {
    assert.equal((await send({ path: '/api/status.json', port: server.port })).json.engines.outfits, 'claude');
    const items = [{ id: 'a', name: 'Navy tee', kind: 'tops', color: 'navy' }, { id: 'b', name: 'White jeans', kind: 'bottoms', color: 'white' }];
    const got = await post(server.port, { items, count: 2 });
    assert.equal(got.status, 200);
    assert.deepEqual(got.json, { status: 'ok', engine: 'claude', outfits: [{ name: 'Weekend', itemIds: ['a', 'b'], why: 'Navy and white always work.' }] });
    assert.deepEqual(calls[0].items, items);
    assert.equal(calls[0].opts.count, 2);

    outfits.suggest = async () => ({ ok: false, status: 'unavailable', code: 'local_limit' });
    const limited = (await post(server.port, { items })).json;
    assert.equal(limited.status, 'unavailable');
    assert.match(limited.reason, SENTENCE);
    assert.match(limited.reason, /7 times in the last hour/, 'the configured cap, not the default');
    assert.doesNotMatch(limited.reason, /\b60\b/);
  } finally {
    await server.close();
  }
  const plain = await startAppServer({ port: 0, upstream: fixtureUpstream() });
  try {
    assert.equal((await send({ path: '/api/status.json', port: plain.port })).json.engines.outfits, null);
    assert.equal((await post(plain.port, { items: [] })).status, 404);
  } finally {
    await plain.close();
  }
});

test('hourly caps come from ROTATION_PHOTOS_PER_HOUR and ROTATION_OUTFITS_PER_HOUR, 1 to 1000, else 60', async () => {
  const { hourlyLimitFrom } = await import('../../backend/server.mjs');
  assert.equal(hourlyLimitFrom(undefined, 60), 60);
  assert.equal(hourlyLimitFrom('300', 60), 300);
  assert.equal(hourlyLimitFrom(' 5 ', 60), 5);
  for (const bad of ['0', '-3', '1001', '2.5', 'lots', '']) assert.equal(hourlyLimitFrom(bad, 60), 60, bad);
});
