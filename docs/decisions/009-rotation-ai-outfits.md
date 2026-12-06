# 009: Rotation AI outfits with Claude Haiku, closed with an ✕ rather than folded away

**Date:** 2026-12-03 · **Commits:** `1a61b67` (outfits), `7509b47` and its revert `521a251`, `33116f3` (the ✕)

**Context:** I asked for it: "use haiku an create a rotation AI outfit genarator that creates and matches outfits for you based on item type and color." (2026-12-03).

**Decision:** "Make outfits for me" on Lite's Outfits tab sends each item's id, name, kind and color (never photos) to Claude Haiku 5.5 (`backend/claude-outfits.mjs`, `POST /api/outfits`), asks for a JSON-schema answer, and drops anything that isn't in the closet: made-up ids, repeats, two items of one kind, outfits under 2 or over 6 items. Each idea can be saved as an outfit. It is on only when `ANTHROPIC_API_KEY` is set.

Then, on a phone, the panel took up the whole screen: "make it a little more mobile friendly the rotaion ai outfits takes up the whole screen. give an option to exit out". The agent redesigned the panel (`7509b47`): folded to one button by default, ideas as sideways-swipe cards. I had it reverted (`521a251`) and asked only for a close button: "reverte that Rotaion ai change. just make an x to close out when user is done" (`33116f3`).

**Why not the alternative:** Haiku is fast and cheap for a small JSON answer, and naming, kinds and colors are all it needs. The fold-away redesign changed more than I asked for; an ✕ was the smallest change that solved it.

**What it costs:** Each request is billed (capped at 60 an hour by default; `ROTATION_OUTFITS_PER_HOUR`). The reasons Claude gives are cut at 240 characters. The revert commit has git's default message, with no reason; this record is the reason.

**What would change my mind:** Outfits that need what the item looks like, which would mean sending pictures.

**Who decided:** I did, including rejecting the agent's panel redesign.
