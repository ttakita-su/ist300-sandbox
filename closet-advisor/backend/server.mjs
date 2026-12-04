// The local server for live mode (`npm start`): it serves the app from an allowlist of its own
// files and answers /api (backend/routes.mjs), which looks up real product pages and searches Bing.
// It binds to 127.0.0.1 unless HOST says otherwise. GitHub Pages, `npm run serve` and any other
// static server keep working in demo mode: they serve api/status.json, which says { "live": false }.
// Photo search uses Claude when ANTHROPIC_API_KEY is set, else a free vision model in Ollama on
// this computer when OLLAMA_PHOTO_MODEL is set (both in the environment or closet-advisor/.env,
// which npm start reads; the environment wins), and Bing visual search otherwise.
//
// Usage: npm start [-- --port 8131] [-- --host 192.168.1.20]   (or PORT / HOST in the environment)
// Without a port, npm start uses 8130, or the first free port from 8131 to 8139 when 8130 is busy.
// A port that was asked for is used or nothing is: a busy one stops with a one-line message.
import http from 'node:http';
import os from 'node:os';
import { existsSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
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

/** The closet-advisor folder. */
export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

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
 * Who names the item in a photo: Claude when ANTHROPIC_API_KEY is set, else the local model in
 * Ollama when OLLAMA_PHOTO_MODEL is set, else null (Bing visual search).
 * @param {Record<string, string|undefined>} env process.env, or a test's own object
 * @returns {ReturnType<typeof createClaudeVision> | ReturnType<typeof createLocalVision> | null}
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
 * when ANTHROPIC_API_KEY is set, else null.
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
 *   vision?: ReturnType<typeof photoVisionFrom>, outfits?: ReturnType<typeof outfitGeneratorFrom> }} [options]
 *   upstream: the guarded upstream (tests and e2e pass tests/fixtures/web/upstream.mjs fixtureUpstream());
 *   portFallbacks: when `port` is busy, how many of the next ports to try in order (0: fail with
 *   EADDRINUSE at once); vision: photo identification by Claude or the local model (null or left
 *   out: Bing visual search); outfits: Rotation AI's outfit generator (null or left out: none)
 * @returns {Promise<{ server: http.Server, port: number, requestedPort: number, url: string, close: () => Promise<void> }>}
 *   port is the bound port; requestedPort the one asked for
 */
export async function startAppServer({ port = DEFAULT_PORT, host = '127.0.0.1', upstream, portFallbacks = 0, vision = null, outfits = null, publicUrl = null } = {}) {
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Values already in the environment win over the file's.
  const envFile = join(ROOT, '.env');
  try {
    if (existsSync(envFile)) process.loadEnvFile(envFile);
  } catch (error) {
    console.error(`closet-advisor/.env couldn't be read, so it was skipped: ${error?.message ?? error}`);
  }
  const vision = photoVisionFrom(process.env);
  const outfits = outfitGeneratorFrom(process.env);
  const { values } = parseArgs({ options: { port: { type: 'string' }, host: { type: 'string' } }, strict: false });
  const given = values.port ?? (process.env.PORT || undefined);
  const port = given === undefined ? DEFAULT_PORT : Number(given);
  const host = String(values.host ?? process.env.HOST ?? '127.0.0.1');
  // Only the default port falls back to the next free one; a port that was asked for is kept.
  const portFallbacks = given === undefined ? PORT_FALLBACKS : 0;
  const publicUrl = process.env.ROTATION_PUBLIC_URL || null;
  startAppServer({ port, host, portFallbacks, vision, outfits, publicUrl })
    .then(({ url, port: bound }) => {
      if (bound !== port) {
        console.log(`Port ${port} is in use, so Rotation is using port ${bound} instead.`);
        // The browser keeps the collection per address, so a new port starts from the demo data.
        console.log(`Items saved at port ${port} stay there. To get back to them, stop what is using port ${port} and run npm start again.`);
      }
      console.log(`Rotation is running at ${url}`);
      console.log(`Rotation Lite is at ${url}lite/`);
      const shared = publicAddress(publicUrl);
      if (shared) {
        console.log(`Also answering at ${shared.url} (ROTATION_PUBLIC_URL), so anyone with that address can use it: Rotation Lite is at ${shared.url}lite/`);
      }
      console.log('Live web lookups are on: product links and Bing search are fetched from this computer.');
      if (outfits) {
        console.log(`Rotation AI outfits are on: when someone presses its button, the names, kinds and colors of their clothes (never photos) go to Claude (${outfits.model}), up to ${OUTFITS_PER_HOUR} times an hour.`);
      }
      const onNetwork = Boolean(shared) || !['127.0.0.1', 'localhost', '::1'].includes(host);
      if (vision?.engine === 'google-claude') {
        console.log(`Photo search is on: when someone presses its search button, Google Cloud Vision does a reverse image search and Claude (${vision.model.split(' + ')[1]}) names the item, then Bing Shopping is searched for that name.`);
        if (onNetwork) {
          console.log('Anyone on your network who can reach this server can run photo searches billed to your Google and Anthropic keys (up to 60 an hour each).');
        }
      } else if (vision?.engine === 'google') {
        console.log('Photo search is on: Google Cloud Vision does a reverse image search when someone presses its search button, and Bing is searched for what it matched.');
        if (onNetwork) {
          console.log('Anyone on your network who can reach this server can run photo searches billed to your Google key (up to 60 an hour). Start it with GOOGLE_VISION_API_KEY= to turn that off.');
        }
      } else if (vision?.engine === 'claude') {
        console.log(`Photo search is on: photos go to Claude (${vision.model}) only when someone presses its search button.`);
        if (onNetwork) {
          console.log('Anyone on your network who can reach this server can run photo searches billed to your Anthropic key (up to 60 an hour). Start it with ANTHROPIC_API_KEY= to turn that off.');
        }
      } else if (vision?.engine === 'local') {
        console.log(`Photo search is on: ${vision.model} in Ollama on this computer names the item, and only that name goes to Bing.`);
        if (onNetwork) console.log('Anyone on your network who can reach this server can run photo searches on this computer. Start it with OLLAMA_PHOTO_MODEL= to turn that off.');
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
      } else {
        console.log('Photo search uses Bing, which now asks for browser verification and refuses automated uploads. To search photos for free on this computer, set OLLAMA_PHOTO_MODEL in closet-advisor/.env (see the README), or add ANTHROPIC_API_KEY for Claude. Then restart npm start.');
      }
    })
    .catch((error) => {
      if (error?.code === 'EADDRINUSE') console.error(portBusyMessage(port, portFallbacks));
      else console.error(`Rotation couldn't start: ${error?.message ?? error}`);
      process.exitCode = 1;
    });
}
