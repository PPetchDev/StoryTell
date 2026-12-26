# 01 Introductions (API)

Status: resolved (on live 2026-12-25, 2d1f9c7)
Blocked by: none

"The Story page: its words" in the spec.

- `introduction` on a Story and on a Character, plain text, default empty, 600 and 140 characters, saved like the other fields.
- Answered wherever the whole Story or Character is; the Home list also gets the Story's, so the page can open without a second wait if the design wants it.
- Duplicate Story takes them along. A Character card we export and read back keeps the Character's; a card from another app leaves it empty.
- The Assistant and Draft from idea neither read nor write them yet.
- `CONTEXT.md`: **Introduction**, and **Story page**.

## Done

- Migration up and down on filled data.
- A test that no prompt of any kind holds an introduction, and that the prompts of a Story with and without one are byte for byte the same.
- Limits, empty, Duplicate, export and import tested.
