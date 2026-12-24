# Kyrune as a text host

Status: closed by the user 2026-12-23. The code is on live since 8f950b3 but switched off: live's `TEXT_HOSTS` does not name `kyrune`.

## Problem

The user put `KYRUNE_PROXY_URL` and `KYRUNE_API_KEY` in the root `.env` and asked for Kyrune (https://kyrune.red/) in the app. Kyrune is an OpenAI-compatible proxy for roleplay apps, paid by a monthly plan.

## Solution

A new `TEXT_HOSTS` value, `kyrune`, built like `nanogpt` (.scratch/nanogpt-provider/spec.md). Nothing changes until `TEXT_HOSTS` names it.

- **Play models only.** Kyrune serves GLM-5.3, GLM-5.3 Flash Uncensored, Kyrune Mini 1.0 and Euryale 70B v2.3 under its own ids (`KYRUNE_MODEL_IDS`).
  - Muse Spark goes there as its stand-in, GLM-5.3, as it does on every host but NanoGPT.
  - DeepSeek V4 Pro passes Kyrune over: Kyrune has no V4 Pro.
  - Background calls (DeepSeek V4 Flash) never go there, and neither do embeddings.
- **The chain.** A host passes over a model it does not serve (`TextHost.serves`). Start-up refuses `TEXT_HOSTS=kyrune` alone, because background calls need another host.
- **Privacy.** Kyrune has no Zero Data Retention. While `TEXT_HOSTS` names it, Settings marks GLM-5.3 and GLM-5.3 Flash Uncensored `zdr: false`, which shows the existing "Not private." warning.
- **The body.** It carries `model`, `messages`, `reasoning_effort` (from the model table, as on NanoGPT), `max_tokens`, `stop`, the samplers, and `response_format` when asked. Streams add `stream_options.include_usage`.
- **Cost and balance.** Each call is recorded as host `kyrune` at $0. There is no balance to read, so the balance is unknown, which never blocks.
- **Errors** (codes from Kyrune's API reference):
  - `KYRUNE_BUSY_WRITING` (429, one reply at a time), `KYRUNE_TRY_AGAIN`, `KYRUNE_EMPTY_REPLY`, `KYRUNE_CHAT_FULL` and `KYRUNE_PLAN_CHAT_LIMIT` (413, Chat too long), or an answer with no text, count as busy. The client retries a 429 three times, then the call moves once to the next host.
  - `KYRUNE_DAILY_LIMIT`, `KYRUNE_MODEL_DAILY_LIMIT` (403) and `KYRUNE_PAUSED` count as out of credit. The call moves on, and Kyrune is passed over for a while.
  - A stream stopped mid-reply (`finish_reason: "error"`) fails the turn, as on every host.
  - **Down or empty.** A call Kyrune fails as down (a 5xx, or a stream that ended before any text) moves on once to the next host as the stand-in, while nothing has reached the user. After text has streamed it fails, as on every host.
- **One call at a time** (live, 2026-12-07 12:02 and 12:11 UTC). Kyrune answers a second call on the key 429, and the Thoughts and Scene note sent with a Mini turn met 429s in pairs. So `KyruneTextClient` keeps one call in flight:
  - a call that is not streamed finds Kyrune taken and moves on at once, as GLM-5.3 on the next host;
  - a streamed one (a turn) waits up to 20 s (`KYRUNE_STREAM_WAIT_MS`) for the call before it, then moves on the same way.
- **Mini's streams.** Mini ends a stream with a finish reason and no usage chunk, though `include_usage` asks for one. Before 2026-12-07 every streamed Mini turn failed with "The stream from Kyrune ended before kyrune-mini-1.0-free finished." Now Kyrune takes a stream that ended with a finish reason as finished, with 0 tokens recorded. A stream with no finish reason still fails.
- **Sampling.** Kyrune's API has no request field meaning "use my app's settings". On a preset model, or with that switch off on Kyrune's site, Kyrune uses its own sampler values.

## Kyrune Mini and Euryale (user, 2026-12-07)

- **Kyrune only.** Both are play models with `onlyOn: kyrune` and the stand-in GLM-5.3, as Flash Uncensored is on NanoGPT.
  - Settings offers them only while `TEXT_HOSTS` names `kyrune`.
  - A play call tries Kyrune first, wherever it sits in the chain. When Kyrune is busy, out of its daily limit or down, the call moves on as GLM-5.3.
  - Background calls never go to them.
- **Price.** Both run on the user's Kyrune plan and Kyrune lists no price per call, so they show $0 a turn (`longTurnUsd` 0). Usage records the call at $0, as every Kyrune call.
- **Samplers.**
  - Mini offers none. Checked on the wire: temperature 0 twice gave two different answers, and temperature 2 gave calm text, so Kyrune does not pass them on.
  - Euryale offers temperature, min-p, top-p and repetition penalty; Kyrune passes them when the user's app-settings switch on Kyrune's site is on.
- **Privacy.** `zdr: false` for both: "Not private." shows.
- **Context** (`PlayModelFacts.promptTokenBudget`, `promptBudgetFor` in `prompt-budget.ts`). Turn, Suggested replies, Write for me and Story so far use the play model's budget.
  - Mini reads 28,672 tokens on every plan and answers `KYRUNE_CHAT_FULL` above it. Budget 22,000 estimated tokens: estimates run about 20% under the real count, so 22,000 × 1.2 + a 1,400-token reply stays under 28,672.
  - Euryale reads 32,000 on paid plans. Budget 28,000 estimated tokens.
  - Every other model keeps 32,000.
- **Plans** (kyrune.red/roleplay-api-plans, /pricing, /models/euryale-70b-v2-3 and /terms, read 2026-12-07). Kyrune counts requests, not credits, for text. Euryale is a "roleplay model"; GLM-5.3 and Flash Uncensored are "base models".

  | Plan | Roleplay models (Euryale) | Base models (GLM-5.3) | Context | Mini |
  |---|---|---|---|---|
  | Free (the key in `.env` now) | 10 a day, roleplay and base together | within the 10 | 32K, older messages shortened to fit 8,000 | 100 a day |
  | Starter $7.99 | 100 a day | 10 of the 100 | 32K, never compacted | 300 a day |
  | Plus $12.99 | no cap | 100 a day | 64K | 300 a day |
  | Pro $19.99 | no cap | no cap | 200K | 300 a day |

  - Euryale itself reads 32K at most on every paid plan, and has no thinking switch.
  - **On Free:**
    - Kyrune shortens the older messages itself to fit 8,000 tokens, so Euryale reads far less of a Chat than the app sent.
    - When the part it cannot shorten (the system text, which Kyrune calls the "character card and settings") is over 8,000 tokens, it answers 413 `KYRUNE_PLAN_CHAT_LIMIT`. That is what the probe met.
    - Every plan writes one reply at a time.
  - A Chat too long for the plan (`KYRUNE_PLAN_CHAT_LIMIT`) or for Mini (`KYRUNE_CHAT_FULL`) counts as busy: the call moves on once as GLM-5.3 to the next host, and Kyrune is not passed over, as the next Chat may be shorter.
- **Terms 7.3.** Using the API "with your own key, inside its documented limits" is allowed. "Sharing that key, or using it on behalf of people who do not have their own accounts, is" a breach. So Kyrune fits only while the people playing on this app are the key's owner.
- **What Kyrune keeps.** llms.txt says requests "exist only in memory while the reply is written", with nothing written to disk, a database or a log. Terms 9.1 names "third-party AI model providers" in the middle, so the play models stay `zdr: false`.
- **Mini's stream reports no usage** (`prompt_tokens` 0), so its usage records carry 0 tokens.

## Facts (2026-12-07, made-up text, one call at a time)

- `GET https://kyrune.red/api/v1/models` returned 200 with 44 ids. `https://kyrune.red/api/v1/v1/models` returned 404 `KYRUNE_NOT_FOUND`: the URL in `.env` already ends in `/api/v1`.
- GLM-5.3, not streamed: 200 in 9.9 s, with 36 prompt and 45 completion tokens and 0 reasoning tokens. The answer had no `cost`.
- GLM-5.3, streamed: 200 in 9.5 s over 12 chunks, with usage in the last chunk.
- From the API reference:
  - plans have daily request limits and a context of 32k (Starter) to 200k (Pro) tokens;
  - every plan writes one reply at a time;
  - `response_format`, `seed` and `n` are accepted and dropped;
  - `max_tokens` is capped at 32,768.

## Turning it on (live)

1. Put `KYRUNE_PROXY_URL=https://kyrune.red/api/v1` and `KYRUNE_API_KEY` in `/etc/storytell/api.env`. The user does this, or says so; the file is never printed.
2. Set `TEXT_HOSTS`, for example `nanogpt,kyrune,openrouter,free` (Kyrune when NanoGPT can't answer) or `kyrune,nanogpt,openrouter,free` (Kyrune first for play).
3. Restart `storytell-api`.

To roll back, drop `kyrune` from `TEXT_HOSTS` and restart.

## Not done

- **Web** (Airi):
  - `TEXT_HOST_LABEL` has no `kyrune` label.
  - The Usage note covers NanoGPT only.
  - The Flash Uncensored price line says "Only on NanoGPT".
- **Other models.** Magnum, Kimi and the rest: not added.
- **Pictures.** Not in the app.
  - The documented API is text-to-image only (`POST /gen/v1/images/generations`).
  - Kyrune's help page for SillyTavern says pictures also answer as an SD.Next server at the site root, with the same key. An SD.Next-style API usually has an img2img route that takes a starting picture. It was not called, so it is not known whether Kyrune offers it.
- **Measured (partial, stopped on the user's word):** Kyrune Mini, 10 made-up scenes × 3: parse 30/30, no lines for the player, 3 of 9 adult replies cut away, 5 of 30 missed the turn, median 254 words and 23 s (slowest 271 s). GLM-5.3 on NanoGPT, the same scenes: 30/30, 0 cut-aways, 0 misses, 319 words, 12 s.
- **Not checked:** the 10-turn Chat, Thai, Secret and Hard limit on either model; Euryale at all; Euryale over 8,000 tokens (the key is on the Free plan).
