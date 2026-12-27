# 04: The reply is mended first, then written out

The owner, seq 10499, asked whether a reply should show while it is written although a sentence may change
afterwards (1 in 6 replies): "แก้ไขให้เสร็จแล้วค่อย stream คำตอบ". Mend it first, then stream it.

So what the user has read never changes. With Check replies on, the order is: written, checked, mended,
stored, and only then shown, bit by bit rather than all at once. With Check replies off nothing changes: it
streams as it is written.

Today, with it on, the page waits (22 s median, live, 30 turns) and then the whole reply lands in one piece.

## Web (Airi)
- The finished reply is written out in reading order, line by line: narration, balloons, a speaker's picture
  with their first line. The API sends stored parts once; writing them out is the page's work, so a lost line or
  a closed page in the middle loses nothing, and a reload shows the whole reply.
- It must never cost time. The first line stands at once. The whole of it takes about 4 s at most, however long
  the reply is. A tap on it, or a Send, shows the rest at once. The box takes typing all along.
- Nothing that already stands moves as the rest comes, and the page is not pulled along under a user who
  scrolled up. As Chats do today: where a reply starts, the view stays, so it can be read from its top.
- Reduced motion: whole at once. Read aloud reads the whole reply. A screen reader hears it once, not in bits.
- Only for a reply that was just waited for: not on opening a Chat, a switch of Reply version, an edit, or
  coming back to a page that was put away. Continue, Again and Watch as well as Send.
- Work out first what today's streaming (Check replies off) looks like, and make the two feel the same.

## API (Haru)
The wait before it stays, so it should be no longer than it has to be, with nothing of the check left out.
- Line repair waits for the check today. Run it on the draft beside the check: with no fault found (25 of 30)
  its lines are ready; after a rewrite it runs again on the new text, as now. First see in live's records what
  it takes; under 0.3 s median, leave the code alone and say so.
- The same reply comes out as before for the same answers of the models (a test).
- A Stop during either stores nothing, as now.
- Anything else on the path from Send to the end that waits without need: name it with its seconds, do not
  build it.

### Built (API)
Live's records, 217 checked replies since 3 December: Line repair ran in 37 of them (1 in 6) and took 2.2 s
median, 7.2 s in the worst tenth; the check took 3.6 s. So the median reply gains nothing. The 30 with a repair
and no rewrite would have ended 2.1 s sooner (median), 7.2 s in the worst tenth; over all 217, 0.4 s on average.
Built, since it takes the time off the slowest replies.
- `chat.service.ts`: the draft is read and its lines are sent to be repaired as soon as it is written, beside the
  check. The draft kept: its repair is awaited. Written again: the new text is repaired as before; the draft's
  repair is dropped, neither logged nor counted in Repairs (its small call is in the usage records). 7 of 43.
- In the turn's log line `check` and `repair` now overlap.

### What else waits (not built)
Live, 30 turns in 7 days unless said.
- The Scene note, after the last Thought is in: 0.9 s median, 3.5 s worst tenth. Ending it sooner leaves the note
  out of those replies, so it is a choice, not a free gain.
- The balance of the text and picture hosts, asked at every Send before the Message is stored when the last
  answer is over 30 s old: 0.35 to 0.6 s (three reads of Chat 9 on live, first against second). The last known
  balance could let the turn in while the new one is read.
- The whole Chat read again after the reply is stored and sent, before the turn ends: about 0.2 s (Chat 9). The
  words are out already.
- Not found: a Send waiting for the last reply's Judge and Memories (0 of 67 in 14 days).

## Decided by
- A test each: the first line at once, the end within its time, a tap shows all, reduced motion, a reload in the
  middle, no change of what stands (positions measured each frame), the Message sent once.
- At 390, CPU 4x, in the long Chat too: writing out drops no more frames than today's streaming.
