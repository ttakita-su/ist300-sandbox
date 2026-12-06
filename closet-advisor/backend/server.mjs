// The local server for live mode (`npm start`): it serves the app from an allowlist of its own
// files and answers /api (backend/routes.mjs), which looks up real product pages and searches Bing.
// It binds to 127.0.0.1 unless HOST says otherwise (an empty HOST is 127.0.0.1 too). GitHub Pages,
// `npm run serve` and any other static server keep working in demo mode: they serve
// api/status.json, which says { "live": false }.
// Settings come from the environment, then closet-advisor/.env, then the .env at the repo root
// (the one `cp .env.example .env` makes there): see loadEnvFiles. Photo search uses Google Cloud
// Vision when GOOGLE_VISION_API_KEY is set (with Claude too when ANTHROPIC_API_KEY is set), else
// Claude when ANTHROPIC_API_KEY is set, else a free vision model in Ollama on this computer when
// OLLAMA_PHOTO_MODEL is set, and Bing visual search otherwise. ANTHROPIC_API_KEY also turns on
// Rotation AI outfits.
//
// Usage: npm start [-- --port 8131] [-- --host 192.168.1.20]   (or PORT / HOST in the environment)
// Without a port, npm start uses 8130, or the first free port from 8131 to 8139 when 8130 is busy.
// A port that was asked for is used or nothing is: a busy one stops with a one-line message.
import http from 'node:http';
import os from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { PHOTOS_PER_HOUR, createClaudeVision, visionConfigFrom } from './claude-vision.mjs';
import { createGoogleVision, googleVisionConfigFrom } from './google-vision.mjs';
import { createCombinedVision } from './combined-vision.mjs';
import { createLocalVision, localVisionConfigFrom } from './local-vision.mjs';
import { createUpstream } from './net.mjs';
import { createApiHandler } from './routes.mjs';
import { OUTFITS_PER_HOUR, createClaudeOutfits, outfitsConfigFrom } from './claude-outfits.mjs';

/** The port npm start uses when none is given. */
export const DEFAULT_PORT = 8130;
/** How many ports after DEFAULT_PORT npm start tries when it is busy (8131 to 8139). */
export const PORT_FALLBACKS = 9;

/**
 * The one-line message for a busy port, with the two ways to pick another one.
 * @param {number} port the first port tried
 * @param {number} [fallbacks] how many ports after it were tried too
 */
export function portBusyMessage(port, fallbacks = 0) {
  const last = port + fallbacks;
  const other = last < 8140 ? 8140 : last + 1;
  const what = fallbacks > 0 ? `Ports ${port} to ${last} are all in use.` : `Port ${port} is already in use.`;
  return `${what} Pick another port: PORT=${other} npm start, or npm start -- --port ${other}.`;
}

/**
 * Where npm start listens, from --port and --host, else PORT and HOST (the command line wins).
 * A blank host means 127.0.0.1, never every interface. A blank port means DEFAULT_PORT, with the
 * next PORT_FALLBACKS ports tried when it is busy; a port that was asked for gets no fallback.
 * @param {{ port?: string|boolean, host?: string|boolean }} args from parseArgs (`--port` with no
 *   value comes as true and counts as blank)
 * @param {Record<string, string|undefined>} env process.env, or a test's own object
 * @returns {{ port: number, host: string, portFallbacks: number }}
 * @throws {Error} when the port isn't a whole number from 1 to 65535
 */
export function listenAddressFrom(args, env) {
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const host = text(args.host ?? env.HOST) || '127.0.0.1';
  const port = text(args.port ?? env.PORT);
  if (!port) return { port: DEFAULT_PORT, host, portFallbacks: PORT_FALLBACKS };
  const n = Number(port);
  if (!/^\d+$/.test(port) || n < 1 || n > 65535) throw new Error(`The port must be a whole number from 1 to 65535, not ${port}.`);
  return { port: n, host, portFallbacks: 0 };
}

/** The closet-advisor folder. */
export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** The repository's root folder, closet-advisor's parent. */
export const REPO_ROOT = resolve(ROOT, '..');
/**
 * The .env files npm start reads, first one winning: closet-advisor/.env, then the .env at the
 * repo root (the one `cp .env.example .env` makes there).
 */
export const ENV_FILES = [join(ROOT, '.env'), join(REPO_ROOT, '.env')];

/**
 * Puts the settings from .env files into `env` without replacing anything already there: a
 * variable in the real environment wins, even an empty one (`ANTHROPIC_API_KEY= npm start` turns
 * Claude off). Between the files, the first one that gives a variable a value wins; an empty line
 * such as `ANTHROPIC_API_KEY=` straight from .env.example leaves it to the next file. Within one
 * file the last line for a variable counts. A missing file is skipped quietly; one that can't be
 * read is named and skipped.
 * @param {string[]} files paths, first one winning (npm start passes ENV_FILES)
 * @param {{ env?: Record<string, string|undefined>, warn?: (message: string) => void }} [options]
 *   env: process.env, or a test's own object; warn: where a skipped file is reported
 * @returns {string[]} the files that were read
 */
export function loadEnvFiles(files, { env = process.env, warn = (message) => console.error(message) } = {}) {
  const values = new Map();
  const read = [];
  for (const file of files) {
    if (!existsSync(file)) continue;
    let parsed;
    try {
      parsed = parseEnv(readFileSync(file, 'utf8'));
    } catch (error) {
      warn(`${file} couldn't be read, so it was skipped: ${error?.message ?? error}`);
      continue;
    }
    read.push(file);
    for (const [key, value] of Object.entries(parsed)) if (!values.get(key)) values.set(key, value);
  }
  for (const [key, value] of values) if (env[key] === undefined) env[key] = value;
  return read;
}

// Same map as tests/serve.mjs.
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// Only the app itself is served: never node_modules, tests, backend, supabase, docs or dotfiles.
const TOP_FILES = new Set(['index.html', 'manifest.webmanifest', 'sw.js']);
const TOP_DIRS = new Set(['css', 'js', 'fonts', 'icons', 'dev', 'lite']);

/**
 * Maps a request path to a file inside the allowlist, or null. Rejects encoded slashes and
 * backslashes, dot segments, dotfiles and anything outside the allowed folders.
 * @param {string} pathname the URL's pathname, still percent-encoded
 * @returns {string | null} absolute file path
 */
export function staticFile(pathname) {
  if (pathname === '/') return join(ROOT, 'index.html');
  // Rotation Lite is a second app in its own folder.
  if (pathname === '/lite/') return join(ROOT, 'lite', 'index.html');
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (/[\\\0]/.test(decoded) || /%2f|%5c/i.test(pathname)) return null;
  const segments = decoded.split('/').slice(1);
  if (!segments.length || segments.some((s) => !s || s.startsWith('.'))) return null;
  const allowed = segments.length === 1 ? TOP_FILES.has(segments[0]) : TOP_DIRS.has(segments[0]);
  if (!allowed) return null;
  const file = resolve(ROOT, ...segments);
  return file.startsWith(ROOT + sep) ? file : null;
}

function localAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const entry of list ?? []) out.push(entry.address);
  return out;
}

/**
 * The one public https address a tunnel (for example Cloudflare's) forwards to this server, from
 * ROTATION_PUBLIC_URL. Only https, and only its own host: no path tricks, no wildcards.
 * @param {string|null|undefined} value
 * @returns {{ host: string, origin: string, url: string } | null}
 */
export function publicAddress(value) {
  if (!value) return null;
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new Error(`ROTATION_PUBLIC_URL isn't an address: ${value}`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('ROTATION_PUBLIC_URL must be an https:// address with no user name or password.');
  return { host: url.host.toLowerCase(), origin: url.origin, url: `${url.origin}/` };
}

const hostPort = (host, port) => (host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`).toLowerCase();

/** Host header values this server answers to: loopback names, plus the bound address on a LAN. */
export function allowedHostsFor(host, port) {
  const hosts = new Set([hostPort('127.0.0.1', port), hostPort('localhost', port)]);
  if (host === '0.0.0.0' || host === '::') for (const address of localAddresses()) hosts.add(hostPort(address, port));
  else if (host) hosts.add(hostPort(host, port));
  return hosts;
}

/**
 * Who looks at a photo: Google Cloud Vision when GOOGLE_VISION_API_KEY is set (with Claude naming
 * the item too when ANTHROPIC_API_KEY is set), else Claude, else the local model in Ollama when
 * OLLAMA_PHOTO_MODEL is set, else null (Bing visual search). Google and Claude carry `perHour`,
 * their hourly cap from ROTATION_PHOTOS_PER_HOUR.
 * @param {Record<string, string|undefined>} env process.env, or a test's own object
 * @returns {ReturnType<typeof createClaudeVision> | ReturnType<typeof createGoogleVision>
 *   | ReturnType<typeof createCombinedVision> | ReturnType<typeof createLocalVision> | null}
 */
export function photoVisionFrom(env) {
  // Google first: it is the one that searches by the photo itself (reverse image search). With a
  // Claude key too, Claude names the item and Google's matching pages lead the results.
  // ROTATION_PHOTOS_PER_HOUR raises or lowers the hourly cap on each engine (default 60).
  const perHour = hourlyLimitFrom(env.ROTATION_PHOTOS_PER_HOUR, PHOTOS_PER_HOUR);
  const google = googleVisionConfigFrom(env);
  const claude = visionConfigFrom(env);
  if (google && claude) return createCombinedVision(createGoogleVision({ ...google, perHour }), createClaudeVision({ ...claude, perHour }));
  if (google) return createGoogleVision({ ...google, perHour });
  if (claude) return createClaudeVision({ ...claude, perHour });
  const local = localVisionConfigFrom(env);
  return local ? createLocalVision(local) : null;
}

/**
 * Rotation AI's outfit generator: Claude (Haiku 5.5 unless ANTHROPIC_OUTFIT_MODEL says otherwise)
 * when ANTHROPIC_API_KEY is set, else null. Its `perHour` is the cap from ROTATION_OUTFITS_PER_HOUR.
 * @param {Record<string, string|undefined>} env process.env, or a test's own object
 */
export function outfitGeneratorFrom(env) {
  const config = outfitsConfigFrom(env);
  // ROTATION_OUTFITS_PER_HOUR raises or lowers the hourly cap (default 60).
  return config ? createClaudeOutfits({ ...config, perHour: hourlyLimitFrom(env.ROTATION_OUTFITS_PER_HOUR, OUTFITS_PER_HOUR) }) : null;
}

/**
 * An hourly cap from the environment: a whole number from 1 to 1000, else the default.
 * @param {string|undefined} value
 * @param {number} fallback
 */
export function hourlyLimitFrom(value, fallback) {
  const n = Number(String(value ?? '').trim());
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : fallback;
}

/**
 * Starts the app server.
 * @param {{ port?: number, host?: string, upstream?: ReturnType<typeof createUpstream>, portFallbacks?: number,
 *   vision?: ReturnType<typeof photoVisionFrom>, outfits?: ReturnType<typeof outfitGeneratorFrom>,
 *   publicUrl?: string|null }} [options]
 *   host: the address to listen on (empty or left out: 127.0.0.1);
 *   upstream: the guarded upstream (tests and e2e pass tests/fixtures/web/upstream.mjs fixtureUpstream());
 *   portFallbacks: when `port` is busy, how many of the next ports to try in order (0: fail with
 *   EADDRINUSE at once); vision: photo identification by Claude or the local model (null or left
 *   out: Bing visual search); outfits: Rotation AI's outfit generator (null or left out: none);
 *   publicUrl: ROTATION_PUBLIC_URL, one https address it also answers at
 * @returns {Promise<{ server: http.Server, port: number, requestedPort: number, url: string, close: () => Promise<void> }>}
 *   port is the bound port; requestedPort the one asked for
 */
export async function startAppServer({ port = DEFAULT_PORT, host = '127.0.0.1', upstream, portFallbacks = 0, vision = null, outfits = null, publicUrl = null } = {}) {
  // An empty host would make Node listen on every interface: it means this computer only.
  host = String(host ?? '').trim() || '127.0.0.1';
  const rootReal = await realpath(ROOT);
  const allowedHosts = new Set();
  const publicOrigins = new Set();
  const shared = publicAddress(publicUrl);
  if (shared) {
    allowedHosts.add(shared.host);
    publicOrigins.add(shared.origin);
  }
  const handleApi = createApiHandler({ upstream: upstream ?? createUpstream(), allowedHosts, publicOrigins, vision, outfits });

  async function serveStatic(req, res, pathname) {
    const file = staticFile(pathname);
    const info = file ? await stat(file).catch(() => null) : null;
    // A symlink inside an allowed folder must not lead outside the app either.
    const real = info?.isFile() ? await realpath(file).catch(() => null) : null;
    if (!real || !real.startsWith(rootReal + sep)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Not found');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Allow: 'GET, HEAD' });
      res.end('Method not allowed');
      return;
    }
    const body = await readFile(real);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(real)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  const server = http.createServer(async (req, res) => {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request');
      return;
    }
    try {
      if (pathname === '/api' || pathname.startsWith('/api/')) await handleApi(req, res, pathname);
      else if (pathname === '/lite') {
        // The folder's address without its slash: relative links in the page need the slash.
        res.writeHead(308, { Location: '/lite/', 'Cache-Control': 'no-store' });
        res.end();
      } else await serveStatic(req, res, pathname);
    } catch (error) {
      console.error('Rotation server error:', error?.stack ?? error);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end();
    }
  });
  server.requestTimeout = 60000;

  const listen = (candidate) =>
    new Promise((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(candidate, host, () => {
        server.off('error', rejectListen);
        resolveListen();
      });
    });
  // Node allows listen() again after a failed listen().
  for (let i = 0; ; i++) {
    try {
      await listen(port + i);
      break;
    } catch (error) {
      if (error?.code !== 'EADDRINUSE' || port === 0 || i >= portFallbacks || port + i >= 65535) throw error;
    }
  }
  const bound = server.address().port;
  for (const value of allowedHostsFor(host, bound)) allowedHosts.add(value);
  const shownHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host;
  return {
    server,
    port: bound,
    requestedPort: port,
    url: `http://${shownHost}:${bound}/`,
    close: () =>
      new Promise((resolveClose) => {
        server.close(() => resolveClose());
        server.closeAllConnections();
      }),
  };
}

// "the .env at the repo root" rather than a long path, in the startup log.
function envFileName(file) {
  if (file === ENV_FILES[0]) return 'closet-advisor/.env';
  if (file === ENV_FILES[1]) return 'the .env at the repo root';
  return file;
}

// "once", "2 times": how often a cap lets something happen in an hour.
const timesAnHour = (n) => (n === 1 ? 'once an hour' : `${n} times an hour`);

/**
 * What npm start prints once it is listening, one line each. Caps are the configured ones
 * (ROTATION_PHOTOS_PER_HOUR, ROTATION_OUTFITS_PER_HOUR), read from the engines' `perHour`.
 * @param {{ url: string, port: number, requestedPort: number, host: string, publicUrl?: string|null,
 *   vision?: ReturnType<typeof photoVisionFrom>, outfits?: ReturnType<typeof outfitGeneratorFrom>,
 *   envFiles?: string[] }} state port: the bound port; requestedPort: the first one tried;
 *   host: the address it listens on; envFiles: the .env files loadEnvFiles read
 * @returns {string[]}
 */
export function startupMessages({ url, port, requestedPort, host, publicUrl = null, vision = null, outfits = null, envFiles = [] }) {
  const lines = [];
  if (port !== requestedPort) {
    lines.push(`Port ${requestedPort} is in use, so Rotation is using port ${port} instead.`);
    // The browser keeps the collection per address, so a new port starts from the demo data.
    lines.push(`Items saved at port ${requestedPort} stay there. To get back to them, stop what is using port ${requestedPort} and run npm start again.`);
  }
  lines.push(`Rotation is running at ${url}`);
  lines.push(`Rotation Lite is at ${url}lite/`);
  if (envFiles.length === 1) lines.push(`Settings were read from ${envFileName(envFiles[0])}.`);
  else if (envFiles.length > 1) {
    lines.push(`Settings were read from ${envFiles.map(envFileName).join(' and ')}. Where both give a variable a value, ${envFileName(envFiles[0])} wins.`);
  }
  const shared = publicAddress(publicUrl);
  if (shared) {
    lines.push(`Also answering at ${shared.url} (ROTATION_PUBLIC_URL), so anyone with that address can use it: Rotation Lite is at ${shared.url}lite/`);
  }
  lines.push('Live web lookups are on: product links and Bing search are fetched from this computer.');
  if (outfits) {
    lines.push(`Rotation AI outfits are on: when someone presses its button, the names, kinds and colors of their clothes (never photos) go to Claude (${outfits.model}), up to ${timesAnHour(outfits.perHour ?? OUTFITS_PER_HOUR)}.`);
  } else {
    lines.push('Rotation AI outfits are off. To turn them on, add ANTHROPIC_API_KEY to the .env at the repo root, then restart npm start.');
  }
  const onNetwork = Boolean(shared) || !['127.0.0.1', 'localhost', '::1'].includes(host);
  const photos = vision?.perHour ?? PHOTOS_PER_HOUR;
  if (vision?.engine === 'google-claude') {
    lines.push(`Photo search is on: when someone presses its search button, Google Cloud Vision does a reverse image search and Claude (${vision.model.split(' + ')[1]}) names the item, then Bing Shopping is searched for that name.`);
    if (onNetwork) lines.push(`Anyone on your network who can reach this server can run photo searches billed to your Google and Anthropic keys (up to ${photos} an hour each).`);
  } else if (vision?.engine === 'google') {
    lines.push('Photo search is on: Google Cloud Vision does a reverse image search when someone presses its search button, and Bing is searched for what it matched.');
    if (onNetwork) lines.push(`Anyone on your network who can reach this server can run photo searches billed to your Google key (up to ${photos} an hour). Start it with GOOGLE_VISION_API_KEY= to turn that off.`);
  } else if (vision?.engine === 'claude') {
    lines.push(`Photo search is on: photos go to Claude (${vision.model}) only when someone presses its search button.`);
    if (onNetwork) lines.push(`Anyone on your network who can reach this server can run photo searches billed to your Anthropic key (up to ${photos} an hour). Start it with ANTHROPIC_API_KEY= to turn that off.`);
  } else if (vision?.engine === 'local') {
    lines.push(`Photo search is on: ${vision.model} in Ollama on this computer names the item, and only that name goes to Bing.`);
    if (onNetwork) lines.push('Anyone on your network who can reach this server can run photo searches on this computer. Start it with OLLAMA_PHOTO_MODEL= to turn that off.');
  } else {
    lines.push(
      'Photo search uses Bing, which now asks for browser verification and refuses automated uploads. To turn on Rotation AI photo search, add GOOGLE_VISION_API_KEY (Google Cloud Vision), ANTHROPIC_API_KEY (Claude) or OLLAMA_PHOTO_MODEL (a free model in Ollama on this computer) to the .env at the repo root (see the README), then restart npm start.',
    );
  }
  return lines;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const envFiles = loadEnvFiles(ENV_FILES);
  const { values } = parseArgs({ options: { port: { type: 'string' }, host: { type: 'string' } }, strict: false });
  let address = null;
  try {
    address = listenAddressFrom(values, process.env);
  } catch (error) {
    console.error(`Rotation couldn't start: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
  if (address) {
    const { port, host, portFallbacks } = address;
    const vision = photoVisionFrom(process.env);
    const outfits = outfitGeneratorFrom(process.env);
    const publicUrl = process.env.ROTATION_PUBLIC_URL?.trim() || null;
    startAppServer({ port, host, portFallbacks, vision, outfits, publicUrl })
      .then(({ url, port: bound }) => {
        for (const line of startupMessages({ url, port: bound, requestedPort: port, host, publicUrl, vision, outfits, envFiles })) console.log(line);
        if (vision?.engine !== 'local') return;
        // Load the model now, so the first photo doesn't wait for it.
        vision
          .warm()
          .then((ready) => {
            if (ready.ok) console.log('The photo model is loaded.');
            else if (ready.code === 'not_running') console.log("Ollama isn't running, so photo search won't work until it is. Start it with ollama serve (or open the Ollama app).");
            else if (ready.code === 'model') console.log(`Ollama doesn't have ${vision.model} yet. Run ollama pull ${vision.model}.`);
            else console.log(`The photo model couldn't be loaded yet (${ready.code}). The first photo search will try again.`);
          })
          .catch((error) => console.error('Loading the photo model failed:', error?.message ?? error));
      })
      .catch((error) => {
        if (error?.code === 'EADDRINUSE') console.error(portBusyMessage(port, portFallbacks));
        else console.error(`Rotation couldn't start: ${error?.message ?? error}`);
        process.exitCode = 1;
      });
  }
}
