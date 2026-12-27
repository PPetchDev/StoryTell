# 03 Covers on Home (API and web)

Status: ready-for-agent
Type: AFK

Three moving Covers weigh 9.5, 6.2 and 5.9 MB at 640 px. A first visit is 22 MB, and a Chat opened from Home waited 10 to 20 s for its words on a usual phone line; 3 s with the pictures blocked.

- API: `still=1` beside `w` answers the first frame alone. The moving file at 320 and 640 is made much lighter, about 1.5 MB or less each, with no loss a person sees at that size: fewer frames a second, quality, method. The original file is never changed. Browsers and the thumbnail folder keep the old ones for good, so the new ones need a new address.
- Web: Home shows the stills at once. A Cover moves only while it is on the screen, one after another, once the page is quiet; none with reduced motion or data saving. Leaving Home, or a tap on a Chat, ends the loading of Covers. No box moves, no flash when it starts.

Decides: Home's first visit under 1.5 MB until it can be used; from Home to the first words of Chat 9 in 4 s or less on the usual line (10 Mbps, 60 ms, CPU 4x), measured as in `hana-scripts/home2.mjs`; the moving Covers beside today's, frame by frame, at phone size.

## The addresses

Written by Haru, 2026-12-27, before the build.

| Address | Answers |
|---|---|
| `/api/images/<path>?w=640&still=1` | the first frame alone, a still WebP |
| `/api/images/<path>?w=640&v=2` | the lighter moving file |
| `/api/images/<path>?w=640` | as today, the heavy moving file |

- `w` is 320, 640 or 1280, as today. Both new ones need `w`; `still` takes only `1`, `v` only `2`, and not both at once: anything else is a 400.
- For a picture that does not move, all three answer the same still thumbnail. `mayMove(path)` (`.webp`) in `lib/story-page.ts` stays the way to tell which Covers to ask `v=2` for.
- All are kept for good by the browser (`immutable`). If the recipe ever changes, the number goes up.
- The first frame of `v=2` is the same frame as the still, in the same shape, so the change from one to the other does not jump. Its file is 480 pixels wide at `w=640`, so the box must come from the page or the still, never from the moving file's own size.

## The API is built (Haru, 2026-12-27, not yet through QA)

- `v=2`: at most ten frames a second (every second one of today's), 320 wide at quality 55, or 480 wide at quality 40 for `w=640` and `w=1280`. Made the first time it is asked for, 3 to 4 s on the PC, then kept.
- Tried and left: 640 wide at quality 40 is still 1.9 to 2.9 MB; the encoder's slowest method took 60 to 140 s for 5% less.
- Found on the way: the picture library in use today, shrinking a moving WebP while it reads it, leaves thin lines at the edges of its patches. Today's three thumbnails are older and clean, but a new moving Cover would have had them. Turned off for all moving thumbnails.

## The web is built (Airi, 2026-12-27, not yet through QA)

`lib/moving-covers.ts` (one at a time, page quiet for 1 s, given up on a tap on any link or on leaving), `components/moving-cover.tsx` (laid over the still), `stillCoverUrl` and `movingCoverUrl` in `lib/story-page.ts`. The Story page uses them too: it would else fetch the heavy file Home no longer brings. The soft Place behind the figures, Make's small pictures and the Gallery's stand still.

On a copy of live's data behind one shared line of 10 Mbps and 60 ms, HTTP/2, CPU 4x, medians of 5: from Home (after 2 s) to the first words of Chat 9, 9.2 s before, 2.8 s now (3.5 at most). Poor line, one run each: 45.3 and 9.3 s. Home after 25 s: 22.8 MB before, 4.9 MB now, of which 1.55 MB before anything moves (0.39 MB as its words show).
