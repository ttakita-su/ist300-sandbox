# CLAUDE.md

## Project context

This is Tomoyoshi Takita's sandbox for **IST300 — Prompts to Products** at Syracuse University. It contains several independent sites and coursework deliverables, rather than one application.

**The graded capstone is Rotation (`closet-advisor/`) and Rotation Lite (`closet-advisor/lite/`), the MVP.** Final submission is due 2026-12-11. `PRD.md`, `docs/lab3-backlog.md`, `docs/03-architecture.md` and `docs/decisions/001-stack.md` describe the earlier Free Bet trainer, which was finished before the capstone moved to Rotation on 2026-10-15 (`docs/decisions/002-capstone-moves-to-rotation.md`).

- Live site: https://ttakita-su.github.io/ist300-sandbox/
- GitHub Pages serves the repository root from `main`; pushing to `main` publishes changes.
- The existing stack is plain HTML, CSS, and JavaScript, with no build step. Preserve this approach unless a requested change calls for a different stack.
- There is no root `package.json`. Rotation has its own package in `closet-advisor/` and an optional Node server; install it from the root with `npm ci --prefix closet-advisor`.

## Capstone rules

The grader clones the repo onto another computer, runs `cp .env.example .env` at the root, fills it in, and follows only the README's **How to run it**. Everything else in the grade comes from the repository's history.

- Keep that path working. A new environment variable, route, engine or setup step updates the root `.env.example`, README **How to run it**, `closet-advisor/README.md`, `closet-advisor/ARCHITECTURE.md` §2.1 and this file in the same commit. (`ROTATION_PUBLIC_URL`, the hourly caps, the Google+Claude engine and the Cloud Run files once shipped with no docs, and the grader's first step failed.)
- Stories and acceptance criteria live in `docs/backlog.md` (ids `B#` both apps, `L#` Lite, `R#` full Rotation, `W#` won't). Each MVP criterion maps to a test in `docs/test-plan.md`. When a story changes, change it there and commit that change on its own, with the reason in the message. Cut stories move to WON'T with why; never delete them.
- A decision that could have gone another way (a provider, a pivot, a cut, a design I rejected) gets a record in `docs/decisions/NNN-*.md` in the format of 001, with who decided and what was rejected, and a row in `docs/decisions/README.md`.
- Commit messages: subject `Area: what changed`, then a body that says why. No one-letter messages (about a third of the early history has them). A revert says why. Never squash, amend a pushed commit, rebase or force-push: the history is graded evidence.
- Ask before pushing, deploying (`gcloud run deploy`), creating API keys, or changing Secret Manager or Cloud Run settings.
- Never read, print or commit any `.env`; `closet-advisor/.env` holds real keys. Verify with the fixture tests and fake engines, not by spending live keys.

### What I had to correct, so do it this way

- Make the smallest change that does what I asked. Asked for a way to close the Rotation AI outfits panel, the agent redesigned the whole panel; I had it reverted and asked for just an ✕ (`7509b47` → `521a251` → `33116f3`).
- When I name exact items or a specific service, use them: store photos of the exact Demo fit items (not licensed lookalikes), Claude Haiku for outfits and labels, Google Cloud Vision for reverse image search. Offer a substitute only when the real one can't work, and say why.
- Photo search looks for the exact item first, like Google Lens; labeling and then searching for the label is only the fallback (`8ff41e9`, decision 007).
- Keep the hourly caps I set (60 by default) instead of lowering them to save money; tell me the cost instead.

## Repository map

| Path | Purpose |
| --- | --- |
| `index.html` | Landing page linking to the sites |
| `.env.example` | Rotation's settings template (the grader copies it to `.env`) |
| `closet-advisor/` | Rotation, the capstone: closet and shopping prototype, Node server, tests; `lite/` is Rotation Lite |
| `docs/backlog.md`, `docs/test-plan.md`, `docs/decisions/` | Capstone backlog, test plan and decision records |
| `portfolio/` | My projects page; `portfolio/poster/` is Rotation Lite's animated TV poster |
| `free-bet/` | Free Bet Blackjack trainer, its Chrome extension (`extension/`) and emulator (finished) |
| `PRD.md`, `prd/index.html` | Free Bet product requirements in Markdown and published HTML |
| `blackjack/`, `ist400-blogsite/` | Blackjack 101; the Post-Credits blog template |
| `docs/superpowers/` | Specs and plans written with agents (the 2026-11-05 photo-search spec) |
| `archive/` | Historical scratch files |

`AGENTS.md` points other agents to this file. The Twisted Takes team blog moved to the separate `ist444` repository.

## Local commands

From the repository root:

```sh
cp .env.example .env              # once; fill in ANTHROPIC_API_KEY (GOOGLE_VISION_API_KEY optional)
npm ci --prefix closet-advisor    # the Anthropic SDK and Playwright

# Serve every site in demo mode. --bind keeps it off the network: this server serves every
# file, including .env and closet-advisor/.env.
python3 -m http.server 8000 --bind 127.0.0.1

node free-bet/tests.cjs           # Free Bet strategy, engine, parity and extension tests
```

In `closet-advisor/`:

```sh
npm start          # Node 24+; serves Rotation and /lite/ plus the live API on 127.0.0.1:8130-8139
npm run serve      # Static demo server only
npm test           # Unit and integration tests; no install, key or network
npm run test:e2e   # 7 Playwright suites (needs npx playwright install chromium once)
npm run eval       # Synthetic matching evaluation; rewrites docs/evaluation.md
```

`npm start -- --port 8140` picks another port. The Anthropic SDK is needed for Claude photo naming and Rotation AI outfits.

## General editing conventions

- Keep each site's entry point as `index.html` within its own folder. Folder names are public URL paths. Use relative links so sites work beneath `/ist300-sandbox/`.
- Follow the affected site's existing organization and visual style. Preserve responsive layouts, semantic HTML, labeled controls, keyboard access, visible focus and reduced-motion support.
- Update the root landing page and README when adding a site or changing navigation.
- Never commit real credentials, local environment files, dependency directories, or `.claude/settings.local.json`.

## Free Bet trainer and extension (finished)

Read `free-bet/STRATEGY.md` before changing rules, charts, payouts or recommendations. `free-bet/extension/strategy.js` is the one strategy source for the trainer and the side panel and must keep loading as a classic script in both. Unsupported Free Bet states return a gap (`null`); never invent a play. Keep `freebet.history.v1` and `freebet.primer.v1` compatible. The extension asks only for `sidePanel` and `storage` and makes no network requests. Run `node free-bet/tests.cjs`, and check UI changes with the unpacked extension in Chrome.

## Rotation (`closet-advisor/`)

Read [closet-advisor/README.md](closet-advisor/README.md) for operation and [closet-advisor/ARCHITECTURE.md](closet-advisor/ARCHITECTURE.md) for data contracts and design conventions. [closet-advisor/docs/PLAN.md](closet-advisor/docs/PLAN.md) and `docs/production.env.example` describe a production build that was never made.

### Boundaries

- `js/app.js` bootstraps the full app; `js/lib/router.js` provides hash routing; `js/screens/index.js` registers screens. Screens call `api` from `js/client.js`; the in-tab API is `js/server/api.js`, operations are in `js/server/ops/`, policy in `js/server/policy.js`, persistence in `js/server/db.js`. Its browser "server" and demo accounts are not a security boundary.
- `js/engine/` holds matching, recommendation, image and outfit-suggestion logic. Keep it Node-compatible and use provider adapters for browser-only work.
- `backend/` is the Node-only server. Browser code reaches it through same-origin `./api/*` requests in `js/server/providers/web.browser.js`; never import backend modules into browser code.
- `npm start` reads the environment, then `closet-advisor/.env`, then the root `.env` (first value wins; `loadEnvFiles` in `backend/server.mjs`). An empty `HOST` is 127.0.0.1.
- Photo engines (`photoVisionFrom`): `GOOGLE_VISION_API_KEY` with `ANTHROPIC_API_KEY` is `google-claude` (Google's matching pages lead, Claude names the item); Google alone is `google`; Anthropic alone is `claude` (Claude names it, then Bing is searched); `OLLAMA_PHOTO_MODEL` alone is `local`; none falls back to Bing visual search, which requires browser verification. Never route around that verification. The photo model defaults to `claude-haiku-5-5`, as I chose (`ANTHROPIC_PHOTO_MODEL` changes it).
- Rotation AI outfits (`backend/claude-outfits.mjs`, `POST /api/outfits`) exist only with `ANTHROPIC_API_KEY`: they send item id, name, kind and color, never photos, and the server drops anything not in the closet.
- Hourly caps: `ROTATION_PHOTOS_PER_HOUR` and `ROTATION_OUTFITS_PER_HOUR` (1–1000, default 60). `ROTATION_PUBLIC_URL` adds one https address (a tunnel or Cloud Run). The `Dockerfile` is for Cloud Run with keys from Secret Manager; from Google's data centers Bing returns no shopping pictures, so demos run on the laptop with a Cloudflare tunnel.
- GitHub Pages and static servers serve `api/status.json` with `live: false`; then the live features say they need `npm start`.

### Rotation Lite (`lite/`)

- `lite/js/app.js` (routes), `model.js` (pure rules, tested in `tests/unit/lite.test.mjs`), `store.js` (IndexedDB `rotation-lite` with its own `DB_VERSION`, memory fallback), `media.js`, `demo.js` (the Demo fit, flag `rotation-lite.example.v1`), `screens/`. Browser checks: `tests/e2e/lite.mjs`, with fake engines and blocked network.
- No account and no catalog; three tabs. Rotation AI is the first choice after a photo when a photo engine exists; exact mode (header `X-Rotation-Photo-Mode: exact`) shows only Google's matching pages and falls back to a name search marked `similar`. When the store search fails after naming, the label is kept.

### Implementation conventions

- Use vanilla ES modules with explicit `.js` import extensions and JSDoc on exported functions.
- Render with the escaping `html` template in `js/lib/html.js`; reserve `raw()` for trusted generated markup. Pass `href` and `src` values through `safeUrl()`. Text fields use the server's own limits (`js/ui/limits.js`).
- Money uses integer minor units and an ISO currency; format it with the shared helpers. Record times as ISO strings and use injected `ctx.now()` in server operations. Unknown values stay `null`; sizes always include their size system.
- Reuse `css/tokens.css`, `css/components.css`, and `js/ui/`. Preserve the Archivo typography, indigo ink, signal-orange accent, label strips, both themes, and mobile touch targets.
- Keep fictional catalog data and demo offers labeled. Real store results become user-confirmed custom items; a seen store price is neither a paid price nor a verified offer.
- A photo leaves the device only when the person presses Rotation AI or the photo search button, and item names only for Search online or Make outfits for me. When a data flow changes, update every claim about it in the same commit: Lite's add screen, the README Privacy section and `portfolio/index.html`.
- Preserve ownership checks, stylist redaction, image provenance, export and deletion, backend URL/address checks, request-origin checks, limits and static-file allowlists. Exercise live lookup changes with fixture upstreams, not real stores.
- Bump the right `DB_VERSION` (`js/server/db.js` or `lite/js/store.js`) when adding IndexedDB stores or indexes, and keep existing data.
- The HTTPS app registers `sw.js`; investigate service-worker caches when published changes appear stale. API responses stay outside that cache.

### Validation

Use `npm test` for data, engine, API and backend changes and `npm run test:e2e` for routes, photo flows, web-product flows and Lite. Default tests use local fixtures; `npm run test:e2e -- --ocr` also downloads the optional OCR assets. Synthetic evaluation results don't establish accuracy on real photos, and `npm run eval` changes a tracked report.

## Coursework and documentation

- Capstone: `docs/backlog.md`, `docs/test-plan.md`, `docs/decisions/` and Rotation's own docs. Keep them true to the code.
- Free Bet: keep `PRD.md` and `prd/index.html` synchronized; `docs/lab3-backlog.md` uses `S#`/`W#` and the PRD `F#`.
- Describe implemented behavior separately from proposals. Do not claim interviews, independent audits, browser checks, deployments, or test runs that did not occur.
- For Post-Credits posts, follow `ist400-blogsite/README.md`.

## Before finishing

Run the relevant checks and inspect the diff. For static-page changes, serve the site and check the affected links, layout and interactions at phone and desktop sizes. For documentation-only work, check referenced paths and `git diff --check`. When setup changes, follow README **How to run it** in a fresh clone. State any checks that could not be run. Treat a push to `main` as publishing to the live site.
