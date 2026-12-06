# 005: Reverse image search with Google Cloud Vision, together with Claude

**Date:** 2026-11-21 to 2026-12-01 · **Commits:** `37c291a` (Google Cloud Vision), `e9f9774` (Google and Claude together)

**Context:** Claude names an item well, but a name search finds similar products, not necessarily the one in the photo. I asked "can it do revese image serch insted?" (2026-11-21) and chose Google Cloud Vision when offered it.

**Decision:** When `GOOGLE_VISION_API_KEY` is set, Google Cloud Vision's web detection finds pages that show the same item (`backend/google-vision.mjs`). With an Anthropic key too, both look at the photo: Google's matching pages lead the results and Claude names the item (`backend/combined-vision.mjs`, engine `google-claude`). In my words: "use haiku to label the clothes and use google vison to revser image serch and give results. guide me on how to get the api keys" (2026-12-01).

**Why not the alternative:** Claude alone only finds lookalikes through a name search. Scraping Google Lens or Google Search is against Google's terms, so the documented, keyed Cloud Vision API is the legitimate way to search by image.

**What it costs:** A Google Cloud project with billing turned on, even for the free allowance. My key returned 403 PERMISSION_DENIED on 2026-12-03 because the Cloud Vision API wasn't enabled on its project; Rotation then falls back to Claude's name search. The grader's README marks this key as optional.

**What would change my mind:** If Cloud Vision's matches are rarely store pages, a name search alone is simpler.

**Who decided:** I did.
