# 04 Company and quiet

Status: resolved (Hana PASS 2026-12-22)
Blocked by: 01 (same worker, not the same code)

Decisions 1 to 5. `company` on the Story style (enum, migration, DTOs, default Natural), wired like Pacing. The wish to be alone holds from the turn it is written, is kept for the next turns, and ends as decision 4 says.

Done: migration up and down; Natural leaves the prompt unchanged (test); eval scenes: sent away and nobody comes back for three replies, one appointment comes once and protests before leaving, an ordinary day keeps to two.

## Comments

2026-12-22, Rin, after reading the change and trying `readAloneWish` on the user's own 85 messages from Chat 9 (`.data/lives-of-their-own/quiet-probe.spec.ts`, results in `quiet-probe.txt`). The setting, the migration and the prompt lines are right. Reading the wish with word lists is not:

1. **It misses the case the user asked for.** The newest message of Chat 9, in which Rin throws everyone out and takes no more guests today, gives null. So do "ขออยู่เงียบ ๆ สักพัก", "อยากพัก" and "ออกไปให้หมด". A line telling Aurelie not to trip near Rin starts a quiet. "ฉันเรียกมันว่าแยมสตรอเบอรี่" (I call it strawberry jam) and "เธอเดินเข้ามาแล้ว" end one.
   A model must read it, in any language: the Judge gives `alone`: `start`, `end` or null for the latest exchange, asked only in a Quiet Story (so Natural's Judge prompt does not change either), kept at the Message in the ledger. The reply to that same message is already covered by the Quiet style line, which is always there. Take the word lists out.
2. **A mention is not a visit.** `usedAppointments` counts any reply that holds the name, so a rumour about Scarlett uses up her visit. Count only a Character who was there: who spoke, or whom the Judge places in the exchange.

Done as well: the probe's lines as Judge eval cases (invented wording in the repo, never the user's text), start and end each right in at least 5 of 6, and none of the plain lines moving it.
