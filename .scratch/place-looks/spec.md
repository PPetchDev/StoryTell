# Spec: The Narrator knows how a Place looks

Status: built 2026-12-31, not committed; no real model has played it.
Builds on: [Places drawn ahead](../places-ahead/spec.md) (a Place's `looks`), [Info box](../info-box/spec.md) and [Cache and voices](../cache-and-voices/spec.md) ("Where things stand", an old Place left out).
Asked 2026-12-31: on the question whether the AI should read the description of the Place the story is at, "ทำเลย".

## Problem

The user walks in a painted Room and reads the story beside it. The Narrator was told the Place's name and nothing else, so it could put a tea table in a hall that has none.

## What the Narrator is told

In "Where things stand", in the closing message:

- Before: `Place: Brambleford Guild Hall.`
- After: `Place: Brambleford Guild Hall. How it looks: A timber guild hall: … and a hearth. Keep what you tell of it to this, and describe it only where it is new or matters now.`

- **Only the Place the story is at**, found by its name as its pictures are: any case or spacing. No other Place is read, so one hidden from the Chat comes in only once the story is there.
- **The name alone** when the Story has no line for it, or no such Place.
- **Nothing once the Place is old** (`PLACE_AGE_SHOWN`, 20 Messages after it was noted): the name was left out then already, for the replies tell where things are.
- As the Story has it now: a changed line is in the next reply.
- It stands after the history, so the cached opening of the prompt stays the same.
- The Judge, Memory and Suggested replies are not told it. Texts of the painted Rooms still never go into a prompt.

## Cost

About 57 tokens a reply for the Guild Hall's line (149 characters), about 157 for the longest there can be (600), counted at four characters a token. At list price, a thousand replies: $0.03 on GLM-5.3 to $0.07 on DeepSeek V4 Pro, and $0.09 to $0.20 for the longest.

## Trying it on a real model

Two eval scenes, the same six turns in one hall: `place-looks` with the line, `place-name` with the name alone, as before. Held side by side: does what is told fit the room, are there tea things, is the room described again and again. Two samples are 24 replies and their grading. It spends, so only on the user's word. `details.ts` is not among the files `vm-deploy.mjs` asks an eval run for.

## Tests

`apps/api/test/place-looks.spec.ts`; `eval-run.spec.ts` holds that the scene's prompt has the words it is about.
