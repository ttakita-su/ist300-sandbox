# Rotation and Rotation Lite — backlog

**Product:** Rotation Lite, a closet app on your phone, and Rotation, the fuller closet and shopping prototype it grew out of (`closet-advisor/`)
**Who it's for:** someone who wants to keep track of the clothes they own and put outfits together from them, on their phone, without signing up for anything
**Owner:** Tomoyoshi Takita · **Course:** IST300 — Prompts to Products · **Last updated:** 2026-12-05

This backlog replaced the Free Bet trainer's Lab 3 backlog ([`lab3-backlog.md`](lab3-backlog.md)) when my capstone moved to Rotation on 2026-10-15 ([decision 002](decisions/002-capstone-moves-to-rotation.md)). Until the final submission, Rotation's stories lived in its feature card, the D08 plans and the photo-search spec; I wrote this file on 2026-12-05 from those documents, the commits and my session logs. The dates in [How this backlog changed](#how-this-backlog-changed) are when each change happened in the product. From now on each change to a story is made here and committed on its own, with the reason in the commit message.

Story ids: **B** both apps, **L** Rotation Lite, **R** full Rotation, **W** won't. Each MVP acceptance criterion is matched to its test in [`test-plan.md`](test-plan.md).

## MVP slice

Rotation Lite, end to end, in demo order: **B1 → L1 → L9 → L2 → L3 → L4 → L5 → L7 → L10**.
Start the server, open Lite with no account, see the Demo fit, add an item from a photo, find it after a reload and filter, edit and delete an item, build outfits, let Rotation AI label a photo, and let Rotation AI suggest outfits. L7 and L10 need an Anthropic API key; everything else needs no key and no internet.

---

## MUST

### B1 — Start the app with one command

**Story.** As someone running Rotation from a fresh clone, I want one command to serve Rotation and Rotation Lite on my own computer, so that I can try both without exposing my files or keys.

**Acceptance criteria**
- Given Node 24 and `.env` copied from the root `.env.example`, when I run `npm start` in `closet-advisor/`, then it listens on 127.0.0.1 port 8130 (or the next free port up to 8139) and prints the addresses of Rotation and Rotation Lite.
- Given values in the real environment, `closet-advisor/.env` and the root `.env`, when it starts, then the environment wins, then `closet-advisor/.env`, then the root `.env`; an empty line never hides a value in the other file.
- Given an empty `HOST`, when it starts, then it listens on 127.0.0.1 only, never every network interface.
- Given no keys, when it starts, then the log names each way to turn on photo search and outfits and the file to put the key in, and `/api/status.json` reports no photo engine and no outfits.
- Given any request outside the app's own files (such as `/.env`), then it answers 404; an `/api` request from another site is refused.
- Given `ROTATION_PHOTOS_PER_HOUR` or `ROTATION_OUTFITS_PER_HOUR` from 1 to 1000, then that is the hourly cap, and messages show it; otherwise the cap is 60.

**Needs:** nothing (no key, no internet). · **Decisions:** [010](decisions/010-hosting.md)

### L1 — Open Rotation Lite with no account

**Story.** As someone who just wants to track my clothes, I want Lite to open straight to my closet with no sign-in, so that I can start right away and my closet stays in my browser.

**Acceptance criteria**
- Given I open `/lite/`, when it loads, then I see My closet with exactly three tabs: Closet, Add clothes, Outfits, and nothing from the full app (no sign in, Discover, wishlist or catalog).
- Given an address that isn't a page, or a broken one, when I open it, then "This page doesn't exist" shows with a way back to the closet.
- Given a browser that blocks storage, when the closet shows, then it warns that nothing will be kept, and the Your data box says the same.

**Needs:** nothing; also works on a static server. · **Decisions:** [006](decisions/006-rotation-lite.md)

### L9 — A Demo fit on the first visit

**Story.** As a first-time visitor (for example from a QR code), I want an empty closet to start with a labeled example outfit, so that I see what Lite does before I add my own clothes.

**Acceptance criteria**
- Given a browser that has never opened Lite, when the empty closet opens, then three example items (Supreme Box Logo hoodie, Levi's 501 jeans, Air Jordan 1 "UNC") appear with pictures, with a "Demo fit" outfit and a note that they are examples.
- Given an example item, when I open it, then it says it was added "as an example" and credits its picture.
- Given the example was added, when I reload, then it is not added twice.
- Given **Remove the examples**, then the examples and the untouched Demo fit are deleted and never come back in that browser; an outfit I changed to use my own items stays.
- Given slow pictures, then the closet shows at once and the example appears when they arrive; if a picture can't be downloaded, nothing is added and a later visit tries again.
- Given a closet that already has items, then the example is never added.

**Needs:** nothing. · **Decisions:** [008](decisions/008-demo-fit-store-photos.md)

### L2 — Add clothes from a photo and name it myself

**Story.** As a closet owner, I want to take or choose a photo of something I own and give it a name, kind and color, so that it is in my closet without needing any online service.

**Acceptance criteria**
- Given **Add clothes > Take a photo**, when I choose an image, then it is checked by its contents and kept as a JPEG of at most 1600 px without its location data, and a form asks for Name, Kind and an optional Color.
- Given no name or no kind, when I press Save, then each field shows an error and nothing is saved.
- Given a name over 80 characters, an unknown kind or an unknown color, then the name and kind are refused and an unknown color is left empty.
- Given a valid name and kind, when I save, then I am back in the closet and the item shows its name, kind and color.
- Given a file that isn't an image, then a message says the photo can't be used.
- Given no photo engine (no key) or no server at all, then the form shows straight away and the card doesn't promise a photo search.

**Needs:** nothing. · **Decisions:** [003](decisions/003-photo-add-by-reverse-image-search.md), [006](decisions/006-rotation-lite.md)

### L3 — See my closet, keep it across reloads, filter by kind

**Story.** As a closet owner, I want to see every item, filter by kind and find everything still there after a reload, so that the app matches my real closet.

**Acceptance criteria**
- Given an empty closet (examples removed), when I open it, then "Your closet is empty" shows with the ways to add clothes.
- Given saved items, when I reload, then they are all still there with their pictures.
- Given items of more than one kind, when I tap a kind such as Shoes, then only that kind shows, with counts; All shows everything again.
- Given a 360 px wide phone, then no Lite screen scrolls sideways.

**Needs:** nothing.

### L4 — View, edit and delete an item

**Story.** As a closet owner, I want to open an item, fix its name, kind or color, or delete it, so that my closet stays accurate.

**Acceptance criteria**
- Given an item, when I open it, then I see its kind, color, when and how it was added, any picture credit, and any store link (which opens in a new tab).
- Given Edit, when I change the name and save, then the item shows the new name; a blank name or no kind shows field errors and changes nothing.
- Given an item that is in an outfit, when I delete it, then the confirmation says it will be taken out of that outfit, and confirming does that; an outfit left with one item says so.
- Given an item that doesn't exist, when I open its address, then "This item isn't in your closet" shows with a way back.

**Needs:** nothing.

### L5 — Make, edit and delete outfits

**Story.** As a closet owner, I want to name an outfit and pick two to twelve items, so that I can save combinations I like to wear.

**Acceptance criteria**
- Given no outfits, when I open Outfits, then "No outfits yet" shows, with New outfit when I have two or more items.
- Given a name and only one item, when I save, then "Pick at least 2 items." shows and nothing is saved.
- Given two items picked, when I save, then the outfit page shows its name and both items, and it is in the list.
- Given more than 12 items, duplicates or unknown items, then more than 12 is refused and duplicates and unknown items are dropped; names stop at 60 characters.
- Given **Edit outfit**, then it starts with the outfit's name and items, and a new name and a swapped item are saved to the same outfit and kept after a reload.
- Given **Delete outfit**, then it asks first; Cancel keeps it; confirming deletes it, and its items stay in the closet.
- Given an outfit that doesn't exist, when I open it or its editor, then a not-found screen shows with a way back.

**Needs:** nothing.

### L7 — Rotation AI labels a photo and finds the best match

**Story.** As a closet owner, I want Rotation AI to name the item in my photo and show the best match online, so that the form fills itself and I only check it.

**Acceptance criteria**
- Given a photo engine on the server (an Anthropic key, a Google Cloud Vision key or Ollama), when I choose a photo, then **Label it with Rotation AI** is the first choice, the card says where the photo would go, and **Name it yourself instead** shows the form.
- Given I haven't pressed **Label it with Rotation AI**, then nothing is sent to the server, even after Name it yourself instead.
- Given I press it, then a loading screen shows its steps (photo ready, label, search, best match), and Cancel goes back to the choice.
- Given it finishes, then the label fills the name, the kind is worked out from the label or the best match, the best match shows, and anything I typed first wins over the label.
- Given **Use this match**, when I save, then the item keeps the store link and says it was added from my photo.
- Given it couldn't label the photo, then "Rotation AI couldn't label this photo" shows with Try again and the form.
- Given it labeled the photo but the store search failed, then the label still fills the form, the page says it couldn't search stores just now, and Try again searches again without sending the photo a second time. *(Rewritten 2026-12-05: before, the label was thrown away.)*
- Given a Google Cloud Vision key (optional), then it looks for the exact item, like Google Lens: only pages showing the same item, with their pictures, and **Keep the sharper picture** offered; with no exact page it says so and shows the closest items for the label.

**Needs:** `npm start`, `npm ci` and an Anthropic API key (or Google Cloud Vision, or Ollama); the best match also needs Bing or Google to answer. · **Decisions:** [003](decisions/003-photo-add-by-reverse-image-search.md), [004](decisions/004-claude-names-photos.md), [005](decisions/005-google-cloud-vision.md), [007](decisions/007-exact-match-photo-search.md)

### L10 — Rotation AI outfit ideas

**Story.** As a closet owner, I want Rotation AI to suggest outfits from my clothes, so that I get ideas I can save with one tap, without sending my photos anywhere.

**Acceptance criteria**
- Given an Anthropic key and at least two items, when I open Outfits, then a Rotation AI outfits panel says that only my items' names, kinds and colors are sent to Claude, never photos. Without the key the panel doesn't show.
- Given **Make outfits for me**, when Claude answers, then each idea shows a name, a reason and its items, and **Save outfit** adds it to my outfits.
- Given Claude's answer, then anything not in my closet is dropped on the server: made-up items, repeats, two items of one kind (except accessories), and outfits under 2 or over 6 items.
- Given a bad key, a rate limit, a refusal or the hourly cap, then "No outfits this time" gives the reason in a sentence and the button stays.
- Given the ✕, when I press it, then the panel closes and stays closed when I come back to Outfits, until Lite is opened again.

**Needs:** `npm start`, `npm ci` and an Anthropic API key. · **Decisions:** [009](decisions/009-rotation-ai-outfits.md)

---

## SHOULD

### L6 — Search online by name or store link

As a closet owner, I want to type what an item is or paste a store link, pick the right result and save it with the store's picture, so that I don't have to photograph everything.

- Given `npm start` and words, when I search, then Bing Shopping listings and store pages show; picking one fills the form, and saving keeps the store's picture and link.
- Given a store link (with or without `https://`), then that page is read and fills the form; a store that blocks lookups says so and is left alone for 30 minutes.
- Given a broken link (such as `https//nike.com`) or a reserved address (`.invalid`, `.test`), then it is explained instead of being searched as words.
- Given a static server or GitHub Pages, then Search online says it needs the local server.

**Needs:** `npm start` and the internet (Bing and store sites). Not in the MVP because results depend on sites I don't control. · **Decisions:** [006](decisions/006-rotation-lite.md)

### L11 — Download a copy or delete everything

As a closet owner, I want to download my closet and to wipe it, so that I control what my browser keeps.

- Given **Download a copy**, then a file `rotation-lite-YYYY-MM-DD.json` downloads with my items (photos included) and outfits.
- Given **Delete everything** and confirming, then every item, photo and outfit is deleted and the empty closet shows.

### R3 — Full Rotation: closet inventory (D08)

As someone organizing my clothes, sneakers and watches, I want to add, see, edit and remove the items I own, so that the closet in the app matches my real one. Acceptance checks AC1–AC8, N1–N2, C1–C4, R1–R4, U1–U3, D1–D2 and S1 are in [`closet-advisor/docs/feature-cards/closet-inventory.md`](../closet-advisor/docs/feature-cards/closet-inventory.md) and `tests/e2e/inventory.mjs`. *(2026-12-05: C3, C4, U3, R3, R4 and S1 added: names longer than the server keeps are refused instead of cut, missing pages lead back to their section, and blocked storage is said on Collection.)*

### R8 — Full Rotation: outfits (D08)

As a Rotation user, I can build an outfit from two or more of my items, see, edit and delete it, while its clothes stay in my closet. 37 checks (BR1–BR8, BC1–BC6, C3, BU1–BU11, BD1–BD6, X1–X6) in `tests/e2e/outfits.mjs`; plan and report in `closet-advisor/docs/D08_CRUD_*.md`.

### R1 — Full Rotation: demo accounts, sign-up and sign-in

As a visitor, I want to try a demo account or make my own, so that I can use Rotation as a shopper, stylist or admin. Five demo accounts sign in with one tap; signed-out visitors to any page are sent to sign in and land where they were going; stylists and admins are sent to their own home.

### R15 — Full Rotation: export my data, delete my account

As a shopper, I want to download everything Rotation holds about me and delete my account, so that I control my data. Deleting needs DELETE typed exactly; a demo account is reset instead.

---

## COULD

- **L8 — Keep the sharper store picture.** When Rotation AI's match has a picture, keep it instead of my photo (on by default, downloaded once). Built 2026-12-03 with exact-match search ([007](decisions/007-exact-match-photo-search.md)).
- **L12 — Lite's own logo** in the tab, the top bar and the empty closet (2026-12-03).
- **R2 — Onboarding survey and preferences** (full Rotation).
- **R4 — On-device photo matching** against the demo catalog (full Rotation).
- **R5 — Photo search online or Label it myself** (full Rotation; [003](decisions/003-photo-add-by-reverse-image-search.md)).
- **R6, R7 — Paste a product link; search online stores by name** (full Rotation).
- **R9 — Suggested outfits from my own items**, rule-based, no AI (full Rotation, 2026-10-29).
- **R10–R14 — Wishlist and Help me choose, Discover recommendations, offers, stylist sharing, admin console** (full Rotation, on fictional demo data).

---

## WON'T (cut or not built, and why)

- **W1 — Login, Discover, the wishlist, "I want it" and the demo catalog in Rotation Lite.** Cut on 2026-12-01 to make the app "much more easy to understand" ([006](decisions/006-rotation-lite.md)). They remain in full Rotation.
- **W2 — A Rotation AI outfits panel that folds away into swipe cards.** Built by the agent and reverted on 2026-12-03; I asked only for an ✕ to close it ([009](decisions/009-rotation-ai-outfits.md)).
- **W3 — AI attribute tagging of photos.** Proposed 2026-11-05, replaced the same day by reverse image search with a manual label ([003](decisions/003-photo-add-by-reverse-image-search.md)).
- **W4 — A native iPhone app with on-phone store search.** Asked for on 2026-10-29 ("lets make it a app that works on iphones"); the design work stopped at the usage limit and nothing was built. Lite on the phone's browser covers the need.
- **W5 — Google Lens through a scraping API (SerpApi) or Gemini grounding.** Tried and dropped on 2026-12-01 before any code; the documented Cloud Vision API is used instead ([007](decisions/007-exact-match-photo-search.md)).
- **W6 — The production build: Next.js, Supabase accounts and storage, real affiliate offers.** Planned in `closet-advisor/docs/PLAN.md` on 2026-10-14 and never built; the course needs a working prototype, and real offers need affiliate approvals.
- **W7 — Loading a downloaded Lite copy back, or syncing across devices.** Not built; it needs an import screen, and sync needs accounts.
- **W8 — A Cloud Run copy as the main demo.** Deployed 2026-12-03, but online search there has no pictures, so the laptop is used to present ([010](decisions/010-hosting.md)). The course grades from the README, with no deployment.

---

## How this backlog changed

| Date | Change | Why | Commits |
| --- | --- | --- | --- |
| 2026-09-17 | Lab 3 backlog for the Free Bet trainer: 11 stories; live table assistance cut to Won't | Interview evidence ([`lab3-backlog.md`](lab3-backlog.md)) | `46bcebb` |
| 2026-10-15 | **Pivot:** the capstone moves to Rotation; Free Bet's backlog and PRD stop changing | "was finished wanted to do more projects" ([002](decisions/002-capstone-moves-to-rotation.md)) | `19e68e8` |
| 2026-10-26 | Added R8, outfits CRUD (D08 option C) | "Lets do option C" | `35f1bcf` |
| 2026-10-28 | Added R3, closet inventory, with my own user actions and 8 acceptance checks; criteria added after review | D08 re-scoped to "Personal Closet Inventory" | `33ca042` |
| 2026-10-29 | Added R9, suggested outfits from my own items | "add a feature where a user can build outfits with shoes, shirt, pants, acsesorys. and save them" | `c563333` |
| 2026-10-29 | W4 native iPhone app: asked for, never built | Work stopped at the usage limit; the web app covers phones | — |
| 2026-11-05 | R5 rewritten: reverse image search with a manual label, replacing AI attribute tags (W3) | "if there is no match let them have an option to label it themselfs" ([003](decisions/003-photo-add-by-reverse-image-search.md)) | `84e9d9c` |
| 2026-11-19 | R5's search changed to Claude naming the item, with Ollama as the free fallback | Bing visual search blocked; "can i use an API key to get the items names insted" ([004](decisions/004-claude-names-photos.md)) | `271b186` |
| 2026-11-19 | Collection became the home tab; Outfits got its own tab | "lets make the collection tab the main part of the app", "make outfits its own secton" | `271b186`, `e47e0ae` |
| 2026-11-30 | R5 gains Google Cloud Vision reverse image search; demo accounts start empty | "can it do revese image serch insted?"; "lets turn off the sample items" ([005](decisions/005-google-cloud-vision.md)) | `37c291a` |
| 2026-12-01 | **Pivot:** Rotation Lite (L1–L6, L11) becomes the MVP; login, Discover, wishlist, "I want it" and the catalog cut from it (W1) | "make it much more easy to understand" ([006](decisions/006-rotation-lite.md)) | `4c43c75` |
| 2026-12-01 | Added L7, Rotation AI as the first choice after a photo, with a loading screen of steps | "make the first option the Rotaion ai feaure" | `61f8fe9` |
| 2026-12-01 | W5: SerpApi and Gemini grounding tried and dropped | Third-party scraping; the free tier refused grounding ([007](decisions/007-exact-match-photo-search.md)) | — |
| 2026-12-03 | L7 rewritten: exact-match search like Google Lens; added L8 keep the sharper picture | "dont make it so that it labels the images than serches the item" ([007](decisions/007-exact-match-photo-search.md)) | `8ff41e9`, `fda595b` |
| 2026-12-03 | Added L9, the Demo fit | "lets put up a demo fit" ([008](decisions/008-demo-fit-store-photos.md)) | `d464fe2` |
| 2026-12-03 | Added L10, Rotation AI outfits; the fold-away panel cut (W2) for an ✕ | "use haiku an create a rotation AI outfit genarator"; "reverte that Rotaion ai change. just make an x" ([009](decisions/009-rotation-ai-outfits.md)) | `1a61b67`, `521a251`, `33116f3` |
| 2026-12-03 | W8: Cloud Run copy deployed, then not used to present | "the google cloud dont work for images" ([010](decisions/010-hosting.md)) | `1b99094` |
| 2026-12-05 | B1 rewritten for the grader's clean clone (root `.env.example`, empty HOST is local); L7's search-failure criterion rewritten; edge-case criteria added to L1, L2, L5, L6 and R3 | A fresh-clone and browser audit found the gaps | `fdd7fa8`, `2f954e5`, `d9883e7` |
