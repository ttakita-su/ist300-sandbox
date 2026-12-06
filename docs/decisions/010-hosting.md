# 010: Hosting a live demo: my laptop, then Google Cloud Run, then back to the laptop

**Date:** 2026-12-01 to 2026-12-04 · **Commits:** `465bdd5`, `1b99094`, `d193963`

**Context:** I wanted people to use the live features from a QR code: "i want to be able to use the search features and the API labeling and the reverse image serch feactures with just someone scanning the QR code. can this be done?" (2026-12-01).

**Decision:**
1. The server can answer at one public https address (`ROTATION_PUBLIC_URL`), shared from my laptop through a Cloudflare tunnel (`465bdd5`). The agent recommended cutting photo searches to 20 an hour; I answered "Yes, keep 60 an hour".
2. Deployed to Google Cloud Run so my laptop wasn't needed (`1b99094`, 2026-12-03; keys in Secret Manager): "i want to host the sever so i dont need my laptop to host it everytime".
3. Back to the laptop the same day: "the google cloud dont work for images. lets just host on this laptop for now". From Google's data centers, Bing returned no shopping pictures. The agent's unfinished change to connect the GitHub Pages copy to Cloud Run was discarded.
4. For poster day (2026-12-04), the hourly caps became settings (`ROTATION_PHOTOS_PER_HOUR`, `ROTATION_OUTFITS_PER_HOUR`, `d193963`) and ran at 300 for two hours.

**Why not the alternative:** Cloud Run is always on, but search without pictures isn't the product. The laptop gives full results whenever I'm presenting.

**What it costs:** A laptop link lasts only while my computer runs it, and the QR codes change each time. The Cloud Run copy (the portfolio's link) works any time, but its online search has no pictures. Anyone with a live link can spend my API keys up to the hourly caps. The final grading has no deployment: the grader runs it from the README.

**What would change my mind:** A search source that works from a data center, which would make Cloud Run the one demo link.

**Who decided:** I did.
