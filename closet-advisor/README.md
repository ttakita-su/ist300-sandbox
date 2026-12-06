# Rotation

Rotation is a class prototype of an AI closet and shopping advisor. You photograph what you
own, confirm what it is, and the app builds a collection, lets you save outfits made from it,
suggests what goes with it, keeps a wishlist and compares retailer offers. It is a
mobile-first web app in plain HTML, CSS and JavaScript with no build step.

It now also has a small local Node server (`npm start`) that looks up **real products** from
online stores: paste a store's product link, search online stores by name, or search with a
photo. Everything else runs in the browser.

**Photo search needs an engine to look at the photo (since 2026-11-05).** Bing's image-upload
page now requires browser verification instead of the signed upload token this prototype
supported, and Rotation doesn't try to get past that. Instead, one of three engines looks at the
photo, and the local server finds online listings from what it reports. Set up any of them:

- **Google Cloud Vision:** a Google Cloud API key, billed after a free monthly allowance. It does
  a reverse image search: it finds web pages that show the same item, and its best guess for the
  item is searched on Bing Shopping. See [Reverse image search with Google](#reverse-image-search-with-google).
- **Claude:** an Anthropic API key, which you pay for. It names the item (brand, model, color),
  and the server searches Bing Shopping and the web for that name. With a Google key too, both
  run: Google finds the matching pages and Claude names the item. See
  [Turning on photo search with Claude](#turning-on-photo-search-with-claude).
- **Free, on this computer:** a vision model in [Ollama](https://ollama.com/). No key and no
  account; the photo goes to no online service, and only the name it finds goes to Bing. It is
  used only when neither key is set, and it is less accurate than Claude at exact models. See
  [Free photo search on this computer](#free-photo-search-on-this-computer).

With none of them, the photo search falls back to Bing visual search, which currently answers that
browser verification is required; Rotation then offers **Open Bing Visual Search** and
**Label it myself**.

To add your own clothes, take or upload a photo and press **Search online for this item**.
The prepared photo goes to Google, Claude or the local model (or Bing visual search, with none of
them), and Rotation shows online listings for what comes back. Choose a result and check its details
before saving; a result can be a lookalike. When you keep the store's image, it becomes the
item's picture; your original photo is saved with the item, and **Image to show** on its page
switches back. There
is no demo-catalog scan before this search.

If no result is suitable, the search is blocked, or the local server is unavailable, choose
**Label it myself**. You can also choose that straight after taking the photo without sending
it anywhere. Enter a name, optional clothing brand, type, color/version and main colors;
**Edit details** on the saved item lets you change these later. Sample photos still offer
**Try demo matching** to demonstrate the on-device catalog matcher.

The demo shoppers (Alex and Sam) start with empty collections and wishlists, ready for your own
items. To give them the old sample items (sneakers, a jacket, trousers, a watch and a wish),
open Rotation with `?samples` before the `#`, for example `http://127.0.0.1:8130/?samples#/welcome`,
in a browser that hasn't opened that address before, or choose **Reset demo data** in Profile
while the address has `?samples`. The browser tests run with sample items on. The welcome screen
(**Try a demo account**) also offers Jordan Blake and Riley Park (stylists) and Morgan Lee (an
admin). Demo accounts have no password; an account you sign up for exists only in that browser.

Engineers: the design contract is [ARCHITECTURE.md](ARCHITECTURE.md). The production plan is
[docs/PLAN.md](docs/PLAN.md); the environment variables that unbuilt build would need are in
`docs/production.env.example`, which the prototype never reads.

## Rotation Lite

[Rotation Lite](lite/) is a smaller, simpler version of the app in `lite/`. It keeps only what
you need to track the clothes you own:

- **No account.** It opens straight to your closet. Everything is saved in your own browser
  (IndexedDB, in a database of its own), on that device only. **Download a copy** saves a file
  with your items, photos and outfits; **Delete everything** clears it.
- **Three tabs:** Closet, Add clothes, and Outfits. There is no Discover, no Wishlist, no
  "I want it", and no demo catalog, brands, retailers or prices (apart from the one labeled
  example outfit below).
- **Two ways to add clothes:**
  - **Take a photo:** take or choose a photo, give it a name and a kind (Top, Bottoms, Dress,
    Outerwear, Shoes, Bag, Accessory, Other) and, if you like, a main color. This works anywhere,
    without the server. With the server running and a photo engine set up (a Google or Anthropic
    key, or a model in Ollama), **Rotation AI** is the first choice (**Label it with Rotation
    AI**): with Google Cloud Vision it works like a visual search, finding the exact item from
    the photo itself (pages showing the same image first, each with its picture), and Claude, if
    set up, fills in the name, kind and color. When Google finds no page with the same image, it
    searches Bing for the label instead and says these aren't exact matches. Without Google it
    names the item and searches Bing for the name. **Use this match** keeps the store page with
    the item, and you can keep the match's sharper picture instead of your photo. The photo is
    only sent after you press the button, and the screen says where it goes. With no photo
    engine, Rotation AI isn't offered and you name the item yourself.
  - **Search online:** type what it is, or paste a link from a store. Pick a result, check the
    name and kind, and save. The store's picture is downloaded and kept with the item, along
    with a link back to the store page.
- **Outfits:** name an outfit and tap two to twelve items. Deleting an item takes it out of its
  outfits.
- **Logo:** a white hanger inside an orange rotation arrow on indigo (`lite/icons/logo.svg`, with
  180, 192 and 512 px PNGs for home screens). It is the tab icon, the home-screen icon, the top
  bar's mark on wide screens and the empty closet's picture.
- **Rotation AI outfits:** with the server running, `ANTHROPIC_API_KEY` set, `npm ci` done (the
  Anthropic SDK) and at least two items in the closet, the Outfits tab has **Make outfits for
  me**: Claude Haiku 5.5 (`ANTHROPIC_OUTFIT_MODEL` to change it) puts outfits together from your
  closet, matching items by kind and color, with a name and a reason for each; **Save outfit**
  keeps one, and the ✕ closes the panel until the app is opened again. Only each item's id,
  name, kind and color are sent, never photos, and only when you press the button
  (`backend/claude-outfits.mjs`, `POST /api/outfits`, at most 60 requests an hour by default;
  `ROTATION_OUTFITS_PER_HOUR` changes it). Every suggested item is checked against your closet.
- **An example to start with:** the first time a browser opens an empty closet, it gets a
  labeled **Demo fit**: a Supreme Box Logo hoodie, Levi's 501 jeans and Air Jordan 1 "UNC"s
  (`lite/js/demo.js`, pictures in `lite/demo/`). **Remove the examples** on the closet deletes
  them, and they never come back in that browser; a closet that already has items never gets
  them. The jeans photo is Michael Carian's, CC BY-SA 2.0, via Wikimedia Commons. The hoodie
  and sneaker pictures come from Stadium Goods' and KicksCrew's listings; they belong to their
  owners, and this project has no license for them, so replace them before any use beyond a
  class demo.

Open it at `/lite/` on the address `npm start` prints, for example
`http://127.0.0.1:8130/lite/`. On GitHub Pages
(`https://ttakita-su.github.io/ist300-sandbox/closet-advisor/lite/`) or any static server,
photos and outfits work, and **Search online** says it needs the local server.

Lite reuses the full app's design system (`css/`), photo handling (`js/engine/image.js`), the
online lookup (`js/server/providers/web.browser.js` and `backend/`) and its title guessing
(`js/engine/web-guess.js`). Its own code is in `lite/js/`: `model.js` (the rules, tested in
Node), `store.js` (storage), `media.js`, `views.js`, `app.js` and one file per screen in
`screens/`.

## What is real and what is demo

| Part | Status |
| --- | --- |
| Photo pipeline (orientation, metadata stripping, cropping, background removal, color and shape features, optional label reading) | Real, runs on your device |
| Matching against the catalog, identity and version checks, abstaining when unsure | Real logic, but matched against a fictional catalog |
| Catalog, brands, retailers, offers, prices, affiliate links | Demo. Fictional, labeled as demo, store domains end in `.example` |
| Accounts and the "server" for your data | Demo. A module layer in the browser tab, data in IndexedDB |
| Outfits (its own tab: build, view, edit and delete named sets of your own items) | Real, kept in this browser like your items. Outfits are never shared with a stylist and are not used for recommendations |
| Suggested outfits (the full app's Outfits tab, "Suggested for you") | Real logic (`js/engine/outfit-suggest.js`) over your own items only: a top, bottoms and shoes that pair by color, with reasons. Combinations you already saved aren't suggested again. No AI service is involved |
| Product page lookup (paste a link) | Real, with `npm start` |
| Search online stores (Bing Shopping and Bing web results) | Real, with `npm start` |
| Photo search (Google reverse image search, or a model names the item; then Bing Shopping and web search) | Real, with `npm start` and a Google Cloud Vision key (`GOOGLE_VISION_API_KEY`, reverse image search), an Anthropic API key (`ANTHROPIC_API_KEY`), or both, or a vision model in Ollama on this computer (`OLLAMA_PHOTO_MODEL`, free), set in `.env`. With none of them it falls back to Bing visual search, which currently refuses automated uploads (browser verification), so only Open Bing Visual Search and manual labeling work |
| Rotation AI outfits (Rotation Lite) | Real, with `npm start`, `npm ci` and `ANTHROPIC_API_KEY`: Claude suggests outfits from your own items, and every item it names is checked against your closet |
| Recommendations and offer comparison | Real logic over the demo catalog only. Real products you save are not ranked against real offers |

Real products you save are your own custom items. Rotation never turns them into catalog
matches, and it never takes a size, condition or authenticity from a store page or photo. A
store price is kept as "Seen at Nike for $115, checked 2 hours ago", not as an offer or a price
you paid.

## How to run it

You need Node.js 24 or newer. From the repository root (the folder that holds `closet-advisor/`):

```sh
npm ci --prefix closet-advisor   # once: the Anthropic SDK, and Playwright for the browser tests
cp .env.example .env             # then fill in ANTHROPIC_API_KEY; GOOGLE_VISION_API_KEY is optional
cd closet-advisor
npm start
```

Open `http://127.0.0.1:8130/lite/` for Rotation Lite, or `http://127.0.0.1:8130/` for the full
app. `npm start` uses port 8130, or the next free port up to 8139, and prints both addresses,
for example `Rotation is running at http://127.0.0.1:8130/` and
`Rotation Lite is at http://127.0.0.1:8130/lite/`. To pick a port yourself, run
`npm start -- --port 8140` (or `PORT=8140 npm start` in a macOS or Linux shell). Stop the server
with Ctrl+C.

With no keys at all, everything still runs except Rotation AI (photo labeling and outfit ideas)
and photo search, which fall back as described in [Live features](#live-features). Link
lookups and online search need no key, but they do contact real stores and Bing from your
computer.

`npm start` and `npm test` need no install. `npm ci` installs the two packages in
`package-lock.json`: the Anthropic SDK, which Claude photo naming and Rotation AI outfits load on
first use, and Playwright for the browser tests. The browser tests also need Chromium once:
`npx playwright install chromium`.

### Settings (`.env`)

`npm start` reads `closet-advisor/.env` and then `.env` at the repository root, when they exist.
A variable already set in your shell wins over both files, even an empty one
(`ANTHROPIC_API_KEY= npm start` turns Claude off). A value in `closet-advisor/.env` wins over
one in the root `.env`; an empty line doesn't count, so the root file's value is used then. The
template is `.env.example` at the repository root, and it lists only what the prototype reads.
`npm start` prints which files it read (`Settings were read from ...`).
Fill in the lines that are there rather than adding new ones: when one file names a variable
twice, its last line counts, so an empty line below your key would turn it off. Both `.env`
files are ignored by git. Type or paste keys into the file yourself, never into a chat or a
commit.

| Variable | What it does | Where it comes from |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Claude names the item in a photo, and Rotation Lite's **Make outfits for me** appears. Needs `npm ci` | The [Claude Console](https://platform.claude.com/), API keys, with billing set up ([steps](#turning-on-photo-search-with-claude)) |
| `GOOGLE_VISION_API_KEY` | Reverse image search for photos; with `ANTHROPIC_API_KEY` too, both run | The Google Cloud console, with the Cloud Vision API on and billing set up ([steps](#reverse-image-search-with-google)) |
| `OLLAMA_PHOTO_MODEL` | Free photo naming on this computer, used only when neither key is set | A model name such as `qwen3-vl:8b-instruct` ([steps](#free-photo-search-on-this-computer)); not a secret |
| `ANTHROPIC_PHOTO_MODEL` | Optional: the Claude model for photos (default `claude-haiku-5-5`) | A model id, for example `claude-opus-5-5` |
| `ANTHROPIC_OUTFIT_MODEL` | Optional: the Claude model for Rotation AI outfits (default `claude-haiku-5-5`) | A model id |
| `ROTATION_PHOTOS_PER_HOUR` | Optional: how many photos the server sends to Google, and to Claude, per hour at most: a whole number from 1 to 1000; anything else means the default, 60 | Your choice |
| `ROTATION_OUTFITS_PER_HOUR` | Optional: how many Rotation AI outfit requests per hour at most, 1 to 1000 (default 60) | Your choice |
| `ROTATION_PUBLIC_URL` | Optional: one public `https://` address the server also answers at ([Sharing it through a public address](#sharing-it-through-a-public-address)) | Your tunnel's or host's address |
| `PORT`, `HOST` | Optional: the port, and the address to listen on (`127.0.0.1` when unset or empty) | Your choice |

`npm run weather` (a class exercise for D09, not part of the app) reads `OPEN_METEO_KEY` from
`closet-advisor/.env` only.

Without `npm start`, Rotation runs in demo mode:

- The GitHub Pages copy (`https://ttakita-su.github.io/ist300-sandbox/closet-advisor/`) stays
  in demo mode. The live features say "Real store search needs the local server", and demo
  store links (`.example`) still work.
- `python3 -m http.server 8000 --bind 127.0.0.1` from the repo root, or `npm run serve` here,
  also serves demo mode. Keep the `--bind`: Python's server hands out every file, including a
  `.env` with your API key, and without it anyone on your network can reach it. `npm start` and
  `npm run serve` never serve dotfiles.

### Reverse image search with Google

Google Cloud Vision's web detection searches the web by the photo itself: it answers with its best
guess for the item and the pages that show the same or a similar image. Rotation lists those pages
first, then searches Bing Shopping and the web for Google's best guess, for listings with prices.
While it runs, the steps show what Google matched the photo to before the store search.

1. In the [Google Cloud console](https://console.cloud.google.com/), create or pick a project,
   turn on the **Cloud Vision API**, and set up billing for the project (Google requires it even
   for the free allowance of about 1,000 photos a month).
2. Under **APIs & Services → Credentials**, create an API key. Restricting it to the Cloud Vision
   API is a good idea.
3. In the `.env` you made with `cp .env.example .env` (see [Settings](#settings-env)), fill in
   the existing `GOOGLE_VISION_API_KEY=` line with the key. Type or paste it into the file
   yourself, never into a chat or a commit.
4. Restart `npm start`. It prints `Photo search is on: Google Cloud Vision does a reverse image
   search ...` (or, with `ANTHROPIC_API_KEY` too, `... Google Cloud Vision does a reverse image
   search and Claude (...) names the item ...`).

The photo goes to Google only when someone presses the search button, and Rotation's server sends
at most 60 photos an hour by default (`ROTATION_PHOTOS_PER_HOUR` changes it). With only this
key, Google is used. With `ANTHROPIC_API_KEY` too, both look at the photo at the same time:
Google finds the matching pages and Claude names the item. The local model is not used when this
key is set. In Rotation Lite, Google's own matches are the results (see [Rotation Lite](#rotation-lite)).

### Free photo search on this computer

A vision model runs in [Ollama](https://ollama.com/), a free app, on the same computer as
`npm start`. It needs about 6 GB of disk for the model and works best on a Mac with Apple silicon
or a computer with a recent graphics card.

1. Install Ollama: `brew install ollama` on a Mac, or the installer from ollama.com.
2. Start it: `ollama serve` in a terminal (keep it open), or open the Ollama app. To have it
   start by itself at login on a Mac, run `brew services start ollama` instead.
3. Download the model once: `ollama pull qwen3-vl:8b-instruct` (about 6 GB).
4. In your `.env`, fill in the existing line as `OLLAMA_PHOTO_MODEL=qwen3-vl:8b-instruct`. This
   is a model name, not a secret.
5. Restart `npm start`. It prints `Photo search is on: qwen3-vl:8b-instruct in Ollama on this
   computer ...`, then `The photo model is loaded.`

Use the `-instruct` model. The plain `qwen3-vl:8b` tag thinks through each photo first and took
53 to 70 seconds per photo on an M3 Pro, longer than Rotation waits (40 seconds). The instruct
model took about 9 seconds for a new photo there. It is less accurate than Claude at exact models
and can guess a brand wrong, so check the results before saving, as with any photo search.
When `ANTHROPIC_API_KEY` or `GOOGLE_VISION_API_KEY` is also set, that engine is used instead.

### Turning on photo search with Claude

Photo naming with Claude, and Rotation Lite's Rotation AI outfits, need an Anthropic API key
(from the [Claude Console](https://platform.claude.com/), with billing set up) and the Anthropic
SDK:

1. Run `npm ci` once in the `closet-advisor` folder (or `npm ci --prefix closet-advisor` from the
   repository root). It installs the Anthropic SDK (and the browser-test tools).
2. In the `.env` you made with `cp .env.example .env` (see [Settings](#settings-env)), fill in
   the existing `ANTHROPIC_API_KEY=` line with your key. Type or paste the key there yourself,
   not into a chat or an AI tool. `.env` is ignored by git, and `npm start` never serves
   dotfiles; don't serve the repository with a plain static server on your network (see demo
   mode above).
3. Restart `npm start`. Without a Google key it prints `Photo search is on: photos go to Claude
   (claude-haiku-5-5) ...`, and with the key it also prints `Rotation AI outfits are on: ...`.

The key stays on your computer and goes only to Anthropic, inside the server's requests; it
never reaches the browser. Optional: `ANTHROPIC_PHOTO_MODEL` picks another Claude model for
photos, for example `claude-haiku-5-5`, which costs far less per photo. Each photo is one Claude
request with the 768 px image, at low effort; with the default model we estimate about one US
cent or less per photo (it varies with how long Claude thinks; the Claude Console shows the real
cost). The server sends at most 60 photos to Claude per hour by default
(`ROTATION_PHOTOS_PER_HOUR`) and asks Claude only once per photo for 15 minutes (a retry after
Bing failed reuses Claude's name for it). Rotation AI outfits have their own cap, 60 requests an
hour by default (`ROTATION_OUTFITS_PER_HOUR`). Anthropic's usage policies and API data terms
apply to what it receives.

### Using it from a phone on the same Wi-Fi

The server listens only on this computer (`127.0.0.1`) by default. To open it from a phone on
the same Wi-Fi network:

```sh
HOST=0.0.0.0 npm start
```

Then open `http://<your computer's LAN address>:8130/` on the phone (on a Mac, the LAN address is
under System Settings, Wi-Fi, Details). Be careful with this:

- Anyone on that network who can reach the address can use the server to make lookups from
  your computer. Use it only on a network you trust, such as your home Wi-Fi, and stop it when
  you're done.
- With `ANTHROPIC_API_KEY` or `GOOGLE_VISION_API_KEY` set, anyone who can reach the address can
  also run photo searches billed to your keys (up to 60 an hour each by default), and with the
  Anthropic key, Rotation AI outfits too; `npm start` prints a warning for photo search. To
  share the server without that, start it with the keys cleared:
  `ANTHROPIC_API_KEY= GOOGLE_VISION_API_KEY= HOST=0.0.0.0 npm start`.
- Each address keeps its own data. Items saved at `127.0.0.1:8130` won't appear at your LAN
  address, at `localhost:8130`, at another port, or on GitHub Pages.

### Sharing it through a public address

`ROTATION_PUBLIC_URL` (for example `https://rotation.example.com/`, the address of a tunnel to
this computer) makes the server also answer at that one `https://` address and accept requests
from its pages. It must start with `https://` and have no user name or password; anything else
stops `npm start` with a message. When it is set, `npm start` prints `Also answering at ...`.
Anyone with the address can use the live features, including photo search and Rotation AI
outfits billed to your keys, up to the hourly caps. Leave it empty on your own computer.

### Deployment (Cloud Run, optional)

You don't need this to run or grade the prototype: the course has no deployment step, and
everything above runs on your own computer. The `Dockerfile` runs `backend/server.mjs` on Google
Cloud Run: it installs only the runtime dependency (`npm ci --omit=dev`), listens on every
interface (`HOST=0.0.0.0`) at the `PORT` Cloud Run gives it, and expects `ROTATION_PUBLIC_URL`
to be set on the service to its own address. API keys reach it as environment variables from
Google Secret Manager; `.env` files never go into the image (`.dockerignore`, `.gcloudignore`).
It was first deployed on 2026-12-03, and the portfolio links to that copy. Photo search worked
poorly on the hosted copy when it was tried that day, so later demos ran the server on a laptop
shared through a tunnel (`ROTATION_PUBLIC_URL`). The hosted address was not checked for this
README, and redeploying needs access to the Google Cloud project, which this README doesn't
cover.

## Live features

All four need `npm start`. Photo search also needs a photo engine (a Google Cloud Vision key, an
Anthropic API key, or the local model), and Rotation AI outfits need an Anthropic API key and
`npm ci`. Each one makes a small number of requests from your computer, one person action at a
time.

| Feature | Where | What you get |
| --- | --- | --- |
| Paste a product link | Add, Paste a product link (`/add/link`); in Rotation Lite, Add clothes, Search online | The server reads that one page (plus one Shopify data file on the same store, when the store uses Shopify). You get the name, brand, store image, price, availability, color, style code or barcode, and a form to check before saving. |
| Search online stores | Add, Search online stores (`/add/web`); in Rotation Lite, Add clothes, Search online | Bing Shopping listings (thumbnail, title, price, seller) and Bing web results for store pages. A listing opens the save form directly; a store page is read like a pasted link first. |
| Photo search | After taking/uploading a photo, Search online for this item; existing demo match results also offer Search online stores. In Rotation Lite, Label it with Rotation AI after a photo | Google Cloud Vision (with `GOOGLE_VISION_API_KEY`) finds pages showing the same item and its best guess is searched on Bing; Claude (with `ANTHROPIC_API_KEY`) or the local model (with `OLLAMA_PHOTO_MODEL`) names the item and the server searches Bing Shopping and the web for that name; with both keys, Google and Claude run together. With none of them, the photo goes to Bing visual search. Check which result is yours, or choose Label it myself. The store's image becomes the item's picture when you keep it; your photo is saved with it as the other option. |
| Rotation AI outfits | Rotation Lite, Outfits, Make outfits for me (with at least two items) | Claude Haiku 5.5 puts outfits together from your items' ids, names, kinds and colors, each with a name and a reason; Save outfit keeps one. Items Claude makes up, repeats and one-item outfits are dropped. |

When you save, "Save the store's image with it" downloads the store image through the server
and keeps a re-encoded copy in this browser, so the item doesn't depend on the store later.
Item details show "Seen at {store} for {price}, checked {time}" and a plain "View on {store}"
link (not an affiliate link).

Example results from a test run on 2026-10-15:

- A Nike Air Force 1 '07 link gave the name, brand, $115.00, the color White/White, the style
  code CW2288-111 and 22 sizes.
- A search for "Casio F-91W" gave 24 Bing Shopping listings (for example Walmart, $28.99) and
  10 store pages.
- Photos of a Casio F-91W and of Converse Chuck Taylors were recognized as "Casio F-91W" and
  "Converse Chuck Taylor All Star" in about 6 to 7 seconds.

### Stores that block automated lookups

In testing, these stores refused automated lookups: **adidas, New Balance, Levi's, Casio,
eBay, StockX, GOAT and Patagonia** (a 403 "Access denied" page, a bot check, or a waiting room).
Stores that worked included Nike, Converse, Vans, Allbirds, Timex, Zappos, Foot Locker, END,
Seiko and Amazon. This changes over time.

When a store blocks a lookup, Rotation:

- says so ("Automated lookups aren't allowed on adidas.com. Enter the details yourself, or try
  another store's link.") and offers "Enter it yourself", prefilled with what it knows, plus a
  link to open the page yourself;
- for StockX and GOAT links, fills in the brand, model and style code from the words in the
  link instead. Their terms forbid automated access, so Rotation never requests their pages at
  all;
- does not try again and does not try to get around the block. That store is left alone for
  30 minutes; lookups during that time get the same message without contacting it.

## Privacy

- Your items, outfits, photos, notes and sizes are kept in this browser (IndexedDB). Nothing is
  synced. Export my data includes your outfits; deleting your account removes them.
- **Your photo leaves your device only when you press a photo-search button**: Search online
  for this item on the preview, or Search online stores / Search again on the results screen,
  and in Rotation Lite, Label it with Rotation AI. The text beside the button says where it
  goes, from what the server reports: Google Cloud Vision, Anthropic's Claude, both, the vision
  model on the computer running the server (no online service), or, with none of them, Microsoft
  Bing. Rotation sends the 768 px copy it already made, re-encoded without EXIF or GPS data,
  rotated the way you rotated it. That service's own terms then apply to it. After Google,
  Claude or the local model has looked at it, only the words they give (not the photo) are sent
  to Bing, and in Rotation Lite's exact mode nothing is sent to Bing unless Google found no page
  with the same image.
- **Rotation AI outfits** send each item's id, name, kind and color (never photos) to Anthropic's
  Claude, only when you press Make outfits for me.
- **Rotation Lite** has no account. Its closet, photos and outfits stay in your browser (its own
  IndexedDB database); **Download a copy** saves them to a file and **Delete everything** clears
  them. A photo or your item names leave the browser only when you press one of the Rotation AI
  buttons, and typed words or a pasted link only when you search online.
- A pasted link goes to that store. A typed search goes to Bing. Both are sent from your
  computer by the local server, so the stores and Bing see your computer's internet address.
- The local server keeps nothing on disk. It holds answers in memory for 15 minutes so the same
  lookup isn't repeated, keeps Bing's session cookie in memory for Bing only, and forgets all of
  it when it stops. It doesn't keep your photo: the photo is held only while its request runs
  (the in-memory cache is keyed by a fingerprint of the photo, not the photo itself).
- Thumbnails in result lists and previews load straight from the store's or Bing's image
  server, without a referrer. Saved items show the copy kept in this browser.
- Store images you save count as your data: they're included in Export my data, removed with
  the item or the account, and shown to a stylist only when you share photos.
- Usage metrics record only statuses and counts, never links, hosts, searches or who you are.

## Ethics and terms

This is an educational prototype. It is built to be a polite, honest client, and it is meant
for low-volume personal use while you run it for a class, not for anything public or
commercial.

- **Honest User-Agent.** Every request says
  `Mozilla/5.0 (compatible; RotationLookup/0.1; educational prototype)`. It doesn't pretend to
  be a browser, and it uses no headless browser, stealth tricks or CAPTCHA solving.
- **No getting around blocks.** A 401, 403 or 429, a CAPTCHA, a "verify you are human" page,
  or a bot-protection or waiting-room page counts as a block. Nothing is retried, and that site
  gets no more requests for 30 minutes.
- **Low volume.** One page per action (plus at most one Shopify data file on the same store),
  at least 1 second between requests to the same site, a 15-minute cache, no crawling and no
  prefetching. Each person gets 60 lookups and searches (photo searches included) per hour, and
  240 store-image saves per hour.
- **No Google Lens or Search scraping.** Google blocks automated use of Lens and Search (in
  testing it answered with its "unusual traffic" page), so Rotation never requests those pages.
  Google Cloud Vision, a documented API with your own key, is used only when
  `GOOGLE_VISION_API_KEY` is set and someone presses the search button.
- **Claude and Google Cloud Vision are documented APIs.** Photo search and Rotation AI outfits use
  Anthropic's Messages API with your own key, through the official SDK; reverse image search
  uses Cloud Vision's `images:annotate` with your own key. The server caps photos at 60 an hour
  for each of them, and outfit requests at 60 an hour, by default (`ROTATION_PHOTOS_PER_HOUR`,
  `ROTATION_OUTFITS_PER_HOUR`).
- **Bing is unofficial.** Rotation reads Bing's public web pages, not a documented API. Those
  pages can change at any time, and Microsoft's terms don't grant automated access. Keep use
  low and personal.
- **Store terms.** Many stores' terms limit automated access; some (StockX and GOAT among them)
  forbid it. Rotation reads one public page per tap with an honest User-Agent and stops as soon
  as a site says no, but that doesn't make it permitted. It doesn't check `robots.txt`.
- Store names, prices and images belong to their owners. They're shown as found, with where and
  when they came from.

## Tests

| Command | What it covers |
| --- | --- |
| `npm test` | Unit tests in Node (`tests/unit/*.test.mjs`), with no install, key or network: Rotation Lite's rules and its example outfit (`lite.test.mjs`), the server layer, matching, recommendations, suggested outfits (`outfit-suggest.test.mjs`, E1-E12), access rules, demo sample items, and the live-lookup code with fake answers: the backend's request guard (address checks, redirects, size and type limits, block detection, cooldowns, spacing, caching), the product-page extractor, the Bing parsers, the photo engines against a fake SDK or a fake fetch (Claude, Google Cloud Vision and the local model: the request each sends, its answers, every failure, the hourly cap), Rotation AI outfits against a fake SDK, the server's request checks, engine choice, hourly caps and `ROTATION_PUBLIC_URL`, photo-search jobs, saving web items, and outfits (limits, duplicate names, ownership, the item-delete cascade, export and deletion) |
| `npm run test:e2e` | Browser checks in Chromium (needs `npm ci` and `npx playwright install chromium` once): every route as each role, the photo pipeline, and the real-product flows (a pasted link, an online search and a photo search, each to a saved item, a store that blocks, and demo mode), photo search and Label it myself (`photo-search.mjs`), the closet inventory (the eight D08 checks for adding, listing, editing and deleting your own items, with reloads, two break tests per action and a desktop dark pass), and outfits (create, view, edit and delete with reloads, the D08 break tests, a desktop dark pass, and the database upgrade from version 1), and Rotation Lite (`lite.mjs`: adding by photo and by online search, a reload, editing, the kind filter, outfits, deleting, Delete everything, the not-connected state, the Demo fit, and Rotation AI labeling, exact matches and outfit ideas with fake engines) |
| `npm run eval` | The synthetic matching evaluation; rewrites `docs/evaluation.md` |

**The tests never use the network.** The live-lookup tests run the real server code against
made-up store and Bing pages in `tests/fixtures/web/upstream.mjs` (hosts under `.fixture.alt`,
which never resolve on the internet), and the browser test refuses any request that would leave
the machine. The one exception is `npm run test:e2e -- --ocr`, which downloads the label
reader from jsDelivr.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| `cp: .env.example: No such file or directory` | The template is at the repository root. Run `cp .env.example .env` there, not inside `closet-advisor/`. |
| `npm error code ENOENT` for `package.json` | There is no `package.json` at the repository root. Run `npm start` and `npm test` inside `closet-advisor/`, or `npm ci --prefix closet-advisor` from the root. |
| `browserType.launch: Executable doesn't exist` in the browser tests | Playwright's Chromium isn't installed on this computer. Run `npx playwright install chromium` in `closet-advisor/`, then the tests again. |
| No Rotation AI button after a photo in Rotation Lite, or no Make outfits for me | The server has no photo engine, or no Anthropic key for outfits (outfits also need at least two items). Fill in `ANTHROPIC_API_KEY` (or `GOOGLE_VISION_API_KEY`) in `.env`, run `npm ci`, restart `npm start` and reload. Pages from GitHub Pages or a static server never show them. |
| "Port ... is already in use" | Another program has every port from 8130 to 8139. Stop one of them, or run `npm start -- --port 8140`. |
| "Real store search needs the local server" | You opened Rotation from GitHub Pages, `python3 -m http.server` or `npm run serve`, or from a different address than the one `npm start` printed. Run `npm start` and open the printed address. If you started the server after opening the page, reload. |
| "The local server didn't answer" | `npm start` stopped or crashed. Check its terminal window, start it again, then reload. |
| My items are gone | Data is kept per address. Open the same address (host and port) you used before. |
| "Automated lookups aren't allowed on ..." | That store blocks automated lookups. Enter the item yourself, or try the same product at another store. Rotation won't ask that store again for 30 minutes. |
| "Bing isn't accepting automated searches ..." | Bing returned a bot check. Wait about 30 minutes before searching again, and search less often. |
| "Bing's photo search page has changed" or no listings come back | Bing changed its pages, so the parser no longer finds what it needs. Search by name or enter the item yourself. Fixing it means updating `backend/bing.mjs`. |
| "Bing now requires browser verification for photo uploads" | The server has no photo engine set up, so it tried Bing's photo upload, which no longer works for automated tools. Add `GOOGLE_VISION_API_KEY` ([Reverse image search with Google](#reverse-image-search-with-google)) or `ANTHROPIC_API_KEY` ([Turning on photo search with Claude](#turning-on-photo-search-with-claude)), or set up the free local model ([Free photo search on this computer](#free-photo-search-on-this-computer)), restart `npm start` and reload Rotation. Meanwhile choose Open Bing Visual Search to select the photo on Bing's own page, or Label it myself. |
| "Ollama isn't running on this computer" | Start it with `ollama serve` in a terminal (or open the Ollama app), then search again. `npm start` doesn't need restarting. |
| "Ollama doesn't have the model ..." | Run `ollama pull` with the model name in the message, or fix `OLLAMA_PHOTO_MODEL` in your `.env` and restart `npm start`. |
| "Google refused the API key" or "Google refused the request" | The key is wrong, or its Google Cloud project doesn't have the Cloud Vision API turned on or billing set up. Fix it in the Google Cloud console or in `.env`, then restart `npm start`. |
| "The local model took too long to answer" | The first photo after about 30 minutes without one waits for the model to load. Search again. If it keeps happening, the computer may be too slow for this model. |
| "Claude refused the API key" | The key in `.env` is wrong, revoked or has a typo. Copy it again from the Claude Console, then restart `npm start`. |
| "Claude's API refused the request" | Usually billing: the key's organization has no credit or hit a spend limit. Check Billing and Limits in the Claude Console. |
| "Photo search with Claude needs its library" or "The Anthropic SDK is missing" | Run `npm ci` in the `closet-advisor` folder, then restart `npm start`. |
| "Claude doesn't offer the model named in ANTHROPIC_PHOTO_MODEL" | The model id in `.env` is misspelled or retired. Fix it (for example `claude-haiku-5-5`) or delete the line to use the default, then restart `npm start`. |
| "Rotation's photo search changed since this page was opened" | `npm start` was restarted with a different photo engine (a key added or removed) after you opened the page, so the page's note about where the photo goes was out of date. Reload, check the note, and search again. |
| "Claude couldn't name a sneaker, watch or clothing item" | Claude didn't see one item clearly. Take a closer photo with the item filling the frame, or search by name. |
| "Rotation has sent ... photos to Claude (or Google) in the last hour" | The server's own cap, to keep costs down: 60 an hour by default, or `ROTATION_PHOTOS_PER_HOUR`. Wait, or label the item yourself. |
| "Rotation AI has made outfits ... in the last hour" | The outfit cap: 60 an hour by default, or `ROTATION_OUTFITS_PER_HOUR`. Wait, or make the outfit yourself. |
| "That page ... doesn't look like a single product" | Open the product itself (not a category or search page) and copy its link. |
| "You've reached the limit of 60 web searches an hour" | Lookups and searches are limited to 60 an hour per person. Wait for the time it gives, or enter the item yourself meanwhile. |
