# 02 After a reply (API, then web)

Status: ready-for-agent
Type: AFK

Today the page reads the whole Chat every second until the Judge, Memory extraction and Diary are in: about 7 times a turn, 28 at most, 420 KB each in the Moonfox Chat.

- API: a small read that says what is still being worked out for this Chat, and changes when something the page shows has changed. Haru writes its shape here first.
- Web: ask that each second; read the whole Chat only when it says something changed, and once at the end. Nothing is asked while the page is out of sight; on coming back, at once. No end to it (a pending left by a restart): ask more and more seldom.

Decides: faces and feelings show as soon as today; at most 3 whole reads a turn; bytes for one turn in Chat 9 and Moonfox before and after.

## The shape

Written by Haru, 2026-12-27, before the build.

`GET /api/stories/:storyId/chats/:chatId/progress`

```json
{ "working": true, "state": "3222.0.1:pending,done,writing" }
```

- `working`: the newest reply's Judge or Memory extraction is pending, or Diary entries are being written. The same three things as `backgroundPending(chat)` in `lib/chat.ts`.
- `state`: a word to compare, never to read. It is the same until something of those has ended, or another Message is the newest one. By how it is made it changes at most three times after a reply: the Judge done, Memory extraction done, the Diary done. Diary entries that land one by one do not change it; the last one does.
- The whole Chat carries the same two as `progress`, in every answer that is a Chat (the turn's `done` too), worked out from the very rows it was answered with. So:
  1. Keep `chat.progress.state`.
  2. While `chat.progress.working`, ask `/progress` each second.
  3. Its `state` is another one: read the whole Chat, and go on from that Chat's `progress`. Its `state` is the same: ask again.
  4. There is no last read to add: when the work ends, `state` has changed, so step 3 is the read at the end.
- It answers 404 as the whole Chat does (`404` for a Story or Chat that is not the Account's), and reads no Message text.
- After a restart in the middle of the work, `working` stays true and `state` stays the same, as the Chat itself stays "pending" today: ask more and more seldom.
- Not in it: the stage's pictures (`/stage` watches those, as today), Snapshots, and what the user changes in another window.

## The API is built (Haru, 2026-12-27, not yet through QA)

`GET …/progress` and `progress` in the Chat, as above. No migration. The web half is Airi's.

## The web is built (Airi, 2026-12-27, not yet through QA)

`lib/progress-watch.ts`, used by `chat-screen.tsx` in place of the read each second. Each second for the first 60 questions of one `state`, then half as seldom again each time, down to once a minute. A question unanswered for 10 s is let go and asked again. An API without `progress` is read as before.

One turn on a copy of live's data, Judge 5 s and Memory extraction 11 s: Chat 9 from 10 whole reads (1,260 KB) to 2 (252 KB) and 11 small ones (3.4 KB); Moonfox from 9 (3,807 KB) to 2 (846 KB) and 11 small ones.
