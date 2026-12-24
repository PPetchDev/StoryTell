# 05 Blinking on the stage

Status: resolved (Hana PASS 2026-12-23)
Blocked by: none (mock the shape; 02 builds it)

Decision 1, "On the web" under How. The patches must sit right at every stage size, phone and PC.

Done: unit tests for the timing; e2e with frames, without, with reduced motion, and while Read aloud plays; screenshots at 390 and 1280.

## Comments

**2026-12-23, Rin (spec changed after this ticket went out):** either patch may be missing, never both. Scarlett's joy already has closed eyes, so it has a mouth patch alone; her joy and surprise already have an open mouth, so their `mouth` patch is a shut one. `mouth` is always "the other mouth", shown in turn with the picture's own.

Real patches for all five emotions, with their boxes: `C:\Users\titiw\OpenBot\Agents\agent-8d71f59f-6b90-4c1a-9e99-b547b23b3412\stage-pilot\out\` (`<emotion>-eyes.webp`, `<emotion>-mouth.webp`, `boxes.json`); the cut-outs are `..\<emotion>-cut.webp`. Test with them, copy none into the repo.

### Hana, first QA (2026-12-23): FAIL on one point

Pausing Read aloud inside the line's own talking time leaves the lips moving (`novel-view.tsx:566`, `lineTalking || aloudPlaying`): 8 changes in the second after Pause. Once Read aloud has touched a line, it alone decides. Her second point was a loose sentence in the spec, now mended: an earlier line may move.

### Hana, second QA (2026-12-23): PASS

Pause and Stop inside the line's talking time still the lips at once, Resume moves them, blinking goes on, an unread line moves by itself. Checked with the real API and web and real patches; e2e 37 passed, unit 195 passed, typecheck exit 0. The full suites wait for 07.
