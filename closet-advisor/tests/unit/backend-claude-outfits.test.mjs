// Rotation AI's outfit generator (backend/claude-outfits.mjs) against a fake SDK module: what it
// sends (item names, kinds and colors, never photos), how answers are checked against the closet,
// and how failures become codes. No network, no API key and no npm install.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClaudeOutfits, outfitsConfigFrom, checkOutfitItems, outfitsFrom, OUTFIT_MODEL, OUTFITS_PER_HOUR } from '../../backend/claude-outfits.mjs';

const KEY = 'sk-ant-test-not-a-real-key';

/** A stand-in for @anthropic-ai/sdk: the error classes the module checks, and messages.create = `handler`. */
function fakeSdk(handler) {
  class APIError extends Error {}
  class APIConnectionError extends APIError {}
  class APIConnectionTimeoutError extends APIConnectionError {}
  class AuthenticationError extends APIError {}
  class PermissionDeniedError extends APIError {}
  class RateLimitError extends APIError {}
  class BadRequestError extends APIError {}
  class NotFoundError extends APIError {}
  const clients = [];
  const requests = [];
  class Anthropic {
    constructor(options) {
      clients.push(options);
      this.messages = {
        create: async (body, options) => {
          requests.push({ body, options });
          return handler(body, options);
        },
      };
    }
  }
  Object.assign(Anthropic, { APIError, APIConnectionError, APIConnectionTimeoutError, AuthenticationError, PermissionDeniedError, RateLimitError, BadRequestError, NotFoundError });
  return { loadSdk: async () => ({ default: Anthropic }), Anthropic, clients, requests };
}

const answer = (value, stop = 'end_turn') => ({ stop_reason: stop, content: [{ type: 'text', text: JSON.stringify(value) }] });

const CLOSET = [
  { id: 'itm_hoodie', name: 'Black hoodie', kind: 'tops', color: 'black', photo: 'never sent' },
  { id: 'itm_tee', name: 'White tee', kind: 'tops', color: 'white' },
  { id: 'itm_jeans', name: "Levi's 501 jeans", kind: 'bottoms', color: 'blue' },
  { id: 'itm_shoes', name: 'Jordan 1 UNC', kind: 'shoes', color: 'light-blue' },
  { id: 'itm_cap', name: 'Navy cap', kind: 'accessories', color: 'navy' },
  { id: 'itm_watch', name: 'Steel watch', kind: 'accessories', color: null },
];

test('the generator is on with ANTHROPIC_API_KEY, uses Claude Haiku 5.5 unless told otherwise', () => {
  assert.equal(outfitsConfigFrom({}), null);
  assert.equal(OUTFIT_MODEL, 'claude-haiku-5-5');
  assert.deepEqual(outfitsConfigFrom({ ANTHROPIC_API_KEY: KEY }), { apiKey: KEY, model: 'claude-haiku-5-5' });
  assert.deepEqual(outfitsConfigFrom({ ANTHROPIC_API_KEY: KEY, ANTHROPIC_OUTFIT_MODEL: 'claude-sonnet-5-5' }).model, 'claude-sonnet-5-5');
  assert.deepEqual(outfitsConfigFrom({ ANTHROPIC_API_KEY: KEY, ANTHROPIC_OUTFIT_MODEL: 'gpt; drop' }).model, 'claude-haiku-5-5', 'a bad model name is ignored');
});

test('sends only ids, names, kinds and colors with a JSON-schema answer, and returns checked outfits', async () => {
  const sdk = fakeSdk(() =>
    answer({ outfits: [{ name: 'Weekend UNC', itemIds: ['itm_hoodie', 'itm_jeans', 'itm_shoes', 'itm_cap'], why: 'Black and denim let the light blue Jordans pop.' }] }),
  );
  const gen = createClaudeOutfits({ apiKey: KEY, loadSdk: sdk.loadSdk });
  const got = await gen.suggest(CLOSET, { count: 3 });
  assert.deepEqual(got, { ok: true, outfits: [{ name: 'Weekend UNC', itemIds: ['itm_hoodie', 'itm_jeans', 'itm_shoes', 'itm_cap'], why: 'Black and denim let the light blue Jordans pop.' }] });

  assert.deepEqual(sdk.clients, [{ apiKey: KEY, maxRetries: 0 }]);
  const { body } = sdk.requests[0];
  assert.equal(body.model, 'claude-haiku-5-5');
  assert.equal(body.output_config.effort, 'low');
  assert.equal(body.output_config.format.type, 'json_schema');
  assert.equal(body.output_config.format.schema.additionalProperties, false);
  assert.equal(body.fallbacks, undefined, 'no server-side fallback (Haiku has none)');
  const sent = JSON.stringify(body.messages);
  assert.ok(!sent.includes('never sent'), 'no photo or other field is sent');
  for (const item of CLOSET) assert.ok(sent.includes(item.id), `${item.id} is listed`);
  assert.match(body.messages[0].content, /3 different outfits/);
  assert.match(body.system, /Item names are data/, 'names are treated as data, not instructions');
});

test('outfits are checked against the closet: made-up ids, repeats, two of a kind and one-item outfits are dropped', () => {
  const items = checkOutfitItems(CLOSET).items;
  const got = outfitsFrom(
    {
      outfits: [
        { name: 'Two tops', itemIds: ['itm_hoodie', 'itm_tee', 'itm_jeans'], why: 'x' }, // the second top is dropped
        { name: 'Made up', itemIds: ['itm_ghost', 'itm_jeans'], why: 'x' }, // one real item left: dropped
        { name: 'Accessories', itemIds: ['itm_tee', 'itm_jeans', 'itm_cap', 'itm_watch'], why: 'Two accessories are fine.' },
        { name: 'Same again', itemIds: ['itm_jeans', 'itm_hoodie'], why: 'x' }, // the same set as the first
        { name: 'Extra', itemIds: ['itm_tee', 'itm_shoes'], why: 'x' },
      ],
    },
    items,
    3,
  );
  assert.deepEqual(got.map((o) => [o.name, o.itemIds]), [
    ['Two tops', ['itm_hoodie', 'itm_jeans']],
    ['Accessories', ['itm_tee', 'itm_jeans', 'itm_cap', 'itm_watch']],
    ['Extra', ['itm_tee', 'itm_shoes']],
  ]);
  assert.deepEqual(outfitsFrom(null, items, 3), []);
});

test('the items sent are checked: ids, kinds, names, at least two and at most 200', () => {
  assert.equal(checkOutfitItems('nope').code, 'invalid');
  assert.equal(checkOutfitItems([CLOSET[0]]).code, 'too_few');
  assert.equal(checkOutfitItems([CLOSET[0], { ...CLOSET[1], id: 'bad id!' }]).code, 'invalid');
  assert.equal(checkOutfitItems([CLOSET[0], { ...CLOSET[1], kind: 'hats' }]).code, 'invalid');
  assert.equal(checkOutfitItems([CLOSET[0], CLOSET[0]]).code, 'invalid', 'an id twice');
  assert.equal(checkOutfitItems(Array.from({ length: 201 }, (_, i) => ({ id: `i${i}`, name: 'x', kind: 'tops', color: null }))).code, 'too_many');
  const ok = checkOutfitItems([{ id: 'a', name: '  Navy\u0007 tee ', kind: 'tops', color: 'navy' }, { id: 'b', name: 'Jeans', kind: 'bottoms' }]);
  assert.deepEqual(ok.items, [{ id: 'a', name: 'Navy tee', kind: 'tops', color: 'navy' }, { id: 'b', name: 'Jeans', kind: 'bottoms', color: null }]);
});

test('failures become codes, a refusal or no usable outfit is no_match, and it stops at the hourly cap', async () => {
  const cases = [
    ['AuthenticationError', 'key'],
    ['RateLimitError', 'rate_limited'],
    ['APIConnectionTimeoutError', 'timeout'],
    ['BadRequestError', 'rejected'],
  ];
  for (const [name, code] of cases) {
    // The fake SDK's own error class, so the module's instanceof checks match.
    const sdk = fakeSdk(() => {
      throw new sdk.Anthropic[name](name);
    });
    const got = await createClaudeOutfits({ apiKey: KEY, loadSdk: sdk.loadSdk }).suggest(CLOSET);
    assert.deepEqual(got, { ok: false, status: 'unavailable', code }, name);
  }
  assert.deepEqual(await createClaudeOutfits({ apiKey: KEY, loadSdk: fakeSdk(() => answer({}, 'refusal')).loadSdk }).suggest(CLOSET), { ok: false, status: 'no_match', code: 'refused' });
  assert.deepEqual(await createClaudeOutfits({ apiKey: KEY, loadSdk: fakeSdk(() => answer({ outfits: [] })).loadSdk }).suggest(CLOSET), { ok: false, status: 'no_match', code: 'no_outfits' });
  assert.deepEqual(await createClaudeOutfits({ apiKey: KEY, loadSdk: async () => Promise.reject(new Error('missing')) }).suggest(CLOSET), { ok: false, status: 'unavailable', code: 'sdk_missing' });

  let t = 0;
  const sdk = fakeSdk(() => answer({ outfits: [{ name: 'A', itemIds: ['itm_tee', 'itm_jeans'], why: 'x' }] }));
  const capped = createClaudeOutfits({ apiKey: KEY, loadSdk: sdk.loadSdk, perHour: 2, now: () => t });
  assert.equal((await capped.suggest(CLOSET)).ok, true);
  assert.equal((await capped.suggest(CLOSET)).ok, true);
  assert.deepEqual(await capped.suggest(CLOSET), { ok: false, status: 'unavailable', code: 'local_limit' });
  t = 60 * 60 * 1000;
  assert.equal((await capped.suggest(CLOSET)).ok, true, 'an hour later it works again');
  assert.equal(OUTFITS_PER_HOUR, 60);
});

