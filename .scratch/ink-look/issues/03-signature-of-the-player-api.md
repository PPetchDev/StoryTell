# 03 The player's Signature (API)

Status: ready-for-agent
Type: AFK
Blocked by: nothing (01 is built)

The owner, 2026-12-26 (seq 10150): "แสดงรูปของฉันให้เหมือนตัวละครอืนได้ไหม?" (can my picture show like the other Characters'?).

The same two nullable fields as on a Character, `signatureColour` and `signaturePiece`, on the **Role** and on the **Persona**, with the same rules, written through their own updates and kept by a Copy. Given out with the Chat beside the Role image and the Persona images. No prompt ever has them.

Read on live, 2026-12-26: the Roles of Stories 5, 7 and 8 have all 21 Expressions with a Cut-out each; 1 and 6 have no picture. Only Story 8's Role image has a Cut-out of its own. No Persona has a picture. `message.face` is set on most of the player's Messages, by the player or by the Judge.

## The shape (Haru, 2026-12-26, for issue 04)

On the Role of a Story (`story.role`, in every answer that carries the whole Story) and on every Persona (`/api/personas`):

```ts
signatureColour: number | null; // 1 to 8
signaturePiece: string | null;  // a key such as 'fox-tail'; one the web does not know counts as null
```

Written with `PATCH /api/stories/:storyId/role`, and `POST /api/personas` and `PATCH /api/personas/:personaId`. The rules are those of issue 01: both optional, `null` clears, left out changes nothing, 400 for a colour that is not a whole number from 1 to 8 or a piece that is not a key.

On the Chat (`GET /api/stories/:storyId/chats/:chatId` and every answer that carries the whole Chat), beside `roleImagePath` and `personaImages`:

```ts
roleSignatureColour: number | null;
roleSignaturePiece: string | null;
personaSignatures: { personaId: number; signatureColour: number | null; signaturePiece: string | null }[]; // never null
```

```json
{
    "personaId": null,
    "roleImagePath": "role-images/story-8/picture-1f2e3d.png",
    "roleSignatureColour": 6,
    "roleSignaturePiece": "fox-tail",
    "personaImages": [],
    "personaSignatures": [{ "personaId": 3, "signatureColour": 2, "signaturePiece": null }]
}
```

What to count on:

- `null` stays `null`: the player has no place in the cast, so the API works out no colour for them. The web draws its neutral frame.
- `personaSignatures` has the worn Persona and those the Chat's Messages were written as, each only when it has a colour or a piece. A Persona is there even without a picture. One that is deleted is gone from it, and its Messages have `personaId: null`, as now.
- Take the Signature by the Message's own `personaId` (null: the Role), not by the Persona worn now, as with the pictures.
- It is read live: a change shows on old Messages too.
- A Persona never falls back to the Role's Signature.
- An older API sends none of the new fields: read each as null, and `personaSignatures` as empty.
