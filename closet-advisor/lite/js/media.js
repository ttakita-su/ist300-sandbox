// Rotation Lite: photos and the online lookup. Browser only.
//
// Photos are re-encoded as new JPEGs before they are kept, so EXIF data (location, camera) is
// gone. A store picture that is kept is downloaded through the local server and re-encoded too;
// thumbnails in a result list load straight from the store's site, with no referrer.
// Online lookups use the full app's local server (npm start); without it they answer
// 'not_connected' with a sentence that says how to start it.
import { decodeImage, reencode, release, PROCESSING_EDGE } from '../../js/engine/image.js';
import { validateStoreImageBlob, validateUploadBlob } from '../../js/server/validate-image.js';
// A namespace import, so Lite still starts when a browser's service worker hands it an older copy
// of this shared file without setApiRoot(): online search then just reads as not connected.
import * as webBrowser from '../../js/server/providers/web.browser.js';
import { draftFromWeb } from '../../js/engine/web-guess.js';

// The server's api/ lives in the app's root folder, one level above lite/.
const pointed = typeof webBrowser.setApiRoot === 'function';
if (pointed) webBrowser.setApiRoot(new URL('../../', import.meta.url));

const notConnected = async () => ({ status: 'not_connected', reason: null });
export const web = pointed
  ? webBrowser.webProvider
  : { status: async () => ({ live: false, reason: null }), lookup: notConnected, search: notConnected, searchImage: notConnected, fetchImage: notConnected, suggestOutfits: notConnected };
export { draftFromWeb };

const KEEP_EDGE = 1600;

async function recode(blob, mime) {
  const image = await decodeImage(blob, { mime });
  try {
    return (await reencode(image, { maxEdge: KEEP_EDGE, quality: 0.86 })).blob;
  } finally {
    release(image);
  }
}

/**
 * Checks and re-encodes a photo the person took or chose. Throws an error with a message to show.
 * @param {File|Blob} file
 * @returns {Promise<Blob>} a JPEG at most 1600 px on its long side
 */
export async function preparePhoto(file) {
  const { mime } = await validateUploadBlob(file);
  return recode(file, mime);
}

/**
 * The smaller copy a photo search sends (768 px, as the full app sends), not the kept 1600 px one.
 * @param {Blob} blob a photo from preparePhoto()
 */
export async function searchCopy(blob) {
  const image = await decodeImage(blob, { mime: 'image/jpeg' });
  try {
    return (await reencode(image, { maxEdge: PROCESSING_EDGE, quality: 0.9 })).blob;
  } finally {
    release(image);
  }
}

/**
 * Downloads a store's product image through the local server and re-encodes it.
 * @param {string} url
 * @returns {Promise<Blob|null>} null when the image couldn't be downloaded or read
 */
export async function downloadStoreImage(url) {
  if (!url) return null;
  try {
    const got = await web.fetchImage({ url });
    if (got.status !== 'ok') return null;
    const { mime } = await validateStoreImageBlob(got.blob);
    return await recode(got.blob, mime);
  } catch {
    return null;
  }
}

// Object URLs for the photos on the current screen; the router revokes them when the screen changes.
const urls = new Set();

/** An object URL for a photo Blob, released when the screen changes. */
export function photoUrl(blob) {
  const url = URL.createObjectURL(blob);
  urls.add(url);
  return url;
}

/** Releases every object URL made for the last screen. */
export function releasePhotos() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear();
}
