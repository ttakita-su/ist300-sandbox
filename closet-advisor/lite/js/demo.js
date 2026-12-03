// Rotation Lite: the example outfit a new closet starts with, so a first visit (say, from the
// portfolio's QR code) shows what the app does instead of an empty screen.
//
// It is added once per browser, and only to an empty closet: a closet that already has items never
// gets it, and once it has been added, deleting it (or Remove the examples) keeps it gone. The
// pictures are files in lite/demo/, kept with the items as Blobs like any other photo. Each item
// says where its picture came from: the two store pictures name the listings they were taken from
// (the images belong to their owners; this project has no license for them), and the jeans photo carries
// its Creative Commons credit.
import { addExample, listItems, removeExamples } from './store.js';

/** localStorage key: set once the example has been offered, whether or not it was added. */
export const EXAMPLE_FLAG = 'rotation-lite.example.v1';

/** The example outfit and its items, top to bottom. Pure data, so tests can check it in Node. */
export const EXAMPLE = Object.freeze({
  outfit: { id: 'fit_example', name: 'Demo fit', itemIds: ['itm_example_hoodie', 'itm_example_jeans', 'itm_example_shoes'] },
  items: [
    {
      id: 'itm_example_hoodie',
      name: 'Supreme Box Logo hoodie',
      kind: 'tops',
      color: 'black',
      picture: '../demo/supreme-box-logo-hoodie.jpg',
      link: {
        url: 'https://www.stadiumgoods.com/products/box-logo-hooded-sweatshirt-fw25-black-186260',
        host: 'stadiumgoods.com',
        title: 'Supreme Box Logo Hooded Sweatshirt (FW25) Black',
        priceText: null,
      },
      credit: { text: "Picture from Stadium Goods' listing", url: null },
    },
    {
      id: 'itm_example_jeans',
      name: "Levi's 501 jeans",
      kind: 'bottoms',
      color: 'blue',
      picture: '../demo/levis-501.jpg',
      link: null,
      credit: {
        text: "Photo: Michael Carian, \"Levi's 501 raw jeans\", CC BY-SA 2.0, via Wikimedia Commons",
        url: "https://commons.wikimedia.org/wiki/File:Levi%27s_501_raw_jeans.jpg",
      },
    },
    {
      id: 'itm_example_shoes',
      name: "Air Jordan 1 Retro High OG 'UNC'",
      kind: 'shoes',
      color: 'light-blue',
      picture: '../demo/jordan-1-unc.jpg',
      link: {
        url: 'https://www.kickscrew.com/products/nike-air-jordan-1-retro-high-og-unc-555088-117',
        host: 'kickscrew.com',
        title: "Air Jordan 1 Retro High OG 'UNC' 555088-117",
        priceText: null,
      },
      credit: { text: "Picture from KicksCrew's listing", url: null },
    },
  ],
});

function readFlag() {
  try {
    return localStorage.getItem(EXAMPLE_FLAG);
  } catch {
    return null;
  }
}

function setFlag() {
  try {
    localStorage.setItem(EXAMPLE_FLAG, 'offered');
  } catch {
    // Storage blocked: the closet lives in memory too, so an empty closet gets the example again.
  }
}

const PICTURE_TIMEOUT_MS = 10000;

async function picture(path) {
  try {
    const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(PICTURE_TIMEOUT_MS) : undefined;
    const response = await fetch(new URL(path, import.meta.url), { signal });
    return response.ok ? await response.blob() : null;
  } catch {
    return null;
  }
}

/**
 * Adds the example outfit the first time this browser opens an empty closet. When a picture can't
 * be downloaded, nothing is added and the next visit tries again, so the example never lands
 * without its pictures.
 * @returns {Promise<boolean>} whether it was added
 */
export async function addExampleOnce() {
  if (readFlag()) return false;
  if ((await listItems()).length) {
    setFlag();
    return false;
  }
  const photos = await Promise.all(EXAMPLE.items.map((item) => picture(item.picture)));
  if (photos.some((photo) => !photo)) return false;
  // The person may have saved something of their own while the pictures downloaded.
  if (readFlag() || (await listItems()).length) {
    setFlag();
    return false;
  }
  await addExample({
    outfit: EXAMPLE.outfit,
    items: EXAMPLE.items.map(({ picture: _path, ...item }, i) => ({ ...item, photo: photos[i] })),
  });
  setFlag();
  return true;
}

/** Deletes the example items and outfit. @returns {Promise<number>} items deleted */
export function removeExampleOutfit() {
  return removeExamples(EXAMPLE.outfit.id);
}

/** True when an item is one of the examples. */
export const isExample = (item) => item?.addedBy === 'example';
