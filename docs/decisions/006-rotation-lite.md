# 006: Rotation Lite, a simpler version with no account

**Date:** 2026-12-01 · **Commits:** `4c43c75`, `0b2640b`

**Context:** Rotation had grown to demo accounts with roles, a fictional catalog, Discover recommendations, a wishlist, offers, stylists and an admin console. It was hard to understand quickly, and most of it ran on made-up data.

**Decision:** Add Rotation Lite in `closet-advisor/lite/`: three tabs (Closet, Add clothes, Outfits), no sign-in, everything saved in the browser, and adding clothes only by taking a photo or searching online. The full app stays in the repo. Lite is the MVP for grading.

**Why not the alternative:** In my words: "lets make a LITE version of the app and make it much more easy to understand. no login needed save to own browser. remove discover tab, wish list tab and i want it features. make the add clotes  Takle a photo and online serch only. remove all demo catologe." (2026-12-01).

**What it costs:** Lite cut login, Discover, the wishlist, "I want it" and the demo catalog (these are WON'T in the backlog). A Lite closet lives in one browser on one device; it can be downloaded but not loaded back yet. Two apps share one folder, one server and the same design system.

**What would change my mind:** People who want their closet on more than one device, which needs accounts and a backend again (the production plan in `closet-advisor/docs/PLAN.md`).

**Who decided:** I did.
