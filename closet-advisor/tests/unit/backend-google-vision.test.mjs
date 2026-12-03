// Reverse image search with Google Cloud Vision (backend/google-vision.mjs), against a fake fetch:
// the request it sends, how Google's web detection becomes search words and matching store pages,
// and how every failure becomes a code. No network and no key: fetch is replaced in each test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleVision, googleVisionConfigFrom, VISION_URL } from '../../backend/google-vision.mjs';
import { fixtureImage } from '../fixtures/web/upstream.mjs';

const KEY = 'AIza-test-not-a-real-key';
const PHOTO = fixtureImage('/court-classic-white.jpg');

/** A stand-in for fetch: records each call (with its JSON body) and answers with `handler`. */
function fakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init, body: init.body ? JSON.parse(init.body) : null });
    return handler(String(url), init);
  };
  return { fetchImpl, calls };
}

/** What images:annotate answers for one image with WEB_DETECTION. */
const detection = (webDetection) => Response.json({ responses: [{ webDetection }] });

const COURT = {
  webEntities: [{ entityId: '/m/09kjlm', score: 0.91, description: 'Sneakers' }],
  bestGuessLabels: [{ label: 'court classic white sneaker', languageCode: 'en' }],
  pagesWithMatchingImages: [
    { url: 'https://shop.example/court-classic-white', pageTitle: '<b>Court Classic</b> White &amp; Gum | Shop', fullMatchingImages: [{ url: 'https://shop.example/img/court.jpg' }] },
    { url: 'https://blog.example/best-white-sneakers', pageTitle: 'Best white sneakers', partialMatchingImages: [{ url: 'https://blog.example/a.jpg' }] },
    { url: 'javascript:alert(1)', pageTitle: 'Not a page' },
    { url: 'https://www.bing.com/images/search?q=court', pageTitle: 'Bing' },
  ],
  visuallySimilarImages: [{ url: 'https://elsewhere.example/b.jpg' }],
};

test('the key comes from GOOGLE_VISION_API_KEY; nothing set means no Google search', () => {
  assert.equal(googleVisionConfigFrom({}), null);
  assert.equal(googleVisionConfigFrom({ GOOGLE_VISION_API_KEY: '   ' }), null);
  assert.deepEqual(googleVisionConfigFrom({ GOOGLE_VISION_API_KEY: ` ${KEY} ` }), { apiKey: KEY });
});

test('sends the photo to Cloud Vision web detection with the key in a header, and returns its best guess and matching pages', async () => {
  const fake = fakeFetch(() => detection(COURT));
  const vision = createGoogleVision({ apiKey: KEY, fetchImpl: fake.fetchImpl });
  assert.equal(vision.engine, 'google');

  const named = await vision.identify(PHOTO, 'image/jpeg', { deadline: Date.now() + 36000 });
  assert.equal(named.ok, true);
  assert.equal(named.query, 'court classic white sneaker');
  assert.equal(named.kind, 'other');
  assert.deepEqual(
    named.pages.map((p) => [p.url, p.title, p.snippet]),
    [
      ['https://shop.example/court-classic-white', 'Court Classic White & Gum | Shop', 'Shows the same image as your photo.'],
      ['https://blog.example/best-white-sneakers', 'Best white sneakers', 'Shows part of an image like your photo.'],
    ],
    'tags are stripped from titles, and unsafe or search-engine links are dropped',
  );
  assert.equal(named.pages[0].host, 'shop.example');
  assert.deepEqual(
    named.pages.map((p) => [p.match, p.imageUrl]),
    [
      ['exact', 'https://shop.example/img/court.jpg'],
      ['partial', 'https://blog.example/a.jpg'],
    ],
    'each page says how it matched and carries the matching picture, exact matches first',
  );

  assert.equal(fake.calls.length, 1);
  const { url, init, body } = fake.calls[0];
  assert.equal(VISION_URL, 'https://vision.googleapis.com/v1/images:annotate');
  assert.equal(url, VISION_URL, 'the key never goes in the address');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['x-goog-api-key'], KEY);
  assert.ok(init.signal instanceof AbortSignal, 'the request is bounded by the deadline');
  assert.deepEqual(body, { requests: [{ image: { content: Buffer.from(PHOTO).toString('base64') }, features: [{ type: 'WEB_DETECTION', maxResults: 16 }] }] });
});

test('with no best guess, the strongest web entity names it; with neither, it is no_match', async () => {
  const entityOnly = createGoogleVision({ apiKey: KEY, fetchImpl: async () => detection({ webEntities: [{ score: 0.2, description: 'Footwear' }, { score: 0.8, description: 'Air Runner 90' }] }) });
  const named = await entityOnly.identify(PHOTO, 'image/jpeg');
  assert.equal(named.query, 'Air Runner 90');
  assert.deepEqual(named.pages, []);

  const empty = createGoogleVision({ apiKey: KEY, fetchImpl: async () => detection({}) });
  assert.deepEqual(await empty.identify(PHOTO, 'image/jpeg'), { ok: false, status: 'no_match', code: 'not_found' });
});

test('every failure becomes a code: a bad key, a disabled API, limits, timeouts, the network and unreadable answers', async () => {
  const googleError = (status, code, message) => () => Response.json({ error: { code, status, message } }, { status: code });
  const cases = [
    ['key', googleError('INVALID_ARGUMENT', 400, 'API key not valid. Please pass a valid API key.')],
    ['rejected', googleError('PERMISSION_DENIED', 403, 'Cloud Vision API has not been used in project 1 before or it is disabled.')],
    ['rate_limited', googleError('RESOURCE_EXHAUSTED', 429, 'Quota exceeded.')],
    ['http_error', googleError('INTERNAL', 500, 'Internal error.')],
    ['http_error', () => Response.json({ responses: [{ error: { code: 3, message: 'Bad image data.' } }] })],
    ['bad_response', () => new Response('<html>not json</html>', { status: 200 })],
    ['timeout', () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); }],
    ['network', () => { throw new TypeError('fetch failed'); }],
  ];
  for (const [code, handler] of cases) {
    const vision = createGoogleVision({ apiKey: KEY, fetchImpl: async () => handler() });
    assert.deepEqual(await vision.identify(PHOTO, 'image/jpeg'), { ok: false, status: 'unavailable', code }, code);
  }
});

test('it sends at most 60 photos an hour, and none when too little time is left', async () => {
  let clock = 0;
  const fake = fakeFetch(() => detection(COURT));
  const vision = createGoogleVision({ apiKey: KEY, fetchImpl: fake.fetchImpl, now: () => clock, perHour: 2 });
  assert.equal((await vision.identify(PHOTO, 'image/jpeg', { deadline: clock + 36000 })).ok, true);
  assert.equal((await vision.identify(PHOTO, 'image/jpeg', { deadline: clock + 36000 })).ok, true);
  assert.deepEqual(await vision.identify(PHOTO, 'image/jpeg', { deadline: clock + 36000 }), { ok: false, status: 'unavailable', code: 'local_limit' });
  clock += 60 * 60 * 1000;
  assert.equal((await vision.identify(PHOTO, 'image/jpeg', { deadline: clock + 36000 })).ok, true);
  assert.deepEqual(await vision.identify(PHOTO, 'image/jpeg', { deadline: clock + 2000 }), { ok: false, status: 'unavailable', code: 'timeout' });
  assert.equal(fake.calls.length, 3);
});
