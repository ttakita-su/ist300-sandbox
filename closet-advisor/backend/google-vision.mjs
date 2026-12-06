// Reverse image search with Google Cloud Vision's web detection: the photo goes to Google, which
// answers with its best guess for what it shows and the web pages that show the same or a similar
// image. routes.mjs lists those pages first and searches Bing Shopping and the web for the best
// guess, for listings with prices. server.mjs uses it when GOOGLE_VISION_API_KEY is set.
//
// The photo (the 768 px JPEG the app sends, already without EXIF) goes to Google only when the
// person presses the search button, and is held in memory for this request. The key stays on this
// computer: it is sent in the x-goog-api-key header, never in an address, and never to the browser.
import { validateImportUrl } from '../js/server/urlsafety.js';
import { decodeEntities } from './extract.mjs';
import { webResults } from './bing.mjs';
import { PHOTOS_PER_HOUR } from './claude-vision.mjs';

/** Cloud Vision's annotate endpoint; nothing else at Google is asked. */
export const VISION_URL = 'https://vision.googleapis.com/v1/images:annotate';

const HOUR_MS = 60 * 60 * 1000;
// Room left for the Bing searches after Google answers, and the most Google gets on its own.
const SEARCH_RESERVE_MS = 8000;
const MAX_WAIT_MS = 20000;
// Google bills per photo, not per result, so it can list as many matches as a result list shows.
const MAX_PAGES = 16;
// A web entity this weak is a guess about the scene, not a name for the item.
const MIN_ENTITY_SCORE = 0.5;

/**
 * The Google reverse image search settings from the environment, or null when
 * GOOGLE_VISION_API_KEY is unset.
 * @param {Record<string, string|undefined>} env process.env, or a test's own object
 * @returns {{ apiKey: string } | null}
 */
export function googleVisionConfigFrom(env) {
  const apiKey = String(env.GOOGLE_VISION_API_KEY ?? '').trim();
  return apiKey ? { apiKey } : null;
}

// Why a request to Google failed, as a code. Anything else is a bug and surfaces.
function failure(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'timeout';
  if (error instanceof SyntaxError) return 'bad_response';
  if (error instanceof TypeError && (error.message === 'fetch failed' || error.message === 'terminated')) return 'network';
  throw error;
}

// What an error answer from Google means for the person: a bad key, an API that isn't turned on
// (or has no billing), a quota, or Google's own trouble.
function httpFailure(status, body) {
  const message = String(body?.error?.message ?? '');
  const reason = String(body?.error?.status ?? '');
  if (/API key/i.test(message) || (status === 400 && reason === 'INVALID_ARGUMENT' && /key/i.test(message))) return 'key';
  if (status === 401 || status === 403) return 'rejected';
  if (status === 429) return 'rate_limited';
  return 'http_error';
}

const plain = (html) => decodeEntities(String(html ?? '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

/** The search words: Google's best guess, else its strongest web entity. */
function queryOf(detection) {
  const guess = plain(detection?.bestGuessLabels?.[0]?.label);
  if (guess.length >= 2) return guess;
  const entities = (Array.isArray(detection?.webEntities) ? detection.webEntities : [])
    .filter((e) => typeof e?.description === 'string' && Number(e.score) >= MIN_ENTITY_SCORE)
    .sort((a, b) => Number(b.score) - Number(a.score));
  const entity = plain(entities[0]?.description);
  return entity.length >= 2 ? entity : null;
}

/** The first https image address in a list of Vision's { url } entries, checked like any store link. */
function imageOf(list) {
  for (const entry of Array.isArray(list) ? list : []) {
    const checked = typeof entry?.url === 'string' ? validateImportUrl(entry.url) : null;
    if (checked?.ok && checked.url.startsWith('https://')) return checked.url;
  }
  return null;
}

/**
 * Pages showing the photo, as API WebResults (public pages only, no search engines), each with
 * `match` ('exact': the same image; 'partial': part of it) and `imageUrl`, the matching picture on
 * that page, so a result list can show it the way a visual search does.
 */
function pagesOf(detection) {
  const raw = (Array.isArray(detection?.pagesWithMatchingImages) ? detection.pagesWithMatchingImages : []).map((p) => {
    const exact = Boolean(p?.fullMatchingImages?.length);
    return {
      url: typeof p?.url === 'string' ? p.url : '',
      title: plain(p?.pageTitle),
      snippet: exact ? 'Shows the same image as your photo.' : 'Shows part of an image like your photo.',
      match: exact ? 'exact' : 'partial',
      imageUrl: imageOf(p?.fullMatchingImages) ?? imageOf(p?.partialMatchingImages),
    };
  });
  // webResults ranks store pages first and keeps only its own fields; keep Google's order instead,
  // which is by how well the image matches, and put the match and picture back.
  const kept = new Map(webResults(raw).map((r) => [r.url, r]));
  const pages = [];
  const seen = new Set();
  for (const r of raw) {
    const checked = validateImportUrl(r.url);
    const page = checked.ok ? kept.get(checked.url) : null;
    if (!page || seen.has(page.url)) continue;
    seen.add(page.url);
    pages.push({ ...page, match: r.match, imageUrl: r.imageUrl });
  }
  // Exact matches first, each group in Google's order.
  return [...pages.filter((p) => p.match === 'exact'), ...pages.filter((p) => p.match !== 'exact')].slice(0, MAX_PAGES);
}

/**
 * Reverse image search with Google Cloud Vision.
 * @param {{ apiKey: string, now?: () => number, fetchImpl?: typeof fetch, perHour?: number }} options fetchImpl: tests pass a fake
 * @returns {{ engine: 'google', model: string, perHour: number,
 *   identify(bytes: Uint8Array, mime: string, opts?: { deadline?: number }): Promise<
 *     { ok: true, query: string, brand: null, name: string, color: null, kind: 'other', pages: object[] }
 *     | { ok: false, status: 'no_match' | 'unavailable', code: string }> }}
 *   pages: API WebResults for the pages that show the same or a similar image, best match first
 */
export function createGoogleVision({ apiKey, now = Date.now, fetchImpl = fetch, perHour = PHOTOS_PER_HOUR }) {
  const sent = [];

  async function identify(bytes, _mime, { deadline = now() + 36000 } = {}) {
    const wait = Math.min(MAX_WAIT_MS, deadline - now() - SEARCH_RESERVE_MS);
    if (wait < 3000) return { ok: false, status: 'unavailable', code: 'timeout' };
    // Google bills each photo past the free allowance, so this computer sends at most `perHour`.
    while (sent.length && now() - sent[0] >= HOUR_MS) sent.shift();
    if (sent.length >= perHour) return { ok: false, status: 'unavailable', code: 'local_limit' };
    sent.push(now());

    let response;
    let body;
    try {
      response = await fetchImpl(VISION_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ requests: [{ image: { content: Buffer.from(bytes).toString('base64') }, features: [{ type: 'WEB_DETECTION', maxResults: MAX_PAGES }] }] }),
        signal: AbortSignal.timeout(wait),
      });
      body = await response.json();
    } catch (error) {
      if (response && !response.ok) return { ok: false, status: 'unavailable', code: httpFailure(response.status, null) };
      return { ok: false, status: 'unavailable', code: failure(error) };
    }
    if (!response.ok) return { ok: false, status: 'unavailable', code: httpFailure(response.status, body) };
    const answer = body?.responses?.[0];
    if (!answer || typeof answer !== 'object') return { ok: false, status: 'unavailable', code: 'bad_response' };
    if (answer.error) return { ok: false, status: 'unavailable', code: 'http_error' };
    const query = queryOf(answer.webDetection);
    if (!query) return { ok: false, status: 'no_match', code: 'not_found' };
    return { ok: true, query: query.slice(0, 200), brand: null, name: query.slice(0, 200), color: null, kind: 'other', pages: pagesOf(answer.webDetection) };
  }

  return { engine: 'google', model: 'web-detection', perHour, identify };
}
