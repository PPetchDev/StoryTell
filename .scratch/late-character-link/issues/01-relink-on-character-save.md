# Link earlier speech parts when a Character joins or is renamed

Type: task
Status: done (QA PASS, not committed, not deployed)
Spec: [spec.md](../spec.md)

## What

In `apps/api/src/manager/story/story.service.ts`, `addCharacter` and `updateCharacter` (after `saveCharacter`): link the Story's speech parts with no Character whose `speaker_name` now finds one through `speakerOf` (`reply-parser.ts`, unchanged). Data access goes in `apps/api/src/model/chat/chat.service.ts` (the model layer owns `message_part`).

## Done when

- The five cases in the spec's Testing section pass, in a new `apps/api/test/late-character-link.spec.ts`.
- `npm run typecheck` exit 0; the new file and `story-authoring.spec.ts` pass.
- Nothing else changes: no migration, no web, no prompt, no `.env`; files already modified in git status (memory-choice, present, snapshots/prompt) untouched.

## Comments

- 2026-12-05 (Rin): Opened from the live count of 60 unlinked speech parts. Cause found read-only: 38 of 60 were spoken by a walk-on later made a Character (Empress Ysolde Valmont, added 2026-11-26); 22 are title walk-ons, correct as they are. `speakerOf` is not at fault.
- 2026-12-05 (Rin): Built by Haru: `story.service.ts` (`linkEarlierSpeech`, in `addCharacter` and in `updateCharacter` when `name` is sent), `chat.service.ts` (`unlinkedSpeakerNames`, `linkSpeakers`), new `test/late-character-link.spec.ts` (6 tests). QA PASS (Hana): typecheck exit 0; full `npm run test:api` exit 0 (185 files, 2689 passed, 2 skipped). Gap accepted and written in the spec: replaced Reply versions are not relinked. Not committed, not deployed; live repair of the 38 parts happens on the next Character save after a deploy.
