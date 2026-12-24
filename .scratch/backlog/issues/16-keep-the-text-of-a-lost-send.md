# Keep the text of a Send the API never got

Type: bug
Status: released as it is on the user's word (2026-12-24); one rare case left, see the third QA
From: Hana, QA of .scratch/living-stage/issues/08-light-watching.md (2026-12-24)

## What happens

With the API out of reach, Send shows "Storytell can't be reached right now."; after Try again the composer is empty and the text is lost. The same on 7bfd0a5, so not new.

`apps/web/components/chat/chat-screen.tsx`, in the `ApiUnreachableError` branch of a turn: `unsent?.()` puts the text back and `reportUnreachable()` takes the page away in the same step, before the Unsent text of the Chat is stored on the device.

## Done

The text is in the composer after Try again, and after a reload. An e2e test for both that fails today.

## Comments

### Hana, two rounds (2026-12-24): FAIL

First build: right in one tab; with two tabs a stored Message came back as a copy, and a refused Send in a tab whose Chat was older was lost. Second build, one record for all tabs with locks and a read of the Chat: both right, but the words wait for ever when the API restarted while the Judge worked, a changed copy is lost with two tabs, and signing out leaves words behind.

### Rin: simpler (2026-12-24)

**A Send belongs to the tab it was made in.** What two tabs share is what made it hard.

- The record of an open Send lives in this tab alone (`sessionStorage`): it outlives a reload, and no other tab ever sees it. No locks, no `storage` listener, no waiting for the Judge.
- On opening: its Message is there, the record goes; else the words go back in the composer at once. It still arrives after that: the copy goes if the user has not changed it (as in the first build, which was right in one tab).
- API out of reach: the words are written to the Chat's Unsent text as well, in the same step, before the page is taken away. So they are there when the app was closed meanwhile.
- A refused Send looks for its own Message, as in the second build.

Accepted: the app killed within the seconds a Send is under way loses it; a second tab opened while a copy is in the first one's composer shows it too, as any Unsent text.

**Also accepted, from Airi's third build:** the API took a Send but its reply was lost, and the app is closed on "can't be reached" (or the Chat opened in another tab then): the words show in the composer although the Message is in the Chat above it. Signing out in one tab leaves another tab's own record until that tab closes.

### Hana, third QA (2026-12-24): one rare case left

Everything else passes in one tab and two; web e2e exit 0 (601 passed), unit 195 passed. `unsent-text.spec.ts` against 8c99d9a: 10 red.

- **Left:** Send, leave the Chat and open it again within about a second (as long as the API takes to store the Message): the words come back in the composer, the Message does not show, and sending again stores it twice. Nothing reads the Chat again. New with this fix.
- **Worse than written above:** a phone with no network shows "Writing..." without an end. The app closed then loses the words, as it did before.

If there is another round: read the Chat once more a few seconds after words were put back; write the words of an open Send to the Unsent text when the page is hidden.
