# 02 Bonds over a stretch

Status: resolved (Hana PASS 2026-12-22)

From 01: judged one exchange at a time a Bond never moved (0 of 36 samples); over a stretch it did (18 of 36), but unevenly.

A separate Bond-only background call over the exchanges since the Bonds were last looked at this way. Due when an in-story day has turned or enough replies have passed (choose the number, say why). The Judge keeps moving a Bond at once on a big event. Decision 9: a good in-story day together may move one level one step; a plain stretch moves nothing.

Steady first: one sample swung from no Bond to six. Every change must name the moments in the stretch that earned it, and an answer that would differ from one ask to the next must not reach the ledger (for example ask three times and keep what at least two agree on). At most one step a level a run. An open grievance, debt or promise still stays open, as the Judge's rule says.

A change is kept at the reply the run came after, so taking that reply back takes it back; a run overtaken by the next turn is dropped, as Meanwhile's is.

Done:
- eval scenes, 6 samples each on NanoGPT: a warm stretch moves the right Bond in at least 5; a plain stretch (errands, small talk, nothing given or promised) in at most 1; the existing open-matter Bond scenes still pass. Control 3142 in 01 was not a plain stretch: its 14 exchanges hold Mira's welcome and the shared breakfast.
- a one-time dry run for Chat 9 that prints each Bond as it should stand now, with the moments behind it, and writes nothing anywhere but `.data/`. The user approves that list first.

## Comments

2026-12-22, Rin, after reading the change and the Chat 9 list. The levels are right and steady. Three points before QA:

1. **The words.** Isolde ends at trust 0, affection 1, tension 0 and is still labelled "The demon lord?", "Sent to slay her, and already confused". The Narrator reads those words every turn, and this is the case the user named. For a change the vote kept, when the label or description is no longer true of the feeling, write both anew: the label only when the feeling changed in kind, the description by the Judge's rule (every open grievance, debt, promise and Belief still named). Levels stay decided by the vote. Steady wording matters less than true wording, but never a change of words with no kept change of level.
2. **Old Chats.** With no look yet, the stretch is every reply since the Chat began: Chat 3 has over 900 Messages, Chat 4 near 800. The first look must take only a bounded newest stretch, and any stretch needs a token limit with the newest kept.
3. **Counting twice.** `movedByJudge` looks only at the same reply. A level the Judge already moved inside the stretch must not move again the same way for the same moments.

2026-12-22, Rin, second reading. The words are right now. One point left, on steadiness: the two Chat 9 dry runs do not agree. The first moved Vespera (trust, affection, tension) and Scarlett (tension) and Isolde's affection; the second moved none of those. The vote compares all four levels as one, so two answers that agree on trust and differ on tension cancel each other. Vote axis by axis (keep an axis at least two answers move the same way), then run the Chat 9 dry run three times: every Bond that moves in one run should move the same way in at least two.

Words to keep true: a new description may state only what the stretch shows. The second run says Aurelie burned the invitation (Rin did).

### Hana, first QA: FAIL (2026-12-22)

A stretch run still in flight when its reply is regenerated writes its result over the rollback: `chat.service.ts` checks only `newestAiMessage(...).id !== at.id`, and a Regenerate keeps the same Message id. Expected trust -1 and no `bond_stretch` row; got trust 0 and one row.

Fix: drop the late result, do not make the user wait for the run. Every way a reply is taken back or replaced counts: Regenerate, another Reply version, an edit of either Message, delete, Reset, Rewind. The check and the write are one step, so nothing slips between them. Hana's test moves into `bond-stretch-api.spec.ts`. Look for the same hole in the other late writers (Meanwhile, Thoughts, Diary): name what is found, fix only what this feature touches.
