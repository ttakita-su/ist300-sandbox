# Test plan — Rotation and Rotation Lite

Every acceptance criterion in the MVP slice of [`backlog.md`](backlog.md), beside the test that checks it, then what isn't covered and why. The tests were written from the acceptance criteria: each one fails if the behavior it names breaks.

## How to run them

From `closet-advisor/`:

| Command | What it runs | Needs |
| --- | --- | --- |
| `npm test` | 393 unit and integration tests in `tests/unit/` (Node's test runner), about 5 s | Node 24; no install, key or network |
| `npm run test:e2e` | 7 browser suites in Chromium, about 2 minutes: smoke (every route as each role), photo pipeline, web lookups, photo search, closet inventory (26 checks), outfits (37 checks), Rotation Lite | `npm ci` and `npx playwright install chromium` once |
| `node tests/e2e/lite.mjs` | Rotation Lite's browser suite alone | as above |

No test calls a real store, Bing, Google or Anthropic. The browser suites run the real server in-process with fixture stores and fake Claude, Google and outfit engines, and block every request to any other host. Results on 2026-12-06: 393 of 393 unit tests passed, and all 7 browser suites passed.

In the tables, `lite.mjs` means `tests/e2e/lite.mjs` and the quoted text is the comment that starts that section of the test; unit tests are named `file › test name`.

## B1 — Start the app with one command

| Acceptance criterion | Test |
| --- | --- |
| Listens on 127.0.0.1:8130 or the next free port; prints both addresses | `backend-startup.test.mjs › B1 which port: an empty PORT is 8130 with its fallbacks, …`; `backend-server.test.mjs › the port: a busy one falls back to the next free port only when fallbacks are allowed` |
| Environment, then `closet-advisor/.env`, then the root `.env` | `backend-startup.test.mjs › B1 .env files: the environment wins, then closet-advisor/.env, then the root .env; …`, `› B1 npm start reads closet-advisor/.env first, then the .env at the repo root`, `› B1 .env files: a missing one is skipped quietly; …` |
| The root `.env.example` lists every variable the server reads, all empty | `backend-startup.test.mjs › B1 cp .env.example .env at the repo root: every variable the server reads, all empty, …` |
| An empty HOST is 127.0.0.1 | `backend-startup.test.mjs › B1 where npm start listens: an empty HOST or --host means 127.0.0.1, never every interface` |
| With no keys, the log names every way to turn features on | `backend-startup.test.mjs › B1 the startup log with no keys names every way to turn on photo search and outfits, …` |
| Only the app's files are served; other sites' API requests are refused | `backend-server.test.mjs › serves only the app: allowlisted files with their types, everything else 404`, `› API requests need POST, X-Rotation: 1, our own Host and Origin, and not a cross-site fetch` |
| Hourly caps from the settings, shown in messages | `backend-server.test.mjs › hourly caps come from ROTATION_PHOTOS_PER_HOUR and ROTATION_OUTFITS_PER_HOUR, 1 to 1000, else 60`; `backend-startup.test.mjs › the startup log shows the hourly caps …`, `› a reached cap names the configured number: …` |

## L1 — Open Rotation Lite with no account

| Acceptance criterion | Test |
| --- | --- |
| Three tabs, nothing from the full app | `lite.mjs` "Only three tabs, and nothing from the full app's catalog, wishlist or discover." |
| Unknown or broken addresses say so, with a way back | `lite.mjs` "Not found: the deleted outfit and its editor, a missing item, an unknown route and a broken %-escape …" |
| Blocked storage: the closet and Your data both warn | `lite.mjs` "A browser that blocks storage: the closet warns, and the Your data box says the same thing …" |

## L9 — A Demo fit on the first visit

| Acceptance criterion | Test |
| --- | --- |
| Three example items with pictures and a Demo fit | `lite.mjs` "A first visit to an empty closet starts with the example Demo fit (on the static server too)" |
| "As an example" and a picture credit | `lite.test.mjs › the example outfit: valid items and outfit, pictures on disk and served, credits for every picture`; `lite.mjs` first-visit section |
| Not added twice on reload | `lite.mjs` "A reload doesn't add it twice." |
| Remove the examples: gone for good; an outfit made my own stays | `lite.mjs` "Removed for good: an empty closet after a reload stays empty."; `lite.test.mjs › Remove the examples keeps an outfit the person made their own, and deletes the untouched Demo fit` |
| Slow pictures don't hold up the closet; a failed picture adds nothing | `lite.mjs` "Slow pictures never hold up the first screen …"; `lite.test.mjs › addExampleOnce adds nothing when a picture cannot be downloaded, so a later visit can try again` |
| Never added to a closet with items | `lite.mjs` "A closet that already has items never gets the example." |

## L2 — Add clothes from a photo and name it myself

| Acceptance criterion | Test |
| --- | --- |
| Photo checked by content; form for name, kind and color | `lite.mjs` "Photo: field errors first, then a saved item."; `inventory.test.mjs › validateUploadBlob never trusts the declared type` |
| No name or kind: field errors, nothing saved | `lite.mjs` "Photo: field errors first, then a saved item." |
| Name over 80, unknown kind or color | `lite.test.mjs › checkItem: name and kind are required; color is optional and must be a known color` |
| Saved item shows name, kind and color | `lite.mjs` "Photo: field errors first, then a saved item." |
| Not an image: a message | `lite.mjs` "A non-image file is refused with a message." |
| No engine or no server: the form shows; no photo search promised | `lite.mjs` "The two ways to add. With no photo engine (no key), the photo card doesn't mention searching …", "Without the local server: search online says how to start it; photos still work." |

## L3 — See my closet, keep it, filter by kind

| Acceptance criterion | Test |
| --- | --- |
| Empty closet message | `lite.mjs` "Only three tabs, …" (empty state); "Removed for good: …" |
| Kept after a reload | `lite.mjs` "Kept after a reload." |
| Filter by kind with counts | `lite.mjs` "Filter by kind: one top, two shoes." |
| No sideways scroll at 360 px | `lite.mjs` `noSideScroll` checks on every screen |

## L4 — View, edit and delete an item

| Acceptance criterion | Test |
| --- | --- |
| Item facts and store link | `lite.mjs` "The item page: store link, then edit the name." |
| Edit the name; invalid edits refused | `lite.mjs` "The item page: store link, then edit the name."; `lite.test.mjs › checkItem: …` (rules) |
| Delete an item in an outfit: warned, taken out, one-item outfit flagged | `lite.mjs` "Deleting an item in an outfit takes it out of the outfit."; `lite.test.mjs › withoutItem takes an item out of every outfit that has it` |
| Missing item: not-found with a way back | `lite.mjs` "Not found: …" |

## L5 — Make, edit and delete outfits

| Acceptance criterion | Test |
| --- | --- |
| "No outfits yet" | `lite.mjs` "Removed for good: …" |
| One item: "Pick at least 2 items." | `lite.mjs` "Outfits: at least two items, then a saved outfit." |
| Two items: saved, shown and listed | `lite.mjs` "Outfits: at least two items, then a saved outfit." |
| Over 12, duplicates, unknown items; 60-character names | `lite.test.mjs › checkOutfit: a name and 2 to 12 existing items, duplicates and unknown ids dropped` |
| Edit outfit: new name and swapped item kept after reload | `lite.mjs` "Edit outfit: it starts with the outfit's name and items; …" |
| Delete outfit: asks first, Cancel keeps it, items stay | `lite.mjs` "Delete outfit: it asks first; Cancel keeps it; …" |
| Missing outfit or its editor: not-found | `lite.mjs` "Not found: the deleted outfit and its editor, …" |

## L7 — Rotation AI labels a photo and finds the best match

| Acceptance criterion | Test |
| --- | --- |
| First choice after a photo; says where the photo goes; Name it yourself instead | `lite.mjs` "Rotation AI: the first choice after a photo, …", "With a photo engine, the card says the photo leaves the browser only if Rotation AI is chosen.", "Name it yourself instead shows the form; then run Rotation AI anyway." |
| Nothing sent before the button | `lite.mjs` "Nothing is sent to /api/lens before Rotation AI is pressed, not even after Name it yourself." |
| Loading steps; Cancel | `lite.mjs` "Rotation AI: … a loading screen with steps, …", "Cancel during the loading screen returns to the choice." |
| Label fills the form, best match shows, my typing wins | `lite.mjs` "Try again with Bing back, after the person typed their own name: …"; `lite.test.mjs › formFromLabel turns Rotation AI label into the form: name, kind and color` |
| Couldn't label: message, Try again, form | `lite.mjs` "Naming fails: "Rotation AI couldn't label this photo", Try again, and the form …" |
| Labeled but search failed: label kept; Try again doesn't resend the photo | `lite.mjs` "Try again: Claude names it now, but Bing is down. The label is kept: …"; `backend-server.test.mjs › POST /api/lens with Claude: when Bing fails after Claude named it, the answer says so and a retry asks only Bing` |
| Google exact match with pictures; keep the sharper picture | `lite.mjs` "With Google, Rotation AI is a visual search: exact matches with their pictures, …", "Only the best match's picture: …"; `backend-server.test.mjs › POST /api/lens in exact mode (Rotation Lite): …` |
| Server: one photo per call, hourly cap | `backend-claude-vision.test.mjs › sends the photo once to Claude with a JSON-schema answer, …`, `› at most the hourly number of photos go to Claude, …` |

## L10 — Rotation AI outfit ideas

| Acceptance criterion | Test |
| --- | --- |
| The panel says what is sent; hidden without a key | `lite.mjs` "Rotation AI outfits: the panel on Outfits says what is sent, …"; `backend-server.test.mjs › POST /api/outfits: … without a key there is no route` |
| Ideas show, Save outfit adds one | `lite.mjs` "Rotation AI outfits: … makes an outfit from the closet, and Save outfit adds it to the list." |
| Server drops anything not in the closet | `backend-claude-outfits.test.mjs › outfits are checked against the closet: made-up ids, repeats, two of a kind and one-item outfits are dropped`, `› sends only ids, names, kinds and colors with a JSON-schema answer, …` |
| Failures: "No outfits this time" with the reason | `lite.mjs` "Rotation AI outfits that fail: "No outfits this time" …"; `backend-claude-outfits.test.mjs › failures become codes, …` |
| ✕ closes it and it stays closed | `lite.mjs` "Done: the ✕ closes the panel, and it stays closed on the way back to Outfits." |

## Not covered, and why

- **Real Claude and Google calls.** Every test uses a fake engine, so the suite is free, fast and the same every run. That means the tests can't show that Claude's labels or outfit ideas are good. Check by hand with a key (below).
- **Live Bing and store pages.** Fixture pages stand in for them. Real results change, and stores can block automated lookups, so Search online (L6) is a SHOULD, not in the MVP.
- **Safari and Firefox.** The browser suites run only in Chromium.
- **The phone camera picker.** Headless touch emulation is unreliable, so the suites choose files through the photo-library input.
- **The Cloud Run deployment.** Not part of the graded build; there is no deployment.
- **Full Rotation's Discover, wishlist compare, offers, stylist and admin screens** are only loaded by the smoke suite (no console errors); their rules are unit-tested.

## Manual check with a real Anthropic key

1. Put `ANTHROPIC_API_KEY` in `.env`, run `npm start`, and open `/lite/`. The terminal should say Rotation AI outfits are on and photo search is on.
2. **Add clothes > Take a photo**, choose a photo of a shoe or a shirt, and press **Label it with Rotation AI**. The form should fill with a sensible name and kind.
3. **Outfits > Make outfits for me** with the Demo fit's three items. One or more ideas should appear; save one.
