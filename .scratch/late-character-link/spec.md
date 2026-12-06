# Spec: Lines spoken before their Character joined the cast

Status: done. Built and QA PASS 2026-12-05, committed a4b2b85, deployed, live check read-only (COMMIT a4b2b85). Asked by the user: "bug speech part ที่ไม่มีลิงก์ไปที่ Character บน live". The 38 earlier Empress Ysolde parts (Story 5) relink only when a Character of Story 5 is next saved.
Builds on: [Reply shapes](../reply-shapes/spec.md) (which counted the 60 and left them out of scope), `speakerOf` in `apps/api/src/manager/chat/turn/reply-parser.ts`.

## Problem

On live, 60 speech parts (all glm-5.3, 32 replies, 4 Chats, last 2026-12-02) have no Character link. Each shows as speech with no picture, colour or Expression, and Read aloud has no Character voice.

The names, read-only on live (names and counts only, no reply text):

| Name written | Parts | Chat (Story) | Why unlinked |
|---|---|---|---|
| `Empress Ysolde` | 38 | 4 (Story 5) | **The Character did not exist yet.** She was added to the cast on 2026-11-26 ~07:21 UTC (her first Expression, her `character` id 12 is the newest of the Story). All 38 parts are dated before that. |
| `Headmistress` | 7 | 10 (Story 8) | No Character of the Story is the headmistress (no card says so). A walk-on named by a title. |
| `Traveller`, `Sergeant`, `Reeve`, `Boy`, `Buyer`, `Farmer` | 15 | 1, 3 (Story 1) | Walk-ons named by a title. |

So **`speakerOf` is not at fault.** Run on the current code, `speakerOf(cast, "Empress Ysolde")` already returns Empress Ysolde Valmont (the first-name rule of `c71721b`), and the 2 parts she spoke as `Empress Ysolde` after she joined are linked to her. The 38 stayed unlinked because **a part's Character link is set once, when the reply is parsed, and nothing sets it again when the cast changes**: `addCharacter` / `updateCharacter` in `story.service.ts` never look at the lines already stored. (Removing a Character sets the link to null, `ON DELETE SET NULL`; adding or renaming one never sets it back.)

The 22 title walk-ons are correct as they are: a speech part with no Character is how an unnamed figure is kept, and it has no picture because it has no Character. Not a bug; left alone.

## Solution

When a Character is added to a Story or its name is saved, link the Story's stored speech parts that have no Character and whose name now finds one, by the same `speakerOf` the parser uses. A line spoken by a walk-on the author later made a Character gets that Character's picture, colour, Expression and voice in every Chat of the Story.

- Runs in `StoryService.addCharacter` and `updateCharacter`, after the Character is saved (the editor adds a Character blank and types the name afterwards, so the update is the usual moment). Cheap when nothing is unlinked.
- Only `kind = 'speech'` parts with `character_id IS NULL`, in Messages of Chats of this Story. Never changes a part that already has a Character, never changes `speaker_name` or `text`.
- Name match: `speakerOf(cast, speakerName)` on the Story's whole cast after the save, as the parser does. A name no Character matches stays unlinked. A name two Characters share names neither.
- A Character linked this way counts as met in those Chats (CONTEXT.md, Met): she did speak there. Expected.

## Decisions for the user

1. **Live repair of the 38 existing parts.** The code runs on the next Character save, so after a deploy, saving Empress Ysolde's card once (or any Character of Story 5) relinks them. No script, no migration. Default: yes, say so in the report; the deploy waits for the user's word.
2. **Title walk-ons** (`Headmistress`, `Sergeant` …) stay without a Character. Making a title find a Character would be a guess. Default: yes, left alone.

## Testing

External behaviour, through HTTP with the fake gateway (prior art `test/story-authoring.spec.ts`, `test/reply-shapes.spec.ts`):

- A Chat holds a speech part `Empress Ysolde` with no Character; adding a Character `Empress Ysolde Valmont` (then naming it, for the blank-then-name path) links the part; its `speakerName` and `text` are unchanged.
- A part that already has a Character is not moved, even if another Character's name also matches.
- A name no Character matches (`Headmistress`) stays unlinked; a word two Characters share links neither.
- Another Story's Chats are untouched.
- Removing a Character and adding one of the same name links the parts again.

## Out of Scope

- The 22 title walk-ons; a title-to-Character guess.
- A migration or script for live; the web (the thread already reads the part's `characterId`).
- The parser and `speakerOf`: unchanged.
- A replaced Reply version (`reply_version.parts`, JSON): not relinked; when it is chosen again its parts come from the stored JSON, still with no Character. A small gap, accepted (QA, 2026-12-05).
