# 01 A lost request never takes the page away (web)

Status: ready-for-agent
Type: AFK
Base: ffbbf78

The owner, seq 10425: "ช้า และ หลุดบ่อย" (slow, and it drops often). First look: `Shared\perf-audit-2026-12-27\first-look.md`.

## Today

`apiFetch` gives up at the first failed request, about 70 places then call `reportUnreachable()`, and `ConnectionBoundary` puts "Storytell can't be reached right now." in place of the page. Getting back needs a tap and loads everything again: the scroll place, an open sheet and a half-done edit go with it.

## Wanted

- **A read tries again by itself.** It waits until `/api/health` answers, then asks again; the page it belongs to stays as it is. A read left hanging by a sleep or a change of network is dropped and asked again on waking.
- **One lost read shows nothing.** The notice comes only when the line has been gone for 2.5 s.
- **A small notice** says the connection is gone, over the page: it moves nothing, and goes by itself.
- **The full screen** is only for a page that has nothing to show yet. It goes by itself too; Try again only makes it look at once. The service worker's `offline.html` does the same.
- **A write is never sent twice unless that is safe.** See the table.
- A write that is not sent again says so in the notice, and leaves its form and its words as they were.

## Which writes are sent again

| Write | Sent again by itself | Why |
| --- | --- | --- |
| Autosaved edit of a field, order, link or setting (`PATCH`, `PUT`) | yes, when the line is back | it sets a value; twice gives the same. A newer edit of the field replaces the waiting one |
| Autosaved removal (`DELETE`) | yes | it names one thing by its id; twice removes no more |
| Autosaved add (`POST`), the browser offline as it was made | yes | it never left the device |
| Autosaved add (`POST`), otherwise | no | it may have arrived, and twice makes two |
| Send, Continue, Again, Retry, an edited Message | no | it may have arrived. The turn is asked for by its id (a read), then the Chat is read. A Message that is not there puts its words back in the composer, or in the open edit |
| Everything else: Reset, Branch, a drawing, a Suggested reply, a Bookmark… | no | the user taps it again; most cost money or make something new |

## What decides

- One lost GET shows nothing.
- Offline 5 s and 60 s, waking from sleep, the API down 10 s as in a deploy: the page stands, with its scroll place and typed words, then works with no reload.
- No Message is sent twice.
- Edits made while the line is gone are saved when it is back.

## Built (2026-12-27)

`lib/connection.ts` watches the line for the whole app; `lib/api.ts` retries reads and says of a lost write whether it may be sent again (`ApiUnreachableError.again`); `components/connection.tsx` has the notice, the full screen and the kept edits. `e2e/connection.spec.ts` holds the cases above.

Known limits:

- With the line gone, a page not yet loaded can't be opened: the browser goes to `offline.html`, which opens it when the line is back. Kept edits make the browser ask first.
- A reply being written when the API restarts is still lost at the API; the Message stays, with Retry.
- A Send made with the line gone is not sent by itself later: its words come back in the box.
- While a lost Send waits for the line, Stop does nothing until the Chat can be read.

## After QA (2026-12-27, Hana's five)

1. "Try it" runs in a worker, which must import nothing that reads the page: its rules are in `lib/apply-replace-rules.ts`. It is the only worker.
2. `lib/lost-pictures.ts`: every `<img>` and every picture loaded in code that was lost is asked for again once the API answers; one the API says it does not have (4xx) is not. The few CSS backgrounds that are Covers too, but not the Map's ground.
3. An add or a removal whose answer was lost: the page reads what is stored, and the notice says "This page shows what is saved." Nobody is told to do it again before that. A removal answered 404 is done. A Chat or a copy made after all is opened; New Story and a Character card say where to look.
4. The notice looks for a free place, over no button, field or heading, and for another once the page is scrolled under it (`components/connection-notice.tsx`).
5. `stage-watch.spec.ts` listens before it stops the clock.
