// The local server's /api: a store's product page (lookup), Bing web and Shopping search (search),
// photo search (lens: Claude or a local model in Ollama names the item, then Bing is searched for
// that name; Bing visual search when neither is set up) and a guarded store-image download (image).
//
// Every request except GET /api/status.json must be a POST from the Rotation page this server
// opened: X-Rotation: 1, the server's own Host (so DNS rebinding can't reach it), no Origin or our
// own, and not Sec-Fetch-Site: cross-site. There are no CORS headers anywhere, so another site's
// page can neither send the custom header nor read an answer. Every `reason` is a sentence that
// can be shown to the person. Photos stay in memory for their request only; the photo-search cache
// is keyed by a SHA-256 of the bytes and keeps answers, never the bytes.
import { createHash } from 'node:crypto';
import { validateImportUrl } from '../js/server/urlsafety.js';
import { sniffImageType, sniffStoreImageType, STORE_IMAGE_TYPES } from '../js/server/validate-image.js';
import { createCache } from './net.mjs';
import { extractProduct, looksLikeProduct, mergeShopifyProduct, shopifyProductJsonUrl, toPage } from './extract.mjs';
import { cleanQuery, createBing } from './bing.mjs';
import { PHOTOS_PER_HOUR } from './claude-vision.mjs';
import { OUTFITS_PER_HOUR } from './claude-outfits.mjs';

export const JSON_BODY_LIMIT = 16 * 1024;
export const IMAGE_BODY_LIMIT = 6 * 1024 * 1024;

/**
 * What GET /api/status.json says when this server answers (the committed file says { live: false }).
 * @param {{ photo: 'claude' | 'local' | 'bing' }} [engines] who names the item in a photo
 */
export function liveStatus({ photo = 'bing', outfits = null } = {}) {
  return { live: true, version: 1, engines: { lookup: 'page', search: 'bing', photo, outfits } };
}

// "once", "2 times": how often the hourly cap let it happen.
const timesInAnHour = (n) => (n === 1 ? 'once' : `${n} times`);
const photosCount = (n) => (n === 1 ? '1 photo' : `${n} photos`);

// What a failed outfit request means for the person, as a sentence. perHour: the configured cap.
function outfitFailure(result, perHour = OUTFITS_PER_HOUR) {
  const code = result.code;
  if (code === 'too_few') return { status: 'invalid', reason: 'Add at least two items to your closet first.' };
  if (code === 'too_many') return { status: 'invalid', reason: 'Rotation AI can look at up to 200 items at a time.' };
  if (code === 'invalid') return { status: 'invalid', reason: "Rotation AI couldn't read these items. Reload the page and try again." };
  if (code === 'local_limit') return { status: 'unavailable', reason: `Rotation AI has made outfits ${timesInAnHour(perHour)} in the last hour, its limit to keep costs down. Try again later.` };
  if (code === 'refused' || code === 'no_outfits') return { status: 'no_match', reason: "Rotation AI couldn't put outfits together from these items. Try again, or add a few more clothes." };
  if (code === 'key') return { status: 'unavailable', reason: "Claude's API didn't accept the key. Check ANTHROPIC_API_KEY, then restart the server." };
  if (code === 'rate_limited') return { status: 'unavailable', reason: "Claude's API is limiting requests from this key. Wait a minute, then try again." };
  if (code === 'sdk_missing') return { status: 'unavailable', reason: 'The Anthropic SDK is missing. Run npm install, then restart the server.' };
  return { status: 'unavailable', reason: "Rotation AI couldn't make outfits just now. Try again in a moment." };
}

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// Each route answers before the browser gives up (25 s for lookups and searches, 40 s for photos).
const LOOKUP_BUDGET_MS = 22000;
const SEARCH_BUDGET_MS = 22000;
const PHOTO_BUDGET_MS = 36000;
// Store pages from a photo search: Google's matching pages and Bing's web results together.
const MAX_PHOTO_RESULTS = 16;

const START_HINT = 'Open Rotation at the address npm start printed, then try again.';

const REFUSALS = {
  method: `This address only takes POST requests from the Rotation app. ${START_HINT}`,
  getOnly: `This address only answers GET requests. ${START_HINT}`,
  host: `This server only answers at its own address. ${START_HINT}`,
  origin: `Requests from other websites aren't accepted. ${START_HINT}`,
  header: "This request didn't come from the Rotation app. Reload Rotation and try again.",
};

// What went wrong talking to Bing, in words: only a failed connection asks to check the internet.
function bingTrouble(code, who) {
  if (code === 'timeout') return `${who} took too long to answer. Try again in a minute.`;
  if (code === 'dns' || code === 'network') return `${who} couldn't be reached. Check the internet connection, then try again.`;
  if (code === 'http_error') return `${who} answered with an error. Try again in a few minutes.`;
  if (code === 'too_large') return `${who} sent an answer too large to read. Try again in a few minutes.`;
  return `${who} answered in a way Rotation doesn't understand; its page may have changed. Try again later.`;
}

const REASONS = {
  storeBlocked: (host) => `Automated lookups aren't allowed on ${host}. Enter the details yourself, or try another store's link.`,
  storeGone: (host) => `There's no page at that link on ${host}. Check the link, or search for the item by name.`,
  notProduct: (host) => `That page on ${host} doesn't look like a single product. Open the product itself and copy its link, or enter the details yourself.`,
  storeUnavailable(code, host, httpStatus) {
    if (code === 'dns') return `Rotation couldn't find a website at ${host}. Check the link for typos, then try again.`;
    if (code === 'timeout') return `The store at ${host} took too long to answer. Try again in a minute, or enter the details yourself.`;
    if (code === 'too_large') return `That page on ${host} is too large to read. Enter the details yourself.`;
    if (code === 'wrong_type') return `That link on ${host} isn't a web page. Copy the address of the product page itself.`;
    if (code === 'http_error' && httpStatus >= 500) return `The store at ${host} had a problem showing that page. Try again later, or enter the details yourself.`;
    if (code === 'http_error') return `The store at ${host} wouldn't show that page (error ${httpStatus}). Check the link, or enter the details yourself.`;
    return `Rotation couldn't connect to ${host}. Check the internet connection, then try again.`;
  },
  searchShort: 'Type at least 2 characters to search.',
  searchLong: 'Shorten the search to 200 characters or fewer.',
  searchBlocked: "Bing isn't accepting automated searches from this computer right now. Try again in about 30 minutes, or add the item yourself.",
  searchUnavailable: (code) => bingTrouble(code, 'Bing'),
  photoType: 'Send the photo as a JPEG, PNG or WebP image.',
  photoEmpty: 'The photo was empty. Take or choose the photo again.',
  photoLarge: 'The photo is larger than 6 MB. Choose a smaller photo, then try again.',
  photoNoMatch: "Bing couldn't name the item in this photo. Try a closer photo with the item filling the frame, or search by name.",
  photoBlocked: "Bing isn't accepting automated photo searches from this computer right now. Try again in about 30 minutes, or search by name.",
  photoSession: "Bing's photo search page has changed, so the photo couldn't be sent. Search by name instead.",
  photoVerification:
    'Bing now requires browser verification for photo uploads. Automatic photo search is unavailable. Open Bing Visual Search in your browser, or label the item yourself. To turn photo search back on, add GOOGLE_VISION_API_KEY (Google Cloud Vision), ANTHROPIC_API_KEY (Claude) or OLLAMA_PHOTO_MODEL (a free model on this computer) to the .env at the repo root, restart npm start, then reload Rotation.',
  photoEngineChanged: "Rotation's photo search changed since this page was opened, so the photo wasn't sent. Reload Rotation to see where it goes now, then try again.",
  photoUnavailable: (code) => bingTrouble(code, "Bing's photo search"),
  claudeNoMatch: "Claude couldn't name a sneaker, watch or clothing item in this photo. Try a closer photo with the item filling the frame, or search by name.",
  claudeUnavailable(code, perHour = PHOTOS_PER_HOUR) {
    if (code === 'key') return 'Claude refused the API key. Check ANTHROPIC_API_KEY in your .env file, then restart npm start.';
    if (code === 'rejected') return "Claude's API refused the request. Check the key's billing and limits in the Claude Console, then try again.";
    if (code === 'rate_limited') return "Claude's API is limiting requests from this key. Wait a minute, then try again.";
    if (code === 'model') return "Claude doesn't offer the model named in ANTHROPIC_PHOTO_MODEL. Fix or clear it in your .env file, then restart npm start.";
    if (code === 'local_limit') return `Rotation has sent ${photosCount(perHour)} to Claude in the last hour, its limit to keep costs down. Try again later, or label the item yourself.`;
    if (code === 'sdk_missing') return 'Photo search with Claude needs its library. In the closet-advisor folder, run npm install, then restart npm start.';
    if (code === 'timeout') return 'Claude took too long to answer. Try again in a minute.';
    if (code === 'network') return "Claude's API couldn't be reached. Check the internet connection, then try again.";
    if (code === 'http_error') return "Claude's API answered with an error. Try again in a few minutes.";
    return "Claude's answer couldn't be read. Try again, or search by name.";
  },
  googleNoMatch: "Google couldn't find anything online that matches this photo. Try a closer photo with the item filling the frame, or search by name.",
  googleUnavailable(code, perHour = PHOTOS_PER_HOUR) {
    if (code === 'key') return 'Google refused the API key. Check GOOGLE_VISION_API_KEY in your .env file, then restart npm start.';
    if (code === 'rejected') return "Google refused the request. In the Google Cloud console, turn on the Cloud Vision API for the key's project and make sure billing is set up, then try again.";
    if (code === 'rate_limited') return 'Google is limiting requests from this key. Wait a minute, then try again.';
    if (code === 'local_limit') return `Rotation has sent ${photosCount(perHour)} to Google in the last hour, its limit to keep costs down. Try again later, or label the item yourself.`;
    if (code === 'timeout') return 'Google took too long to answer. Try again in a minute.';
    if (code === 'network') return "Google's API couldn't be reached. Check the internet connection, then try again.";
    if (code === 'http_error') return "Google's API answered with an error. Try again in a few minutes.";
    return "Google's answer couldn't be read. Try again, or search by name.";
  },
  localNoMatch: "The local model couldn't name a sneaker, watch or clothing item in this photo. Try a closer photo with the item filling the frame, or search by name.",
  localUnavailable(code, model) {
    if (code === 'not_running') return "Ollama isn't running on this computer. Start it with ollama serve (or open the Ollama app), then try again.";
    if (code === 'model') return `Ollama doesn't have the model ${model}. Run ollama pull ${model}, or fix OLLAMA_PHOTO_MODEL in your .env file and restart npm start.`;
    if (code === 'timeout') return 'The local model took too long to answer. The first photo after a pause waits for the model to load, so try again in a minute.';
    if (code === 'network') return 'The connection to Ollama broke before it answered. Try again, and restart Ollama if it keeps happening.';
    if (code === 'http_error') return 'Ollama answered with an error. Check the terminal running ollama serve, then try again.';
    return "The local model's answer couldn't be read. Try again, or search by name.";
  },
  imageBlocked: (host) => `Automated downloads aren't allowed on ${host}. Save the item without the store's image.`,
  imageType: "That link isn't a JPEG, PNG, WebP, GIF or AVIF image.",
  imageLarge: "The store's image is larger than 10 MB, so it wasn't downloaded. Save the item without it.",
  imageUnavailable: (code, host) =>
    code === 'timeout' ? `The image from ${host} took too long to download. Try again, or save the item without it.` : `The image couldn't be downloaded from ${host}. Try again, or save the item without it.`,
  json: 'The request body must be JSON. Reload Rotation and try again.',
  jsonLarge: 'The request is too large. Reload Rotation and try again.',
  notFound: "That address isn't part of the Rotation server.",
  failed: 'Something went wrong in the local server. Try again, and restart npm start if it keeps happening.',
};

/**
 * POST /api/lookup: one product page (plus at most one Shopify .js follow-up on the same host).
 * @returns {Promise<{ status: 'found', page } | { status: 'not_product', host, reason, page }
 *   | { status: 'blocked', host, reason } | { status: 'invalid_url', code, reason }
 *   | { status: 'unavailable', host, reason }>}
 */
export async function lookupProduct(upstream, input, { now = Date.now } = {}) {
  const checked = validateImportUrl(input);
  if (!checked.ok) return { status: 'invalid_url', code: checked.reason, reason: checked.message };
  const deadline = now() + LOOKUP_BUDGET_MS;
  const res = await upstream.getText(checked.url, { kind: 'page', deadline });
  if (!res.ok) {
    if (res.status === 'invalid_url') return { status: 'invalid_url', code: res.code, reason: res.reason };
    if (res.status === 'blocked') return { status: 'blocked', host: res.host, reason: REASONS.storeBlocked(res.host) };
    if (res.code === 'http_error' && (res.httpStatus === 404 || res.httpStatus === 410)) {
      return { status: 'not_product', host: res.host, reason: REASONS.storeGone(res.host), page: null };
    }
    return { status: 'unavailable', host: res.host, reason: REASONS.storeUnavailable(res.code, res.host, res.httpStatus) };
  }
  let product = extractProduct(res.text, res.url);
  const shopifyUrl = product.platform === 'shopify' ? shopifyProductJsonUrl(res.url) : null;
  if (shopifyUrl) {
    // Shopify keeps prices in cents and lists every variant there; a failed follow-up keeps the page data.
    const js = await upstream.getText(shopifyUrl, { kind: 'json', deadline });
    if (js.ok) {
      try {
        product = mergeShopifyProduct(product, JSON.parse(js.text), product.price?.currency ?? product.currencyHint);
      } catch {
        // not JSON after all
      }
    }
  }
  // The time the store's page was fetched: an answer from the 15-minute cache keeps its own time.
  const page = toPage(product, { requestedUrl: checked.url, finalUrl: res.url, fetchedAt: new Date(res.fetchedAt ?? now()).toISOString() });
  if (!looksLikeProduct(product, page)) return { status: 'not_product', host: page.host, reason: REASONS.notProduct(page.host), page: page.name ? page : null };
  return { status: 'found', page };
}

function searchFailure(failures, reasons) {
  if (failures.some((f) => f.status === 'blocked')) return { status: 'blocked', reason: reasons.blocked };
  return { status: 'unavailable', reason: reasons.unavailable(failures.some((f) => f.code === 'timeout') ? 'timeout' : failures[0]?.code) };
}

/**
 * POST /api/search: Bing web results and Bing Shopping listings for a typed query.
 * @returns {Promise<{ status: 'ok', engine: 'bing', query, shopping, results } | { status: 'blocked' | 'unavailable' | 'invalid', reason }>}
 */
export async function searchStores(bing, input, { now = Date.now } = {}) {
  const query = cleanQuery(input);
  if (query.length < 2) return { status: 'invalid', reason: REASONS.searchShort };
  if (query.length > 200) return { status: 'invalid', reason: REASONS.searchLong };
  const deadline = now() + SEARCH_BUDGET_MS;
  const [web, shop] = await Promise.all([bing.webSearch(query, { deadline }), bing.shopping(query, { deadline })]);
  if (!web.ok && !shop.ok) return searchFailure([web, shop], { blocked: REASONS.searchBlocked, unavailable: REASONS.searchUnavailable });
  return { status: 'ok', engine: 'bing', query, shopping: shop.ok ? shop.listings : [], results: web.ok ? web.results : [] };
}

/**
 * POST /api/image: a store image through the guard, sniffed. Errors carry an HTTP status.
 * @returns {Promise<{ ok: true, type: string, finalUrl: string, body: Buffer } | { ok: false, httpStatus: number, json: { status, reason, code? } }>}
 */
export async function downloadImage(upstream, input) {
  const checked = validateImportUrl(input);
  if (!checked.ok) return { ok: false, httpStatus: 400, json: { status: 'invalid_url', code: checked.reason, reason: checked.message } };
  const res = await upstream.getBytes(checked.url, { kind: 'image' });
  if (!res.ok) {
    if (res.status === 'invalid_url') return { ok: false, httpStatus: 400, json: { status: 'invalid_url', code: res.code, reason: res.reason } };
    if (res.status === 'blocked') return { ok: false, httpStatus: 502, json: { status: 'blocked', reason: REASONS.imageBlocked(res.host) } };
    if (res.code === 'wrong_type') return { ok: false, httpStatus: 415, json: { status: 'unsupported', reason: REASONS.imageType } };
    if (res.code === 'too_large') return { ok: false, httpStatus: 502, json: { status: 'unavailable', reason: REASONS.imageLarge } };
    return { ok: false, httpStatus: res.code === 'timeout' ? 504 : 502, json: { status: 'unavailable', reason: REASONS.imageUnavailable(res.code, res.host) } };
  }
  const type = sniffStoreImageType(res.body.subarray(0, 64));
  if (!STORE_IMAGE_TYPES.includes(type)) return { ok: false, httpStatus: 415, json: { status: 'unsupported', reason: REASONS.imageType } };
  return { ok: true, type, finalUrl: res.url, body: res.body };
}

/**
 * Why the photo engine named nothing, in its own words: Google's, Claude's or the local model's.
 * A cap it reached is its own configured `perHour` (ROTATION_PHOTOS_PER_HOUR), not the default.
 */
function namingFailure(vision, named) {
  const perHour = vision.perHour ?? PHOTOS_PER_HOUR;
  if (vision.engine === 'google') {
    return named.status === 'no_match' ? { status: 'no_match', reason: REASONS.googleNoMatch } : { status: 'unavailable', reason: REASONS.googleUnavailable(named.code, perHour) };
  }
  if (vision.engine === 'local') {
    return named.status === 'no_match' ? { status: 'no_match', reason: REASONS.localNoMatch } : { status: 'unavailable', reason: REASONS.localUnavailable(named.code, vision.model) };
  }
  return named.status === 'no_match' ? { status: 'no_match', reason: REASONS.claudeNoMatch } : { status: 'unavailable', reason: REASONS.claudeUnavailable(named.code, perHour) };
}

/**
 * POST /api/lens with a photo engine (Claude, or the local model in Ollama): it names the item,
 * then Bing web results and Bing Shopping are searched for that name. `named` is the engine's
 * answer for this photo when it is already known (a retry after Bing failed), so the photo isn't
 * sent to it twice. When both Bing searches fail the answer says why ('blocked' or 'unavailable'),
 * as /api/search does, and isn't cached.
 * @param {ReturnType<typeof import('./claude-vision.mjs').createClaudeVision> | ReturnType<typeof import('./local-vision.mjs').createLocalVision>} vision
 * @param {ReturnType<typeof createBing>} bing
 * @param {{ now?: () => number, named?: object|null, remember?: (named: object) => void }} [opts]
 * @returns {Promise<{ status: 'ok', engine: 'claude' | 'local', query, shopping, results } | { status: 'no_match' | 'blocked' | 'unavailable', reason }>}
 */
export async function searchPhotoByName(vision, bing, bytes, mime, { now = Date.now, named = null, remember = () => {}, exact = false } = {}) {
  const deadline = now() + PHOTO_BUDGET_MS;
  if (!named) {
    named = await vision.identify(bytes, mime, { deadline });
    if (!named.ok) return namingFailure(vision, named);
    remember(named);
  }
  // Exact mode, like a visual search: only the pages Google's reverse image search found for the
  // photo itself, with their pictures. The name only fills in the form; nothing is searched for it.
  // When Google found none (or couldn't answer), the name search below runs instead, marked
  // mode 'similar' so the page can say these aren't exact matches.
  if (exact) {
    const pages = Array.isArray(named.pages) ? named.pages : [];
    if (pages.length) {
      const results = pages.slice(0, MAX_PHOTO_RESULTS).map((r, i) => ({ ...r, id: `web_${i + 1}` }));
      return { status: 'ok', engine: vision.engine ?? 'google', mode: 'exact', query: named.query, shopping: [], results };
    }
  }
  const [web, shop] = await Promise.all([bing.webSearch(named.query, { deadline }), bing.shopping(named.query, { deadline })]);
  // Google's reverse image search found pages showing the photo: they lead, and still show when Bing fails.
  const matches = Array.isArray(named.pages) ? named.pages : [];
  if (!web.ok && !shop.ok && !matches.length) return searchFailure([web, shop], { blocked: REASONS.searchBlocked, unavailable: REASONS.searchUnavailable });
  const seen = new Set();
  const results = [...matches, ...(web.ok ? web.results : [])]
    .filter((r) => !seen.has(r.url) && seen.add(r.url))
    .slice(0, MAX_PHOTO_RESULTS)
    .map((r, i) => ({ ...r, id: `web_${i + 1}` }));
  return { status: 'ok', engine: vision.engine ?? 'claude', ...(exact ? { mode: 'similar' } : {}), query: named.query, shopping: shop.ok ? shop.listings : [], results };
}

/**
 * POST /api/outfits: { items: [{ id, name, kind, color }], count? } -> outfits from Claude, each
 * { name, itemIds, why }, using only the items sent.
 * @param {{ engine: string, perHour?: number, suggest: Function }} outfits from createClaudeOutfits();
 *   perHour: its configured hourly cap (ROTATION_OUTFITS_PER_HOUR), named when it is reached
 * @param {{ items?: unknown, count?: unknown }} args
 */
export async function suggestOutfits(outfits, args) {
  const result = await outfits.suggest(args.items, { count: Number.isInteger(args.count) ? args.count : 3, timeoutMs: SEARCH_BUDGET_MS });
  if (!result.ok) return outfitFailure(result, outfits.perHour ?? OUTFITS_PER_HOUR);
  return { status: 'ok', engine: outfits.engine ?? 'claude', outfits: result.outfits };
}

/**
 * The /api request handler.
 * @param {{ upstream: ReturnType<typeof import('./net.mjs').createUpstream>, allowedHosts: Set<string>, now?: () => number,
 *   vision?: ReturnType<typeof import('./claude-vision.mjs').createClaudeVision> | ReturnType<typeof import('./local-vision.mjs').createLocalVision> | null }} deps
 *   allowedHosts: lowercase Host header values this server answers to (filled once the port is known);
 *   vision: photo identification by Claude or the local model (its `engine` says which), or null to use Bing visual search;
 *   outfits: Rotation AI's outfit generator (backend/claude-outfits.mjs), or null when there is no Claude key
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, pathname: string) => Promise<void>}
 */
export function createApiHandler({ upstream, allowedHosts, publicOrigins = new Set(), now = Date.now, vision = null, outfits = null }) {
  const bing = createBing({ upstream, now });
  const status = liveStatus({ photo: vision ? (vision.engine ?? 'claude') : 'bing', outfits: outfits ? (outfits.engine ?? 'claude') : null });
  const photoCache = createCache({ ttlMs: 15 * 60 * 1000, maxEntries: 200, now });
  // The engine's name for a photo, kept apart from the listings so a retry after Bing failed
  // doesn't ask it again (Claude bills each photo; a local model takes seconds).
  const namedCache = createCache({ ttlMs: 15 * 60 * 1000, maxEntries: 200, now });
  const photoRuns = new Map();

  async function photoSearch(bytes, mime, { exact = false } = {}) {
    const hash = createHash('sha256').update(bytes).digest('hex');
    // The name is shared by both modes; the answer differs, so each mode caches its own.
    const key = exact ? `${hash}:exact` : hash;
    const hit = photoCache.get(key);
    if (hit) return hit;
    if (photoRuns.has(key)) return photoRuns.get(key);
    const run = (async () => {
      if (vision) return searchPhotoByName(vision, bing, bytes, mime, { now, exact, named: namedCache.get(hash), remember: (named) => namedCache.set(hash, named) });
      const found = await bing.visualSearch(bytes, mime, { deadline: now() + PHOTO_BUDGET_MS });
      if (found.ok) return { status: 'ok', engine: 'bing', query: found.query, shopping: found.shopping, results: found.results };
      if (found.status === 'no_match') return { status: 'no_match', reason: REASONS.photoNoMatch };
      if (found.status === 'blocked') return { status: 'blocked', reason: REASONS.photoBlocked };
      if (found.code === 'browser_verification') return { status: 'unavailable', reason: REASONS.photoVerification };
      return { status: 'unavailable', reason: found.code === 'session' ? REASONS.photoSession : REASONS.photoUnavailable(found.code) };
    })();
    photoRuns.set(key, run);
    try {
      const result = await run;
      if (result.status === 'ok' || result.status === 'no_match') photoCache.set(key, result);
      return result;
    } finally {
      photoRuns.delete(key);
    }
  }

  // Naming alone, so the page can show the name before the store search: the name is kept under
  // the photo's hash, and the /api/lens call that follows searches Bing without asking again.
  async function photoName(bytes, mime) {
    const key = createHash('sha256').update(bytes).digest('hex');
    let named = namedCache.get(key);
    if (!named) {
      named = await vision.identify(bytes, mime, { deadline: now() + PHOTO_BUDGET_MS });
      if (!named.ok) return namingFailure(vision, named);
      namedCache.set(key, named);
    }
    const answer = { status: 'named', engine: vision.engine ?? 'claude', query: named.query };
    // Reverse image search also says how many pages show the photo.
    return Array.isArray(named.pages) ? { ...answer, matches: named.pages.length } : answer;
  }

  const routes = {
    '/api/lookup': { body: 'json', run: (args) => lookupProduct(upstream, args.url, { now }) },
    '/api/search': { body: 'json', run: (args) => searchStores(bing, args.query, { now }) },
    '/api/image': { body: 'json', run: (args) => downloadImage(upstream, args.url) },
    // Rotation AI's outfit generator: only with a Claude key (status says engines.outfits).
    ...(outfits ? { '/api/outfits': { body: 'json', run: (args) => suggestOutfits(outfits, args) } } : {}),
    // X-Rotation-Photo-Mode: exact asks for the reverse image search's own matches only (Lite).
    '/api/lens': { body: 'photo', run: (bytes, mime, req) => photoSearch(bytes, mime, { exact: req.headers['x-rotation-photo-mode'] === 'exact' }) },
    // Bing visual search has no separate naming step.
    ...(vision ? { '/api/lens/name': { body: 'photo', run: (bytes, mime) => photoName(bytes, mime) } } : {}),
  };

  function refusal(req) {
    if (req.method !== 'POST') return REFUSALS.method;
    const host = String(req.headers.host ?? '').toLowerCase();
    if (!allowedHosts.has(host)) return REFUSALS.host;
    const origin = req.headers.origin;
    // The page's own origin: http on this computer, or the one https address in ROTATION_PUBLIC_URL.
    if (origin !== undefined && origin !== `http://${host}` && !publicOrigins.has(origin)) return REFUSALS.origin;
    if (String(req.headers['sec-fetch-site'] ?? '').toLowerCase() === 'cross-site') return REFUSALS.origin;
    if (req.headers['x-rotation'] !== '1') return REFUSALS.header;
    return null;
  }

  return async function handleApi(req, res, pathname) {
    try {
      if (pathname === '/api/status.json') {
        if (req.method === 'GET' || req.method === 'HEAD') return sendJson(res, 200, status, { head: req.method === 'HEAD' });
        return sendJson(res, 405, { status: 'method_not_allowed', reason: REFUSALS.getOnly }, { headers: { Allow: 'GET, HEAD' } });
      }
      // No CORS anywhere: a preflight from another site's page gets nothing it could use.
      if (req.method === 'OPTIONS') return sendJson(res, 405, { status: 'method_not_allowed', reason: REFUSALS.method }, { headers: { Allow: 'POST' } });
      const refused = refusal(req);
      if (refused) return sendJson(res, 403, { status: 'forbidden', reason: refused });
      const route = routes[pathname];
      if (!route) return sendJson(res, 404, { status: 'not_found', reason: REASONS.notFound });
      const type = mediaTypeOf(req.headers['content-type']);
      if (route.body === 'photo') {
        if (!PHOTO_TYPES.includes(type)) return sendJson(res, 415, { status: 'invalid', reason: REASONS.photoType });
        const bytes = await readBody(req, IMAGE_BODY_LIMIT);
        if (bytes === null) return sendJson(res, 413, { status: 'invalid', reason: REASONS.photoLarge });
        if (!bytes.length) return sendJson(res, 400, { status: 'invalid', reason: REASONS.photoEmpty });
        // The declared type is not trusted: the bytes must be a JPEG, PNG or WebP too.
        const sniffed = sniffImageType(bytes.subarray(0, 64));
        if (!PHOTO_TYPES.includes(sniffed)) return sendJson(res, 415, { status: 'invalid', reason: REASONS.photoType });
        // The page told the person where the photo goes; a page from before a restart that changed
        // it (no header: a page that only knew Bing) must not send it somewhere else.
        const shown = String(req.headers['x-rotation-photo-engine'] ?? 'bing').toLowerCase();
        if (shown !== status.engines.photo) return sendJson(res, 409, { status: 'unavailable', reason: REASONS.photoEngineChanged });
        return sendJson(res, 200, await route.run(bytes, sniffed, req));
      }
      if (type !== 'application/json') return sendJson(res, 415, { status: 'invalid', reason: REASONS.json });
      const raw = await readBody(req, JSON_BODY_LIMIT);
      if (raw === null) return sendJson(res, 413, { status: 'invalid', reason: REASONS.jsonLarge });
      let args;
      try {
        args = JSON.parse(raw.toString('utf8'));
      } catch {
        args = null;
      }
      if (!args || typeof args !== 'object' || Array.isArray(args)) return sendJson(res, 400, { status: 'invalid', reason: REASONS.json });
      const result = await route.run(args);
      if (pathname !== '/api/image') return sendJson(res, 200, result);
      if (!result.ok) return sendJson(res, result.httpStatus, result.json);
      return sendBytes(res, result);
    } catch (error) {
      // A request the browser gave up on needs no answer and no log line.
      if (!error?.aborted) console.error('Rotation server error:', error?.stack ?? error);
      sendJson(res, 500, { status: 'unavailable', reason: REASONS.failed });
    }
  };
}

function mediaTypeOf(header) {
  return String(header ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

// Resolves with the body, or null when it is larger than the limit (the rest is discarded by Node).
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      resolve(null);
      return;
    }
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        chunks.length = 0;
        resolve(null);
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    const abort = (error) => {
      if (done) return;
      done = true;
      reject(Object.assign(error ?? new Error('The request was aborted.'), { aborted: true }));
    };
    req.on('error', abort);
    req.on('close', () => abort());
  });
}

const BASE_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function sendJson(res, status, value, { head = false, headers = {} } = {}) {
  if (res.headersSent || res.destroyed) return;
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, ...headers });
  res.end(head ? undefined : body);
}

function sendBytes(res, { type, finalUrl, body }) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': type, 'Content-Length': body.length, 'X-Final-Url': finalUrl });
  res.end(body);
}
