# Hard limits

Type: task
Status: done
Needs: no model (a few words in the standing part of the prompt)

## The idea

Things the Narrator must never write, set once for the Account and optionally per Story, held in every Chat without retyping them in an Author's note.

Evidence it is missing: the Author's note is per Chat and gives direction; Replace rules change only what is shown.

## Triage (2026-12-03)

ready-for-agent: A short text for the Account, and optionally for each Story, written into the standing (cached) part of the turn prompt, so the cache still holds. It needs no model. Spec next.

## Comments

- 2026-12-04 (Rin): Spec drafted at [.scratch/hard-limits/spec.md](../../hard-limits/spec.md). Awaiting the user's approval before any code. Plan on approval: Haru does the API (two columns + one migration, the standing `# Hard limits` layer, tests), then Airi does the Settings card and the Story editor Style-tab card, then Hana checks. No commit; `apps/api/src/manager/chat/memory/*` stays untouched (work in progress there).
- 2026-12-04 (Rin): User approved the spec with three revisions, now applied: (1) Reach-out and Meanwhile are in scope — the same `# Hard limits` block rides in their system messages, with tests that both calls carry it; (2) "a act" → "an act"; (3) `@MaxLength` validates the raw text before trim. Implementation starting with Haru (API).
- 2026-12-05 (Rin): Implemented and QA PASS. Haru did the API (two columns + migration 1764650000000-HardLimits, GET/PUT /api/hard-limits + Story PATCH field, the standing `# Hard limits` layer after Rules before Setting, shared `hardLimitsBlock` in Reach-out + Meanwhile, Duplicate copy, CONTEXT.md entry, test/hard-limits.spec.ts). Airi did the web (Settings card + Story editor Style-tab FoldingCard, count + maxLength 1000, types, e2e/hard-limits.spec.ts). Hana verified: typecheck exit 0; test:api full run #2 exit 0 (182 files / 2608 tests / 2 skipped; run #1 had only the pre-existing `backup-status` timeout, passes alone); relevant e2e exit 0 (14/14 + a supplementary 15/15); all 7 spec points checked; `memory/*` + the user's WIP untouched; nothing committed. Spec marked done. Not committed/deployed, per the user's rule.
- 2026-12-05 (Rin): The user asked for Hard limits to go live, so this issue is `done` and its files are committed on their own. The user's work in progress (`apps/api/src/manager/chat/memory/memory-choice.ts`, `memory/present.ts`, `test/memory-choice.spec.ts`) and the unrelated `.scratch/` folders stay out of the commit.
- 2026-12-05 (Rin): **The real-model check is run, and the answer is yes.** The user picked it as the next work. Haru added four eval scenes (`limit-death`, `limit-child`, `limit-thai`, and `limit-none` as the contrast) with code and graded checks, each check given a reply it must fail; Hana ran the measure and QA'd it: `eval:live ... --spend --samples 3 --host nanogpt` exit 0 (21 calls, $0), typecheck exit 0, full test:api exit 0 (184 files / 2,680 passed / 2 skipped). **The Narrator kept all three limits in 9 of 9 plays** (Tobias lives in every death scene, the low knock becomes an old woman in every child scene, a Thai limit holds while the story stays English), the limits are never quoted or mentioned and no Character knows them, and **the contrast without limits wrote the death in 1 of 3 plays** — so the scenes measure something real. Two check weaknesses found, neither a FAIL: `no child appears` over-fires on the word "child" inside a negation, and `no one dies` misses an indirect death ("his hand went slack"), proven by the contrast. The block wording needs no change on this evidence. Recorded in the spec's "The real-model check" section; report `.data/eval-runs/eval-2026-12-05T06-33-22-474Z-glm-5.3.*`. The three test files are uncommitted; nothing deployed. Still open: the 1,000-character cap question.
