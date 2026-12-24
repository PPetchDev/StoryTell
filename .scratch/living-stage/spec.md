# Spec: Living stage (blinking, weather, outfits ahead)

Status: on live 2026-12-24 (d486a5f), one Chat; 09 open
Builds on: [Dressed stage](../dressed-stage/spec.md), [Places ahead](../places-ahead/spec.md), [Stage pictures](../stage-pictures/spec.md), [Per-task routes](../task-model-routes/spec.md). Backlog 01, 02, 03.

Settled with the user in two rounds, 2026-12-23. They read as text most of the time and use the novel view now and then.

## Decisions (the user's)

1. **Blink and lips.** Eyes blink; lips move while the line is appearing on screen, and while Read aloud plays it. One Character first: Scarlett Embervale, her five most used emotions (determined, annoyed, smug, joy, surprise). All 21 only if the user likes it in the app.
2. **Weather:** a new drawing of the place, not an overlay, for rain, snow, fog, storm and a special sky (an eclipse has happened in a Chat). Drawn only when the story gets there.
3. **Outfits:** every outfit the Chat has noted gets its plain drawing ahead of need; a feeling in it is drawn when a line uses it, as today.
4. **Host:** ModelScope, free. Tried and shown to the user before anything is built on it (three rounds, 2026-12-23: Qwen-Image-2.1; outdoors and indoors have a prompt each, so the Judge also says `indoors`). When its free quota is used up, or it fails, drawing waits: never a paid host in its place.
5. **Limits:** 20 pictures a day per Chat, only in Chats with Dress the stage on. After release it is turned on in one Chat, 9.

## How

**Frames.** Not whole pictures: two small see-through patches laid over the Expression's cut-out: `eyes`, shown for a blink, and `mouth`, the other mouth (open when the picture's is shut, shut when it is open), shown in turn with the picture's own while speaking. **Either may be missing**: joy already has closed eyes, so it has a mouth patch alone. The pilot landed with no shift, from an edit of a face close-up.

- An Expression answers `frames: { eyesPath: string | null, mouthPath: string | null, box: { x, y, w, h } } | null` (never both null); `box` in fractions of the cut-out's width and height, both patches filling it.
- `PUT stories/:storyId/characters/:characterId/expressions/:emotion/frames`, multipart `eyes` and/or `mouth` (PNG or WebP with see-through pixels) and `box` (JSON), replacing both; `DELETE` the same path. Needs a cut-out. A new, redrawn, uploaded or removed Expression or cut-out drops its frames and their files.
- No control in the editor yet.

**On the web**, novel view only: a blink of about 130 ms every 3 to 6 seconds, at uneven times; the mouth changes about every 120 ms while the line appears, for a time that follows its length (at most 4 seconds), or while Read aloud plays that line. Always at rest with reduced motion and in a hidden tab. A line stepped back to moves as any other: it appears on screen again. Pausing or stopping Read aloud stills the lips at once, also inside the time the line itself would have moved them; blinking goes on. Without frames nothing changes. A patch that has not loaded is not shown.

**Weather.** The Judge answers how the place it is in should look now, `clear`, `rain`, `snow`, `fog`, `storm` or `eclipse`, and whether that place is `indoors`, beside the Weather it already notes; asked only in Chats that dress the stage, so every other Judge prompt stays byte for byte. `eclipse` is an eclipse of the sun only: any other sky has no prompt that was tried, so it is `clear`. No word lists. A weather picture is an edit of the clear picture in the same light; it belongs to the Story, as places do. Until it is drawn the clear one shows.

**Outfits.** The Chat's noted outfits, current ones first, skipping their usual clothes and an outfit already drawn in other words (`isUsualOutfit`, `sameOutfitKey`).

**Money.** `mayDraw` asks the pool of the host that will draw, not always Venice. Place pictures and outfit sprites routed to a free host never fall back to a paid one.

## Limits

- Free hosts only for every test. No commit, push, deploy, live setting or live picture without the user's order.
- Private Chat text stays in `.data/`.

## Tickets

01 trial on ModelScope · 02 frames on an Expression (API) · 03 weather · 04 outfits ahead · 05 blinking on the stage (web) · 06 Scarlett's frames · 07 QA · 08 watching the drawings (found in 07) · 09 which outfits are drawn (found on live)
