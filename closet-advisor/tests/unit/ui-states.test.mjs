// Full Rotation edge cases that live in shared UI pieces: the form text limits must match what
// the in-tab server keeps (R3: names are saved as typed, never cut short without a word), and
// pages for a missing record offer a way back instead of a "Try again" that can't help (R3, R10,
// R12, R13: a link to something that isn't there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv, ALEX } from '../helpers.mjs';
import { TEXT_LIMITS, tooLongFields } from '../../js/ui/limits.js';
import { errorState, notFoundPage, memoryStorageNotice } from '../../js/ui/components.js';

const markup = (safe) => String(safe);

test('UI1: each form text limit is exactly what the server keeps, so maxlength never lets the server cut text', async () => {
  const { api, as } = await createTestEnv();
  const alex = await as(ALEX);
  const text = (n, c = 'x') => c.repeat(n);
  const save = async (n) => {
    const item = await api.createOwned(alex, {
      source: 'manual',
      category: 'watch',
      custom: { brand: text(n), name: text(n), variantName: text(n) },
      details: { notes: text(n * 20), serialNumber: text(n), purchase: { from: text(n) } },
    });
    return api.getOwned(alex, { itemId: item.id });
  };
  // Over every limit: the server cuts each field at the same length the form stops at.
  const over = await save(2000);
  assert.equal(over.custom.brand.length, TEXT_LIMITS.brand);
  assert.equal(over.custom.name.length, TEXT_LIMITS.name);
  assert.equal(over.custom.variantName.length, TEXT_LIMITS.variantName);
  assert.equal(over.details.purchase.from.length, TEXT_LIMITS.boughtFrom);
  assert.equal(over.details.notes.length, TEXT_LIMITS.notes);
  assert.equal(over.details.serialNumber.length, TEXT_LIMITS.serialNumber);
  // At the limit: nothing is lost, so the form's limit is not stricter than the server's either.
  const exact = await api.getOwned(alex, {
    itemId: (await api.createOwned(alex, {
      source: 'manual',
      category: 'watch',
      custom: { brand: text(TEXT_LIMITS.brand, 'y'), name: text(TEXT_LIMITS.name, 'y'), variantName: text(TEXT_LIMITS.variantName, 'y') },
      details: { notes: text(TEXT_LIMITS.notes), serialNumber: text(TEXT_LIMITS.serialNumber), purchase: { from: text(TEXT_LIMITS.boughtFrom) } },
    })).id,
  });
  assert.deepEqual(
    [exact.custom.brand, exact.custom.name, exact.custom.variantName, exact.details.purchase.from, exact.details.notes, exact.details.serialNumber].map((s) => s.length),
    [TEXT_LIMITS.brand, TEXT_LIMITS.name, TEXT_LIMITS.variantName, TEXT_LIMITS.boughtFrom, TEXT_LIMITS.notes, TEXT_LIMITS.serialNumber],
  );
  // The sign-up name.
  const signed = await api.signUp({}, { email: 'long.name@example.com', password: 'correct horse', displayName: text(TEXT_LIMITS.displayName + 40) });
  assert.equal(signed.session.displayName.length, TEXT_LIMITS.displayName);
});

test('UI2: tooLongFields names every text control holding more than its maxlength, and nothing else', () => {
  const control = (name, max, length) => ({ name, value: 'z'.repeat(length), getAttribute: (a) => (a === 'maxlength' ? String(max) : null) });
  const form = {
    querySelectorAll: (selector) => {
      assert.equal(selector, 'input[maxlength], textarea[maxlength]');
      return [control('custom.name', 120, 509), control('custom.brand', 120, 120), control('notes', 2000, 12), control('serialNumber', 64, 65)];
    },
  };
  assert.deepEqual(tooLongFields(form), {
    'custom.name': 'Keep it to 120 characters or fewer',
    serialNumber: 'Keep it to 64 characters or fewer',
  });
  assert.deepEqual(tooLongFields({ querySelectorAll: () => [control('custom.name', 120, 0)] }), {});
});

test('UI3: a not-found or forbidden error page has no "Try again", and links home instead', () => {
  for (const code of ['not_found', 'forbidden']) {
    const page = markup(errorState({ code, message: 'That item could not be found.' }));
    assert.ok(!page.includes('data-router-retry'), `${code}: no Try again`);
    assert.match(page, /<a class="btn btn-secondary" href="#\/">Go to your home page<\/a>/, `${code}: a way home`);
  }
  // A section link replaces the home link when the screen knows where the record lives.
  const withBack = markup(errorState({ code: 'not_found' }, { back: { href: '#/wishlist', label: 'Back to wishlist' } }));
  assert.match(withBack, /href="#\/wishlist">Back to wishlist</);
  assert.ok(!withBack.includes('href="#/"'));
  // Errors a second try can fix keep the button; with retry off there is no button row at all.
  assert.ok(markup(errorState({ code: 'unavailable' })).includes('data-router-retry'));
  assert.ok(markup(errorState({ code: 'timeout' })).includes('data-router-retry'));
  assert.ok(!markup(errorState({ code: 'unavailable' }, { retry: false })).includes('button-row'));
});

test('UI4: notFoundPage names what is missing, links back to its section, and escapes its text', () => {
  const page = markup(notFoundPage({ title: 'Item <b>not</b> found', heading: "This item isn't on your wishlist", body: 'It may have been removed.', back: '#/wishlist', backLabel: 'Back to wishlist', iconName: 'heart' }));
  assert.match(page, /<header class="back-head">[\s\S]*href="#\/wishlist" data-back/);
  assert.match(page, /<h1>Item &lt;b&gt;not&lt;\/b&gt; found<\/h1>/);
  assert.match(page, /<h2>This item isn&#39;t on your wishlist<\/h2>/);
  assert.match(page, /<a class="btn btn-primary" href="#\/wishlist">Back to wishlist<\/a>/);
  assert.ok(!page.includes('data-router-retry'));
});

test('UI5: the storage-blocked notice warns that nothing outlives a reload', () => {
  const note = markup(memoryStorageNotice());
  assert.match(note, /data-memory-storage/);
  assert.match(note, /notice-warn/);
  assert.match(note, /This browser isn&#39;t keeping your data/);
  assert.match(note, /until you reload or close this tab/);
});
