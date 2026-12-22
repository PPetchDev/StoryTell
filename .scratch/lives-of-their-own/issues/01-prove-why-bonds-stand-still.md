# 01 Prove why Bonds stand still

Status: resolved
Type: research

Replay exchanges of Chat 9 through the real Judge prompt and its live model (DeepSeek V4 Flash), at least 3 samples each, no production code changed: message ids 2810 (supper), 3120 (her word), 3159 (the letter), 2784 ("we trust June"), and two controls where nothing should move (2718, 3142).

Arms: (a) as live sends it; (b) Bond part alone, every other section left out; (c) Bond part alone over the stretch since the Bond last changed.

## Answer wanted

A small table: arm, exchange, how often a Bond moved and which. One line on which cause holds: judging one exchange at a time, too many jobs in one call, or the wording. One line recommending the shape for 02.

## Answer

Replayed Chat 9 through the real Judge prompt builders at HEAD and DeepSeek V4 Flash on NanoGPT (`deepseek/deepseek-v4-flash`, ZDR, JSON, temperature 0.3, cap = the live Judge's for that exchange: 2,400 tokens, 2,190 for #6). Arms a and b: 3 samples per exchange; arm c: 6 samples per exchange. 72 calls, 863k prompt and 25k completion tokens, $0 on the allowance, 0 errors. No production code changed.

- **a, as live sends it:** the full Judge prompt for the single exchange.
- **b, Bond part alone:** only the Bond rules and reply shape, Cast, Current Bonds, Beliefs, Recent story and the latest exchange; every other section and job left out.
- **c, Bond part alone over the stretch:** the same Bond-only prompt, with the rules read over the exchanges since the last Bond change (wording changed only from "latest exchange/turn" to "stretch").

| Arm | Exchange | Bond moved | Which Bond(s), times across moved samples |
|---|---|---|---|
| a: live prompt, one exchange | all six | 0/3 each (0/18) | none; 0 `bond_changes` proposed in all 18 |
| b: Bond-only, one exchange | all six | 0/3 each (0/18) | none; 1 raw no-op on her word (same label and levels, dropped as not a change) |
| c: Bond-only, stretch | supper (#80) | 3/6 | Cecile→user ×3, Aurelie→user ×3, Isolde→user ×3; Scarlett, June, Hazel ×1 each |
| c: Bond-only, stretch | her word (#127) | 4/6 | Isolde→user ×4, Vespera→user ×2, Scarlett→user ×2, Cecile→user ×2 |
| c: Bond-only, stretch | the letter (#157) | 4/6 | Scarlett→user ×4, Isolde→user ×4, Vespera→user ×4, Cecile→user ×3, Hazel→user ×1; 3 label changes in one sample |
| c: Bond-only, stretch | we trust June (#58) | 2/6 | Isolde→user ×2, Aurelie→user ×1, Scarlett→user ×1, Cecile→user ×1; 2 label changes |
| c: Bond-only, stretch | control 2718 (#6) | 0/6 | none |
| c: Bond-only, stretch | control 3142 (#143) | 5/6 | Vespera→user ×5, Isolde→user ×5, Cecile→user ×3, Scarlett→user ×2, Aurelie→user ×1 |

Stretch lengths (exchanges): supper 40, we trust June 29, the letter 21, control 3142 14, her word 5, control 2718 3. No Bond changed before message 3013; that message is the last change for the three later exchanges. Step limits still clamped over-eager levels (e.g. Isolde trust −2 wanted at 0 or +1 was clamped to −1).

Cause that holds: **judging one exchange at a time**. Bond-only on one exchange matched the full prompt (0/18 each, so too many jobs in one call is ruled out), while the same Bond-only rules over the stretch moved Bonds in 18/36 samples, on every target exchange; the wording still shows as the all-or-nothing swing (18/36 samples empty, up to 6 Bonds moved at once) and as 5/6 moves on control 3142.

Shape for 02: **a separate Bond-only call over the exchanges since the last Bond change, triggered once a stretch has built up, with the live cap (~2,400 tokens) and the level rule loosened to decision 9's "a good in-story day together may move one level one step" while plain stretches stay quiet; keep big events moving at once.**

Caveats:
- Prompts are built with HEAD's builders from the live ledger state just before each message. Sections added after a message was judged (People met and Loose ends, 19 Dec) are therefore present; old Story so far text is not kept, so it appears only for the letter (position 157, after the stored summary's end at 149).
- Arm c's controls are judged over their whole stretch, so control 3142's moves may reflect earlier exchanges in its 14-exchange stretch; it still shows the stretch arm is eager on a stretch with no recent change.
- One stretch sample proposed a change under a single-quoted name for June and the backend dropped it as unknown; that is the ticket 03 bug, not a Bond result.
- Copy: `scripts/export-chat.mjs 9` to `.data/eval-inputs/chat-9.json`; state read-only from live into `.data/lives-of-their-own/` (both git-ignored). Raw model outputs stay only there; nothing private is quoted here.
