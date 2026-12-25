# 04 The door: the Chat's top and its menu (web)

Status: Hana PASS, Nao PASS (2026-12-25), build 8; waits for the owner's word to go live
Blocked by: 03

The brief `2026-12-24-app-rework-step-2-door-brief.md`.

## What the Chat already brings (Haru, read in `chat.response.dto.ts`, 2026-12-24)

| Row | Field |
|---|---|
| Bond word | `bonds` with `toCharacterId` null: `label`; `levels` may be null |
| Place, time | `place`, `timeOfDay`; may be null |
| Scene | `currentScene`; null is free play |
| Loose ends | `looseEnds`, open when `state` is `open` |
| People met | `people`; met Characters in `metCharacterIds` |
| Items | `items`, held while `end` is null |
| Facts, Conditions | `facts`, `conditions` (`characterId` null is the player) |
| Author's note | `authorsNote` |
| Who's here | `sittingOut` |
| Snapshots | not in it, but the Chat's screen loads them already (`useChatSnapshots`) |
| Chapters | **not there** (`GET .../chapters`): a fixed line, no request |

**2026-12-25.** Thread and composer: Hana PASS (seq 9756), Nao PASS (9753). The menu: everything of the old menu is there and works (Hana), but a fast double tap on a row goes through to the next page and changes a switch without a word (FAIL 1), and three rows, the switch at the foot and the Visual novel hint need clearer words (Nao, FIX 3). With Airi. `CONTEXT.md`: the 7 places that named the Scene strip and the Chat menu now say About this Chat (Rin).
