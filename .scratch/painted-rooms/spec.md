# Spec: Painted Rooms

Status: API and web built 2026-12-29 with `valcrest-2`, not committed. The first layout, `valcrest-1`, was never committed or on live and is gone.
Builds on: the Room of a Place (Map, step 2b).
Asked 2026-12-29: build Valcrest as a large HD-2D place, walked into from the Map; every existing Room stays exactly as it is.
Screen: the brief of 2026-12-29, "Valcrest, a painted Room", all five answers as recommended; then "Valcrest round 2", for the owner's 9 points after walking in it.

## Problem Statement

A Room is a 15 by 18 grid with furniture from one set. A capital's square does not fit in it.

## Solution

A Place has a **grid Room** or a **painted Room** (CONTEXT.md). A painted Room is one large picture with its own ground, loose things, doors, things to use and townspeople. The first is Valcrest, key `valcrest-2`.

## One copy of the data

`apps/api/src/model/stage/painted/valcrest-2.ts` is the only copy of the walkable ground, footprints, doors, things to use and townspeople with their texts. The API checks spots against it and serves it at `GET /api/painted-rooms/valcrest-2`. The web reads it there and keeps no copy; it owns only the pictures, under `apps/web/public/room/painted/valcrest-2/`, which the data names (`picture`, a person's `key`).

- The file holds what the ground is worked out from (walkable and closed areas, footprints, half tiles hidden by a house). `paintedRoom()` works the ground out once, and the answer carries the result: no one else repeats the rule.
- **The rule for feet, on both sides:** a point is ground when its nearest half tile (`Math.round(col * 2) / 2`) is `1`. Every ground half tile is clear of every footprint by more than a quarter tile, so rounding a walking owner's spot for saving never lands on something refused.
- The list of keys is `model/stage/painted/index.ts`. A changed picture or layout is a new file with a new key, because the web keeps `/room/` files for a year.
- The ground is worked out as the approved prototype did it, on the straightened town.

## API

- `PUT /api/stories/:storyId/places/:placeId/painted-room` with `{ "key": "valcrest-2" }`, or `{ "key": null }` for a grid Room again. A change clears where people stood there, but for another layout of the same town.
- `GET` and `PUT …/places/:placeId/room` answer `paintedRoom` too when there is one.
- `GET /api/stories/:storyId/chats/:chatId/rooms/:placeId` adds `kind: "painted"` and `painted: { key, timeOfDay, doors: [{ key, toPlaceId, open }] }`. A grid Room's answer has neither field: byte for byte what it was.
- `PUT …/rooms/:placeId/state` takes half tiles on the ground in a painted Room, below 0 too, and whole tiles on the grid in a grid Room.
- `GET /api/painted-rooms/:key`: the data.
- Refusals: `404.003.179`, `409.003.180`, `422.004.149` (`docs/error-codes.md`).

## Decisions

- **A door finds its Place by name**, as the Judge does (any case or spacing). A Place not in the Story, deleted or renamed: `toPlaceId` is null and it is painted wall. `open` is the rule of the rooms list.
- **A Place never has both kinds.** Giving one a painted Room while a layout is there is refused, so no layout is lost without a word. A database check says the same.
- **The answer gives the Time of day, not the light.** The web maps the six times to three lights (brief, section 8).
- **A saved spot that is no longer ground** is answered as the nearest ground.
- **Another layout of the same town** (the same `name`) keeps where people stood; any other change of key clears it.
- **A copied Story** has no Places, so no key. A deleted Place takes its key and spots along. No export or import carries Places; `scripts/import-rooms.ts` stops before saving anything when a Place in the text has a painted Room.
- **Texts and townspeople** are read by the Room code only. A test plays turns in Valcrest and finds none of them in any prompt or any table.

## Round 2: `valcrest-2`

It took the place of `valcrest-1`.

Things, footprints, `hidden` and `shade` are the straightened town's. The quest board and the flower stall moved with their things to use. Doors, texts, people and the way the ground is worked out are the first layout's.

The answer has, beyond the first layout's:

- `townspeople.stops`: `{ key, col, row, face }`. Stand there and face that way.
- `townspeople.doors`: the same four. `col, row` is the step, `face` the way in; coming out they face the opposite way. Keys are those of the owner's door or shop where there is one. **Scenery:** they work whatever the Chat has seen and open nothing for the owner. The web fades whoever goes in over 0.9 of a tile from the step, so step and fade lie in front of the painted door; a test holds that against the picture.
- `townspeople.walkers[].rounds`: for each of `dawn, morning, noon, afternoon, evening, night, none` (`none`: no Time of day yet) a list of `{ stop }` or `{ door }`, walked in order and then from the start again. When the last step and the first are the same, they stay.
- `townspeople.stand` and `townspeople.inside`: seconds, `{ from, to }`.
- `chimneys`: `{ x, y }` in px of the drawing, like `art.left` and `art.top`.

`face` is one of eight: along a column `se` or `nw`, along a row `sw` or `ne`, straight down the screen `s`. The brief's own table had whoever stands before a stall face `n`; by its rule that is `ne`, so 20 of its 36 stops are turned to face what they are for. A test holds it.

Every round has at least two places, but for somebody at home for the night, so nobody stands still through a Time of day; the brief's table had 9 at noon who did. No stop is in more than two people's rounds at one Time of day. By day one person's whole round is in view of the start on a phone, so the first thing the owner sees is never empty. A test holds all three. Who finds a stop taken stands beside it: the nearest ground a tile away. That is the web's, like the queue at a door.

## Database

`PaintedRooms1764850000000`: `story_place.painted_room` (text, null for a grid Room), and the four spot columns from integer to real, half tiles from -100 to 100. Down removes the spots of painted Rooms and puts the grid's checks back.

## Local data

`node apps/api/scripts/local-valcrest.mjs --time night --open cathedral,guild` with `npm run dev` running. It makes a Story whose Chat is in Valcrest and prints the page's address; `--story` and `--chat` change the light or doors of one it made; `--key` picks the layout, and without it a Place keeps the one it has. It refuses anything but a local dev or test database.

## Out of scope

The screen, other painted Rooms, an editor control to pick one, live data.

## Tests

`apps/api/test/painted-rooms.spec.ts`; the grid's own, `chat-rooms.spec.ts` and `room-layout.spec.ts`, stay as they were but for the migration order.
