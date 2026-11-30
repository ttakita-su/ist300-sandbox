// Demo accounts start with empty collections and wishlists unless sample items are turned on
// (config.sampleItems; the app turns it on with ?samples in the address, the tests by default).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv, ALEX, SAM } from '../helpers.mjs';
import { DEFAULT_CONFIG } from '../../js/server/api.js';

test('the app starts demo shoppers with no sample items', () => {
  assert.equal(DEFAULT_CONFIG.sampleItems, false);
});

test('with sample items off, demo shoppers have empty collections and wishlists but keep their profiles', async () => {
  const { api, as } = await createTestEnv({ config: { sampleItems: false } });
  for (const id of [ALEX, SAM]) {
    const who = await as(id);
    assert.equal((await api.listOwned(who, {})).collectionTotal, 0, id);
    assert.equal((await api.listWishlist(who, {})).items.length, 0, id);
    const profile = await api.getProfile(who, {});
    assert.ok(profile.onboardedAt, 'they skip the setup questions and land on their collection');
  }
  const blurbs = Object.fromEntries((await api.listDemoAccounts({}, {})).map((a) => [a.id, a.blurb]));
  assert.match(blurbs[ALEX], /empty collection/, 'the sign-in screen does not promise sample items');
  assert.doesNotMatch(blurbs[ALEX], /sneakers/);
});

test('with sample items on, Alex and Sam get their sample collections', async () => {
  const { api, as } = await createTestEnv({ config: { sampleItems: true } });
  assert.equal((await api.listOwned(await as(ALEX), {})).collectionTotal, 4);
  assert.equal((await api.listOwned(await as(SAM), {})).collectionTotal, 3);
  const alexBlurb = (await api.listDemoAccounts({}, {})).find((a) => a.id === ALEX).blurb;
  assert.match(alexBlurb, /white court sneakers/);
});

test('resetting a demo account follows the same setting', async () => {
  const { api, as } = await createTestEnv({ config: { sampleItems: false } });
  const alex = await as(ALEX);
  await api.createOwned(alex, { category: 'watch', custom: { brand: 'Casio', name: 'F-91W', colors: [] } });
  assert.equal((await api.listOwned(alex, {})).collectionTotal, 1);
  const reset = await api.deleteMyAccount(alex, { confirm: 'DELETE' });
  assert.equal(reset.reset, true);
  assert.equal((await api.listOwned(await as(ALEX), {})).collectionTotal, 0, 'no sample items come back');
});
