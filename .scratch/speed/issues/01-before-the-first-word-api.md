# 01 Before the first word (API)

Status: ready-for-agent
Type: AFK

1. A turn reads each Memory's vector once, not once for every Character who knows it, and in a smaller form than text if that is simple. Chat 9: 1.3 s today, the audit says 0.1 to 0.4 s. The same for Memory extraction and the Story so far check.
2. Every turn leaves one log line: the time of each step, of the first word and of the end, model and route, how it ended, the error's code. Never a word of a Chat, a name or a prompt.

Decides: the same Memories in the same order are chosen as before, shown by a test on real-sized data; the time before and after on a copy of live's data; a failed and a stopped turn can be told apart in the log.

## Built (Haru, 2026-12-27, not yet through QA)

- `MemoryModelService.findByChat` reads the Memories without their vectors, and the vectors apart, once each, as bytes (`array_send`). Memory extraction needs no vector and reads none. No migration.
- The line, one a turn, from the logger `Turn` (`manager/chat/turn/turn-trace.ts`):
  `turn=send chat=9 message=3222 ended=done code=- model=glm-5.3 route=nanogpt first=7012 shown=21870 stored=22010 end=22210 | load=95 gate=3 reads=60 search=300 thoughts=4100 note=5200 write=9800 check=4300 repair=0` (made-up numbers).
  `first`, `shown`, `stored` and `end` count from the start in milliseconds; after the bar, how long each step took. `ended` is `done`, `failed` (a warning, with the error's code) or `stopped`. A send the gate refuses is `failed` with its code. An edit of an AI Message is no turn.
- To read them on live: `sudo journalctl -u storytell-api -o cat | grep turn=`.
- `route` is told for a streamed turn only; the web always streams.
