# Spec: Lives of their own (quiet, visitors, and Bonds that add up)

Status: done, on live since 2026-12-22 (271940c; the Diary fix 7bfd0a5). Story 7 is Quiet.
Builds on: [Meanwhile](../meanwhile/spec.md), [Character minds](../character-minds/spec.md) (Goals), [Bond axes](../bond-axes/spec.md), [Style controls](../style-controls/spec.md) (Pacing), [Loose ends](../loose-ends/), [Growing cards](../growing-cards/spec.md)

Asked 2026-12-22. The user: "ตัวละครอื่นๆ ไม่มีชีวิตประจำวันเป็นของตัวเองเลย เอาแต่ตามฉัน ฉันแทบไม่ได้อยู่คนเดียวเลย" (the other Characters have no daily life of their own, they only follow me, I am hardly ever alone). Settled with the user in three rounds the same day.

## Problem

Read on live Chat 9 (Story 7), 88 written replies:

- 48 replies have four or more Characters speaking; the user's Role is truly alone in two.
- Goals come only from the latest exchange, so nearly all are about the Role ("watch Rin write her line").
- A Meanwhile needs three silent replies, so a Character who stays beside the Role never has one.
- Nothing tells the Narrator to limit company, send visitors home, or let quiet last.
- Bonds: 1 change. All Chats: 59 changes in 286 replies up to 2026-11-11, 27 in 977 since. Isolde still holds "The demon lord?" (trust -2) after supper, a promise and carrying the Role's letter. Part of the early rate is Bonds measured for the first time.
- `Goal of Juniper 'June' Verdane: unknown name`: the card says `Juniper "June" Verdane`, the model wrote single quotes.
- Thai misread: "ถ้ารู้ก็ดี" (good that you know) became "she knew already", and was kept as a Memory.

## Decisions (the user's)

1. **Company**, a Story style control beside Pacing: **Quiet** or **Natural**. Natural is the default and says nothing, so every other Story plays as it does now. Story 7 will be Quiet.
2. Quiet: on an ordinary day at most **two** other Characters in a scene, unless the user invites more or it is a big event.
3. Quiet: a Character may come uninvited, **seldom**, with a real errand of their own, stays briefly, then leaves.
4. **Wanting to be alone** is read from what the user writes (sends people away, goes to sleep, asks for quiet). No button. It lasts until the user goes out or calls or invites someone: no time limit.
5. One exception: a Character with a **standing appointment** with the Role may come for it, **once per appointment**. Sent away, they go and the quiet returns, but they need not give in at once: they may grumble, sulk or argue a little first, in character. A Character whose card has them live at the Role's door (Mira in the lake) nearly always keeps away too, and only once in a long while shows themselves.
6. Invited, a Character is **sometimes busy**: puts it off, or leaves early, with a reason from their own life.
7. Their lives show as **rumours and traces** in the scene (Hazel mentions what Isolde is doing) and in Meanwhile as now. No cutaway scenes without the Role.
8. Lives of their own (6, 7 and aims that are not about the Role) hold in **every** Story; 2 to 5 only in Quiet.
9. **Bonds** grow gradually: about one good in-story day together may move one level one step; a big event moves at once.
10. Thai: instruct the model to read idioms and jokes. A translation step before each turn only if measuring shows that is not enough.

## Limits

- Natural must leave the turn prompt byte for byte as it is, apart from decision 8 and the Thai line.
- The cached system message stays stable within a Chat; anything that changes by turn goes in the trailing message.
- State kept at a Message goes back with it (rollback, Reset, Branch), as the ledger does.
- Everything measured with `eval:live --host nanogpt` (recorded at $0). No paid host.
- No commit, push or deploy without the user's order.

## Tickets

01 prove why Bonds stand still · 02 Bonds over a stretch · 03 names with quotes · 04 Company and quiet · 05 aims and traces · 06 Thai and voices · 07 the Company control on the web · 08 measure
