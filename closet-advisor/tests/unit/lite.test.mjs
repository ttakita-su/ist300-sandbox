// Rotation Lite's rules (lite/js/model.js): kinds, item and outfit checks, store links, drafts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KIND_IDS,
  asStoreLink,
  checkItem,
  checkOutfit,
  formFromDraft,
  guessKind,
  kindLabel,
  kindOne,
  linkFromDraft,
  linkProblem,
  newId,
  withoutItem,
} from '../../lite/js/model.js';
import { draftFromWeb } from '../../js/engine/web-guess.js';
import { staticFile } from '../../backend/server.mjs';

test('guessKind reads product titles, first match wins', () => {
  assert.equal(guessKind('Court Classic Low Leather Sneaker, White'), 'shoes');
  assert.equal(guessKind("Levi's 501 Original Fit Jeans"), 'bottoms');
  assert.equal(guessKind('Heavyweight Cotton T-Shirt'), 'tops');
  assert.equal(guessKind('Wool Overcoat in Camel'), 'outerwear');
  assert.equal(guessKind('Linen Shirt Dress'), 'dresses', 'a shirt dress is a dress');
  assert.equal(guessKind('Slim Fit Dress Shirt, White'), 'tops', 'a dress shirt is a top');
  assert.equal(guessKind('Leather Dress Shoes'), 'shoes');
  assert.equal(guessKind('Wool Dress Pants'), 'bottoms');
  assert.equal(guessKind('Canvas Tote Bag'), 'bags');
  assert.equal(guessKind('Leather Belt, Brown'), 'accessories');
  assert.equal(guessKind('Topcoat'), 'outerwear', 'whole words: a topcoat is not a top');
  assert.equal(guessKind('Mystery item 42'), null);
  assert.equal(guessKind(null), null);
});

test('guessKind falls back to the full app guess when the words say nothing', () => {
  assert.equal(guessKind('Model 2291', { category: 'sneaker' }), 'shoes');
  assert.equal(guessKind('Model 2291', { category: 'watch' }), 'accessories');
  assert.equal(guessKind('Model 2291', { category: 'clothing', type: 'chinos' }), 'bottoms');
  assert.equal(guessKind('Model 2291', { category: 'clothing', type: 'bomber' }), 'outerwear');
});

test('kind labels', () => {
  assert.deepEqual(KIND_IDS, ['tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'bags', 'accessories', 'other']);
  assert.equal(kindLabel('tops'), 'Tops');
  assert.equal(kindOne('tops'), 'Top');
  assert.equal(kindOne('nope'), 'Other');
});

test('checkItem: name and kind are required; color is optional and must be a known color', () => {
  const missing = checkItem({ name: '   ', kind: '' });
  assert.equal(missing.ok, false);
  assert.deepEqual(Object.keys(missing.errors).sort(), ['kind', 'name']);
  assert.equal(checkItem({ name: 'x'.repeat(81), kind: 'tops' }).errors.name.includes('80'), true);
  assert.equal(checkItem({ name: 'Tee', kind: 'hats' }).ok, false, 'unknown kinds are refused');
  const ok = checkItem({ name: '  Navy   tee ', kind: 'tops', color: 'navy' });
  assert.deepEqual(ok, { ok: true, value: { name: 'Navy tee', kind: 'tops', color: 'navy' } });
  assert.equal(checkItem({ name: 'Tee', kind: 'tops', color: 'not-a-color' }).value.color, null);
});

test('checkOutfit: a name and 2 to 12 existing items, duplicates and unknown ids dropped', () => {
  const ids = new Set(['a', 'b', 'c']);
  assert.deepEqual(Object.keys(checkOutfit({ name: '', itemIds: ['a'] }, ids).errors).sort(), ['items', 'name']);
  assert.equal(checkOutfit({ name: 'Fit', itemIds: ['a', 'a', 'zz'] }, ids).ok, false, 'one real item is not enough');
  assert.deepEqual(checkOutfit({ name: ' Friday ', itemIds: ['a', 'b', 'b'] }, ids), { ok: true, value: { name: 'Friday', itemIds: ['a', 'b'] } });
  const many = new Set(Array.from({ length: 13 }, (_, i) => `i${i}`));
  assert.match(checkOutfit({ name: 'Big', itemIds: [...many] }, many).errors.items, /up to 12/);
});

test('asStoreLink tells a pasted store address from search words', () => {
  assert.equal(asStoreLink('https://shop.example.com/p/1'), 'https://shop.example.com/p/1');
  assert.equal(asStoreLink('shop.example.com/products/tee'), 'https://shop.example.com/products/tee');
  assert.equal(asStoreLink('  http://shop.example.com/a  '), 'http://shop.example.com/a');
  assert.equal(asStoreLink("levi's 501 jeans"), null);
  assert.equal(asStoreLink('nike.com'), null, 'a bare domain is treated as words');
  assert.equal(asStoreLink('javascript:alert(1)'), null);
  assert.equal(asStoreLink(''), null);
});

// L12 and L14 (edge cases): a broken link is explained instead of being searched as words, and an
// address under a reserved name is never looked up; ordinary words and real store links go on.
test('linkProblem explains broken links and reserved names, and lets words and store links through', () => {
  for (const broken of ['https//nike.com', 'http://', 'javascript:alert(1)', 'https://localhost/shirt', 'http:nike.com', 'ftp://shop.example.com/tee']) {
    const problem = linkProblem(broken);
    assert.equal(problem?.title, "That isn't a full store link", broken);
    assert.match(problem.reason, /starting with https:\/\//, broken);
  }
  for (const [reserved, tld] of [['https://not-a-store.invalid/shirt', 'invalid'], ['shop.test/products/tee', 'test'], ['https://shop.example/p/1', 'example'], ['https://app.localhost/x', 'localhost']]) {
    const problem = linkProblem(reserved);
    assert.equal(problem?.title, "That isn't a store's address", reserved);
    assert.match(problem.reason, new RegExp(`\\.${tld} are reserved`), reserved);
    assert.doesNotMatch(problem.reason, /this device|local network/, 'not described as a local network');
  }
  for (const fine of ["levi's 501 jeans", 'nike.com', 'Re:Zero', 't-shirt', 'C++', 'https://shop.example.com/p/1', 'shop.fixture.alt/p/court-classic-white', '', '   ', null]) {
    assert.equal(linkProblem(fine), null, String(fine));
  }
});

test('drafts from a store listing become form values and a kept link', () => {
  const listing = {
    title: 'Court Classic Low Leather Sneaker, White',
    url: 'https://www.bing.com/shop/productdetails?goid=9001',
    price: { amountMinor: 8900, currency: 'USD' },
    priceText: '$89.00',
    seller: 'Fixture Shoe Co.',
    imageUrl: 'https://cdn.fixture.alt/a.jpg',
  };
  const draft = draftFromWeb({ listing, query: 'court classic', via: 'search', now: Date.parse('2026-12-01T12:00:00Z') });
  const values = formFromDraft(draft);
  assert.match(values.name, /Court Classic/);
  assert.equal(values.kind, 'shoes');
  const link = linkFromDraft(draft, listing.priceText);
  assert.equal(link.url, listing.url);
  assert.equal(link.priceText, '$89.00');
  assert.ok(link.host);
});

test('linkFromDraft keeps only http and https links, and formats a price when there is no text', () => {
  assert.equal(linkFromDraft(null), null);
  assert.equal(linkFromDraft({ web: { url: 'javascript:alert(1)' } }), null);
  assert.equal(linkFromDraft({ web: { url: 'not a url' } }), null);
  const link = linkFromDraft({ web: { url: 'https://www.shop.example/p', price: { amountMinor: 1999, currency: 'USD' } } });
  assert.deepEqual(link, { url: 'https://www.shop.example/p', host: 'shop.example', title: null, priceText: '$19.99' });
});

test('withoutItem takes an item out of every outfit that has it', () => {
  const outfits = [
    { id: 'o1', itemIds: ['a', 'b'] },
    { id: 'o2', itemIds: ['c', 'd'] },
    { id: 'o3', itemIds: ['a', 'c'] },
  ];
  const { changed } = withoutItem(outfits, 'a', '2026-12-01T00:00:00.000Z');
  assert.deepEqual(changed.map((o) => [o.id, o.itemIds]), [['o1', ['b']], ['o3', ['c']]]);
  assert.equal(outfits[0].itemIds.length, 2, 'the originals are not changed');
});

test('newId makes distinct prefixed ids', () => {
  const ids = new Set(Array.from({ length: 200 }, () => newId('itm')));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^itm_[0-9a-z]{8}$/);
});

test('the local server serves lite/ and nothing new beside it', () => {
  assert.ok(staticFile('/lite/').endsWith('/lite/index.html'));
  assert.ok(staticFile('/lite/js/app.js').endsWith('/lite/js/app.js'));
  assert.equal(staticFile('/lite/../.env'), null);
  assert.equal(staticFile('/lite/.hidden'), null);
  assert.equal(staticFile('/tests/unit/lite.test.mjs'), null);
});

test('formFromLabel turns Rotation AI label into the form: name, kind and color', async () => {
  const { formFromLabel } = await import('../../lite/js/model.js');
  assert.deepEqual(formFromLabel('white leather court sneakers with navy heel tab'), { name: 'White leather court sneakers with navy heel tab', kind: 'shoes', color: 'white' });
  assert.equal(formFromLabel("Levi's 501 light wash jeans").kind, 'bottoms');
  assert.equal(formFromLabel('Court Classic White').kind, null, 'no kind word: the best match decides');
  assert.deepEqual(formFromLabel(''), { name: '', kind: null, color: null });
  assert.equal(formFromLabel('x'.repeat(200)).name.length, 80);
});

test('the example outfit: valid items and outfit, pictures on disk and served, credits for every picture', async () => {
  const { EXAMPLE, EXAMPLE_FLAG, isExample } = await import('../../lite/js/demo.js');
  const { existsSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  assert.equal(EXAMPLE_FLAG, 'rotation-lite.example.v1');
  const ids = new Set(EXAMPLE.items.map((i) => i.id));
  assert.equal(ids.size, 3);
  for (const item of EXAMPLE.items) {
    assert.deepEqual(checkItem(item), { ok: true, value: { name: item.name, kind: item.kind, color: item.color } }, item.name);
    assert.match(item.id, /^itm_[\w-]+$/, 'the router accepts the id');
    const file = fileURLToPath(new URL(item.picture, new URL('../../lite/js/demo.js', import.meta.url)));
    assert.ok(existsSync(file), `${item.picture} exists`);
    assert.ok(staticFile(`/lite/demo/${file.split('/').pop()}`), 'the local server serves the picture');
    assert.ok(item.credit?.text, `${item.name} says where its picture came from`);
    if (item.link) assert.ok(linkFromDraft({ web: { url: item.link.url } }), 'store links are http(s)');
  }
  assert.deepEqual(checkOutfit(EXAMPLE.outfit, ids), { ok: true, value: { name: 'Demo fit', itemIds: EXAMPLE.outfit.itemIds } });
  assert.deepEqual(EXAMPLE.items.map((i) => i.kind), ['tops', 'bottoms', 'shoes'], 'listed top to bottom');
  assert.equal(isExample({ addedBy: 'example' }), true);
  assert.equal(isExample({ addedBy: 'photo' }), false);
});

// In Node there's no IndexedDB, so lite/js/store.js keeps everything in memory: the example's
// storage rules can be checked here.
test('Remove the examples keeps an outfit the person made their own, and deletes the untouched Demo fit', async () => {
  const store = await import('../../lite/js/store.js');
  const { EXAMPLE, removeExampleOutfit } = await import('../../lite/js/demo.js');
  const example = { outfit: EXAMPLE.outfit, items: EXAMPLE.items.map(({ picture: _p, ...item }) => ({ ...item, photo: null })) };

  await store.clearAll();
  await store.addExample(example);
  assert.equal((await store.listItems()).length, 3);
  assert.equal(await removeExampleOutfit(), 3);
  assert.deepEqual(await store.listItems(), []);
  assert.deepEqual(await store.listOutfits(), [], 'the untouched Demo fit is deleted');

  await store.addExample(example);
  const mine = await store.addItem({ name: 'Grey hoodie', kind: 'tops', color: 'grey', photo: null, photoFrom: null, addedBy: 'photo' });
  const jeans = await store.addItem({ name: 'Black jeans', kind: 'bottoms', color: 'black', photo: null, photoFrom: null, addedBy: 'photo' });
  // The person edits the Demo fit: renames it and swaps in their own items, keeping the sneakers.
  await store.saveOutfit({ id: 'fit_example', name: 'Friday fit', itemIds: [mine.id, jeans.id, 'itm_example_shoes'] });
  await removeExampleOutfit();
  const outfits = await store.listOutfits();
  assert.deepEqual(outfits.map((o) => [o.name, o.itemIds]), [['Friday fit', [mine.id, jeans.id]]], 'their outfit stays, without the example item');
  assert.deepEqual((await store.listItems()).map((i) => i.name).sort(), ['Black jeans', 'Grey hoodie']);
  await store.clearAll();
});

test('addExampleOnce adds nothing when a picture cannot be downloaded, so a later visit can try again', async () => {
  const store = await import('../../lite/js/store.js');
  const { addExampleOnce } = await import('../../lite/js/demo.js');
  await store.clearAll();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError('offline');
  };
  try {
    assert.equal(await addExampleOnce(), false);
    assert.deepEqual(await store.listItems(), [], 'no example items without their pictures');
  } finally {
    globalThis.fetch = realFetch;
  }
});
