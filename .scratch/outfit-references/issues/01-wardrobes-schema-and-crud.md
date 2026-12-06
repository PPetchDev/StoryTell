# Character Wardrobes: table, response and endpoints (no drawing yet)

Type: task
Status: done (QA PASS, not committed, not deployed)
Spec: [spec.md](../spec.md)

## What

A new table of Character Wardrobes (Character, position 0-3, name, words, picture path null, the words the picture was drawn from), by a migration. Each Character in the Story response carries its Wardrobes in position order: id, name, words, picture path, `stale` (words changed since the picture was drawn). Endpoints under the Story's Character: create (name, words; refused past four), update (name, words, position), delete (removes its picture file). Owner only. Wardrobes and their picture files are copied wherever a Story or Character is copied (duplicate Story, Branch if it copies Characters) and deleted with the Character or Story. Character card export and import ignore Wardrobes.

## Done when

- HTTP tests with the fake Model gateway (prior art `test/dressed-stage.spec.ts`, `test/story-authoring.spec.ts`): create, the 4-Wardrobe limit, update, delete removes the file, `stale` after the words change, owner only, Story duplicate copies Wardrobes and files, card export has none.
- `npm run typecheck` exit 0; new and touched test files pass.
- Unique on Character and position, and on Character and lower-cased name. No Snapshot, Alibaba or web change. Files already modified in git status (`memory-choice.ts`, `present.ts`, `snapshot/prompt.ts` and their tests, `e2e/snapshots.spec.ts`) untouched.

## Comments

- 2026-12-06 (Rin): Opened. Owner: Haru.
- 2026-12-06 (Haru): Built: migration `1764670000000-CharacterWardrobes`, `outfits` on each Character, `POST/PATCH/DELETE /api/stories/:id/characters/:id/outfits[/:outfitId]`, copied by Duplicate, files deleted with Wardrobe/Character/Story; `test/outfit-references.spec.ts` passes, typecheck exit 0. Branch copies no Characters, so nothing to copy there. Not committed.
- 2026-12-06 (Rin): QA PASS (Hana): typecheck exit 0; 10 related test files, 169 passed; migration up-down-up on a scratch DB. Limits chosen by Haru and accepted: name 80, words 1500, empty words cannot be drawn.
- 2026-12-06 (Rin): Renamed Outfit -> Wardrobe (routes .../wardrobes, field wardrobes, cost kind wardrobe_reference, table character_wardrobe); older comments above keep the old names as history.
