// Rotation Lite: photos and the online lookup. Browser only.
//
// Photos are re-encoded as new JPEGs before they are kept, so EXIF data (location, camera) is
// gone. Store images are downloaded by the local server, never hot-linked, then re-encoded too.
// Online lookups use the full app's local server (npm start); without it they answer
// 'not_connected' with a sentence that says how to start it.
import { decodeImage, reencode, release } from '../../js/engine/image.js';
import { validateStoreImageBlob, validateUploadBlob } from '../../js/server/validate-image.js';
import { setApiRoot, webProvider } from '../../js/server/providers/web.browser.js';
import { draftFromWeb } from '../../js/engine/web-guess.js';

// The server's api/ lives in the app's root folder, one level above lite/.
setApiRoot(new URL('../../', import.meta.url));

export const web = webProvider;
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
