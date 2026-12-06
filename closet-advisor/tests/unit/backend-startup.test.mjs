// npm start's run path (backend/server.mjs), story B1 "the server starts from the README": which
// .env files it reads and which one wins, where it listens, what it prints, and that a reached
// hourly cap names the configured number. Real temp files, plain objects as the environment, and
// servers on 127.0.0.1 with the fixture upstream and fake SDKs. No network, no keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import {
  DEFAULT_PORT,
  ENV_FILES,
  PORT_FALLBACKS,
  REPO_ROOT,
  ROOT,
  listenAddressFrom,
  loadEnvFiles,
  outfitGeneratorFrom,
  photoVisionFrom,
  startAppServer,
  startupMessages,
} from '../../backend/server.mjs';
import { createClaudeOutfits } from '../../backend/claude-outfits.mjs';
import { createClaudeVision } from '../../backend/claude-vision.mjs';
import { createGoogleVision } from '../../backend/google-vision.mjs';
import { fixtureImage, fixtureUpstream } from '../fixtures/web/upstream.mjs';

const ANTHROPIC = 'sk-ant-test-not-a-real-key';
const GOOGLE = 'AIza-test-not-a-real-key';
// Every variable the prototype reads, the ones the repo-root .env.example must list.
const PROTOTYPE_VARIABLES = [
  'ANTHROPIC_API_KEY',
  'GOOGLE_VISION_API_KEY',
  'OLLAMA_PHOTO_MODEL',
  'ANTHROPIC_PHOTO_MODEL',
  'ANTHROPIC_OUTFIT_MODEL',
  'ROTATION_PHOTOS_PER_HOUR',
  'ROTATION_OUTFITS_PER_HOUR',
  'ROTATION_PUBLIC_URL',
  'PORT',
  'HOST',
];

/** A new empty folder, removed when the test ends. */
async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'rotation-env-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** A request to a test server on 127.0.0.1, with its JSON answer. */
function send({ port, method = 'GET', path = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode, json: /json/.test(res.headers['content-type'] ?? '') && text ? JSON.parse(text) : null });
      });
    });
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}

test('B1 .env files: the environment wins, then closet-advisor/.env, then the root .env; an empty line leaves a variable to the next file', async (t) => {
  const dir = await tempDir(t);
  const app = join(dir, 'closet-advisor.env');
  const root = join(dir, 'root.env');
  await writeFile(app, ['IN_BOTH=from-app', 'ONLY_APP=app', 'EMPTY_IN_APP=', 'SHELL_SET=from-app', 'SHELL_EMPTY=from-app', 'TWICE=first', 'TWICE=second'].join('\n'));
  await writeFile(root, ['IN_BOTH=from-root', 'ONLY_ROOT=root', 'EMPTY_IN_APP=from-root', 'SHELL_SET=from-root', 'EMPTY_EVERYWHERE='].join('\n'));
  const env = { SHELL_SET: 'from-shell', SHELL_EMPTY: '' };
  const warnings = [];
  const read = loadEnvFiles([app, root], { env, warn: (message) => warnings.push(message) });
  assert.deepEqual(read, [app, root]);
  assert.deepEqual(warnings, []);
  assert.deepEqual(env, {
    SHELL_SET: 'from-shell',
    SHELL_EMPTY: '', // `ANTHROPIC_API_KEY= npm start` still turns a key off
    IN_BOTH: 'from-app',
    ONLY_APP: 'app',
    EMPTY_IN_APP: 'from-root', // a key left empty in closet-advisor/.env doesn't hide the root one
    TWICE: 'second', // within one file the last line counts
    ONLY_ROOT: 'root',
    EMPTY_EVERYWHERE: '',
  });

  // Left out, `env` is process.env itself (a variable name no one else uses, removed afterwards).
  const name = `ROTATION_TEST_ENV_${process.pid}_${Date.now()}`;
  const own = join(dir, 'own.env');
  await writeFile(own, `${name}=from-file\n`);
  try {
    loadEnvFiles([own]);
    assert.equal(process.env[name], 'from-file');
  } finally {
    delete process.env[name];
  }
});

test("B1 .env files: a missing one is skipped quietly; one that can't be read is named, and the next one is still read", async (t) => {
  const dir = await tempDir(t);
  const unreadable = join(dir, 'closet-advisor', '.env');
  await mkdir(unreadable, { recursive: true }); // a folder where the file should be: reading it fails
  const root = join(dir, '.env');
  await writeFile(root, 'FROM_ROOT=yes\n');
  const env = {};
  const warnings = [];
  const read = loadEnvFiles([join(dir, 'missing', '.env'), unreadable, root], { env, warn: (message) => warnings.push(message) });
  assert.deepEqual(read, [root]);
  assert.deepEqual(env, { FROM_ROOT: 'yes' });
  assert.equal(warnings.length, 1, 'only the unreadable file is reported, not the missing one');
  assert.ok(warnings[0].includes(unreadable), 'the warning names the file');
  assert.match(warnings[0], /couldn't be read, so it was skipped/);
});

test('B1 npm start reads closet-advisor/.env first, then the .env at the repo root', () => {
  assert.equal(REPO_ROOT, join(ROOT, '..'));
  assert.deepEqual(ENV_FILES, [join(ROOT, '.env'), join(ROOT, '..', '.env')]);
});

test('B1 cp .env.example .env at the repo root: every variable the server reads, all empty, and the copy starts on 127.0.0.1 with the paid features off', async (t) => {
  const template = await readFile(join(REPO_ROOT, '.env.example'), 'utf8');
  const listed = parseEnv(template);
  assert.deepEqual(Object.keys(listed).sort(), [...PROTOTYPE_VARIABLES].sort());
  for (const [key, value] of Object.entries(listed)) assert.equal(value, '', `${key} has no value in the committed template`);

  // The grader's copy, read the way npm start reads it (no closet-advisor/.env on their computer).
  const dir = await tempDir(t);
  const copy = join(dir, '.env');
  await writeFile(copy, template);
  const env = {};
  assert.deepEqual(loadEnvFiles([join(dir, 'closet-advisor', '.env'), copy], { env }), [copy]);
  assert.deepEqual(listenAddressFrom({}, env), { port: DEFAULT_PORT, host: '127.0.0.1', portFallbacks: PORT_FALLBACKS }, 'the empty HOST= line means this computer only');
  assert.equal(photoVisionFrom(env), null, 'no photo engine until a key is filled in');
  assert.equal(outfitGeneratorFrom(env), null, 'no Rotation AI outfits until ANTHROPIC_API_KEY is filled in');
  const server = await startAppServer({ port: 0, host: env.HOST, upstream: fixtureUpstream(), publicUrl: env.ROTATION_PUBLIC_URL || null });
  try {
    assert.equal(server.server.address().address, '127.0.0.1');
    assert.equal((await send({ port: server.port, path: '/api/status.json' })).json.live, true);
  } finally {
    await server.close();
  }
});

test('B1 where npm start listens: an empty HOST or --host means 127.0.0.1, never every interface', async () => {
  for (const [args, env] of [
    [{}, {}],
    [{}, { HOST: '' }],
    [{}, { HOST: '   ' }],
    [{ host: '' }, {}],
    [{ host: '' }, { HOST: '0.0.0.0' }],
    [{ host: true }, {}],
  ]) {
    assert.equal(listenAddressFrom(args, env).host, '127.0.0.1', JSON.stringify({ args, env }));
  }
  assert.equal(listenAddressFrom({}, { HOST: '0.0.0.0' }).host, '0.0.0.0', 'asking for the network is kept');
  assert.equal(listenAddressFrom({ host: '192.168.1.20' }, { HOST: '0.0.0.0' }).host, '192.168.1.20', 'the command line wins');

  // startAppServer itself: an empty host would make Node listen on every interface.
  const server = await startAppServer({ port: 0, host: '', upstream: fixtureUpstream() });
  try {
    assert.equal(server.server.address().address, '127.0.0.1');
    assert.equal(server.url, `http://127.0.0.1:${server.port}/`);
  } finally {
    await server.close();
  }
});

test('B1 which port: an empty PORT is 8130 with its fallbacks, a chosen port has none, and a bad one stops with a sentence', () => {
  for (const [args, env] of [
    [{}, {}],
    [{}, { PORT: '' }],
    [{}, { PORT: '  ' }],
    [{ port: true }, {}],
  ]) {
    const { port, portFallbacks } = listenAddressFrom(args, env);
    assert.deepEqual({ port, portFallbacks }, { port: 8130, portFallbacks: 9 }, JSON.stringify({ args, env }));
  }
  assert.deepEqual(listenAddressFrom({}, { PORT: '8140' }), { port: 8140, host: '127.0.0.1', portFallbacks: 0 });
  assert.deepEqual(listenAddressFrom({ port: '8150' }, { PORT: '8140' }), { port: 8150, host: '127.0.0.1', portFallbacks: 0 }, 'the command line wins');
  for (const bad of ['abc', '0', '65536', '81.5', '-1', '0x1f90']) {
    assert.throws(() => listenAddressFrom({}, { PORT: bad }), { message: /^The port must be a whole number from 1 to 65535, not .+\.$/ }, bad);
  }
});

test('B1 the startup log with no keys names every way to turn on photo search and outfits, and the file to put them in', () => {
  const lines = startupMessages({ url: 'http://127.0.0.1:8130/', port: 8130, requestedPort: 8130, host: '127.0.0.1', envFiles: [ENV_FILES[1]] });
  assert.equal(lines[0], 'Rotation is running at http://127.0.0.1:8130/');
  assert.ok(lines.includes('Rotation Lite is at http://127.0.0.1:8130/lite/'));
  assert.ok(lines.includes('Settings were read from the .env at the repo root.'));
  const photo = lines.find((line) => line.startsWith('Photo search uses Bing'));
  for (const words of ['GOOGLE_VISION_API_KEY', 'ANTHROPIC_API_KEY', 'OLLAMA_PHOTO_MODEL', 'the .env at the repo root', 'restart npm start']) assert.ok(photo?.includes(words), words);
  const outfits = lines.find((line) => line.startsWith('Rotation AI outfits'));
  assert.equal(outfits, 'Rotation AI outfits are off. To turn them on, add ANTHROPIC_API_KEY to the .env at the repo root, then restart npm start.');

  assert.equal(startupMessages({ url: 'http://127.0.0.1:8130/', port: 8130, requestedPort: 8130, host: '127.0.0.1' }).some((line) => line.startsWith('Settings')), false, 'no line when no .env was read');
  const moved = startupMessages({ url: 'http://127.0.0.1:8131/', port: 8131, requestedPort: 8130, host: '127.0.0.1', publicUrl: 'https://from-root.invalid', envFiles: ENV_FILES });
  assert.equal(moved[0], 'Port 8130 is in use, so Rotation is using port 8131 instead.');
  assert.ok(moved.includes('Settings were read from closet-advisor/.env and the .env at the repo root. Where both give a variable a value, closet-advisor/.env wins.'));
  assert.ok(moved.some((line) => line.startsWith('Also answering at https://from-root.invalid/ (ROTATION_PUBLIC_URL)')));
});

test('the startup log shows the hourly caps from ROTATION_PHOTOS_PER_HOUR and ROTATION_OUTFITS_PER_HOUR, not the default 60', () => {
  // On 0.0.0.0, so the "anyone on your network" lines with the photo cap are printed too.
  const base = { url: 'http://127.0.0.1:8130/', port: 8130, requestedPort: 8130, host: '0.0.0.0' };
  for (const [keys, engine, words] of [
    [{ GOOGLE_VISION_API_KEY: GOOGLE, ANTHROPIC_API_KEY: ANTHROPIC }, 'google-claude', 'up to 7 an hour each'],
    [{ GOOGLE_VISION_API_KEY: GOOGLE }, 'google', 'up to 7 an hour)'],
    [{ ANTHROPIC_API_KEY: ANTHROPIC }, 'claude', 'up to 7 an hour)'],
  ]) {
    const env = { ...keys, ROTATION_PHOTOS_PER_HOUR: '7', ROTATION_OUTFITS_PER_HOUR: '9' };
    const vision = photoVisionFrom(env);
    const outfits = outfitGeneratorFrom(env);
    assert.equal(vision.engine, engine);
    assert.equal(vision.perHour, 7, `${engine} carries the configured cap`);
    const lines = startupMessages({ ...base, vision, outfits });
    assert.ok(lines.some((line) => line.includes(words)), `${engine}:\n${lines.join('\n')}`);
    if (outfits) {
      assert.equal(outfits.perHour, 9);
      assert.ok(lines.some((line) => line.includes('up to 9 times an hour.')), lines.join('\n'));
    }
    assert.equal(lines.some((line) => /\b60\b/.test(line)), false, `the default 60 is printed nowhere:\n${lines.join('\n')}`);
  }
  const once = startupMessages({ ...base, outfits: outfitGeneratorFrom({ ANTHROPIC_API_KEY: ANTHROPIC, ROTATION_OUTFITS_PER_HOUR: '1' }) });
  assert.ok(once.some((line) => line.endsWith('up to once an hour.')), once.join('\n'));
});

test('a reached cap names the configured number: outfits from Claude, photos to Claude and photos to Google', async () => {
  // Outfits: the real generator with a fake SDK and a cap of 2, so the third request is refused.
  class Anthropic {
    constructor() {
      const text = (value) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(value) }] });
      this.messages = { create: async () => text({ outfits: [{ name: 'Weekend', itemIds: ['itm_tee', 'itm_jeans'], why: 'White and blue always work.' }] }) };
      this.beta = { messages: { create: async () => text({ found: true, brand: 'Court', name: 'Classic', color: 'White', kind: 'sneaker', search: 'Court Classic White' }) } };
    }
  }
  for (const name of ['APIError', 'APIConnectionError', 'APIConnectionTimeoutError', 'AuthenticationError', 'PermissionDeniedError', 'RateLimitError', 'BadRequestError', 'NotFoundError']) {
    Anthropic[name] = class extends Error {};
  }
  const loadSdk = async () => ({ default: Anthropic });
  const outfits = createClaudeOutfits({ apiKey: ANTHROPIC, loadSdk, perHour: 2 });
  const items = [{ id: 'itm_tee', name: 'White tee', kind: 'tops', color: 'white' }, { id: 'itm_jeans', name: 'Blue jeans', kind: 'bottoms', color: 'blue' }];
  const outfitServer = await startAppServer({ port: 0, upstream: fixtureUpstream(), outfits });
  try {
    const ask = () => send({ port: outfitServer.port, method: 'POST', path: '/api/outfits', headers: { 'Content-Type': 'application/json', 'X-Rotation': '1' }, body: JSON.stringify({ items }) });
    assert.equal((await ask()).json.status, 'ok');
    assert.equal((await ask()).json.status, 'ok');
    const limited = (await ask()).json;
    assert.equal(limited.status, 'unavailable');
    assert.equal(limited.reason, 'Rotation AI has made outfits 2 times in the last hour, its limit to keep costs down. Try again later.');
  } finally {
    await outfitServer.close();
  }

  // Photos: the real Claude and Google engines with a fake SDK and a fake fetch.
  const google = createGoogleVision({
    apiKey: GOOGLE,
    perHour: 2,
    fetchImpl: async () => Response.json({ responses: [{ webDetection: { bestGuessLabels: [{ label: 'court classic white sneaker' }] } }] }),
  });
  for (const [vision, sent, cap] of [
    [createClaudeVision({ apiKey: ANTHROPIC, loadSdk, perHour: 1 }), 'Rotation has sent 1 photo to Claude in the last hour', 1],
    [google, 'Rotation has sent 2 photos to Google in the last hour', 2],
  ]) {
    const server = await startAppServer({ port: 0, upstream: fixtureUpstream(), vision });
    try {
      const photo = (n) => Buffer.concat([fixtureImage('/court-classic-white.jpg'), Buffer.from([n])]);
      const lens = (n) => send({ port: server.port, method: 'POST', path: '/api/lens', headers: { 'Content-Type': 'image/jpeg', 'X-Rotation': '1', 'X-Rotation-Photo-Engine': vision.engine }, body: photo(n) });
      for (let n = 0; n < cap; n++) assert.equal((await lens(n)).json.status, 'ok', `${vision.engine} photo ${n + 1}`);
      const limited = (await lens(cap)).json;
      assert.equal(limited.status, 'unavailable', vision.engine);
      assert.ok(limited.reason.startsWith(sent), limited.reason);
      assert.doesNotMatch(limited.reason, /\b60\b/);
    } finally {
      await server.close();
    }
  }
});
