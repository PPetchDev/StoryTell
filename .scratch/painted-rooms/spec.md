# Spec: Painted Rooms

Status: `valcrest-2` is on live since 2026-12-30. The first two Rooms indoors, `cathedral-1` and `brambleford-tea-house-1`, the village `brambleford-2`, `lakeside-cottage-1` and `hushwood-1` are in the API since 2026-12-30. All of them, `mirror-lake-1` and `brambleford-green-1` too, are on live since that evening. `brambleford-guild-hall-1` is on live since that night. `brambleford-guild-hall-4`, `thornburys-store-2` and the new pictures of four Rooms ("A new key for new pictures") came after it and are not committed. They are on live since 2026-12-31. `brambleford-guild-hall-5`, `valcrest-guild-hq-3`, `aurum-exchange-1`, `opal-palace-3` and `royal-archives-2`, and after them `valcrest-3`, `azure-order-1`, `croix-townhouse-1` and `mirror-lake-deep-1`, are on live since 2027-01-01. `valcrest-4`, `brambleford-4`, `brambleford-guild-hall-6`, `valcrest-guild-hq-4` and `aurum-exchange-2` are for the release after that, with the 18 walkers who have a picture of their own.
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
- `PUT …/rooms/:placeId/state` takes half tiles on the ground in a painted Room (and a Character's own behind a closed counter), below 0 too, and whole tiles on the grid in a grid Room.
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

## Indoors: `cathedral-1` and `brambleford-tea-house-1`

Their data files are made by the town kit and never changed by hand. Everything above holds for them. The answer has one more field, `indoors`; a Room outdoors has no such field.

- `walls`: `{ cols, rows, height }`. Two back walls from the corner at 0, 0; the other two sides are open. Height in px of the drawing.
- `looks`: for `day`, `evening` and `night` `{ colour, glass, glimmer?, sun: { picture, strength } | null }`. They take the place of the outdoor lights, so a night indoors is brighter.
- `lights`: ovals `{ x, y, across, down, halo?, colour, burns: { day, evening, night } }` in px of the drawing. All of the Room's lamps, candles and hearths are here: the things' own `lights` are not drawn as well.
- `fire`, where there is a hearth: `{ picture, x, y, width, height, burns }`; `x, y` is its middle.

Pictures beside the usual ones, each covering the whole background but `fire`: `glass.webp` (white where the glass is), `sun-day.webp` and `sun-evening.webp` (the sun on the floor, in the colours of the glass), `fire.webp`. No outdoor sun, rays, water, wind or smoke in here.

How the light is drawn, for each pixel. `p` is the picture there, things and people on it, 0 to 1; `look` is `looks[day | evening | night]`:

1. `light = p * look.colour`
2. Sun, when `look.sun`: `s = picture * strength`. On the background `light += s * (p + 0.1)`; on things and people `light += s * p * 0.6`.
3. Every entry of `lights` without `halo`: `light += p * pool`, where `pool = colour * burns[look] * max(0, 1 - d) ^ 1.6` and `d = hypot((x - its x) / across, (y - its y) / down)`.
4. On the background only, where `glass` is white: `light = p * look.glass`, or `p * look.glimmer` where that is given and `p` is bright (red over .72, green over .45).
5. Every entry with `halo`: `light += pool`.
6. `fire`, laid over it: `light = 1 - (1 - light) * (1 - fire picture * burns[look])`.
7. Softened at the top: over .9, `.9 + (light - .9) * .35`.

**Doors.** Valcrest and the Cathedral lead to each other. The Tea House and Brambleford lead to each other. Each `step` lies right before the painted door and faces the room; the web stands whoever comes through there, by `?from=`.

## The village: `brambleford-4`

Made by the town kit too, a Room outdoors as Valcrest is: no `indoors`, everything above holds, and no fountain. Its six doors are the six Places the Map joins it to: Brambleford Tea House, Brambleford Guild Hall, Thornbury's Store, Valcrest, The Hushwood and Brambleford Green. All six are painted and lead back to it. The roof of the Guild may still become straw: that is a picture, not data.

## Water: `flow`

`flow` in the data and the answer says which way the river or stream runs on the screen, in the words of `face`: `n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw`. Along a column or a row that is 2 px across to 1 down or up (`se` is 2, 1; `nw` is -2, -1), `e` and `w` straight across, `n` and `s` straight up and down. It is one way for the whole Room; the speed is the web's.

- `valcrest-2`: `se`, as it was drawn before there was a field. `brambleford-4`: `w`, out of Mirror Lake, which lies to the right. Its stream bends, so `w` is the way between: the painted stream lies up to about 30 degrees off it, 26 at the stone bridge.
- Left out: a Room without water, and still water such as a lake. Nothing in it moves then, no bend and no strokes: the still water is painted. `water.webp` still says where lamps shine in it and where mist lies.
- The kit writes it from the form's `water` line, first point to last, by the stretches no house covers.

## What moves, and light outdoors: `lakeside-cottage-2`

Rin's Lakeside Cottage: her room without its roof, porch, garden and shore in one Room outdoors. Doors to The Hushwood, painted, and Mirror Lake, a grid Room. Nobody walks there: `people` and `walkers` are empty. Made by the town kit; the picture to reach is Nao's, `town-kit/cottage/cottage-all.jpg`.

All of these are left out where a Room has none. Places and sizes are px of the drawing, `burns` and `alpha` are by `day`, `evening`, `night`; `light` is what is drawn so far, 0 to 1, `t` the time in seconds.

- `lights`: every light of the Room, in the shape of `indoors.lights` and by its rule (steps 3 and 5 of "Indoors"), after the colour of the hour, which stays the outdoor one. Each lamp's own `things[].lights` are then not drawn as well.
- `fire`: as `indoors.fire`, by step 6. Its picture is `fire.webp`.
- `lanterns`: pictures on black (`<picture>.webp`), laid over by the same step 6; they stand still. `on` is the place of a thing in `things`, from 0: drawn right after that thing, so whoever walks in front covers it. Without `on` it lies on the ground, under everybody.
- `mist`: over the water only (times `water.webp`), under people and things. A bank is `(1 - d2)^2`, d2 from 0 in the middle to 1 at the rim of `width` x `height`. Its x goes `drift * sin(2 pi (t / seconds + phase))`; its thickness is `alpha * (1 - breathes / 2 + breathes / 2 * sin(2 pi (t / 23 + phase)))`. Banks lie over each other as `1 - (1 - a)(1 - b)`. Its `colour` is times the colour of the hour.
- `steam`: a list. Puff k of `puffs` has the age `a = (t / seconds + k / puffs) mod 1`; it lies at `x + spread * (((k * 0.618) mod 1) * 2 - 1) + 3 sin(6 a + k)`, `y - rise * a`, is `from + (to - from) * a` wide, soft as a bank of mist, and `alpha * min(1, 5 a) * (1 - a)` thick. Its `colour` is times the colour of the hour, but never under half.
- `things[].sways`: the thing hangs from the top edge of its picture. Each row goes sideways by `A * down * sin(2 pi t / seconds)`, `down` 0 at the top and 1 at the lowest edge. A is `most`; after the owner used the thing (`use`) it is `pushed`, and back at `most` in `dies` seconds.
- Smoke is in `chimneys`, as everywhere; that of the Cottage is a thin thread, so it is the second of `steam` and `chimneys` is empty. Still water: see "Water".
- With reduced motion mist, steam, flames and swing stand still.

## Fireflies: `hushwood-2`

The Hushwood: an old wood round one great oak, outdoors, with nobody walking in it. Doors to Brambleford and the Cottage, both painted, and Mirror Lake, a grid Room. Its brook flows `w`, and it has `lights`, `lanterns` and `mist` by the rules above; sunbeams and moonbeams are `lanterns` without `on`, so they lie on the painted wood and under everything loose. Made by the town kit; the picture to reach is Nao's, `town-kit/hushwood/hushwood-all.jpg`.

One field is new, left out where a Room has none: `fireflies`: `{ colour, alpha: { day, evening, night }, size, halo, swarms: [{ x, y, across, down, count }] }`, in px of the drawing. Fly k of a swarm, from 0, has `p = k * 0.618 mod 1`, `q = k * 0.382 mod 1`, `s = k * 0.271 mod 1`; `t` is the time in seconds:

- It is at `x + across * (2 p - 1 + 0.25 sin(2 pi (t / (9 + 4 q) + s)))`, `y + down * (2 q - 1 + 0.3 sin(2 pi (t / (7 + 3 p) + s)))`.
- It shines `alpha * max(0, sin(2 pi (t / (4 + 3 s) + p))) ^ 2`. Two round lights are added there, each `(1 - far) ^ 1.6`, `far` 0 in the middle to 1 at the rim: the halo, `halo` wide, at 0.35 of the shine; and the dot, 1.6 times `size` wide at 1.6 times the shine, so that its bright middle looks `size` wide. So the accepted picture is drawn.
- Both are `colour` added, not times the colour of the hour, and drawn last, over people and things. With reduced motion `t` is 9.3, when some are lit in every view.

## A hidden door

A door with `hidden: true` in its data file is told of only when it is open (`.scratch/world-map/spec.md`). `GET /api/painted-rooms/:key` leaves it out, whole. The Chat's answer leaves it out of `painted.doors` too, until the Chat has been behind it; then it is there as `{ key, toPlaceId, open: true, door }`, and `door` is the door as the Room's data would have it. The web adds that one to the Room's doors and keeps nothing of it in its own files. In the kit's form: `door <key> at ... hidden to <Place>`, without a `closed` line. Mirror Lake's way to Beneath Mirror Lake is the first.

## `mirror-lake-2` and `brambleford-green-1`

Made by the town kit, by the rules above; neither has a field of its own.

- **Mirror Lake:** nobody walks there, its water is still. Doors to the Cottage, first, as the first door is the one the screen names at the first look, and The Hushwood, both painted; and the hidden one to Beneath Mirror Lake, where "Look into the water" is. **The lake gives no light:** none of its `lights` lies on open water. Its mist lies on `water.webp`, which for this Room is painted by hand (`water-mask` in the kit's form).
- **Brambleford Green:** the festival green, with four townspeople who walk in the village too. One door, to Brambleford. Its painted lanterns are lit by `lanterns` with `on`, so what they hang on must not sway.

## `brambleford-guild-hall-1`

A Room indoors, made by the town kit, by the rules above. One door, `village`, to Brambleford, whose `guild-hall` leads in. Four townspeople; Hob and Jory are there at night. June is a Character, never one of them.

## `brambleford-guild-hall-6`

The larger one that takes its place, 25 x 17 tiles: Reception and Mess hall, with a low wall between them. The same name, door and rules; what is said and who walks there is its own, seven townspeople. In `-4` twelve adventurers sat at the tables, painted on their benches; in `-5` the same twelve sit there as people who move, and five of the seven townspeople come, sit down for a while and go ("Who sits"). Under the key `-4`, whose pictures do not show them, the API serves it without seats and without the two uses that speak of them. June is behind a closed counter. The first Hall stays in the API for as long as a Place has its key, and its pictures in the web. `-2` and `-3` were drawings that never came into the app; `-4` has the same ground, doors and spots.

A Place that goes from one to the other needs its painted Room taken out in between (`key: null`): the two have one name, so its spots would be kept, and they mean nothing in the other.

## `thornburys-store-2`

A Room indoors, made by the town kit, by the rules above. One door, `village`, to Brambleford, whose `store` leads in. Four townspeople; Old Tobin and Jory are there at night, until they go home. Hazel is a Character, never one of them: she has the first of its four `standing` spots, behind her closed counter; shelves, jars and oven are used across it. `thornburys-store-1` had an open counter and never was on live.

## `valcrest-guild-hq-4`

Valcrest Guild Headquarters, a Room indoors made by the town kit, by the rules above: 30 x 20 tiles, Reception and Mess hall with a balustrade between them, the largest hall there is. One door, `valcrest`, to Valcrest, whose `guild` leads in. Eight townspeople. The counter runs from wall to wall and nobody has a spot behind it. Cecile is a Character, never one of them: she has the first of its four `standing` spots, behind her own table, on ground the start reaches, so it has no `rows`. `valcrest-guild-hq-1` and `-2` were drawings that never came into the app.

## `aurum-exchange-2`

The Aurum Exchange, a Room indoors made by the town kit, by the rules above: 32 x 20 tiles, trading hall and counting house. One door, `valcrest`, to Valcrest. In `valcrest-4` the door `exchange` leads in. **`valcrest-2` has no door to it:** no house on that square is the Exchange. Its signpost says so and where to go in. Who has been there goes in from the list of Places in Valcrest, or from the World Map's, as into every Place that lies inside another without a door (`.scratch/world-map/spec.md`). Six townspeople. The counter runs from wall to wall and nobody has a spot behind it. Countess Vespera Croix is a Character, never one of them: she has the first of its four `standing` spots, behind her own desk, on ground the start reaches.

## `opal-palace-3`

The Opal Palace, a Room indoors made by the town kit, by the rules above: 42 x 22 tiles, throne room, ballroom and garden court side by side. The throne is the only seat of the throne room. Eight townspeople; the courtier bows before the throne (`act`). Lady Aurelie Vellacourt is a Character, never one of them: she has the first of its four `standing` spots, by the side door, on ground the start reaches. `opal-palace-1` and `-2` were drawings that never came into the app.

Two doors: `valcrest`, to Valcrest, whose `palace` leads in (in `valcrest-2` it was `north-street`); and `archives`, to The Royal Archives. Until the story has been there it is closed as every other: the lock, its own line and "You haven't been there yet."

## `royal-archives-2`

The Royal Archives, beneath the palace, a Room indoors made by the town kit, by the rules above: 36 x 22 tiles, reading hall, bindery and a strongroom nobody gets into. One door, `palace`, up to The Opal Palace, whose `archives` leads down. Five townspeople. Lady Aurelie Vellacourt has the first of its four `standing` spots, beside her chair, on ground the start reaches. `royal-archives-1` never came into the app.

## `valcrest-4`

Valcrest with a front for each Place inside it that had none, made by the town kit from a form (`valcrest-2` was typed by hand). It has its own key, as its pictures and layout are new; `valcrest-2` is served until no Place has it.

- **Doors:** `cathedral` and `guild` as before; `palace`, `exchange`, `townhouse` and `chapter-house` are new, each with its own `closedLine`; `east-road`, to Brambleford. `north-street` is no door of the owner's any more: the street is there, and townspeople come and go along it.
- **Who stood in the square stays:** the two have one `name`, so a change of key clears nothing. 40 half tiles of before are under a new front or lamp; a spot saved there is answered as the nearest ground, 1.8 tiles away at most, and the saved one is kept as it was.
- The signpost names the way to each. The lantern maker's shop has left the square.

## The last three

`azure-order-1` (Azure Order Chapter House, 38 x 22 tiles), `croix-townhouse-1` (Croix Townhouse, 34 x 20) and `mirror-lake-deep-1` (Beneath Mirror Lake, 36 x 22): Rooms indoors made by the town kit, by the rules above. Nobody walks in them yet. The first of the four `standing` spots is for Dame Isolde Blauvelt, for Countess Vespera Croix and for Mira. The first two have one door, `valcrest`.

**Beneath Mirror Lake** stays hidden until the story has been there, as a Place (`.scratch/world-map/spec.md`). Its only door, `mirror-lake`, is a hidden one too, so `GET /api/painted-rooms/mirror-lake-deep-1` names no Place; whoever is there has been there, so it is always in the Chat's answer. It has no sun on the floor at any hour: its looks have `sun: null`.

Their `lights` hold light from windows and arches as well as lamps: that is weaker by night, or gone.

## Under water

`underwater`, an optional field of any Room; `mirror-lake-deep-1` is the first. Every part may be left out, and none needs a picture. The web draws it (`apps/web/lib/painted-underwater.ts`); `GET /api/painted-rooms/:key` only serves it.

- `ripples`: light that wanders over the floor, under things and people. `strength` by light; `walls`, four at most, are the footprints of walls that stand in the room, which it leaves out. Indoors only.
- `bubbles`: `wells` they rise from. One on the footprint of a thing belongs to that thing.
- `shoals`: fish on a round, which give way to people.
- `weed`: the things, by `pictures`, that sway; `most` is 7 px of the drawing at most. Indoors only.

With reduced motion there are no bubbles and no fish, and the light and the weed stand still. In the kit's form: `underwater <file>.json`.

## Nobody who cannot move

The owner, 2026-12-31, for every Room: no painted person who stands or sits still. Whoever is in a Room is a Character or one of the townspeople, who move. No thing has a person on it, and no text speaks of somebody who is not there. A person comes back as one who moves, with an empty bench or stool under them.

## Who sits

`townspeople.tables`: the seats of the Room by company, each with the thing to use (`use`) that a tap on somebody without words of their own is. A seat is the middle of a stool, or of one person's part of a bench; `on` is that bench or stool, by its place in `things` from 0; `face` is the way to the table. `who` is always there, by the name of their pictures; without it the seat is free. A seat without `on` is a post: somebody stands there, such as a clerk behind a closed counter, and nobody else walks within 0.9 of a tile (`circle`: a couple who dance round it).

A step of a round may say more than its `stop`: `sit` is a table, where they take a free seat for `townspeople.sit` seconds (30 to 75) and stand at the stop when there is none; `act` is something they do once when they have come there.

What they do on a seat, when and for how long is the web's, by the pictures there are (`<who>_sit_<way>_<pose>` in `things-4.json`): whoever has no picture at rest, or none of something they do, is not drawn. So a pose painted again changes the pictures only, never this data. The kit checks all of it (`town.py check`, `town-kit/indoors/SEATED.md`): seats with a bench under them, a table before them and floor behind the free ones, one more free seat than people who come to sit, pictures for everybody both ways, and posts that leave a way past.

## A new key for new pictures

The browser keeps what is under `/room/` for a year, so a Room whose pictures change gets a new key and its pictures a new folder, also when its data is the same. On 2026-12-30: `brambleford-2` to `-3` (bread in the shop window; a dark shadow at the inn), and `lakeside-cottage-1`, `hushwood-1` and `mirror-lake-1` to `-2` (the lantern post; in the Cottage the bookcase too). Nothing else in their data changed. On 2026-12-31: `brambleford-guild-hall-4` to `-5` (the swordswoman's second step; the twelve who were painted on their benches are pictures of their own now, on empty benches). On 2027-01-02: `valcrest-3` to `-4`, `brambleford-3` to `-4`, `brambleford-guild-hall-5` to `-6`, `valcrest-guild-hq-3` to `-4` and `aurum-exchange-1` to `-2` (without the old drawings of the 18 walkers who have a picture of their own; in the three halls who always sits or stands is smaller, and some are darker). The other Rooms of those walkers keep their key, and the web leaves the old drawings out.

The former keys stay on the list in `index.ts`, as the new Room under the old key, and the web keeps their pictures: a Place has its key until it is given the new one, after the release. That change keeps where people stand, as every change to a Room of the same name does. Once no Place has a former key, it and its pictures may go.

## Where Characters stand

One field is new, left out where a Room has none: `standing`: `[{ col, row, face, for? }]`, the best first. `for` is a Character's name as the Story gives it. The API only serves it; the web gives the spots out when the Room opens, to each Character in turn:

1. The saved spot, when it can be used, as in every Room. Nothing here moves whoever has one.
2. Else the spot `for` them, also with a townsperson before the counter; with the owner or a Character on it, the nearest free half tile of their own ground. The name is compared as a door's Place is: any case or spacing.
3. Else the first spot without `for` that is free by the web's own rule: clear of the owner, of the other Characters and of the townspeople.
4. Else the free half tile nearest to one of those spots, no further to a side of the screen than they are.
5. Else as in a Room without the field. In a small Room with many in it, a tile from everybody will do: nobody is left out.

**Somebody's own ground** is all within 3.5 tiles' walk of the spot `for` them, less what is under a tile from a stop of the townspeople. So it ends at the counter's end, not at a ring around the spot. Nobody else is put there by 3 to 5 or strolls there, Characters and townspeople alike; the owner may walk in where the ground is open. In a Room with `standing`, 4 and 5 leave out half tiles where a thing hides whoever stands there, and no Character strolls to one.

Who has a saved spot is placed first, then who has a spot `for` them, then the others. On their own ground they look `face` when put there, and stroll at most 1 tile from their spot; the others stroll as ever. A Character who is renamed is one without a spot of their own. In the kit's form: `standing 3 1.5 sw for <name>`; `town.py check` holds the spots against the ground, the start, the doorways and each other.

The Guild Hall is the first: June behind her counter, good spots before it. Thornbury's Store is the second, with Hazel behind hers; Valcrest Guild Headquarters the third, with Cecile at her table, and The Aurum Exchange the fourth, with the Countess at her desk. It is scenery like the rest: in no prompt and in no table until the web saves where somebody stands.

### A picture for each person

Whoever is in `painted/people.ts` (look -> file, one list for every Room) has a picture of their own, `/room/people/<file>.webp` and `.json`, that every Room they are in shares. The API tells a Room of its own people only, in `townspeople.sheets` (`withSheets`); a Room without any is answered as before, and a data file never has the field. The web then leaves that person's drawings in the Room's picture out. The list and the files are written by the town kit (`town-kit/people/bring.py`), never by hand; a changed picture is the next number, for browsers keep a file for a year.

### Behind a closed counter

A counter may run from wall to wall, so that nobody walks round it. Whoever it belongs to then stands on ground of their own that the start does not reach. Such a spot is served with one more field, `rows`: strings as `ground.rows`, on the same half tiles, `1` where that Character can walk to from their spot.

- `rows` is there only on a spot `for` somebody, and only when the start does not reach it. A spot the start does reach, such as June's in `brambleford-guild-hall-1`, is served as before.
- No half tile of `rows` is in `ground.rows`, so every rule that reads the ground keeps the owner, the townspeople and the other Characters out.
- The API works it out, as it does the ground, by the same rule: walkable, not closed, clear of every footprint, inside the picture, not hidden by a house. A spot in a wall or a thing gets no `rows`.
- `PUT …/state` takes a half tile of `rows` for that Character only; for the owner or anybody else it is `422.004.149`, and nothing of that request is saved. `GET …/rooms/:placeId` answers it as saved. A Character who is renamed is answered the nearest ground before the counter.

In the kit's form the floor behind the counter needs a `walk` line of its own. `town.py check` counts the spot as closed off, still refuses one in a wall or a thing or without a name, and holds that the owner comes within 3 tiles of it, to talk across.

## Database

`PaintedRooms1764850000000`: `story_place.painted_room` (text, null for a grid Room), and the four spot columns from integer to real, half tiles from -100 to 100. Down removes the spots of painted Rooms and puts the grid's checks back.

## Local data

`node apps/api/scripts/local-valcrest.mjs --time night --open cathedral,guild` with `npm run dev` running. It makes a Story whose Chat is in Valcrest and prints the page's address; `--story` and `--chat` change the light or doors of one it made; `--key` picks the layout, and without it a Place keeps the one it has. It refuses anything but a local dev or test database.

`--indoors` joins the Cathedral, Brambleford, the Tea House, The Hushwood, the Lakeside Cottage, Mirror Lake, Brambleford Green, the Guild Hall, Thornbury's Store, Valcrest Guild Headquarters, The Aurum Exchange, The Opal Palace, The Royal Archives, Azure Order Chapter House, Croix Townhouse and Beneath Mirror Lake to that Story, and their other neighbours on the grid, and puts each smaller Place inside its bigger one (`.scratch/world-map/spec.md`), each with its doors back when it has no layout. It prints their addresses too.

## Out of scope

The screen, other painted Rooms, an editor control to pick one, live data.

## Tests

`apps/api/test/painted-rooms.spec.ts` and, for the Rooms indoors, `painted-indoors.spec.ts`, for the village, `painted-village.spec.ts`, for the Cottage, `painted-cottage.spec.ts`, for The Hushwood, `painted-hushwood.spec.ts`, for Mirror Lake and the Green, `painted-lake-green.spec.ts`, for the Guild Hall and where Characters stand, `painted-guild-hall.spec.ts`, for Thornbury's Store, `painted-store.spec.ts`, for Valcrest Guild Headquarters, `painted-headquarters.spec.ts`, for The Aurum Exchange, `painted-exchange.spec.ts`, for The Opal Palace and The Royal Archives, `painted-palace.spec.ts`, for `valcrest-4` and the last three, `painted-last-three.spec.ts`, for a closed counter, `painted-closed-counter.spec.ts`, for a picture for each person, `painted-people.spec.ts`; the grid's own, `chat-rooms.spec.ts` and `room-layout.spec.ts`, stay as they were but for the migration order.
