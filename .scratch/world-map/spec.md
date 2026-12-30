# Spec: World Map, Places inside Places, hidden Places

Status: the API is built since 2026-12-30, not committed, not on live. The screens are not.

Asked 2026-12-30 by the owner:
- "ซ่อนไว้ก่อน": the name Beneath Mirror Lake gives the Story's Secret away on the Map.
- "เปลี่ยนจาก room เป็น place และ map เป็น world map โดย world map จะแสดงสถานที่ใหญ่เท่านั้น": the World Map shows the big Places only; Brambleford Green is met by going into Brambleford.

## Shape

Two marks on the Place, `story_place`, both set by whoever makes the Story:

- `insideId`: the bigger Place it lies inside, or null. One step deep: the bigger one lies inside none.
- `hiddenUntilVisited`: a Chat that has not been there is told nothing of it.

They are on the Place because every way its name comes out reads the Places: Map, Rooms, grid doors, painted doors. A mark on a door would leave the Map and the lists. A list in the code would tie the app to one Story.

**What a Chat is told** is worked out in one spot, `RoomManagerService.openPlaces`. A Place is open when the Chat is or has been there, as before, or has been at a Place inside it. A hidden Place that is not open is not there: nor is what lies inside it. Every answer below takes its Places from that.

## API

- `GET /api/stories/:storyId/chats/:chatId/places` (new): `{ places: [{ id, name, looks, x, y, floor, insideId, pictures }], met }`. The author's list less what is hidden from this Chat; `met` has only the places this Chat has been at. Nothing in it says that something is missing.
- `GET .../chats/:chatId/rooms`, `.../rooms/:placeId`, `PUT .../state`: as before, without a hidden Place in the list and without a grid door to it. Asked for by its id it is `404.003.160`, the answer for an id nobody has; a closed Place is still `403.004.143`. A painted door to it is `toPlaceId: null`, painted wall. A door that is itself marked hidden is not there at all (`.scratch/painted-rooms/spec.md`, "A hidden door").
- `GET /api/stories/:storyId/places`: the author's list, every Place, now with `insideId` and `hiddenUntilVisited`. No page of a Chat may read it.
- `PATCH /api/stories/:storyId/places/:placeId` takes `insideId` (null: none) and `hiddenUntilVisited`. A bigger Place outside the Story is `404.003.160`; itself, one that lies inside another, or a Place with others inside it is `422.003.161`.

## A painted World Map

A Story may have one, as a Place may have a painted Room: a picture that comes with the app, picked by its key. The first is `silver-fox-1`, Nao's painting (`Shared/town-kit/world-map`); what the screen does with it is section 3 of the brief `2026-12-30-world-map-brief.md`.

**One more field in the list of Places,** `worldMap`, in the Chat's answer (`GET .../chats/:chatId/places`) and in the author's (`GET /stories/:storyId/places`). A Story without one has no such field, and its Map is as before.

```ts
worldMap?: {
    key: string;                               // 'silver-fox-1': the folder of its pictures
    width: number; height: number;             // 941 x 1672; every number below is px of the painting
    chimneys: { x: number; y: number }[];      // they always smoke
    places: {
        placeId: number;
        touch: { left: number; top: number; right: number; bottom: number };   // the ground that answers a tap
        nameAt: { x: number; y: number };      // the middle of the name's plate
        pin: { x: number; y: number }; ring: { x: number; y: number };         // when the story is there, or inside it
        veil: { x: number; y: number; across: number; down: number };          // not visited: an oval, from its middle to its edge
        mist: { picture: string; x: number; y: number; width: number; strength: number }[];   // not visited: clouds, by their middle
        chimneys: { x: number; y: number }[];  // smoke only once the Chat has been there
    }[];
}
```

- Which Place: by `placeId`, set when the Story is given the map, so a new name changes nothing. The name, `insideId` and pictures are in `places` beside it; visited is `open` in `.../rooms`; the light is the Chat's `timeOfDay`.
- **A spot whose Place is hidden from this Chat, or gone, is not in `places`.** In the author's list all are there: a page without a Chat leaves out the spots of Places it does not show.
- A big Place without a spot is in `places` of the answer and not in `worldMap.places`.
- The pictures are the web's own: `day.webp`, later `evening.webp` and `night.webp`, and `clouds/<picture>.webp`, in a folder named by the key.
- `PUT /api/stories/:storyId/places/world-map` with `{ "key": "silver-fox-1" }`, or `{ "key": null }` for none, answers the author's list. It ties each spot to the Story's Place of that name; given again, a spot keeps the Place it has as long as that is there. A key not on the list is `404.003.181`; a Story with none of the Places on it is `422.003.161`.
- Data: `apps/api/src/model/stage/painted-map/`. Table `story_painted_map`: Story, key, and which Place each spot is. A changed painting is a new key.

## Decisions

- **Been only at the Green, Brambleford is open.** Else the Chat were locked out of the way to its own scene.
- **The mark works on visits made before it.** A Chat that stood only at the Green, its door back locked, gets the painted village the moment `insideId` is set.
- **`currentPlaceId` stays the Green.** The World Map finds the big one by the Green's `insideId`.
- **Inside, not reached by a door:** the list of Places inside comes from `insideId`, not from doors, so the Royal Archives are met in Valcrest though only the Palace has a door that way.
- **A visit is never taken back** when its Message is, as before; so a hidden Place seen once stays seen.
- **A removed bigger Place** leaves those inside it on their own.
- **The AI:** the Judge has every Place's name to answer with, hidden ones too, as before; without it the story could not get there. The marks are in no prompt.

## The Silver Fox

| Big, on the World Map | Inside it |
|---|---|
| Valcrest | The Opal Palace, The Royal Archives, The Cathedral of Saint Lumen, Valcrest Guild Headquarters, The Aurum Exchange, Azure Order Chapter House, Croix Townhouse |
| Brambleford | Brambleford Guild Hall, Thornbury's Store, Brambleford Tea House, Brambleford Green |
| The Hushwood | |
| Rin's Lakeside Cottage | |
| Mirror Lake | Beneath Mirror Lake, hidden until visited |

`local-valcrest.mjs --indoors` sets a local Story up so.

## Database

`PaintedMap1764870000000`: the table `story_painted_map`, gone with the Story. Down drops it.

`PlacesInside1764860000000`: `inside_id` (null, to `story_place`, set null on delete, never itself) and `hidden_until_visited` (false). Down drops both.

## Tests

`apps/api/test/places-inside.spec.ts`.
