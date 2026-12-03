// Rotation Lite (lite/) in a phone-sized Chromium. Online search goes through the local server
// (backend/server.mjs) with every store and Bing answered by the fixture upstream, so nothing
// leaves this machine. It checks: only the Closet, Add and Outfits tabs; adding by photo (with
// field errors first); that items survive a reload; online search by words and by a store link
// without https://; a blocked store; editing; the kind filter; outfits (pick at least two);
// deleting an item that is in an outfit; Delete everything; the not-connected state on a plain
// static server; no horizontal scroll at 360 px; and no console errors, page errors, failed
// requests or requests for any host but the local servers and the fixture stores.
// Usage: node tests/e2e/lite.mjs [screenshotDir]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startAppServer } from '../../backend/server.mjs';
import { startServer } from '../serve.mjs';
import { FIXTURE, fixtureResponse, fixtureUpstream } from '../fixtures/web/upstream.mjs';
import { sneakerJpeg } from '../fixtures/web/jpeg.mjs';
import { hasHorizontalScroll } from './helpers.mjs';

const shotDir = process.argv[2] ?? null;
const PHONE = { width: 360, height: 780 };

const app = await startAppServer({ port: 0, upstream: fixtureUpstream() });
// A second server whose photo engine is a fake "Claude": it waits a moment, then labels every
// photo as the fixture sneaker, so the Rotation AI flow and its loading screen can be checked.
const fakeVision = {
  engine: 'claude',
  model: 'fake',
  identify: async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return { ok: true, query: FIXTURE.lensQuery, brand: null, name: FIXTURE.lensQuery, color: 'white', kind: 'sneaker' };
  },
};
const aiApp = await startAppServer({ port: 0, upstream: fixtureUpstream(), vision: fakeVision });
// A third whose engine is a fake "Google and Claude": Google's reverse image search finds the fixture
// store's page showing the same picture, so Rotation AI shows exact matches, like a visual search.
const exactUpstream = fixtureUpstream();
const fakeGoogle = {
  engine: 'google-claude',
  model: 'web-detection + fake',
  identify: async () => ({
    ok: true,
    query: FIXTURE.lensQuery,
    brand: null,
    name: FIXTURE.lensQuery,
    color: 'white',
    kind: 'sneaker',
    pages: [
      { id: 'web_1', title: 'Court Classic Low Leather Sneaker, White', url: FIXTURE.productUrl, host: 'shop.fixture.alt', snippet: 'Shows the same image as your photo.', match: 'exact', imageUrl: FIXTURE.productImageUrl },
      { id: 'web_2', title: 'Court Classic Mid', url: FIXTURE.homeUrl, host: 'shop.fixture.alt', snippet: 'Shows part of an image like your photo.', match: 'partial', imageUrl: FIXTURE.listingImageUrls[1] },
    ],
  }),
};
// Its outfit generator is fake too: it matches the example outfit's hoodie, jeans and Jordans.
const fakeOutfits = {
  engine: 'claude',
  model: 'fake',
  suggest: async (items) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const ids = items.map((i) => i.id);
    return { ok: true, outfits: [{ name: 'Blue and black', itemIds: ids.slice(0, 3), why: 'Black and denim let the light blue Jordans stand out.' }] };
  },
};
const exactApp = await startAppServer({ port: 0, upstream: exactUpstream, vision: fakeGoogle, outfits: fakeOutfits });
const plain = await startServer(0);
const browser = await chromium.launch();
const problems = [];

const isLocal = (url) => url.hostname === '127.0.0.1';
const isFixture = (url) => url.hostname.endsWith('.fixture.alt');

/** Opens Lite in a new phone context. The example outfit is skipped unless `example` is true. */
async function openLite(base, route = '/closet', { example = false } = {}) {
  const context = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  if (!example) {
    // Only on the context's first page load, so a test can clear the flag and reload.
    await context.addInitScript(() => {
      try {
        if (localStorage.getItem('e2e.example-skipped')) return;
        localStorage.setItem('e2e.example-skipped', '1');
        localStorage.setItem('rotation-lite.example.v1', 'skipped by the test');
      } catch {}
    });
  }
  await context.route((url) => !isLocal(url) && !isFixture(url), (r) => {
    problems.push(`would leave this machine: ${r.request().url()}`);
    return r.abort();
  });
  await context.route((url) => isFixture(url), async (r) => r.fulfill(await fixtureResponse(r.request().url())));
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console: ${msg.text()} (${page.url()})`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message} (${page.url()})`));
  page.on('requestfailed', (req) => problems.push(`requestfailed: ${req.url()} ${req.failure()?.errorText}`));
  await page.goto(`${base}lite/#${route}`);
  await page.waitForSelector('html[data-ready="true"]', { timeout: 20000 });
  return { context, page };
}

async function go(page, route) {
  await page.evaluate((hash) => {
    location.hash = hash;
  }, route);
  await page.waitForFunction((hash) => location.hash === `#${hash}`, route);
  await page.waitForTimeout(150);
}

/** Waits until `check` is true in the page, asking from Node every 100 ms (up to 20 s). */
async function until(page, check, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await page.evaluate(check)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const seen = await page.evaluate(() => ({ hash: location.hash, h1: document.querySelector('main h1')?.textContent, files: document.querySelectorAll('[data-file]').length, capture: document.querySelectorAll('.lite-capture').length, html: document.querySelector('.lite-capture')?.innerHTML.replace(/\s+/g, ' ').slice(0, 600) }));
  throw new Error(`timed out waiting for ${check}; the page shows ${JSON.stringify(seen)}`);
}

const heading = (page) => page.locator('main h1').first().innerText();
const tiles = (page) => page.locator('main .tile-grid .tile:visible');
// A phone context zooms out to fit wide content, which makes innerWidth grow with the page, so the
// page's width is compared with the phone's own width as well.
const noSideScroll = async (page, where) => {
  assert.equal(await hasHorizontalScroll(page), false, `no horizontal scroll at 360 px: ${where}`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(wide <= PHONE.width + 1, `the page fits the 360 px phone: ${where} (it is ${wide} px wide)`);
};
const shot = async (page, name) => shotDir && page.screenshot({ path: `${shotDir}/lite-${name}.png`, fullPage: true });

/** Waits until every <img> in main has loaded and has pixels. */
async function picturesLoaded(page) {
  await page.waitForFunction(() => [...document.querySelectorAll('main img')].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 15000 });
}

async function addByPhoto(page, { name, kind }) {
  await go(page, '/add/photo');
  await page.locator('[data-file]').last().setInputFiles({ name: 'item.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(sneakerJpeg()) });
  await page.locator('form[data-save]').waitFor({ timeout: 15000 });
  await page.fill('input[name="name"]', name);
  await page.locator('label.lite-chip', { hasText: kind }).click();
  await page.click('form[data-save] [type="submit"]');
  await page.waitForFunction(() => location.hash === '#/closet');
  await page.locator('.tile', { hasText: name }).waitFor();
}

try {
  if (shotDir) await mkdir(shotDir, { recursive: true });
  // The folder's address without its slash is sent to the address with it.
  const bare = await fetch(`${app.url}lite`, { redirect: 'manual' });
  assert.equal(bare.status, 308);
  assert.equal(bare.headers.get('location'), '/lite/');
  const { context, page } = await openLite(app.url);

  // Only three tabs, and nothing from the full app's catalog, wishlist or discover.
  const tabs = await page.locator('#tabbar [data-tab] .tab-text').allInnerTexts();
  assert.deepEqual(tabs, ['Closet', 'Add clothes', 'Outfits']);
  const body = await page.locator('body').innerText();
  for (const word of ['Discover', 'Wishlist', 'I want', 'demo', 'Demo', 'Sign in']) assert.ok(!body.includes(word), `no "${word}" in Lite`);
  assert.equal(await heading(page), 'My closet');
  await page.locator('main h2', { hasText: 'Your closet is empty' }).waitFor();
  await noSideScroll(page, 'empty closet');
  await shot(page, 'empty');

  // The two ways to add.
  await go(page, '/add');
  assert.equal(await page.locator('.lite-way').count(), 2, 'two ways to add');
  assert.ok(await page.locator('[data-search-note]').isHidden(), 'no server warning when the server is running');
  await noSideScroll(page, 'add');

  // Photo: field errors first, then a saved item.
  await go(page, '/add/photo');
  await page.locator('[data-file]').last().setInputFiles({ name: 'tee.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(sneakerJpeg({ upper: '#2b3f73' })) });
  await page.locator('form[data-save]').waitFor({ timeout: 15000 });
  await picturesLoaded(page);
  await page.click('form[data-save] [type="submit"]');
  const errors = await page.locator('form[data-save] .field-error').allInnerTexts();
  assert.equal(errors.length, 2, `name and kind errors, got ${JSON.stringify(errors)}`);
  await noSideScroll(page, 'name it');
  await shot(page, 'name-it');
  await page.fill('input[name="name"]', 'Navy tee');
  await page.locator('label.lite-chip', { hasText: 'Top' }).click();
  await page.selectOption('select[name="color"]', { label: 'Navy' });
  await page.click('form[data-save] [type="submit"]');
  await page.waitForFunction(() => location.hash === '#/closet');
  await page.locator('.tile', { hasText: 'Navy tee' }).waitFor();
  assert.match(await page.locator('.tile', { hasText: 'Navy tee' }).innerText(), /Top · Navy/);

  // A non-image file is refused with a message.
  await go(page, '/add/photo');
  // Polled from Node: headless Chromium can pause this page's own timers and frames here. Its touch
  // emulation can also read as no touch screen for a moment, so the phone layout (camera and
  // library pickers) or the computer one (one picker) may show: the last picker is in both.
  await until(page, () => document.querySelectorAll('.lite-capture [data-file]').length >= 1);
  const chooser = (await page.$$('.lite-capture [data-file]')).at(-1);
  await chooser.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a photo') });
  await until(page, () => Boolean(document.querySelector('.lite-capture [role="alert"]')));

  // Kept after a reload.
  await page.goto(`${app.url}lite/#/closet`);
  await page.waitForSelector('html[data-ready="true"]');
  await page.locator('.tile', { hasText: 'Navy tee' }).waitFor();
  await picturesLoaded(page);

  // Search online by words: pick a Bing Shopping listing, keep the store's picture.
  await go(page, '/add/search');
  await page.fill('#search-q', FIXTURE.query);
  await page.click('form[data-search] [type="submit"]');
  const listing = page.locator('.lite-result', { hasText: 'Court Classic Low Leather Sneaker' });
  await listing.waitFor({ timeout: 20000 });
  await noSideScroll(page, 'search results');
  await shot(page, 'results');
  await listing.click();
  const confirm = page.locator('[data-results] form[data-save]');
  await confirm.waitFor();
  assert.ok((await confirm.locator('input[name="name"]').inputValue()).includes('Court Classic'), 'name filled in from the listing');
  assert.equal(await confirm.locator('input[name="kind"]:checked').getAttribute('value'), 'shoes', 'kind guessed as shoes');
  await shot(page, 'check-details');
  await confirm.locator('[type="submit"]').click();
  await page.waitForFunction(() => location.hash === '#/closet');
  assert.equal(await tiles(page).count(), 2);
  await picturesLoaded(page);

  // Search online by a store link typed without https://.
  await go(page, '/add/search');
  await page.fill('#search-q', FIXTURE.productShortUrl.replace('https://', ''));
  await page.click('form[data-search] [type="submit"]');
  const linkForm = page.locator('[data-results] form[data-save]');
  await linkForm.waitFor({ timeout: 20000 });
  assert.match(await linkForm.locator('input[name="name"]').inputValue(), /Court Classic/);
  assert.match(await linkForm.innerText(), /shop\.fixture\.alt/);
  await linkForm.locator('input[name="name"]').fill('Court Classic from the store');
  await linkForm.locator('[type="submit"]').click();
  await page.waitForFunction(() => location.hash === '#/closet');
  assert.equal(await tiles(page).count(), 3);

  // A store that blocks lookups says so.
  await go(page, '/add/search');
  await page.fill('#search-q', FIXTURE.blockedUrl);
  await page.click('form[data-search] [type="submit"]');
  await page.locator('[data-results] [role="alert"]').waitFor({ timeout: 20000 });

  // The item page: store link, then edit the name.
  await go(page, '/closet');
  await page.locator('.tile', { hasText: 'Court Classic from the store' }).click();
  await page.waitForFunction(() => location.hash.startsWith('#/item/'));
  const storeHref = await page.locator('.lite-facts a[target="_blank"]').getAttribute('href');
  assert.ok(storeHref.startsWith('https://shop.fixture.alt/'), `store link kept: ${storeHref}`);
  assert.equal(await page.locator('.lite-facts a[target="_blank"]').getAttribute('rel'), 'noopener noreferrer');
  await page.click('[data-edit]');
  await page.fill('[data-edit-form] input[name="name"]', 'White court sneakers');
  await page.click('[data-edit-form] [type="submit"]');
  await page.waitForFunction(() => document.querySelector('main h1')?.textContent === 'White court sneakers');
  await noSideScroll(page, 'item');
  await shot(page, 'item');

  // Filter by kind: one top, two shoes.
  await go(page, '/closet');
  await page.locator('.lite-filter [data-kind="shoes"]').click();
  assert.equal(await tiles(page).count(), 2, 'shoes filter shows two');
  await page.locator('.lite-filter [data-kind=""]').click();
  assert.equal(await tiles(page).count(), 3);
  await shot(page, 'closet');

  // Outfits: at least two items, then a saved outfit.
  await go(page, '/outfits/new');
  await page.fill('#outfit-name', 'Weekend');
  await page.locator('.lite-pick-tile', { hasText: 'Navy tee' }).click();
  await page.click('form[data-outfit] [type="submit"]');
  assert.match(await page.locator('form[data-outfit] .field-error').innerText(), /at least 2/);
  await page.locator('.lite-pick-tile', { hasText: 'White court sneakers' }).click();
  assert.equal(await page.locator('[data-count]').innerText(), '2 items picked');
  await noSideScroll(page, 'outfit editor');
  await shot(page, 'outfit-editor');
  await page.click('form[data-outfit] [type="submit"]');
  await page.waitForFunction(() => location.hash.startsWith('#/outfit/'));
  assert.equal(await heading(page), 'Weekend');
  assert.equal(await tiles(page).count(), 2);
  await go(page, '/outfits');
  await page.locator('.lite-outfit', { hasText: 'Weekend' }).waitFor();
  await shot(page, 'outfits');

  // Deleting an item in an outfit takes it out of the outfit.
  await go(page, '/closet');
  await page.locator('.tile', { hasText: 'Navy tee' }).click();
  await page.waitForFunction(() => location.hash.startsWith('#/item/'));
  await page.click('[data-delete]');
  const dialog = page.locator('dialog.sheet[open]');
  assert.match(await dialog.innerText(), /taken out of 1 outfit/);
  await dialog.locator('[data-confirm]').click();
  await page.waitForFunction(() => location.hash === '#/closet');
  assert.equal(await tiles(page).count(), 2);
  await go(page, '/outfits');
  await page.locator('.lite-outfit', { hasText: 'Weekend' }).click();
  await page.locator('text=Only one item is left in this outfit').waitFor();

  // Delete everything.
  await go(page, '/closet');
  await page.click('[data-clear]');
  await page.locator('dialog.sheet[open] [data-confirm]').click();
  await page.locator('main h2', { hasText: 'Your closet is empty' }).waitFor();

  await context.close();

  // Rotation AI: the first choice after a photo, a loading screen with steps, then the label and
  // the best match; Use this match keeps the store page; Cancel goes back with nothing sent twice.
  const { context: aiContext, page: aiPage } = await openLite(aiApp.url, '/add/photo');
  await aiPage.locator('[data-file]').last().setInputFiles({ name: 'shoe.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(sneakerJpeg()) });
  const aiButton = aiPage.locator('[data-ai]');
  await aiButton.waitFor({ timeout: 15000 });
  assert.match(await aiButton.getAttribute('class'), /btn-primary/, 'Rotation AI is the first, primary choice');
  assert.ok(await aiPage.locator('form[data-save]').isHidden(), 'naming it yourself is hidden until asked for');
  await aiPage.locator('[data-manual]').waitFor();
  assert.equal(await aiPage.evaluate(() => document.activeElement?.hasAttribute('data-ai')), true, 'focus starts on Rotation AI');
  assert.match(await aiPage.locator('#ai-sends').innerText(), /Claude/);
  await shot(aiPage, 'ai-choice');
  // Cancel during the loading screen returns to the choice.
  await aiPage.locator('.lite-ai.is-hero').waitFor();
  await aiButton.click();
  await aiPage.locator('.lite-ai-loading').waitFor();
  await aiPage.click('[data-ai-cancel]');
  await aiPage.locator('[data-ai]').waitFor();
  // Name it yourself instead shows the form; then run Rotation AI anyway.
  await aiPage.click('[data-manual]');
  assert.ok(await aiPage.locator('form[data-save]').isVisible(), 'the form shows when asked for');
  await aiPage.click('[data-ai]');
  await aiPage.locator('.lite-ai-loading').waitFor();
  assert.equal(await aiPage.locator('[data-ai-step]').count(), 4, 'four steps on the loading screen');
  await aiPage.locator('[data-ai-step="label"].is-active').waitFor({ timeout: 10000 });
  await noSideScroll(aiPage, 'Rotation AI loading');
  await shot(aiPage, 'ai-loading');
  await aiPage.locator('.lite-ai-label').waitFor({ timeout: 30000 });
  assert.equal(await aiPage.locator('.lite-ai-label').innerText(), FIXTURE.lensQuery);
  assert.equal(await aiPage.locator('input[name="name"]').inputValue(), FIXTURE.lensQuery, 'the label fills the name');
  assert.equal(await aiPage.locator('input[name="kind"]:checked').getAttribute('value'), 'shoes');
  assert.match(await aiPage.locator('.lite-best').innerText(), /Court Classic/, 'a best match is shown');
  assert.ok(await aiPage.locator('form[data-save]').isVisible(), 'the form shows the label to check');
  await noSideScroll(aiPage, 'Rotation AI result');
  await shot(aiPage, 'ai-result');
  await aiPage.click('[data-use-best]');
  assert.match(await aiPage.locator('[data-link-note]').innerText(), /Using the match from/);
  await aiPage.click('form[data-save] [type="submit"]');
  await aiPage.waitForFunction(() => location.hash === '#/closet');
  await aiPage.locator('.tile').first().click();
  await aiPage.waitForFunction(() => location.hash.startsWith('#/item/'));
  assert.match(await aiPage.locator('.lite-facts').innerText(), /from your photo/);
  assert.ok(await aiPage.locator('.lite-facts a[target="_blank"]').count(), 'the matched store page is kept');
  await aiContext.close();

  // With Google, Rotation AI is a visual search: exact matches with their pictures, nothing searched
  // for the name, and the match's sharper picture can be kept instead of the photo.
  const { context: exactContext, page: lens } = await openLite(exactApp.url, '/add/photo');
  await lens.locator('[data-file]').last().setInputFiles({ name: 'shoe.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(sneakerJpeg()) });
  await lens.locator('[data-ai]').waitFor({ timeout: 15000 });
  assert.match(await lens.locator('#ai-sends').innerText(), /find this exact item online/);
  assert.doesNotMatch(await lens.locator('#ai-sends').innerText(), /Bing/);
  await lens.click('[data-ai]');
  await lens.locator('[data-ai-step="search"]', { hasText: 'exact item' }).waitFor();
  await lens.locator('.lite-best').waitFor({ timeout: 30000 });
  const bestText = await lens.locator('.lite-best').innerText();
  assert.match(bestText, /Court Classic Low Leather Sneaker/);
  assert.match(bestText, /Same photo · shop\.fixture\.alt/);
  assert.equal(await lens.locator('.lite-best img').getAttribute('src'), FIXTURE.productImageUrl, 'the match shows its picture');
  assert.equal(exactUpstream.requests.filter((r) => /bing\.com/.test(r.url)).length, 0, 'nothing is searched on Bing');
  // Only the best match's picture: the more matches are folded away and load when opened.
  await lens.waitForFunction(() => { const img = document.querySelector('.lite-best img'); return img?.complete && img.naturalWidth > 0; }, null, { timeout: 15000 });
  await shot(lens, 'ai-exact');
  await lens.click('[data-use-best]');
  assert.ok(await lens.locator('[data-picture-choice]').isVisible(), 'the picture choice appears');
  assert.ok(await lens.locator('input[name="online-picture"]').isChecked(), 'keeping the sharper picture is the default');
  await lens.click('form[data-save] [type="submit"]');
  await lens.waitForFunction(() => location.hash === '#/closet');
  await lens.locator('.tile').first().waitFor();
  assert.equal(await lens.locator('.tile .media.is-photo').count(), 0, "the store's picture was kept, not the photo");
  assert.equal(exactUpstream.requests.filter((r) => r.url === FIXTURE.productImageUrl).length, 1, 'the picture was downloaded once');
  await exactContext.close();

  // Rotation AI outfits: folded into one button that says what is sent; opening makes outfits from
  // the closet; the panel closes back to the button and keeps the ideas; Save outfit adds one.
  const { context: ideasContext, page: ideas } = await openLite(exactApp.url, '/closet', { example: true });
  await ideas.locator('.tile', { hasText: 'Supreme Box Logo hoodie' }).waitFor();
  await go(ideas, '/outfits');
  await ideas.locator('[data-ideas-open]').waitFor();
  assert.match(await ideas.locator('#ideas-sends').innerText(), /never photos/);
  assert.equal(await ideas.locator('.lite-ideas').count(), 0, 'folded at first, so the outfits stay on screen');
  await ideas.click('[data-ideas-open]');
  await ideas.locator('.lite-idea', { hasText: 'Blue and black' }).waitFor({ timeout: 15000 });
  assert.match(await ideas.locator('.lite-idea').innerText(), /light blue Jordans/);
  assert.equal(await ideas.locator('.lite-idea .lite-idea-strip .media').count(), 3, 'the idea shows its items');
  await noSideScroll(ideas, 'outfit ideas');
  await shot(ideas, 'ai-outfits');
  // Close it: back to one button, which now offers the idea it kept.
  await ideas.click('[data-ideas-close]');
  await ideas.locator('[data-ideas-open]', { hasText: 'Show 1 outfit idea' }).waitFor();
  assert.equal(await ideas.locator('.lite-ideas').count(), 0, 'closed');
  assert.equal(await ideas.evaluate(() => document.activeElement?.hasAttribute('data-ideas-open')), true, 'focus returns to the button');
  await ideas.click('[data-ideas-open]');
  await ideas.locator('.lite-idea', { hasText: 'Blue and black' }).waitFor();
  await ideas.click('[data-save-idea="0"]');
  await ideas.locator('.lite-outfit', { hasText: 'Blue and black' }).waitFor();
  assert.equal(await ideas.locator('.lite-outfits > li').count(), 2, 'saved next to the Demo fit');
  await ideas.locator('.lite-idea a', { hasText: 'Saved' }).waitFor();
  await ideasContext.close();

  // Without the local server: search online says how to start it; photos still work.
  const { context: offline, page: still } = await openLite(plain.url, '/add/search');
  assert.match(await still.locator('main').innerText(), /Online search isn't available here/);
  await still.locator('a[href="#/add/photo"]').waitFor();
  await go(still, '/add');
  assert.ok(await still.locator('[data-search-note]').isVisible(), 'the Add screen notes that search needs the server');
  await addByPhoto(still, { name: 'Grey hoodie', kind: 'Top' });
  await noSideScroll(still, 'closet (static server)');
  await offline.close();

  // A first visit to an empty closet starts with the example Demo fit (on the static server too):
  // three items with their pictures, labeled as examples, removable, and gone for good once removed.
  const { context: fresh, page: first } = await openLite(plain.url, '/closet', { example: true });
  await first.locator('.tile', { hasText: 'Supreme Box Logo hoodie' }).waitFor();
  assert.equal(await tiles(first).count(), 3, 'three example items');
  await picturesLoaded(first);
  assert.equal(await first.locator('main .tile img').count(), 3, 'each example item has its picture');
  await first.locator('.lite-example-note', { hasText: '3 example items' }).waitFor();
  await noSideScroll(first, 'closet with the example');
  await shot(first, 'example-closet');
  await go(first, '/outfits');
  await first.locator('.lite-outfit', { hasText: 'Demo fit' }).waitFor();
  assert.match(await first.locator('.lite-outfit', { hasText: 'Demo fit' }).innerText(), /3 items: Supreme Box Logo hoodie, Levi's 501 jeans, Air Jordan 1 Retro High OG 'UNC'/);
  await go(first, '/item/itm_example_jeans');
  const facts = await first.locator('.lite-facts').innerText();
  assert.match(facts, /as an example/);
  assert.match(facts, /Michael Carian/, 'the Creative Commons credit is shown');
  await go(first, '/item/itm_example_shoes');
  assert.match(await first.locator('.lite-facts').innerText(), /KicksCrew/);
  // A reload doesn't add it twice.
  await first.reload();
  await first.waitForSelector('html[data-ready="true"]');
  await go(first, '/closet');
  await first.locator('.tile', { hasText: 'Supreme Box Logo hoodie' }).waitFor();
  assert.equal(await tiles(first).count(), 3, 'still three items after a reload');
  await first.click('[data-remove-examples]');
  await first.locator('main h2', { hasText: 'Your closet is empty' }).waitFor();
  await go(first, '/outfits');
  await first.locator('main h2', { hasText: 'No outfits yet' }).waitFor();
  // Removed for good: an empty closet after a reload stays empty.
  await first.reload();
  await first.waitForSelector('html[data-ready="true"]');
  await go(first, '/closet');
  await first.locator('main h2', { hasText: 'Your closet is empty' }).waitFor();
  await fresh.close();

  // Slow pictures never hold up the first screen: the closet draws at once, the example lands later.
  const slow = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true });
  await slow.route(/\/lite\/demo\//, async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await r.continue();
  });
  const late = await slow.newPage();
  await late.goto(`${plain.url}lite/#/closet`);
  await late.waitForSelector('html[data-ready="true"]', { timeout: 2000 });
  assert.equal(await heading(late), 'My closet', 'the closet is drawn before the pictures arrive');
  await late.locator('main h2', { hasText: 'Your closet is empty' }).waitFor({ timeout: 1000 });
  await late.locator('.tile', { hasText: 'Supreme Box Logo hoodie' }).waitFor({ timeout: 15000 });
  assert.equal(await tiles(late).count(), 3, 'then the example appears without a reload');
  await slow.close();

  // A closet that already has items never gets the example.
  const { context: owned, page: mine } = await openLite(plain.url, '/closet', { example: false });
  await addByPhoto(mine, { name: 'Navy tee', kind: 'Top' });
  await mine.evaluate(() => localStorage.removeItem('rotation-lite.example.v1'));
  await mine.reload();
  await mine.waitForSelector('html[data-ready="true"]');
  assert.equal(await tiles(mine).count(), 1, 'no example added to a closet with items');
  await owned.close();

  assert.deepEqual(problems, [], problems.join('\n'));
  console.log('Rotation Lite: all checks passed.');
} catch (error) {
  console.error(error);
  if (problems.length) console.error(problems.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  await app.close();
  await aiApp.close();
  await exactApp.close();
  plain.server.close();
}
