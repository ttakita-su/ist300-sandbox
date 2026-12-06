# 002: The capstone moves from the Free Bet trainer to Rotation

**Date:** 2026-10-15 · **Commits:** `19e68e8` (first Rotation drop), `66a337e`

**Context:** By mid-October the Free Bet Blackjack trainer had its V1: the trainer (`free-bet/`), a Chrome extension (built 2026-10-06, `290c626`) that also covers regular blackjack (`d7bfd72`), the PRD, the Lab 3 backlog and the CP-M3 architecture (`docs/03-architecture.md`, committed the same day as Rotation, `641c3d5`).

**Decision:** Build the rest of the semester's capstone as Rotation, a closet and shopping advisor in `closet-advisor/`, and leave Free Bet as a finished earlier project.

**Why not the alternative:** Staying with Free Bet would have meant more variants and polish on a product that already did its job. In my words, asked on 2026-12-05 why I switched: "was finished wanted to do more projects". (The reason was not written down at the time; this is when I recorded it.)

**What it costs:** The September and October requirement documents (PRD.md, docs/lab3-backlog.md) and the CP-M3 architecture describe Free Bet, not Rotation. Rotation's architecture is [`closet-advisor/ARCHITECTURE.md`](../../closet-advisor/ARCHITECTURE.md) and its backlog is [`docs/backlog.md`](../backlog.md), written for the final submission. The first Rotation commit is one large drop (`19e68e8`, about 33,000 lines) with the message "f", so the start of Rotation is hard to follow in the history.

**What would change my mind:** Nothing now; the capstone is Rotation. Free Bet stays published and tested (`node free-bet/tests.cjs`).

**Who decided:** I did.
