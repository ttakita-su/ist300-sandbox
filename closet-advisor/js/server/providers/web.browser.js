// Real store lookups and photo search through the local Node server (backend/, `npm start`).
// Every request is a same-origin POST to ./api/*, so the browser never contacts a store or Bing
// itself. Without the server (GitHub Pages, python3 -m http.server, tests/serve.mjs) the committed
// ./api/status.json says { live: false } and every call returns 'not_connected' without another
// request. Expected failures come back as { status, reason } with a sentence to show; nothing
// here throws for them. Browser only: fetch, canvas.
import { canvasToBlob, cropAndRotate, decodeImage, release, PROCESSING_EDGE } from '../../engine/image.js';
import { leadingBytes, sniffImageType } from '../validate-image.js';
import { NOT_CONNECTED, NO_ANSWER } from './web.js';

const TIMEOUT_MS = { lookup: 25000, search: 25000, lens: 40000, image: 25000 };
const UNREADABLE = "The local server's answer couldn't be read. Restart npm start, then try again.";
const IMAGE_FAILED = "The store's image couldn't be downloaded. Save the item without it, or try again.";
const PHOTO_FAILED = "This photo couldn't be prepared for the search. Take or choose the photo again.";
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

// The folder that holds api/: the page's own folder, unless a page elsewhere (Rotation Lite, in
// lite/) points it at the app's root with setApiRoot().
let apiRoot = null;
const apiUrl = (path) => new URL(`api/${path}`, apiRoot ?? document.baseURI);

/**
 * Points every request at `<root>api/` instead of the page's own folder. Call it before the first
 * request: the status is read once per page load.
 * @param {string | URL} root an absolute URL ending in a slash
 */
export function setApiRoot(root) {
  apiRoot = new URL(root);
}

function timeoutSignal(ms) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

let statusOnce = null;

async function readStatus() {
  try {
    const response = await fetch(apiUrl('status.json'), { cache: 'no-store', headers: { accept: 'application/json' } });
    if (!response.ok) return { live: false, reason: NOT_CONNECTED };
    const body = await response.json();
    // Who looks at a photo: Google reverse image search or Claude when the server has a key, a
    // model in Ollama on the server's computer when it has one set up, else Bing visual search.
    const photoEngine = ['google-claude', 'google', 'claude', 'local'].includes(body?.engines?.photo) ? body.engines.photo : 'bing';
    // Rotation AI's outfit generator, when the server has a Claude key.
    const outfitEngine = body?.engines?.outfits === 'claude' ? 'claude' : null;
    return body?.live === true ? { live: true, reason: null, photoEngine, outfitEngine } : { live: false, reason: NOT_CONNECTED };
  } catch {
    return { live: false, reason: NOT_CONNECTED };
  }
}

/** POSTs to the local server once status.json said it is there. */
async function send(path, body, { type, timeoutMs, headers = {} }) {
  const { live } = await webProvider.status();
  if (!live) return { failure: { status: 'not_connected', reason: NOT_CONNECTED } };
  try {
    const response = await fetch(apiUrl(path), {
      method: 'POST',
      headers: { 'content-type': type, 'x-rotation': '1', ...headers },
      body,
      cache: 'no-store',
      credentials: 'same-origin',
      signal: timeoutSignal(timeoutMs),
    });
    return { response };
  } catch {
    // Network errors and timeouts alike: the server isn't answering.
    return { failure: { status: 'unavailable', reason: NO_ANSWER } };
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

const reasonOf = (body, fallback) => (typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim() : fallback);

/** The server's JSON answer when its status is one this endpoint can give; otherwise 'unavailable'. */
async function answer(sent, statuses) {
  if (sent.failure) return sent.failure;
  const body = await readJson(sent.response);
  if (!body || typeof body !== 'object' || typeof body.status !== 'string') return { status: 'unavailable', reason: UNREADABLE };
  if (!statuses.includes(body.status)) return { status: 'unavailable', reason: reasonOf(body, UNREADABLE) };
  return { ...body, reason: reasonOf(body, null) };
}

const unit = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

/**
 * The part of the photo to send: the person's crop ({ x, y, w, h } in 0..1, as the match job
 * keeps it) or the whole frame, plus the rotation in quarter turns. A crop that is too small or
 * unreadable sends the whole frame rather than a sliver.
 */
export function searchFrame(crop, rotate) {
  const turn = (((Math.round((Number(crop?.rotate ?? rotate) || 0) / 90) * 90) % 360) + 360) % 360;
  const x = unit(crop?.x, 0);
  const y = unit(crop?.y, 0);
  const w = Math.min(unit(crop?.w, 1), 1 - x);
  const h = Math.min(unit(crop?.h, 1), 1 - y);
  if (!(w >= 0.02 && h >= 0.02)) return { x: 0, y: 0, w: 1, h: 1, rotate: turn };
  return { x, y, w, h, rotate: turn };
}

/** The photo as a JPEG, cropped and turned as the person framed it (the processing copy is already JPEG). */
async function jpegFor(blob, crop, rotate) {
  const frame = searchFrame(crop, rotate);
  const whole = frame.x === 0 && frame.y === 0 && frame.w === 1 && frame.h === 1;
  const mime = sniffImageType(await leadingBytes(blob));
  if (whole && !frame.rotate && mime === 'image/jpeg') return blob;
  const image = await decodeImage(blob, { mime });
  try {
    const canvas = cropAndRotate(image, frame, { maxEdge: PROCESSING_EDGE });
    return await canvasToBlob(canvas, 'image/jpeg', 0.92);
  } finally {
    release(image);
  }
}

export const webProvider = {
  name: 'web',

  /** Reads ./api/status.json once per page load. @returns {Promise<{ live: boolean, reason: string|null, photoEngine?: 'google'|'claude'|'local'|'bing', outfitEngine?: 'claude'|null }>} */
  status() {
    statusOnce ??= readStatus();
    return statusOnce;
  },

  /**
   * A store's product page. @param {{ url: string }} args
   * @returns {Promise<{ status: 'found'|'not_product'|'blocked'|'invalid_url'|'unavailable'|'not_connected', reason, page?, host?, code? }>}
   */
  async lookup({ url } = {}) {
    const sent = await send('lookup', JSON.stringify({ url }), { type: 'application/json', timeoutMs: TIMEOUT_MS.lookup });
    return answer(sent, ['found', 'not_product', 'blocked', 'invalid_url', 'unavailable']);
  },

  /**
   * Rotation AI's outfits from the person's own items: only each item's id, name, kind and color
   * are sent, never a photo. @param {{ items: Array<{ id: string, name: string, kind: string, color: string|null }>, count?: number }} args
   * @returns {Promise<{ status: 'ok'|'no_match'|'invalid'|'unavailable'|'not_connected', reason, outfits?: Array<{ name: string, itemIds: string[], why: string }> }>}
   */
  async suggestOutfits({ items, count = 3 } = {}) {
    const sent = await send('outfits', JSON.stringify({ items, count }), { type: 'application/json', timeoutMs: TIMEOUT_MS.search });
    return answer(sent, ['ok', 'no_match', 'invalid', 'unavailable']);
  },

  /**
   * Bing Shopping listings and web results for typed words. @param {{ query: string }} args
   * @returns {Promise<{ status: 'ok'|'blocked'|'unavailable'|'invalid'|'not_connected', reason, engine?, query?, shopping?, results? }>}
   */
  async search({ query } = {}) {
    const sent = await send('search', JSON.stringify({ query }), { type: 'application/json', timeoutMs: TIMEOUT_MS.search });
    return answer(sent, ['ok', 'blocked', 'unavailable', 'invalid']);
  },

  /**
   * Photo search: Claude or a model in Ollama on the server's computer names the item and Bing is
   * searched for the name, or Bing visual search when the server has neither. Only the image bytes are sent: the 768 px processing copy,
   * already re-encoded without EXIF or GPS, cut to the person's crop and rotated as they rotated
   * it (`crop.rotate` wins over `rotate`, which is kept for callers without a crop).
   * With Google, Claude or the local model the photo is named first (./api/lens/name) and `onProgress`
   * hears the name before Bing is searched for it; the search then reuses that name on the server.
   * @param {{ blob: Blob, rotate?: number, crop?: { x: number, y: number, w: number, h: number, rotate?: number } | null,
   *   onProgress?: (step: { step: 'preparing'|'naming'|'searching', engine: string, query?: string|null }) => void,
   *   exact?: boolean }} args exact: with a Google engine, only the reverse image search's own matches
   *   (each with `match` and `imageUrl`), no Bing search for the name (Rotation Lite)
   * @returns {Promise<{ status: 'ok'|'no_match'|'blocked'|'unavailable'|'invalid'|'not_connected', reason, engine?, query?, shopping?, results? }>}
   */
  async searchImage({ blob, rotate = 0, crop = null, onProgress = () => {}, exact = false } = {}) {
    const { live, photoEngine } = await webProvider.status();
    if (!live) return { status: 'not_connected', reason: NOT_CONNECTED };
    const report = (step) => {
      try {
        onProgress({ engine: photoEngine, ...step });
      } catch {
        // Progress is only for the screen; it never stops the search.
      }
    };
    report({ step: 'preparing' });
    let jpeg;
    try {
      jpeg = await jpegFor(blob, crop, rotate);
    } catch {
      return { status: 'invalid', reason: PHOTO_FAILED };
    }
    // The engine this page named beside the button: the server refuses the photo if it now differs.
    const headers = { 'x-rotation-photo-engine': photoEngine };
    let query = null;
    let matches = null;
    if (photoEngine === 'google-claude' || photoEngine === 'google' || photoEngine === 'claude' || photoEngine === 'local') {
      report({ step: 'naming' });
      const sent = await send('lens/name', jpeg, { type: 'image/jpeg', timeoutMs: TIMEOUT_MS.lens, headers });
      // A server from before the naming step answers 404: search in one go, as it did.
      if (sent.failure || sent.response.status !== 404) {
        const named = await answer(sent, ['named', 'no_match', 'unavailable', 'invalid']);
        if (named.status !== 'named') return named;
        query = typeof named.query === 'string' ? named.query : null;
        matches = Number.isInteger(named.matches) ? named.matches : null;
      }
    }
    report({ step: 'searching', query, ...(matches === null ? {} : { matches }) });
    const lensHeaders = exact ? { ...headers, 'x-rotation-photo-mode': 'exact' } : headers;
    const sent = await send('lens', jpeg, { type: 'image/jpeg', timeoutMs: TIMEOUT_MS.lens, headers: lensHeaders });
    return answer(sent, ['ok', 'no_match', 'blocked', 'unavailable', 'invalid']);
  },

  /**
   * A store image downloaded by the local server (so the browser never hot-links it to keep it).
   * @param {{ url: string }} args
   * @returns {Promise<{ status: 'ok', blob: Blob, mime: string, finalUrl: string } | { status: string, reason: string }>}
   */
  async fetchImage({ url } = {}) {
    const sent = await send('image', JSON.stringify({ url }), { type: 'application/json', timeoutMs: TIMEOUT_MS.image });
    if (sent.failure) return sent.failure;
    const { response } = sent;
    const mime = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (response.ok && IMAGE_TYPES.includes(mime)) {
      try {
        return { status: 'ok', blob: await response.blob(), mime, finalUrl: response.headers.get('x-final-url') || url };
      } catch {
        return { status: 'unavailable', reason: NO_ANSWER };
      }
    }
    const body = await readJson(response);
    if (body && typeof body.status === 'string' && body.status !== 'ok') return { status: body.status, reason: reasonOf(body, IMAGE_FAILED) };
    return { status: 'unavailable', reason: IMAGE_FAILED };
  },
};
