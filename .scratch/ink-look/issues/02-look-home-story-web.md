# 02 The look, Home and the Story page (web)

Status: ready-for-agent
Type: AFK
Blocked by: nothing: it must look finished with every field of 01 null. The fields come from 01.

The brief is the "done looks like" (its section 9). Where spec.md differs from the brief, spec.md wins: the Cover on the Story page stays whole on a phone, and is cropped only on a screen under 700 px high.

## To mind

- The colours are shared, so the Chat, Make, Me and the editor change too. They must stay readable and whole; their own turn comes later.
- What was hard won stays: the swipe on the Story page and its measure, the second-tap guard, the return to place, late pictures in the Chat that move nothing on the screen, one height for its pictures.

**2026-12-26, Nao (seq 10146): FIX, three small.** `briefs\2026-12-26-ink-step-1-review.md`.

**2026-12-26, Hana on step 1, build 2 (seq 10172): FAIL.** To mend before the Chat is checked:

1. Words lost in the last line (API, `excerpt.ts`): `*I* will, little one.` shows "will, little one."; about 50 of live's 1,275 replies. Haru.
2. Double quotation marks where the line has its own (`continue-story.tsx`); 31 replies.
3. 320 x 640: the bottom nav covers 15 to 39 px of Continue on Home.
4. First opening on a slow line: Continue at 4.2 s, live 3.1 s; probably the fonts.
5. `story-assistant:89`: the field the Assistant just changed lies 4 px under the panel.
6. `character-cards:195` and `wardrobes:87`: a quick tap does not take, a held one does. The cause is not known.
7. Tests that wait for old colours: `backdrop:98`, `cue-and-style:242`.
8. Two in one cast with the same given name: Home shows the short one, the Chat the whole one.

Passed: the choice of the line in every case, the migration on a copy of live, old and new web and API together, 22 other screens, frames, one picture height, late feelings. The migration has changed since (ticket 03), so it is tried again with the next build.
