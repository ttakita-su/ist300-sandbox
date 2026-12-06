# ist300-sandbox

A sandbox repository for **IST300 — Prompts to Products** (Syracuse University). It holds
the hand-written static sites and lab deliverables built over the course of the semester.

**Live site:** https://ttakita-su.github.io/ist300-sandbox/

**My capstone is Rotation and Rotation Lite, in [`closet-advisor/`](closet-advisor/).** Its
backlog is [`docs/backlog.md`](docs/backlog.md), its test plan
[`docs/test-plan.md`](docs/test-plan.md) and its decisions [`docs/decisions/`](docs/decisions/).
The Free Bet trainer and the other sites are earlier course work.

Everything is plain HTML, CSS, and JavaScript with no build step and no frameworks. Rotation's
optional Node server uses one package, the Anthropic SDK, and its browser tests use Playwright.
GitHub Pages serves the `main` branch from the repository root, so anything pushed to
`main` is live within about a minute.

## How to run it

**What it is:** Rotation Lite is a closet app for anyone who wants the clothes they own on their
phone: add an item from a photo (Rotation AI labels it and finds it online) or an online search,
then build outfits, or let Rotation AI suggest them. The full Rotation prototype it grew out of
runs beside it.

### You need

- **Node.js 24** (the LTS version, which includes npm), from <https://nodejs.org>. Check it in a
  terminal with `node --version`; it should print `v24` or higher.
- **Git**, to clone the repository.
- **A browser:** Chrome, Edge, Firefox or Safari.
- **An Anthropic API key** for the two Rotation AI features: labeling a photo and suggesting
  outfits. It is paid (a few cents covers trying it). Everything else runs with no key at all,
  and without one those two buttons simply don't appear.
- *Optional:* a Google Cloud Vision API key, which makes photo search find the exact item, like
  Google Lens.

### Get the code and install

```bash
git clone https://github.com/ttakita-su/ist300-sandbox.git
cd ist300-sandbox
npm ci --prefix closet-advisor
```

The last line installs the app's two packages (the Anthropic SDK and Playwright) into
`closet-advisor/node_modules`.

### Secrets

In the same `ist300-sandbox` folder:

```bash
cp .env.example .env
```

(On Windows Command Prompt: `copy .env.example .env`.) Open `.env` in a text editor and fill in
the values after the `=` signs. Each line is explained in the file; these are the ones that matter:

- `ANTHROPIC_API_KEY`: turns on Rotation AI. Sign in at <https://platform.claude.com>, open
  **API keys**, choose **Create key**, and paste it here. The account needs credits
  (**Billing**).
- `GOOGLE_VISION_API_KEY` (optional): in <https://console.cloud.google.com>, pick or create a
  project, enable the **Cloud Vision API**, set up billing (Google requires it even for its free
  allowance of about 1,000 photos a month), then go to **APIs & Services > Credentials > Create
  credentials > API key** and restrict the key to the Cloud Vision API.
- Leave every other line empty. Empty means the default (port 8130, this computer only, 60
  Rotation AI requests an hour).

`.env` is in `.gitignore`, so keys are never committed.

### Start it

```bash
cd closet-advisor
npm start
```

Then open **<http://127.0.0.1:8130/lite/>** for Rotation Lite, or <http://127.0.0.1:8130/> for
the full Rotation app. The terminal lists which features are on. If port 8130 is busy, it
uses the next free port up to 8139 and prints the address to open instead. Press Ctrl+C to stop
it.

### Try it

**Rotation Lite** has no accounts and no sign-in. A first visit starts with a labeled **Demo
fit**: three example items (a hoodie, jeans and sneakers) and an outfit made from them. To walk
through it:

1. **Add clothes > Take a photo**, and choose any photo of a piece of clothing.
   - With the Anthropic key, press **Label it with Rotation AI**. It names the item, fills in the
     form and shows the best match online. Check the details and save.
   - Without a key, or with **Name it yourself instead**, type a name, pick a kind and save.
2. Reload the page: the item is still there. Tap a kind chip, such as **Shoes**, to filter.
3. Open an item to edit or delete it. Deleting an item that is in an outfit takes it out of the
   outfit.
4. **Outfits > New outfit**: name it, pick two or more items and save. Edit or delete it from its
   page.
5. With the Anthropic key, **Outfits > Make outfits for me** suggests outfits from your closet
   (only the items' names, kinds and colors are sent). **Save outfit** keeps one, and the ✕
   closes the panel.
6. **Add clothes > Search online** finds a product by name or store link. It uses Bing and the
   store's own site from your computer, so the results depend on them.

**Full Rotation:** the welcome screen lists demo accounts that sign in with one tap and no
password: Alex and Sam (shoppers), Jordan and Riley (stylists) and Morgan (admin). They start
empty. For sample items, open <http://127.0.0.1:8130/?samples#/welcome> in a browser that hasn't
opened Rotation at that address before. You can also create an account with any email and a
password of 8 or more characters. Accounts and items are kept only in that browser.

### Run the tests

```bash
cd closet-advisor                  # if you aren't there already
npm test                           # 393 unit tests, about 5 seconds
npx playwright install chromium    # once, downloads the browser the next command uses
npm run test:e2e                   # 7 browser suites, about 2 minutes
```

Neither needs a key or the internet: the tests use fake Claude and Google engines and fixture
stores. [`docs/test-plan.md`](docs/test-plan.md) lists every acceptance criterion in the MVP beside
the test that checks it, and what isn't covered.

## Layout

```
.
├── .env.example     settings template for Rotation: cp .env.example .env
├── CLAUDE.md        standing instructions for the coding agent (AGENTS.md points to it)
├── index.html       landing page linking to every site
├── portfolio/       personal page on my projects, with the Chrome extension install guide
│   └── poster/      Rotation Lite's animated TV poster, also shown on the portfolio
├── free-bet/        Free Bet Strategy Trainer — playable prototype
│   └── extension/   its Chrome extension (side panel advisor, prototype)
├── prd/             Free Bet PRD, published as a web page
├── blackjack/       Blackjack 101 — four pages
├── ist400-blogsite/ Post-Credits — movie and TV blog template
├── closet-advisor/  Rotation — closet and shopping advisor prototype (plus a local Node server)
│   └── lite/        Rotation Lite — simpler version: no account, add by photo or online search
├── docs/            capstone backlog, test plan and decisions; Free Bet lab write-ups
└── archive/         old scratch files
```

One folder per site, each with its own `index.html` so the live URL is a clean folder path,
and its own `style.css` where the pages share styling.

## Free Bet Strategy Trainer

Open [`free-bet/index.html`](free-bet/index.html) for the playable PRD implementation: random hands, strategy feedback, rule primer, and saved hand history. Its strategy charts and hand engine live in [`free-bet/extension/strategy.js`](free-bet/extension/strategy.js), which the trainer and the Chrome extension both load. Run `node free-bet/tests.cjs` for the 200-case strategy regression, the engine checks, and the extension's tests. Source assumptions and remaining validation are documented in [`free-bet/STRATEGY.md`](free-bet/STRATEGY.md).

### Chrome extension (prototype, PRD F9)

[`free-bet/extension/`](free-bet/extension/) is a Manifest V3 extension, Blackjack Strategy Advisor, that opens in Chrome's side panel beside an online table. Type your two cards and the dealer's upcard, and it shows the basic-strategy play. A switch at the top of the panel, or the G key, picks the game:

- **Free Bet**: Free Bet Blackjack. The panel says whether a double or split is free. It reads the same `strategy.js` as the trainer, and a test plays thousands of trainer rounds through the panel to check that the two agree on every decision.
- **Blackjack**: regular blackjack, where every double and split costs a bet equal to your first.

Each round keeps the game it was played in. Switching mid-round regrades that round's answers; switching after a round ends starts a new one, and Backspace brings the old round back.

To try it online without installing anything, open the
[panel preview](https://ttakita-su.github.io/ist300-sandbox/free-bet/extension/sidepanel.html) or the
[extension emulator](https://ttakita-su.github.io/ist300-sandbox/free-bet/emulator/).

#### Installing from GitHub

The extension isn't on the Chrome Web Store, so it's installed from this repository in Developer mode:

1. On the [repository page](https://github.com/ttakita-su/ist300-sandbox), click the green **Code** button, then **Download ZIP**.
2. Unzip the download. The extension is in `ist300-sandbox-main/free-bet/extension`.
3. In Chrome, go to `chrome://extensions` and turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `extension` folder (the one containing `manifest.json`).
5. Click the puzzle-piece icon in the toolbar and pin **Blackjack Strategy Advisor**. Click its icon, or press ⌘⇧Y / Ctrl+Shift+Y, to open the side panel.

Keep the unzipped folder: Chrome loads the extension from it, so deleting or moving it removes the extension. Updates aren't automatic. To get a newer version, download the ZIP again, replace the folder, and click the reload icon on the extension's card in `chrome://extensions`. Chrome may warn about developer-mode extensions; that's expected for anything installed this way.

Type every card you're dealt: your two cards, the dealer's upcard, then each card you draw. A card you type means you followed the last answer; press H, S, D or P first when you did something else. U (or the dealer row) enters the dealer's card at any point, Backspace undoes, N starts a new round, and G switches games. Looked-up hands are kept in the panel's History tab, each tagged with its game.

The extension asks only for the `sidePanel` and `storage` permissions. It has no access to web pages, makes no network requests, and keeps hands in `chrome.storage.local` on the device. The panel can also be opened as a plain page (`free-bet/extension/sidepanel.html`) for a quick look; it then stores hands in `localStorage`.

#### The regular blackjack chart

It assumes six decks, a dealer who hits soft 17 and peeks for blackjack, 3 to 2 blackjacks, doubling on any first two cards (after splits too), splits up to four hands with aces resplittable, and no surrender. The chart is the [Wizard of Odds 4–8 deck chart](https://wizardofodds.com/games/blackjack/strategy/4-decks/) for a dealer who hits soft 17, checked on 6 October 2026 three ways: against Wizard of Odds' own six-deck tables, against independent charts (Ken Smith's Blackjack Info engine and others), and against an exact six-deck calculation. All three agree on every cell. Where the chart's double isn't possible (three or more cards), the panel shows its printed fallback: hit, or stand for a soft 18 or 19. A pair that can't split because four hands are in play is played as its total, so this game never leaves a gap. The trainer page stays Free Bet only. Details are in [`free-bet/STRATEGY.md`](free-bet/STRATEGY.md).

## Closet Advisor: Rotation ([`closet-advisor/`](closet-advisor/))

A mobile-first prototype of an AI closet and shopping advisor: photograph what you own, confirm
what it is, get picks that go with it, keep a wishlist and compare retailer offers. The photo
pipeline and matching run in the browser against a fictional demo catalog (brands, retailers and
prices are made up and labeled as demo). Live at
[/closet-advisor/](https://ttakita-su.github.io/ist300-sandbox/closet-advisor/), in demo mode.

[Rotation Lite](closet-advisor/lite/) is the simpler version, and my capstone's MVP: no
account, add clothes by photo or online search, and build outfits.

Both have live features that need the small local Node server (see [How to run it](#how-to-run-it)):
paste a store's product link, search online stores by name (Bing), Rotation AI photo search
(Google Cloud Vision and/or Claude, or a free model in Ollama; only when you press its button),
and Rotation AI outfit ideas (Claude). GitHub Pages and `python3 -m http.server` can't run that
server, so there the live features say they need it, and everything else works in demo mode. How to run it, what is real, privacy, the
stores that block automated lookups, and troubleshooting are in
[`closet-advisor/README.md`](closet-advisor/README.md); the design contract is
[`closet-advisor/ARCHITECTURE.md`](closet-advisor/ARCHITECTURE.md). Run `npm test` in the
folder for the unit tests and `npm run test:e2e` for the browser checks (neither uses the
network).

## Sites

### Blackjack 101 ([`blackjack/`](blackjack/))

A four-page guide to the game of 21.

| Page | File | Live |
| --- | --- | --- |
| Home | [`blackjack/index.html`](blackjack/index.html) | [/blackjack/](https://ttakita-su.github.io/ist300-sandbox/blackjack/) |
| Rules | [`blackjack/rules.html`](blackjack/rules.html) | [/blackjack/rules.html](https://ttakita-su.github.io/ist300-sandbox/blackjack/rules.html) |
| Basic Strategy | [`blackjack/strategy.html`](blackjack/strategy.html) | [/blackjack/strategy.html](https://ttakita-su.github.io/ist300-sandbox/blackjack/strategy.html) |
| Glossary | [`blackjack/glossary.html`](blackjack/glossary.html) | [/blackjack/glossary.html](https://ttakita-su.github.io/ist300-sandbox/blackjack/glossary.html) |

All four share [`blackjack/style.css`](blackjack/style.css).

### Post-Credits ([`ist400-blogsite/`](ist400-blogsite/))

A movie and TV blog template for IST400: a featured review on a film strip, posters drawn in
CSS, a reviews archive filterable by movies, shows, and lists, and six sample posts. Pages share
[`ist400-blogsite/style.css`](ist400-blogsite/style.css). How to add a post is in
[`ist400-blogsite/README.md`](ist400-blogsite/README.md).
Live at [/ist400-blogsite/](https://ttakita-su.github.io/ist300-sandbox/ist400-blogsite/).

The Twisted Takes team blog now lives in the [ist444 repository](https://github.com/ttakita-su/ist444).

## Coursework ([`docs/`](docs/))

**Capstone: Rotation and Rotation Lite**

- [`docs/backlog.md`](docs/backlog.md) — the current backlog: stories with acceptance criteria,
  MoSCoW, the MVP slice, what was cut and why, and how the backlog changed.
- [`docs/test-plan.md`](docs/test-plan.md) — each MVP acceptance criterion beside its test.
- [`docs/decisions/`](docs/decisions/) — one record per decision that could have gone another
  way, from moving the capstone to Rotation to Rotation Lite and Rotation AI.
- [`closet-advisor/ARCHITECTURE.md`](closet-advisor/ARCHITECTURE.md) — Rotation's architecture
  and data contracts; [`closet-advisor/README.md`](closet-advisor/README.md) — operation,
  privacy and troubleshooting.
- [`closet-advisor/docs/`](closet-advisor/docs/) — the D08 (CRUD) and D09 (network) plans and
  reports, the inventory feature card and the production plan.

**Earlier project: the Free Bet Blackjack trainer** (finished; the capstone moved to Rotation on
15 October 2026, [decision 002](docs/decisions/002-capstone-moves-to-rotation.md))

- [`docs/lab3-backlog.md`](docs/lab3-backlog.md) — Lab 3 user-story backlog for the **Free Bet
  Blackjack Strategy Trainer**: 11 stories sorted MUST / SHOULD / COULD / WON'T, each with
  Given–When–Then acceptance criteria and a quote from user interviews as evidence. The MVP
  slice is rules-to-graded-drill; live table assist was cut to Won't based on interview
  evidence.
- [`PRD.md`](PRD.md) — product requirements document for the Free Bet trainer. It is
  also published as a web page at [`prd/index.html`](prd/index.html), live at
  [/prd/](https://ttakita-su.github.io/ist300-sandbox/prd/); edit both when the PRD changes.
- [`docs/03-architecture.md`](docs/03-architecture.md) — CP-M3 technical architecture for the
  **Free Bet trainer** MVP slice (F1–F4; S11, S1–S5): components traced to requirements, the
  stack compared against React + Firebase, a hop-by-hop trace of a graded decision (S3), test
  results, and every known gap between the PRD and the code.
- [`docs/design/architecture-map.md`](docs/design/architecture-map.md) — the architecture map
  as an ASCII diagram; every box names the story or PRD item it exists for.
- [`docs/decisions/001-stack.md`](docs/decisions/001-stack.md) — stack decision record: plain
  HTML/JS on GitHub Pages with `localStorage`, and what that choice costs.

Lab files are named by lab number so they sort in order.

## Running the other sites locally

Rotation runs as described in [How to run it](#how-to-run-it). To look at every site the way
GitHub Pages serves it (Rotation in demo mode), serve the folder rather than opening files
directly, so relative links behave as they do online:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then visit <http://localhost:8000>. Keep `--bind 127.0.0.1`: this server hands out every file in
the folder, including a `.env` with an API key, to anyone who can reach it.

## Publishing a change

```bash
git add .
git commit -m "Describe the change"
git push
```

GitHub Pages rebuilds automatically from `main`. Build status is visible under the repository's
**Actions** tab; if a change does not appear, do a hard refresh to clear the cached page.

## Conventions

- One folder per site, named for the site — the folder name becomes the URL.
- Each site's main page is `index.html`, so links can stay short.
- Shared styling lives in a `style.css` next to the pages that use it; single self-contained
  pages keep their styles inline.
- Internal links are relative to the current folder, which keeps each site movable.
- Commit messages: a subject that says what changed (`Area: what changed`) and a body that says
  why. Some of my early commits have one-letter messages; the history stays as it is, because it
  is the record of how the project went.
- [`.gitignore`](.gitignore) excludes every `.env` file except the templates,
  `.claude/settings.local.json` (machine-specific) and `.DS_Store`.

## Archive

- [`archive/hello.md`](archive/hello.md) — the original scratch file, kept as a record of the
  first successful push to this repository.
