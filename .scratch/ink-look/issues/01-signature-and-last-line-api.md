# 01 A Character's Signature, and the last line for Home (API)

Status: ready-for-agent
Type: AFK
Blocked by: nothing

Section 8 of the brief says what the screens need and what stands in when it is missing.

## Wanted

1. **Signature on a Character**: a colour, 1 to 8 or null, and a piece, a short key such as `witch-hat` or null. Null keeps today's colour by place in the cast. Given out wherever the web gets a Character with their colour, and can be written through the Character's own update. A Copy of a Story, a Character card and an export keep them, as they keep other fields of a Character. No prompt ever has them.
2. **The Story list's `latestChat`** also gives: the last line a Character said (speaker, name as shown, plain text of about 200 characters), that speaker's colour worked out and piece, up to three Cut-outs with the speaker first, and the picture of the Place where the Chat stands.

## Must hold

- The last line comes from the version of the reply that is showing. Never the player's, never the Narrator's, never one a Rollback took back.
- Names as the player knows them (Introduced as, not met yet): nothing is given away on Home that the Chat does not show.
- Every new field may be null, and an older web keeps working.
- Home opens as fast as before: measured with 10 Stories and one Chat of 600 lines, the queries counted.
- The migration only adds, with nulls; going back to the version before it loses nothing.

## The shape (Haru, 2026-12-26, for issue 02)

On every Character of a Story (`GET /api/stories/:id` and every answer that carries the whole Story):

```ts
signatureColour: number | null; // 1 to 8; null: the colour by place in the cast, as now
signaturePiece: string | null;  // a key such as 'witch-hat'; one the web does not know counts as null
```

Written with `POST /api/stories/:storyId/characters` and `PATCH /api/stories/:storyId/characters/:characterId`: both optional, `null` clears, left out changes nothing. 400 for a colour that is not a whole number from 1 to 8, or a piece that is not lower case letters and digits joined by single hyphens, 40 characters at most (an empty text is refused too: send `null`).

On each Story of `GET /api/stories`:

```ts
interface LatestChat {
    id: number;
    sceneName: string | null;
    lastLine: LastLine | null;        // null: no Character has said anything in this Chat
    figures: Figure[];                // 0 to 3, never null
    placePicturePath: string | null;  // null: no Place yet, or no picture of it
}
interface LastLine {
    characterId: number;
    name: string;           // Introduced as when there is one, else the name on the line in the Chat; the whole name, not the short one
    shortName: string;      // what to show; see the change of 2026-12-26 below
    text: string;           // plain, one paragraph, cut to 200 characters with an ellipsis
    colour: number;         // 1 to 8, worked out: their Signature's, else by place in the cast
    piece: string | null;
}
interface Figure {
    characterId: number;
    cutoutPath: string;     // relative to the image folder, as referenceCutoutPath is
}
```

```json
{
    "id": 9,
    "sceneName": "The lamp room",
    "lastLine": { "characterId": 41, "name": "Mira Vance", "shortName": "Mira", "text": "Boots off, keeper.", "colour": 3, "piece": "water-drip" },
    "figures": [
        { "characterId": 41, "cutoutPath": "reference-images/story-7/mira-cut.png" },
        { "characterId": 42, "cutoutPath": "expressions/story-7/kai-proud-cut.png" }
    ],
    "placePicturePath": "stage/story-7/place-1f2e3d.jpg"
}
```

What to count on:

- `figures[0]` is always the speaker. When the speaker has no Cut-out, or there is no last line, `figures` is empty: show the Cover.
- The others are those who spoke most recently before, so never one the player has not met. A Character without a Cut-out is left out. Their own Cut-out comes first, else the proud one, else the joy one, as on the Story page.
- A last reply of narration alone does not empty `lastLine`: the last spoken line before it stands. The Opening counts.
- Only what is said: a sure stage direction in the line is left out, the stars go (the rule is below), and the Replace rules the Chat shows are applied. No quote marks are added.
- An older API sends none of the new fields: read each as null when it is left out.

### Changed after Hana's check (Haru, 2026-12-26, for issue 02 points 1 and 8)

- New: `lastLine.shortName`. Show it as it is; do not call `shortNames` on `name` any more. It is what the Chat has at the start of that line: the given name or the nickname, and the whole name when another of the cast would be called the same. With Introduced as, it is that name cut by the same rule. An API without it: fall back to `name`.
- `name` stays, whole.
- `text` keeps every word that may have been said. The stars go, and only two kinds of `*…*` go with them: one in brackets, `*(a pause)*`; and several words from a small letter where a sentence would begin, with a sentence after them, `*quietly, to the door* Who is there?`. Any other action, such as `*She turns.*`, stays as words, since it cannot be told from words said with weight.
- `text` may hold quote marks of its own.
- The API's rule for the short name is a copy of `apps/web/lib/short-name.ts`; `apps/api/test/short-name.spec.ts` fails when the two differ.
