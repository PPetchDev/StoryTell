# 06: Send waits for the balance

The owner, seq 10563 ("ตามแนะนำเลย"). When the last answer is over 30 s old, a Send first asks the text and picture
hosts for their balance, before the Message is stored: 0.35 to 0.6 s (Haru, ticket 04).

## Wanted (API only)
- The last known balance lets the turn in, and the new one is read beside it, for the next.
- The guard on credit stays as strong as it is: a balance never read yet, one read long ago, or one near the point
  where the guard refuses, is waited for as today. What was spent since counts against the known one. Nothing can
  be sent on empty credit that today would be refused, but for the one turn under way.
- A host that does not answer holds nobody longer than today.
- Pictures and voice follow the same rule only where a user waits for them.

## Decided by
- Tests: a fresh one, an old one with room, an old one near the limit, never read, the new answer below the limit
  (the next Send is refused), a host that hangs.
- Seconds from Send to the stored Message, before and after, in the turn's log line.

## Built (API, 2026-12-27)
- `ModelGateway.textCreditOut()` is what the gate of a Send, Continue, Again, Retry or edit asks. The real gateway
  answers at once by the last known balance (`real/known-credit.ts`) and reads the new one beside the turn.
- Known means: told at most 10 min ago (`KNOWN_CREDIT_MS`), and, less every call the app billed since that reading
  began (whichever host served it), still over $0.50, or over 1,000,000 tokens of a Weekly allowance. The dearest turn
  on record cost $0.30 and the largest read 365,000 tokens. Otherwise it waits as before: also for a balance unknown,
  and after the host itself refused for credit.
- While that reading is out, the turn's own calls go by the known balance too, or the wait would only move to them.
  Once it is in, they go by the new one.
- Pictures and voice wait as before. Venice's balance ($0.02) is below the room, so they would wait anyway, and a Send
  no longer waits for Venice's balance at all.
- Let in where the old rule refused: only when the balance fell from over $0.50 to nothing within 10 min by something
  the app did not record (another program on the same key, a stopped stream whose bill never came), and only until the new reading is in, about half a second.
  A host that does not answer that reading stretches this to 10 min at most.
- Before and after, balance answering in 500 ms (`credit-at-send.spec.ts`): `gate` 515 ms, then 0. On live the balances took
  0.3 to 0.4 s today, and 218 of the 271 Sends of the last 30 days came 30 s to 10 min after the last text call.
