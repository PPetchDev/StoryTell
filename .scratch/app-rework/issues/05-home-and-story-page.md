# 05 Home and the Story page (web)

Status: Hana PASS, Nao PASS (2026-12-25), build 8; waits for the owner's word to go live
Blocked by: nothing (01 passed, 04 is built)

The brief `2026-12-24-app-rework-step-3-home-story-page-brief.md`. The texts for the five Stories come from the Story Design team (REQUESTS row 63).

## Rin's additions to the brief (2026-12-24)

- **Home does not show one Story twice.** The Story in the large Continue is left out of the cards below; its picture opens its page. While Find or a filter is in use, every match shows.
- The texts are written: `C:\Users\titiw\Downloads\Storytell Stories\<Story title>\introductions.md`, 5 Stories, 35 Characters, reviewed by Kana. For tests take invented words, not these.
- Open with the user: the card name "Princess Clarisse of Halcyra" (The Morning Star's Familiar) gives away her Secret by itself.

**2026-12-25, first round.** Nao (seq 9772): on a phone the Story page passes; Home's picture cuts heads, and Find with its filter takes too much room. Hana (seq 9776): a fast second tap lands on the next page (New Chat, then Continue there, which spends credit), and the full screen has no answer to a picture that fails.

- **Decided by Rin:** a Character whose Reference image has no Cut-out, but whose Expressions have, stands on the stage in the joy Expression's Cut-out. On live that is five of the six in Welcome To Her Tribe (21 of 21 cut out each, read on 2026-12-25). No change to live content is needed.
- Live content, for the owner to say: small see-through holes in the Cut-outs of Mira and June (The Silver Fox of the Hushwood) and a scratch in Solenne's (The Morning Star's Familiar).
- Next round, not this one: Home's large picture from 768 up as a 3:4 Cover beside its words (Nao).

**2026-12-25, build 5 (seq 9808).** One guard for the whole app against a fast second tap: `lib/second-tap.ts`. For the last QA to look at: taps that are meant and follow fast (the Visual novel view, chips, dice, a sheet's rows), and its cost while a reply streams, since it reads the layout on every change for 2 seconds after a tap.

**2026-12-25, Nao's last look (seq 9816): PASS for the menu, Home and the Story page.** The stand-in on the stage: the proud Expression's Cut-out first (a small smile, eyes open), then joy, then the arch: five open laughs in a row looked like one face.

### Next round (Nao)

1. Home from 768 up: a 3:4 Cover 240 px wide on the left, the words and Continue on the right.
2. Cut out the Reference images of five in Welcome To Her Tribe, so they stand in their own picture (live content: the owner's word first).
3. On a screen under 600 px high the Cover takes at most about 55% of the height, so the title and the Introduction show.
4. 12 px under the "Stories" heading.
5. Small cards while Find is open: 2:3, so a painted title is not cut.
6. The stage's lower corners square while loading too.
7. The round faces in full screen: the face about 70% of the circle, after a look at the app's real crops.

**2026-12-25, Hana's last round (seq 9832).** The menu: PASS. Introduced as: PASS. Home and the Story page: one FAIL, the guard ate meant taps on the cast (three taps on one spot, 250 ms apart, went one Character on). Rin: a row that steps along under the finger is marked `data-tap-steps`, and the guard leaves taps alone while they stay in it; `openCard` and `openModelsRow` wait before a tap that is meant. The new test is red without the mark. Build 8.

Next round, too: Find is emptied when a Story is opened and Back is tapped; back from All Chats the Story page stands about 67 px off; the card of a Draft on Home can say the card's name.

Next round, too: in the Chat, a swipe that starts on the More button within 300 ms of tapping it does not take (Hana, seq 9841).
