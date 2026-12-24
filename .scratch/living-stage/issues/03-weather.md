# 03 Weather

Status: resolved (Hana PASS 2026-12-24)
Blocked by: none (the user said yes to the pictures, 2026-12-24)

Decision 2, "Weather" and "Money" under How. The prompts are ready: `weatherPrompt(weather, indoors)`.

## What to build

- **The Judge's answer** is the present state each time, `clear` included. Missing or not one of the words: what was noted before stands. `sky` in `STAGE_WEATHERS` becomes `eclipse`.
- **Kept where a rollback, a Regenerate, a Branch and a deleted Message already carry it**, as the Place is (`detail_change`), never only on the Chat. It is not shown in the Info box.
- **A picture per Story, place, light, weather and indoors or not.** Existing rows are clear ones and stay as they are. The clear picture in that light is drawn first, the weather one is edited from it.
- **Only clear pictures are a base or a stand-in:** `readyPlaces(...)[0]`, relighting, the Story editor's Places, Places drawn ahead and the Map never pick a weather picture. Until the weather one is ready, the clear one shows.
- **A clear picture redrawn, uploaded or removed drops the weather pictures made from it**, rows and files; a renamed Place takes them along.
- **Each line shows its own moment:** `places` in the Chat's stage gets an entry where the place or its weather changed, one per Message. No new field for the web, unless the web cannot do without.
- Dress the stage off: clear pictures only, and nothing asked.

## Done

- Every Judge prompt of a Chat that does not dress the stage is byte for byte the same (a test).
- Tests: rain to clear, walking indoors in the rain, a rollback past the rain, a Branch, an earlier line, a clear picture replaced.
- Eval scenes on the free host, 6 samples each: rain, fog, an eclipse, clear after rain, going indoors while it rains, weather only talked about or remembered (stays as it was), an odd sky that is no eclipse (`clear`).