# 08 Watching the drawings without loading the Chat again

Status: resolved (Hana PASS 2026-12-24)
Blocked by: none

Found by Hana in 07. While a stage draws, the page loads the whole Chat every second (`apps/web/components/chat/chat-screen.tsx`, about line 322). With outfits drawn ahead that is up to 20 pictures of about 25 seconds, so hundreds of loads of a long Chat on a phone. A load that falls in the few milliseconds between two pictures sees `drawing: 0` and stops watching until the next reply.

## What to build

**API** (Haru)

- `GET /stories/:storyId/chats/:chatId/stage` answers `{ stage: ChatStage | null }`, the same `stage` the Chat answers; the same checks and errors as reading the Chat. It does not read or send the Messages' text.
- `drawing` is at least 1 while a round of the Chat runs or waits, here and on the Chat, so there is no gap between two pictures. Back to 0 when the last round ends, failed or not.

**Web** (Airi)

- While the reply's background calls run: as today, the whole Chat every second.
- When only the stage draws: `/stage` every 5 seconds, and only `stage` changes in the Chat on screen. Not in a hidden tab; once at once when it is seen again.
- An answer that comes after the Chat changed (a new reply, a rollback) does not put an old stage back.
- "Dress the stage" in the Chat menu says: `Draws places, weather and outfits · up to 20 pictures a day`.

## Done

Tests: no whole-Chat load while only the stage draws; the picture appears without a reload; no stop between two pictures; hidden tab; the late answer. `dressed-stage` e2e has the new menu text.

## Comments

**2026-12-24, QA:** a Chat of 69 Messages, six pictures: 1,058,632 bytes before, 36,596 after. A lost network while watching no longer replaces the page: the watch waits and asks again.
