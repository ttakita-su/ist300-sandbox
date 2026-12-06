# 007: Photo search finds the exact item, like Google Lens, instead of labeling then searching

**Date:** 2026-12-01 to 2026-12-03 · **Commits:** `61f8fe9`, `8ff41e9`, `fda595b`

**Context:** On 2026-12-01 Rotation AI became the first choice after taking a photo, with a loading screen of steps (`61f8fe9`), at my request. The agent's design labeled the photo with Claude, then searched Bing for the label. I wanted better matches: "i was hoping for the google api to do more of the work. like when i use google lens its much better at finding the exact macth of a clothing" and "i dont want to use bing serch. can i use an API by google insted to find the matches" (2026-12-01).

**Decision:** In Rotation Lite, Rotation AI's photo search runs in exact mode: only the pages Google Cloud Vision found for the photo itself, with their pictures. The label only fills in the form, and nothing is searched for it. When Google finds no exact page, a name search runs and is marked "No exact match online. The closest item for its label". When a match has a picture, "Keep the sharper picture from the match instead of my photo" is offered and checked by default.

**Why not the alternative:** I rejected the label-then-search design: "dont make it so that it labels the images than serches the item. make it so that it uses a feature simler to google lens directly looks for the exact item. do you know what i ekan" and "also when a match is found with rotaion ai keep the option of keeping the ihigh quality mage found online." (2026-12-03). Two other routes were tried and dropped on 2026-12-01 before any code was written: a third-party Google Lens scraping API (SerpApi), which the agent had recommended, and Gemini's Grounding with Google Search, which my project's free tier refused.

**What it costs:** Exact mode needs a Google Cloud Vision key. Without one, Lite falls back to Claude's name search. The first version (`8ff41e9`) returned nothing when there was no exact match; three minutes later `fda595b` added the "similar" fallback.

**What would change my mind:** Exact matches that are mostly not stores, in which case the name search should lead.

**Who decided:** I did, rejecting the agent's label-then-search design.
