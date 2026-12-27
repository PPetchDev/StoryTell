# 05: Opening a long Chat stops the phone

The owner, seq 10563 ("ตามแนะนำเลย"). The Moonfox Chat (796 Messages, 23,000 elements, 1.4 million px) stops a
phone for about 5 s as it opens (CPU 4x), Chat 9 for 1.6 s: every Message is built and laid out in one task. Its
first words stand at 7.2 s, though the answer is in at 2.2 s. The same work is why a reply drops more frames there
(106 against 33 in Chat 9), and why the page holds 320 MB once read to the start.
Measured in `Shared\perf-audit-2026-12-27\hana-phone.md`, sections 4 and Memory.

## Wanted (web only; the API sends the whole Chat as before)
- The newest Messages stand and can be read and answered at once; nothing stops the page for long, then or later.
- A longer Chat costs no more to open than a short one, near enough.
- The user cannot tell: what is read never moves, the scroll bar and a hard flick up behave, no empty stretch stays
  in sight, and the place where the Chat was left is where it opens.

How is the maker's choice. Say in a line which ways were weighed, and look first at what the thread's own notes
(`KEPT`, late pictures, the outlines) say was tried before.

## What needs a Message that may not be on the page
Find in the Chat, a bookmark, a Chapter, a Snapshot, a Thought or Memory that leads to its Message, a link to one,
"To start", keys from Message to Message, Read aloud going on to the next, Edit and Save and rewind, Branch, a reply
being told (04), Watch, the browser's own search and selecting text over several Messages (say what becomes of
these two), a screen reader, the pieces of a Signature that come every 8 balloons, Novel, both text sizes, turning
the phone.

## Decided by (production build, 390, CPU 4x, a copy of live's data, PC at rest)
- Moonfox: longest stop at most 0.5 s as it opens (5.1 today), first words within 1 s of the answer; Chat 9 no worse
  than today in anything.
- Reading up to the start by finger and by flick: positions each frame, no jump over 1 px of what is in sight, no
  stop over 0.2 s, no empty stretch longer than 0.3 s.
- A reply in Moonfox drops no more frames than one in Chat 9, near enough. Memory at the start no more than today.
- A test for each way of getting to a far Message.

## The choice (Airi, 2026-12-27, before building)
Measured first on a production build of a7236cb3 and a local copy of live's data, 390, CPU 4x.

| Way | Moonfox: longest stop | Frames lost by a reply |
|---|---|---|
| As it is | 5.9 to 6.0 s | 129, 156 (Chat 9: 53, 57) |
| `content-visibility: auto` on each Message, all built | 21.2 s: the thread asks where things stand as it opens, and each question lays a hidden Message out | 82, 118 |
| Only the last 2 to 10 Messages (the floor of any way) | 0.39 to 0.47 s | |
| All but the last 20 not laid out | | 58 |

- **Every Message built, in slices after the opening**: meets the opening, but the page is as large as today a few
  seconds later, so a reply goes on dropping what it drops today, and so does the memory. Not enough.
- **Far Messages off the page**: meets the numbers, but a jump, a link and the arrow keys have nothing to go to.
- **Chosen: every Message stays on the page, what is in it only near the view.** Its own element (id, label, place
  in the order, tab stop) always stands, as high as it will be; its words lie in it for the browser's own search
  (`hidden="until-found"`), without a layout. The pictures, balloons and lines are built before they come near the
  view, and go again far from it. A way to a far Message asks for it to be built first, then goes there.
- Its height is estimated from its words until it has been built once; the rest are built and measured a few at a
  time while nothing moves, so soon every height is the true one. What changes over the view moves the thread by as much in
  the same frame, as the late pictures do (`keep`).

## Built (Airi, 2026-12-28), not committed
`components/chat/near-messages.ts` holds it: which Messages are whole, the guess and the true heights, and
`bringMessage`, which every jump asks first. The words of a box are there for the browser's search once it is measured.

| Same PC, turn about, CPU 4x, 390 | Before | After |
|---|---|---|
| Moonfox: longest stop as it opens (5 runs) | 5.4 to 5.6 s | 0.44 to 0.47 s |
| Moonfox: first words after the answer | 6.5 to 7.0 s | 0.74 to 0.78 s |
| Chat 9: longest stop / first words | 1.9 / 2.4 s | 0.45 / 0.7 s |
| Frames lost by a told reply, median of 3: Moonfox / Chat 9 | 96 / 40 | 51 / 33 |
| Elements, and pictures, once read to the start | 43,000, 3,650 | 2,200, 38 |
| Memory of the page there | 358 MB | 254 MB |

- Thrown up at 8,000 and 20,000 px a second: longest stop 0.06 s, nothing empty in sight, nothing moved apart. Pulled by the scroll
  bar to a far place: empty for at most 0.13 s. One stop of 0.25 s in 100 s of scrolling without a pause at 12,000 px a second.
- Still so: text selected with "Select all" is that of the Messages near the view; a screen reader has the name of a far
  Message, and its words once it comes near.
