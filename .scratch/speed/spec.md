# Speed (the owner, seq 10425: "ช้า และ หลุดบ่อย")

The audit: `Shared\perf-audit-2026-12-27\` (first-look.md, api.md, hana-phone.md). What a lost request does is `.scratch/connection/`.

## In this round
1. `issues/01-before-the-first-word-api.md`: the Memory vectors read once each; a trace of every turn.
2. `issues/02-after-a-reply.md`: a light read each second in place of the whole Chat.
3. `issues/03-covers-on-home.md`: Home weighs 22 MB, and a Chat opened from it waits up to 20 s.

## Later, measured again first
- The Moonfox Chat stops a phone for 5 s as it opens: 796 Messages laid out at once.
- `/api/stories` reads every Story in full (0.25 s). Thoughts and Meanwhile left out of the Chat's answer.
- A restart in the middle of a reply loses the reply; Messages left pending by a restart.

## For the owner to decide
- Check replies shows nothing until the reply is checked: 22 s to the first word, median.
- HTTP/3 off in Caddy (0.3 s on a new connection), and Ubuntu's own updates at night: both change the server.
