// Rotation Lite: everything is kept in this browser, in its own IndexedDB database
// ("rotation-lite", separate from the full app's). Nothing is sent anywhere. When IndexedDB
// can't be opened (some private windows), items live in memory until the tab closes, and
// isSaved() says so, so the closet can warn.
import { newId, withoutItem } from './model.js';

const DB_NAME = 'rotation-lite';
const DB_VERSION = 1;
const STORES = ['items', 'outfits'];

let dbPromise = null;
let memory = null; // { items: Map, outfits: Map } when IndexedDB is unavailable

function openDb() {
  dbPromise ??= new Promise((resolve) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const db = request.result;
      // A connection the browser drops (iOS does after a while in the background) is reopened on
      // the next call instead of failing every call until a reload.
      db.onclose = () => {
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  }).then((db) => {
    if (!db) memory ??= { items: new Map(), outfits: new Map() };
    return db;
  });
  return dbPromise;
}

const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('The browser could not save this. Try again.'));
  });

const result = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Runs `fn(db)`, opening the database again once if the old connection was closed. */
async function withDb(fn) {
  const db = await openDb();
  try {
    return await fn(db);
  } catch (error) {
    if (!db || error?.name !== 'InvalidStateError') throw error;
    dbPromise = null;
    return fn(await openDb());
  }
}

function all(store) {
  return withDb(async (db) => (db ? result(db.transaction(store).objectStore(store).getAll()) : [...memory[store].values()]));
}

function one(store, id) {
  return withDb(async (db) => (db ? ((await result(db.transaction(store).objectStore(store).get(id))) ?? null) : (memory[store].get(id) ?? null)));
}

/** Writes and deletes across stores in one transaction: { items: { put: [], del: [] }, outfits: ... }. */
function write(changes) {
  return withDb((db) => writeTo(db, changes));
}

async function writeTo(db, changes) {
  if (!db) {
    for (const [store, { put = [], del = [] }] of Object.entries(changes)) {
      for (const record of put) memory[store].set(record.id, record);
      for (const id of del) memory[store].delete(id);
    }
    return;
  }
  const tx = db.transaction(Object.keys(changes), 'readwrite');
  for (const [store, { put = [], del = [] }] of Object.entries(changes)) {
    const os = tx.objectStore(store);
    for (const record of put) os.put(record);
    for (const id of del) os.delete(id);
  }
  await done(tx);
}

const now = () => new Date().toISOString();
const newestFirst = (a, b) => (b.addedAt ?? b.createdAt ?? '').localeCompare(a.addedAt ?? a.createdAt ?? '');

/** True when items are kept after the tab closes (IndexedDB opened). */
export async function isSaved() {
  return (await openDb()) !== null;
}

/**
 * Whether the browser has promised not to clear this site's data on its own (for example when the
 * device is low on space). null when the browser can't say.
 */
export async function isKept() {
  try {
    return typeof navigator.storage?.persisted === 'function' ? await navigator.storage.persisted() : null;
  } catch {
    return null;
  }
}

/** Asks the browser to keep this site's data; some grant it at once, some never. */
function askToKeep() {
  try {
    navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Only a request; nothing depends on the answer.
  }
}

/** Every item, newest first. */
export async function listItems() {
  return (await all('items')).sort(newestFirst);
}

/** @param {string} id */
export function getItem(id) {
  return one('items', id);
}

/**
 * Saves a new item.
 * @param {{ name: string, kind: string, color: string|null, photo: Blob|null, photoFrom: 'camera'|'store'|null,
 *   addedBy: 'photo'|'online', link?: object|null }} fields already checked with checkItem()
 * @returns {Promise<object>} the saved item
 */
export async function addItem(fields) {
  const stamp = now();
  const item = {
    id: newId('itm'),
    name: fields.name,
    kind: fields.kind,
    color: fields.color ?? null,
    photo: fields.photo ?? null,
    photoFrom: fields.photo ? fields.photoFrom : null,
    addedBy: fields.addedBy,
    link: fields.link ?? null,
    addedAt: stamp,
    updatedAt: stamp,
  };
  await write({ items: { put: [item] } });
  askToKeep();
  return item;
}

/** Changes an item's name, kind or color. @returns {Promise<object|null>} */
export async function updateItem(id, { name, kind, color }) {
  const item = await getItem(id);
  if (!item) return null;
  const next = { ...item, name, kind, color: color ?? null, updatedAt: now() };
  await write({ items: { put: [next] } });
  return next;
}

/** Deletes an item and takes it out of every outfit. @returns {Promise<number>} outfits changed */
export async function deleteItem(id) {
  const { changed } = withoutItem(await all('outfits'), id, now());
  await write({ items: { del: [id] }, outfits: { put: changed } });
  return changed.length;
}

/** Every outfit, newest first. */
export async function listOutfits() {
  return (await all('outfits')).sort(newestFirst);
}

/** @param {string} id */
export function getOutfit(id) {
  return one('outfits', id);
}

/**
 * Creates an outfit, or replaces an existing one's name and items when `id` is given.
 * @param {{ id?: string, name: string, itemIds: string[] }} fields already checked with checkOutfit()
 */
export async function saveOutfit({ id, name, itemIds }) {
  const stamp = now();
  const old = id ? await getOutfit(id) : null;
  const outfit = old ? { ...old, name, itemIds, updatedAt: stamp } : { id: newId('fit'), name, itemIds, createdAt: stamp, updatedAt: stamp };
  await write({ outfits: { put: [outfit] } });
  return outfit;
}

/** @param {string} id */
export async function deleteOutfit(id) {
  await write({ outfits: { del: [id] } });
}

/**
 * Adds the example outfit and its items in one transaction (lite/js/demo.js decides when). The
 * ids are fixed, so a second run, or two tabs at once, writes the same records again rather than
 * adding copies.
 * @param {{ items: Array<{ id: string, name: string, kind: string, color: string|null, photo: Blob|null,
 *   link?: object|null, credit?: object|null }>, outfit: { id: string, name: string, itemIds: string[] } }} example
 */
export async function addExample({ items, outfit }) {
  const stamp = Date.now();
  // A millisecond apart, so newest-first lists them in the order given (top to bottom).
  const at = (i) => new Date(stamp - i).toISOString();
  const records = items.map((item, i) => ({
    id: item.id,
    name: item.name,
    kind: item.kind,
    color: item.color ?? null,
    photo: item.photo ?? null,
    photoFrom: item.photo ? 'store' : null,
    addedBy: 'example',
    link: item.link ?? null,
    credit: item.credit ?? null,
    addedAt: at(i),
    updatedAt: at(i),
  }));
  const fit = { id: outfit.id, name: outfit.name, itemIds: [...outfit.itemIds], createdAt: at(0), updatedAt: at(0) };
  await write({ items: { put: records }, outfits: { put: [fit] } });
}

/**
 * Deletes the example items and takes them out of every outfit. The example outfit is deleted too,
 * unless the person has made it their own by adding items of theirs: then it keeps those items,
 * like any other outfit.
 * @param {string} exampleOutfitId
 * @returns {Promise<number>} items deleted
 */
export async function removeExamples(exampleOutfitId) {
  const [items, outfits] = await Promise.all([all('items'), all('outfits')]);
  const ids = items.filter((i) => i.addedBy === 'example').map((i) => i.id);
  const exampleIds = new Set(ids);
  const stamp = now();
  const exampleFit = outfits.find((o) => o.id === exampleOutfitId);
  const fitIsExample = Boolean(exampleFit) && exampleFit.itemIds.every((id) => exampleIds.has(id));
  let kept = fitIsExample ? outfits.filter((o) => o.id !== exampleOutfitId) : outfits;
  for (const id of ids) {
    const { changed } = withoutItem(kept, id, stamp);
    const byId = new Map(changed.map((o) => [o.id, o]));
    kept = kept.map((o) => byId.get(o.id) ?? o);
  }
  const changedOutfits = kept.filter((o) => !outfits.includes(o));
  const delOutfits = fitIsExample ? [exampleOutfitId] : [];
  await write({ items: { del: ids }, outfits: { put: changedOutfits, del: delOutfits } });
  return ids.length;
}

/** Deletes every item and outfit. */
export async function clearAll() {
  const [items, outfits] = await Promise.all([all('items'), all('outfits')]);
  await write({ items: { del: items.map((i) => i.id) }, outfits: { del: outfits.map((o) => o.id) } });
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** A JSON file of everything, photos included, for the person to keep. @returns {Promise<Blob>} */
export async function exportAll() {
  const [items, outfits] = await Promise.all([listItems(), listOutfits()]);
  const withPhotos = await Promise.all(items.map(async (item) => ({ ...item, photo: item.photo ? await dataUrl(item.photo) : null })));
  const body = { app: 'Rotation Lite', version: 1, exportedAt: now(), items: withPhotos, outfits };
  return new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' });
}
