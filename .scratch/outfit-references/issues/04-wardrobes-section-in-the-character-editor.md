# Wardrobes section in the Character editor

Type: task
Status: done (QA PASS, not committed, not deployed)
Spec: [spec.md](../spec.md)
Blocked by: 01, 02

## What

Under Appearance in the Character editor: a Wardrobes section, one row per Wardrobe with picture thumbnail, name, words, Draw (Draw again), Remove picture, Delete, an "Add outfit" that stops at four, a short note on a stale picture, Draw shown only with a Reference image and an Alibaba key, "working" while it draws, errors in words. A hint under Appearance says to keep clothing in Wardrobes. Fits 320px with no sideways scroll.

## Done when

- e2e at 390, 360 and 320px with the fake gateway: add a Wardrobe, draw it, see the thumbnail, edit the words and see the stale note.
- `npm run typecheck` exit 0; the new e2e passes. Words from CONTEXT.md.

## Comments

- 2026-12-06 (Rin): Opened. Owner: Airi, after 01 and 02.
- 2026-12-06 (Rin): Built by Airi: components/story-editor/outfits.tsx, e2e/outfits.spec.ts (5 passed at 390/360/320 and desktop), typecheck exit 0. Not seen in a real browser. No test for the no-Alibaba-key case (the fake gateway has no switch).
- 2026-12-06 (Rin): Hana QA PASS (typecheck exit 0; outfits e2e 5 passed; 12 Character-editor e2e files 45 passed). Airi then fixed the three gaps (no-Reference-image, empty-words and Drawing... tests; the loading flash; the stale key cache): outfits e2e 8 passed, typecheck exit 0. Still untested: no-Alibaba-key case (the fake gateway has no switch) and setting a key then coming back without reload. Open for the user: the word Wardrobe already means a Chat's tracked clothes in CONTEXT.md.
- 2026-12-06 (Rin): Hana re-check PASS: typecheck exit 0; outfits e2e 8 passed; 12 existing Character-editor e2e files 45 passed.
