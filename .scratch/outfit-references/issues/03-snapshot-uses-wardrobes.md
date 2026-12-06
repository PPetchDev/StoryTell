# Snapshots pick a Wardrobe and send its picture

Type: task
Status: done (QA PASS, not committed, not deployed)
Spec: [spec.md](../spec.md)
Blocked by: 01, 02

## What

The scene writer sees each in-frame Character's Wardrobes (name and words, after Appearance and tracked outfit), picks one by the spec's rules, and returns the picked name per Character (an unknown name counts as none). The image call sends the picked Wardrobe's picture in place of the Reference image and says the Character is the same person as in it, wearing exactly its clothing; with a picked Wardrobe and no picture (or a missing file) it sends the Reference image and the scene names the Wardrobe's words. Character with no Wardrobes: unchanged. Picture rating still holds.

## Why it was blocked

It changes `apps/api/src/manager/snapshot/prompt.ts` and `apps/api/test/snapshots.spec.ts`, which held the user's uncommitted camera and clothing fixes of 2026-12-05. The user chose to commit them first ("ตามแนะนำได้เลย"); Hana committed them as `9d4d361`, so this builds on a clean base.

## Done when

- Prompt-function tests (`test/snapshots.spec.ts` style) and an HTTP Snapshot press where the fake writer picks a Wardrobe and the gateway gets that picture; a missing file falls back; typecheck and the touched test files pass.

## Comments

- 2026-12-06 (Rin): Opened. Owner: Haru, after the user's decision and 01-02.
- 2026-12-06 (Haru): Built in `snapshot/prompt.ts` and `snapshot.service.ts`; the writer answers `"wardrobes": {"<Character>": "<Wardrobe name>" | null}` (asked only for Characters with Wardrobes); tests in `test/snapshot-wardrobes.spec.ts` (11); typecheck 0, snapshot-wardrobes + snapshots + wardrobes + wardrobe-reference contract 63/63, other Snapshot files 89/89; SnapshotPrompt API shape unchanged, no web change.
- 2026-12-06 (Rin): QA PASS (Hana). Full suites once: typecheck exit 0; test:api 2715 passed, 1 timeout (backup-status, known flaky, passes alone); test:e2e 429 passed, 10 failed on the full run, 9 pass on rerun, 1 still fails (`settings-usage-layout.spec.ts:7` expects no Hard limits heading; caused by the committed Hard limits card, not by Wardrobes). Not measured: how well the writer picks a Wardrobe with a real model, and whether the pictures match.
