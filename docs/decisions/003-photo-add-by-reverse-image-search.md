# 003: Add clothes by photo with a reverse image search, and "Label it myself" when it fails

**Date:** 2026-11-05 · **Commit:** `84e9d9c` · **Spec:** [`docs/superpowers/specs/2026-11-05-clothing-labels.md`](../superpowers/specs/2026-11-05-clothing-labels.md)

**Context:** Rotation needed a way to get a real piece of clothing into the closet from a photo. In a Codex session the agent proposed AI attribute tagging: a "Detect clothing details" button that would send the photo to an AI service for its attributes.

**Decision:** Photo, then a reverse image search online for the product, then the person confirms. When nothing matches, the person labels it themselves.

**Why not the alternative:** I accepted the tagging plan, then replaced it four minutes later: "for this feature i want the user to take a photo of their own clotes and it will detect the product from online serch though reverse image serch. if there is no match let them have an option to label it themselfs" (2026-11-05). Attribute tags describe a shirt; I wanted the actual product.

**What it costs:** It depends on an outside search service. Bing visual search, the first one, turned out to require browser verification for automated uploads (decision 004).

**What would change my mind:** A search service that can't find real products from phone photos, in which case manual labels become the main path.

**Who decided:** I did, rejecting the agent's attribute-tagging proposal.
