# 004: Name the item in a photo with Claude (an API key), keeping a free local model as a fallback

**Date:** 2026-11-05 to 2026-11-19 · **Commit:** `271b186`

**Context:** Bing visual search began requiring browser verification, so photo search stopped working: "the reverse image serch dose not work. can you get it to work" (2026-11-05). Rotation must never route around that verification.

**Decision:** A vision model names the item from the photo, and Bing web and shopping search look for that name. Claude does it when `ANTHROPIC_API_KEY` is set (`backend/claude-vision.mjs`), and a free vision model in Ollama on the same computer does it when `OLLAMA_PHOTO_MODEL` is set (`backend/local-vision.mjs`). The photo is sent only when the person presses the search button.

**Why not the alternative:** I first picked Claude vision (2026-11-05), then asked "is there a way to do this for free?" (2026-11-12), and the agent recommended the free Ollama model. A week later I went back to a paid key for quality and speed: "lets make this more Ai powered. can i use an API key to get the items names insted. would it make the app more efficent" (2026-11-19). Ollama stays as the free option.

**What it costs:** Each photo is billed to the key, so the server caps it (60 an hour by default; `ROTATION_PHOTOS_PER_HOUR`). The photo leaves the device when the button is pressed, and the screen says where it goes first. The 2026-11-05 spec had said "Do not introduce Anthropic, a new API key"; this decision replaced that line. I asked for Haiku to label the clothes on 2026-12-01 (decision 005) and set `ANTHROPIC_PHOTO_MODEL=claude-haiku-5-5` on my computer, but the code's default stayed `claude-opus-5-5` until 2026-12-06, when the final-submission review found the mismatch and the default became Haiku.

**What would change my mind:** A free search service that reliably finds products from photos.

**Who decided:** I did; the agent's recommendation (Ollama, free) became the fallback.
