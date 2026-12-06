// Rotation Lite: what an item and an outfit are, and the rules for saving them.
// Pure and Node-safe (no DOM, no storage), so tests/unit/lite.test.mjs can check every rule.
//
//   Item   { id, name, kind, color, photo: Blob|null, photoFrom: 'camera'|'store'|null,
//            addedBy: 'photo'|'online'|'example', link: Link|null,
//            credit?: { text, url|null }|null (where an example's picture came from), addedAt, updatedAt }
//   Link   { url, host, title, priceText }   the store page an online item came from
//   Outfit { id, name, itemIds: string[], createdAt, updatedAt }
import { COLOR_BY_NAME, PICKABLE_COLORS, colorLabel } from '../../js/data/colors.js';
import { guessColors } from '../../js/engine/web-guess.js';

/** The kinds of clothing, in the order the closet shows them. */
export const KINDS = [
  { id: 'tops', label: 'Tops', one: 'Top' },
  { id: 'bottoms', label: 'Bottoms', one: 'Bottoms' },
  { id: 'dresses', label: 'Dresses', one: 'Dress' },
  { id: 'outerwear', label: 'Outerwear', one: 'Outerwear' },
  { id: 'shoes', label: 'Shoes', one: 'Shoes' },
  { id: 'bags', label: 'Bags', one: 'Bag' },
  { id: 'accessories', label: 'Accessories', one: 'Accessory' },
  { id: 'other', label: 'Other', one: 'Other' },
];
export const KIND_IDS = KINDS.map((k) => k.id);
const KIND_BY_ID = new Map(KINDS.map((k) => [k.id, k]));

export const LIMITS = { nameMax: 80, outfitNameMax: 60, outfitMin: 2, outfitMax: 12 };

/** Colors a person can pick: the app's named colors without the metal finishes. */
export const COLOR_OPTIONS = PICKABLE_COLORS.map((name) => ({ value: name, label: colorLabel(name) }));

/** @param {string} id @returns {string} plural label, e.g. "Tops" */
export function kindLabel(id) {
  return KIND_BY_ID.get(id)?.label ?? 'Other';
}

/** @param {string} id @returns {string} singular label, e.g. "Top" */
export function kindOne(id) {
  return KIND_BY_ID.get(id)?.one ?? 'Other';
}

// Words in a product title, checked in this order: the first match wins, so "shirt dress" is a
// dress and "sneaker bag" is a bag. Whole words only, so "topcoat" isn't a top.
const KIND_WORDS = [
  ['dresses', /\b(dress(es)?|gown|jumpsuit|romper)\b/],
  ['bags', /\b(bag|bags|tote|backpack|purse|handbag|clutch|wallet|crossbody|duffel)\b/],
  ['shoes', /\b(shoes?|sneakers?|trainers?|boots?|sandals?|heels?|loafers?|slides?|clogs?|flats|mules?|runners?|slip-ons?|high-tops?)\b/],
  ['outerwear', /\b(jackets?|coats?|parkas?|blazers?|vests?|gilet|anorak|windbreaker|puffer|raincoat|topcoat|overcoat|trench|bomber|cardigan)\b/],
  ['bottoms', /\b(jeans|pants|trousers|chinos|shorts|skirts?|leggings|joggers|sweatpants|slacks|cargos?)\b/],
  ['tops', /\b(t-?shirts?|tees?|shirts?|tops?|blouses?|sweaters?|sweatshirts?|hoodies?|polos?|tanks?|camis?|crewnecks?|turtlenecks?|jumpers?|henleys?|overshirts?)\b/],
  ['accessories', /\b(hats?|caps?|beanies?|belts?|scarf|scarves|gloves?|sunglasses|glasses|watch(es)?|necklaces?|rings?|bracelets?|earrings?|jewelry|jewellery|ties?|socks)\b/],
];

// The main app's guessed product types (js/engine/web-guess.js), for when the words say nothing.
const TYPE_KIND = {
  tee: 'tops', 'oxford-shirt': 'tops', overshirt: 'tops', hoodie: 'tops', crewneck: 'tops',
  chinos: 'bottoms', trousers: 'bottoms', jeans: 'bottoms', shorts: 'bottoms',
  'chore-jacket': 'outerwear', 'field-jacket': 'outerwear', bomber: 'outerwear',
};
const CATEGORY_KIND = { sneaker: 'shoes', watch: 'accessories' };

/**
 * Guesses the kind of clothing from a product title or search words.
 * @param {string|null|undefined} text
 * @param {{ category?: string|null, type?: string|null }} [hint] the main app's guess, used when the words say nothing
 * @returns {string|null} a kind id, or null when nothing fits
 */
export function guessKind(text, hint = {}) {
  // "Dress" as a describing word ("dress shirt", "dress shoes") doesn't make it a dress.
  const words = String(text ?? '')
    .toLowerCase()
    .replace(/\bdress(?=[\s-]+(shirts?|shoes?|pants|trousers|slacks|socks|boots?|watch(es)?|belts?|coats?|jackets?|blazers?|shorts)\b)/g, ' ');
  for (const [kind, pattern] of KIND_WORDS) if (pattern.test(words)) return kind;
  if (hint.type && TYPE_KIND[hint.type]) return TYPE_KIND[hint.type];
  if (hint.category && CATEGORY_KIND[hint.category]) return CATEGORY_KIND[hint.category];
  return null;
}

/** Trims and collapses spaces. */
export function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Checks what the person typed for an item.
 * @param {{ name?: string, kind?: string, color?: string|null }} input
 * @returns {{ ok: true, value: { name: string, kind: string, color: string|null } } | { ok: false, errors: Record<string, string> }}
 */
export function checkItem(input = {}) {
  const errors = {};
  const name = cleanText(input.name);
  if (!name) errors.name = 'Give it a name, like "Blue denim jacket".';
  else if (name.length > LIMITS.nameMax) errors.name = `Keep the name under ${LIMITS.nameMax} characters.`;
  const kind = KIND_IDS.includes(input.kind) ? input.kind : null;
  if (!kind) errors.kind = 'Pick what kind of item it is.';
  const color = input.color && COLOR_BY_NAME.has(input.color) ? input.color : null;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { name, kind, color } };
}

/**
 * Checks an outfit against the items that exist.
 * @param {{ name?: string, itemIds?: string[] }} input
 * @param {Set<string>} existing ids of the items in the closet
 * @returns {{ ok: true, value: { name: string, itemIds: string[] } } | { ok: false, errors: Record<string, string> }}
 */
export function checkOutfit(input = {}, existing = new Set()) {
  const errors = {};
  const name = cleanText(input.name);
  if (!name) errors.name = 'Give the outfit a name, like "Friday dinner".';
  else if (name.length > LIMITS.outfitNameMax) errors.name = `Keep the name under ${LIMITS.outfitNameMax} characters.`;
  const itemIds = [...new Set((input.itemIds ?? []).filter((id) => existing.has(id)))];
  if (itemIds.length < LIMITS.outfitMin) errors.items = `Pick at least ${LIMITS.outfitMin} items.`;
  else if (itemIds.length > LIMITS.outfitMax) errors.items = `An outfit can have up to ${LIMITS.outfitMax} items.`;
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { name, itemIds } };
}

/**
 * The store link kept with an item found online, from a draft made by draftFromWeb().
 * Only https/http links are kept.
 * @param {{ web?: { url?: string, host?: string, title?: string, price?: { amountMinor: number, currency: string } | null } } | null} draft
 * @param {string|null} [priceText] the listing's own price text, when there was one
 * @returns {{ url: string, host: string, title: string|null, priceText: string|null } | null}
 */
export function linkFromDraft(draft, priceText = null) {
  const web = draft?.web;
  if (!web?.url) return null;
  let url;
  try {
    url = new URL(web.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  return {
    url: url.href,
    host: cleanText(web.host) || url.hostname.replace(/^www\./, ''),
    title: cleanText(web.title) || null,
    priceText: cleanText(priceText) || formatPrice(web.price),
  };
}

function formatPrice(price) {
  if (!price || !Number.isFinite(price.amountMinor) || !price.currency) return null;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: price.currency }).format(price.amountMinor / 100);
  } catch {
    return null;
  }
}

/**
 * What the save form starts with for an item found online.
 * @param {ReturnType<typeof import('../../js/engine/web-guess.js').draftFromWeb>} draft
 * @returns {{ name: string, kind: string|null, color: string|null }}
 */
export function formFromDraft(draft) {
  const custom = draft?.custom ?? {};
  const name = cleanText([custom.brand, custom.name].filter(Boolean).join(' ')) || cleanText(draft?.web?.title);
  const kind = guessKind([draft?.web?.title, draft?.web?.query].filter(Boolean).join(' '), { category: draft?.category, type: custom.type });
  const color = (custom.colors ?? []).find((c) => COLOR_BY_NAME.has(c) && PICKABLE_COLORS.includes(c)) ?? null;
  return { name: name.slice(0, LIMITS.nameMax).trim(), kind, color };
}

/** A typed store address, with https:// added when it was left off; null for ordinary words. */
export function asStoreLink(text) {
  const value = String(text ?? '').trim();
  if (/\s/.test(value)) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : /^[^/]+\.[a-z]{2,}\//i.test(value) ? `https://${value}` : null;
  if (!withScheme) return null;
  try {
    const url = new URL(withScheme);
    return url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

// Text that starts like a web address: a scheme with "://", http(s) with a missing piece
// ("https//", "http:"), or a scheme that can't be a store page ("javascript:").
const LINK_LIKE = /^(?:[a-z][a-z0-9+.-]*:\/\/|https?(?::|\/\/)|(?:javascript|data|file|ftp|mailto|blob|about|vbscript):)/i;
// Top-level names reserved by the internet's standards (RFC 2606, RFC 6761): no store is ever at one.
const RESERVED_TLDS = ['test', 'example', 'invalid', 'localhost'];

/**
 * Why typed text that looks like a link can't be looked up: a broken or unusable link
 * ("https//nike.com", "http://", "javascript:alert(1)", "https://localhost/shirt"), or an address
 * under a reserved name (.test, .example, .invalid, .localhost). null for a usable store link and
 * for ordinary search words, so they go on as before.
 * @param {string|null|undefined} text what the person typed
 * @returns {{ title: string, reason: string } | null}
 */
export function linkProblem(text) {
  const value = String(text ?? '').trim();
  if (!value || /\s/.test(value)) return null;
  const url = asStoreLink(value);
  if (url) {
    const tld = new URL(url).hostname.replace(/\.$/, '').split('.').pop().toLowerCase();
    if (!RESERVED_TLDS.includes(tld)) return null;
    return {
      title: "That isn't a store's address",
      reason: `Web addresses ending in .${tld} are reserved and never lead to a store. Copy the link from the store's own product page.`,
    };
  }
  if (!LINK_LIKE.test(value)) return null;
  return {
    title: "That isn't a full store link",
    reason: "Copy the product page's whole address, starting with https://, or type the item's name to search for it.",
  };
}

/**
 * What the save form starts with after Rotation AI labels a photo, e.g. "white and navy leather
 * court sneakers" -> name "White and navy leather court sneakers", kind shoes, color white.
 * @param {string|null|undefined} label the photo engine's name for the item
 * @returns {{ name: string, kind: string|null, color: string|null }}
 */
export function formFromLabel(label) {
  const text = cleanText(label).slice(0, LIMITS.nameMax).trim();
  const name = text ? text[0].toUpperCase() + text.slice(1) : '';
  const color = guessColors(text).find((c) => PICKABLE_COLORS.includes(c)) ?? null;
  return { name, kind: text ? guessKind(text) : null, color };
}

/** Removes an item from every outfit. @returns {{ changed: object[] }} the outfits that held it, updated */
export function withoutItem(outfits, itemId, nowIso) {
  const changed = [];
  for (const outfit of outfits) {
    if (!outfit.itemIds.includes(itemId)) continue;
    changed.push({ ...outfit, itemIds: outfit.itemIds.filter((id) => id !== itemId), updatedAt: nowIso });
  }
  return { changed };
}

/** A short random id with a prefix, e.g. "itm_k3j9x2q8". */
export function newId(prefix) {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => (b % 36).toString(36)).join('')}`;
}
