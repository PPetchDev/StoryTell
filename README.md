# Storytell AI

**Roleplay with AI-played Characters, inside Stories you write.**

[![check](https://github.com/PPetchDev/StoryTell/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/PPetchDev/StoryTell/actions/workflows/check.yml)

A private web app, installed as a PWA on the phone and the desktop. You write a Story (its
Setting, your Role, the Characters and how they feel about each other), then play it as a Chat:
you say and do things, and the Narrator and the Characters answer. Behind each reply the app keeps
track of the story's state (where everyone is, what they hold and wear, how they feel, what they
remember) so the Characters stay true to it.

| | |
|---|---|
| **Stack** | NestJS API (TypeORM, PostgreSQL) and a Next.js PWA, in one npm workspace |
| **Live** | An Oracle Cloud VM (Ubuntu, Caddy, systemd), since 2026-11-13 |
| **Sign-in** | The Owner by password; Members by Google or email through Supabase |
| **Models** | Text along a chain of hosts (NanoGPT, OpenRouter, Venice, Kyrune); each picture task on Venice, NanoGPT, Alibaba or ModelScope; dictation on Venice; read aloud and cut-outs on the app's own models where installed, else Venice |
| **Tests** | Vitest against the real API, Playwright in the browser; both fake only the Model Gateway. GitHub runs the typecheck and the API tests on every push to `main` |

Words like Story, Chat, Bond and Condition mean one thing each: see [CONTEXT.md](CONTEXT.md).
What the app set out to be: [the MVP spec](.scratch/storytell-mvp/spec.md).

## Contents

- [Quick start](#quick-start)
- [How it fits together](#how-it-fits-together)
- [Configuration](#configuration)
- [The AI side](#the-ai-side): [Model Gateway](#model-gateway) ·
  [Around each reply](#around-each-reply) · [Lives of their own](#lives-of-their-own) ·
  [The dressed stage](#the-dressed-stage) · [Story drafting](#story-drafting) ·
  [Story assistant](#story-assistant) · [Settings and usage](#settings-and-usage)
- [Map and Rooms](#map-and-rooms)
- [Migrations](#migrations)
- [Live on the Oracle VM](#live-on-the-oracle-vm): [Deploying](#deploying-a-commit) ·
  [Backups](#backups) · [Restoring](#restoring) · [What the Regenerates say](#what-the-regenerates-say)
- [Where your text and images go](#where-your-text-and-images-go)
- [Tests](#tests): [On GitHub](#on-github)
- [The PWA](#the-pwa)
- [Running live on the home PC](#running-live-on-the-home-pc) (the setup the VM replaced)

## Quick start

You need **Node.js 24.11 or later**, and nothing else: PostgreSQL comes as an npm package
(`embedded-postgres`), for dev and for the tests.

```bash
npm install
npm run dev
```

`npm run dev` starts the dev PostgreSQL, applies migrations, then runs the API and the frontend in
watch mode. Open <http://localhost:3001>. A fresh install shows "Stories" with no Stories. Ctrl+C
stops all three.

- **Dev data** lives in `.data/dev/` (git-ignored): the database cluster in `postgres/` and the
  image folder in `images/`. Delete the folder to start from scratch.
- **Ports and provider keys:** copy [.env.example](.env.example) to `.env`.
- **An old cluster:** the cluster is created UTF-8 whatever the machine's locale. One made before
  that (WIN1252 on Windows) is refused by migrations, so recreate it and copy the data over.

## How it fits together

```mermaid
flowchart LR
    pwa["PWA<br/>phone and desktop"] --> web["Next.js<br/>apps/web"]
    web -- "/api/*" --> api["NestJS API<br/>apps/api"]
    api --> db[("PostgreSQL")]
    api --> files[("Image and<br/>speech folders")]
    api --> gateway["Model Gateway"]
    gateway --> text["Text hosts<br/>(the TEXT_HOSTS chain)"]
    gateway --> pictures["Picture hosts<br/>(one per task, from Settings)"]
    gateway --> venice["Venice<br/>dictation, read aloud"]
    gateway --> own["The app's own models<br/>cut-outs, read aloud, embeddings"]
```

The browser only talks to the Next.js server, which proxies `/api/*` to the API. That keeps one
origin and one port to publish.

```
apps/api    NestJS API (TypeORM + PostgreSQL), port 4001 in dev
apps/web    Next.js PWA, port 3001 in dev; proxies /api/* to the API
scripts/    dev.mjs (the one-command dev environment); vm/ (the live VM); live.mjs, live-run.mjs
            and live-task.ps1 (the home-PC live instance it replaced)
docs/       error-codes.md, adr/ (decisions), research/, UI audits and agent docs
```

### Dev and live are kept apart

Dev and live are two instances of the same code with different configuration. Each has its own
database, image folder and ports, so experiments can't touch real Chats.

| | Dev | Live |
|---|---|---|
| Frontend | 3001 | 3000 |
| API | 4001 | 4000 |
| Database | `.data/dev/postgres`, port 54321 | its own PostgreSQL service, port 5432 |
| Image folder | `.data/dev/images` | `LIVE_HOME/images` (on the VM, `/srv/storytell/images`) |
| Code | this checkout, rebuilt on every start | a built release of one commit |
| Migrations | on every `npm run dev` | only in the deploy step |

## Configuration

The API reads its environment only through `apps/api/src/config/app-config.ts`. `ENV_FILE` (no
default) loads all of it from a file at startup.

**Core**

| Variable | Required | Meaning |
|---|---|---|
| `PORT` | yes | API port |
| `DATABASE_URL` | yes | PostgreSQL connection URL |
| `IMAGE_DIR` | yes | Image folder. The database stores image paths relative to it. |
| `SPEECH_DIR` | no | Read aloud's audio and voice samples. Default: a folder named `speech` beside the image folder. It must not be inside the image folder: backups copy that folder, and audio is never backed up (it is made again on the next reading). |
| `HOST` | no | Address the API listens on. Default `127.0.0.1`. Anything but loopback without `LOGIN_PASSWORD` or `SUPABASE_URL` refuses to start. |
| `ENV_FILE` | no | Load the variables on this page from this file at startup |

**Model providers**

| Variable | Required | Meaning |
|---|---|---|
| `MODEL_GATEWAY` | no | `real` (default) or `fake`. `fake` is for tests only. |
| `TEXT_HOSTS` | no | The chain of hosts text goes along, from `openrouter`, `venice`, `free`, `nanogpt` and `kyrune`, e.g. `nanogpt,openrouter`. Unset: the one host `TEXT_HOST` names (`openrouter` by default, or `venice`). See [Model Gateway](#model-gateway). |
| `NANOGPT_API_KEY` | when `TEXT_HOSTS` names `nanogpt` | NanoGPT key: text on its subscription |
| `KYRUNE_PROXY_URL` | when `TEXT_HOSTS` names `kyrune` | Kyrune's base URL, `https://kyrune.red/api/v1` (the site alone or `/api` gets `/api/v1` added) |
| `KYRUNE_API_KEY` | when `TEXT_HOSTS` names `kyrune` | Kyrune key: play models on its plan, with no Zero Data Retention. Kyrune serves play models only, so `TEXT_HOSTS` must name another host too (.scratch/kyrune-provider/spec.md) |
| `OPENROUTER_API_KEY` | for `real` | OpenRouter key: text calls sent there, and the text credit balance |
| `VENICE_API_KEY` (or `VENICE_INFERENCE_KEY`) | for `real` | Venice inference key: Snapshots, Reference images, Expressions, Dictation and Read aloud |
| `VENICE_ADMIN_KEY` | no | Venice Admin key, only to read the image credit balance. Without it the balance is read with the inference key. |

**Picture hosts, embeddings and the app's own models** (all optional)

| Variable | Meaning |
|---|---|
| `ALIBABA_API_KEY` | An Alibaba Token Plan key: offers Qwen Image 3 Pro and Wan 2.7 Image for pictures (`.scratch/alibaba-snapshots/spec.md`) |
| `ALIBABA_BASE_URL` | Default `https://token-plan.ap-southeast-1.maas.aliyuncs.com` |
| `MODELSCOPE_API_TOKEN` | A ModelScope token: offers its free daily quota for pictures (`.scratch/task-model-routes/spec.md`) |
| `MODELSCOPE_BASE_URL` | Default `https://api-inference.modelscope.ai/v1` |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Embeddings go to bge-m3 on Cloudflare Workers AI first. Set both or neither: one alone refuses to start. |
| `CUTOUT_MODEL` | The background remover's file. Default `models/isnet-anime.onnx` beside the image folder; missing: Venice removes backgrounds, except for outfits drawn on a free host. |
| `ENLARGE_MODEL` | Enlarges a small picture before a soft cut-out. Default `models/AnimeSharpV2_MoSR_Soft_x2.onnx` beside the image folder; missing is fine. |
| `EMBED_MODEL_DIR` | bge-m3 on this computer, the last resort for embeddings. Default `models/bge-m3` beside the image folder; missing is fine. |
| `SPEECH_MODEL_DIR` | Kokoro on this computer, for English read aloud. Default `models/kokoro` beside the image folder; missing: Venice reads. |

**Sign-in and accounts**

| Variable | Required | Meaning |
|---|---|---|
| `LOGIN_PASSWORD` | for a public address | The Owner's sign-in password, at least 12 characters (`.scratch/sign-in/spec.md`). Set: every route needs a sign-in, once per device for 90 days. Unset: sign-in is off. Any instance reachable from the internet, through a tunnel or a host like Vercel too, must set it. Changing it signs every device out. |
| `SUPABASE_URL` | for Members | The Supabase project, e.g. `https://abcd.supabase.co` (`.scratch/accounts/spec.md`, [ADR 0005](docs/adr/0005-supabase-signs-in-our-api-keeps-the-session.md)). Set: People on the list sign in with Google or email; their Stories are their own and they play within a Monthly cap. Needs `SESSION_SECRET`. |
| `SUPABASE_ANON_KEY` | with `SUPABASE_URL` | The project's anon (publishable) key. Public by design: the API hands it to the web app's sign-in screen. |
| `SESSION_SECRET` | with `SUPABASE_URL` | Keys every session cookie, at least 32 random characters. Unset, sessions are keyed from `LOGIN_PASSWORD` as before. Changing it signs every device out. |
| `OWNER_EMAIL` | no | The Owner Account's email, so the Owner can sign in with Google or email too. Without it the Owner signs in with `LOGIN_PASSWORD` only. |
| `SUPABASE_EMAILS_CONFIRMED` | no | `true` once you checked "Confirm email" is on in Supabase (its default), so an email + password user gets a session only after confirming the address. Then such a sign-in may claim a listed email; otherwise only Google, which checked the address, may. Never set it with "Confirm email" off. |
| `OWNER_API_KEY` | no | At least 32 random characters. A request with `Authorization: Bearer <key>` runs as the Owner, with no cookie, so scripts can write to the API without a browser. Unset: no key works. Keep it secret like the password; changing it stops the old key at once. |

**Reply alerts and background work**

| Variable | Required | Meaning |
|---|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | for reply alerts | The Web Push key pair, as `npx web-push generate-vapid-keys` (run in `apps/api`) prints it (`.scratch/push-alerts/spec.md`). Unset: Settings shows no Alerts card and nothing is sent. Only one of them, or a malformed key, refuses to start. A new pair invalidates every device's alerts until each turns them on again. |
| `VAPID_SUBJECT` | no | The contact the push services see, `mailto:` or `https:`, e.g. the site's URL. Default `https://storytell.invalid`. |
| `REACH_OUT_TICK_MS` | no | How often the Reach-out scheduler looks for Chats whose Characters should message first (`.scratch/reach-outs/spec.md`). Default `300000` (five minutes); `0` turns it off. |
| `BACKGROUND_WAIT_MS` | no | How long a send waits for the last reply's background calls, in milliseconds. Default `8000`. |
| `BACKGROUND_RETRY_MS` | no | The wait before a failed background call is tried again, in milliseconds. Default `20000`. |

**The frontend** reads `API_ORIGIN` (where to proxy `/api`, needed at both `next build` and
`next start`) and `INSTANCE_LABEL` (added to the app name, so an installed dev PWA reads
"Storytell AI (dev)").

## The AI side

### Model Gateway

`apps/api/src/service/model-gateway/` is the only code that talks to a model provider
(spec: "Model Gateway"). Callers pass a **call kind**, never a model; the gateway picks the model
from the kind and Settings, and writes one `usage_record` row per answered call.

| Kind | Model | Host | Request settings |
|---|---|---|---|
| **Play-model calls:** turn, story_draft, field_rewrite, story_assistant, suggested_replies, write_for_me, diary_entry, book_chapter, speech_repair, character_thought, scene_note, reply_check, reply_rewrite | play model from Settings: GLM-5.3 (default), DeepSeek V4 Pro, GLM-5.3 Flash Uncensored or Muse Spark 1.3 Contributor (NanoGPT only), Kyrune Mini 1.0 or Euryale 70B v2.3 (Kyrune only, with smaller prompt budgets), or any model on NanoGPT's subscription list with room for a turn (40,000 tokens of context) | the `TEXT_HOSTS` chain; on OpenRouter, DeepInfra | `provider.only` + `allow_fallbacks: false`, with stop strings; GLM `reasoning: {effort: "minimal"}`; V4 Pro `reasoning: {enabled: false}` |
| **Background calls:** every other text kind (judge, memory_extraction, snapshot_prompt, the summaries, meanwhile, bond_stretch, reach_out, …) | DeepSeek V4 Flash | the `TEXT_HOSTS` chain; on OpenRouter, DeepInfra | `reasoning: {enabled: false}`, `response_format: json_object` when asked |
| scene_decision (has a Scene's move-on condition happened?) | pplx-decider-v1.2, then jev-1.14 | NanoGPT | Zero Data Retention |
| **Picture tasks:** snapshot_image, expression_image, place_picture, outfit_sprite, wardrobe_reference | the provider and model each task has in Settings. Default: `seedream-v4-edit` on Venice ($0.05), but Qwen Image 3 Pro on the Alibaba plan for the Wardrobe | Venice, NanoGPT, Alibaba or ModelScope | on Venice `POST /image/multi-edit` with up to 3 reference images, or `POST /image/generate` with the text model (`seedream-v4`) when there is none; `safe_mode: false` |
| reference_image | `seedream-v5-pro` ($0.11 at 2K) | Venice `POST /image/generate` | `aspect_ratio: "2:3"`, `resolution: "2K"`, `safe_mode: false` |
| image_cutout | the app's own `isnet-anime`, free; when its file is missing, Venice, or a free soft remover for outfits drawn on a free host | this computer | |
| embeddings (Documents, Memories) | `bge-m3` | Cloudflare when its keys are set, then the `TEXT_HOSTS` chain, then this computer | |
| read_aloud, voice_preview | Kokoro; Qwen3 for a dub | this computer for English voices whose file is there, else Venice | |
| dictation | `whisper-large-v3` ($0.0001 per audio second, list price; Venice pool) | Venice `POST /audio/transcriptions` | multipart `file`, `model: openai/whisper-large-v3`, `language` (`th` or `en`), `response_format: json` |

- **Hosts.** Text goes along the chain of hosts `TEXT_HOSTS` sets. A host out of credit is passed
  over for a while and the call goes to the next; a busy NanoGPT or Kyrune moves the call on once.
  Kyrune serves GLM-5.3, GLM-5.3 Flash Uncensored, Kyrune Mini 1.0 and Euryale 70B v2.3 only: other
  play models go there as their stand-in or pass it over, and background calls never go there.
- **When the model changes.** The model stays the same along the chain, except that:
  - a host that does not serve it uses a stand-in, and the `free` host answers with its own model;
  - a DeepSeek V4 Pro that stays busy hands that one call to GLM-5.3;
  - a call that needs JSON goes to GLM-5.3 when a model from NanoGPT's list does not keep to JSON.
- **Picture routes.** Each task's choice is a provider and a model (`image-routes.ts`). NanoGPT, the
  Alibaba plan and ModelScope count as $0 in Usage: a subscription, plan Credits and a free daily
  quota.
  - A task left empty is drawn like Snapshots. With Snapshots on Alibaba, an empty Expression, Place
    or outfit task is drawn on Venice.
  - A Snapshot or Expression that fails on one of these hosts is drawn on Venice instead, at Venice's
    price, unless ModelScope's quota is used up. Place pictures, outfit sprites and the Wardrobe
    never move to a paid host.
- **Retries.** A 429 or 503 is retried up to 3 times on the same host with backoff (`Retry-After`
  honoured); anything else fails with a typed error.
- **Errors.** OpenRouter 402 or "would exceed your available credits" → out of text credit;
  moderation flags and `content_filter` → refusal; Venice 402 → out of image credit; Venice 422,
  `x-venice-is-blurred` or `x-venice-is-content-violation` → refusal.
- **Image prices and prompts.** Venice reports no per-image cost, so image records carry the list
  price. Image prompt limits are read from Venice's `GET /models` (1500 characters for
  `qwen-edit-uncensored`) and a longer prompt is cut to fit.
- **Remaining credit.** OpenRouter from `GET /credits` (falling back to `GET /key`), Venice from
  `GET /billing/balance` when `VENICE_ADMIN_KEY` is set, else from `GET /api_keys/rate_limits`.
- **Contract tests.** `apps/api/test/gateway/` runs the real gateway against recorded, synthetic
  responses in `apps/api/test/fixtures/`.

### Around each reply

A turn makes a few play-model calls besides the reply itself
([.scratch/characters-think-first/spec.md](.scratch/characters-think-first/spec.md),
[.scratch/scene-state/spec.md](.scratch/scene-state/spec.md)):

```mermaid
flowchart LR
    send["The user sends"] --> think["Thoughts<br/>+ Scene note"]
    think --> reply["The reply<br/>(turn)"]
    reply --> check{"Reply check"}
    check -- "no slips" --> shown["Shown"]
    check -- "slips" --> rewrite["Written once more<br/>(reply_rewrite)"] --> shown
```

- **Thoughts** (`character_thought`), under the Chat setting "Characters think for themselves":
  each Character present thinks before the reply, from only what they saw. What happened while
  they were away is unknown to them.
- **Scene note** (`scene_note`), beside the Thoughts and under the same setting: at most five lines
  of what still holds right now (who holds what, an injury or the dark, who was not told), read
  by the Narrator. It is dropped when it fails or takes longer than 12 s.
- **Reply check** (`reply_check`, then `reply_rewrite`), under "Check each reply", on by default:
  the reply is read for slips against the story and, when it has any, written once more with them
  named. A failed or late check or rewrite keeps the reply as written. With it on, a streamed
  turn shows only the checked reply, so the reply lands in one piece.

**What the Chat keeps.** The Scene note and the Reply check also read the Chat's state
(`thoughts/kept-state.ts`, at most about 800 tokens): the Place, Time of day and Weather, each
person's Outfit and Condition, the Items with who holds them (and how gone ones ended), and the
Established facts. So a fact set long before the replies they read still counts.

**Conditions.** A Condition is how someone is right now in body or senses ("left ankle twisted,
cannot run"), at most 120 characters, one per person, the user included.

- The Judge records, changes and clears Conditions as the story shows them, at most three changes
  a turn.
- The Narrator reads them after the Items in every turn but an Epilogue, and the Scene strip
  shows them.
- The user changes or clears one in the Conditions sheet
  (`PUT /api/stories/:storyId/chats/:chatId/conditions` with `{ characterId | null, text }`). An
  Again or an edit of a later reply never takes that away.

**People met and Loose ends.** The Judge also keeps the named people the story made up outside the
cast, and the promises, plans and open questions that belong to no Bond. The Narrator reads the
people and the open loose ends every turn, and the user edits both in sheets opened from the Scene
strip ([people](.scratch/people-met/spec.md), [loose ends](.scratch/open-threads/spec.md)).

### Lives of their own

Characters have days that are not about the user
([.scratch/lives-of-their-own/spec.md](.scratch/lives-of-their-own/spec.md)):

- **In every Story:** a Character keeps an aim of their own, may be busy when invited, and what the
  absent ones are doing reaches the scene as talk, never a Secret.
- **Company**, a Story style control: **Natural** (the default) or **Quiet**, where an ordinary day
  brings at most two others to a scene and a Character sent away stays away.
- **Bond stretch** (`bond_stretch`): Bonds also grow slowly, looked at after a day of the story or
  30 replies. The model is asked three times and a change needs two votes.

### The dressed stage

A Chat setting, off by default, for the Visual novel view: the Place is drawn behind the Characters, in the
rain, snow, fog, storm or eclipse the story has there, and each Character in the Outfit they have on.

- Outfits the Chat has noted are drawn ahead of need.
- One Chat draws at most 20 pictures a day, Places and outfits together, and spends at most $1 a day
  on Venice.
- An Expression can carry two small see-through patches, eyes and mouth: the Character then blinks,
  and the lips move while a line appears or is read aloud. The editor has no control for them yet.

Specs: [dressed stage](.scratch/dressed-stage/spec.md), [living stage](.scratch/living-stage/spec.md).

### Story drafting

`POST /api/stories/draft` with `{ idea }` makes one `story_draft` call to the play model in JSON
mode and saves the answer as a whole Story, playable when the model filled every required field.

- `apps/api/src/manager/story-drafting/draft-schema.ts` checks the shape first (1–12 Characters,
  Style values in their sets, StartingBonds by Character name, at most one per direction). A draft
  that fails answers `502.005.002` and leaves nothing behind; unreadable output answers
  `502.005.001`.
- `POST /api/stories/:id/rewrite` with `{ target, id?, field }` makes one `field_rewrite` call
  with the whole Story as context and changes that one text field.
- The prompt text is in `prompts.ts` beside the schema.

In the app, "New Story" opens a panel with the idea (or "Start blank"), and every text field of
the editor has a Rewrite button.

### Story assistant

`POST /api/stories/:id/assistant` with `{ instruction, confirmRemovals? }` makes one stateless
`story_assistant` call (the whole Story plus the instruction, in JSON mode) and applies the
answered change set straight to the Story through the authoring rules: field sets, added
Characters, Scenes and StartingBonds, removals.

- `apps/api/src/manager/story-assistant/change-set-schema.ts` validates the whole set first
  (unknown names, bad fields, Style values, the 12-Character limit, Bond rules), so an unusable
  answer saves nothing (`502.005.005` or `502.005.006`).
- A set that removes a Character or Scene is answered as `pending`, unapplied, unless the request
  confirmed removals. The client confirms through `POST /api/stories/:id/assistant/apply` with the
  same `changes` and `confirmRemovals: true`, without another model call.
- The answer carries each applied change with its old value, which is all the Undo in the
  editor's Assistant panel needs: nothing about the conversation or the Undos is persisted, and
  the panel opens empty every time.

### Settings and usage

`GET/PUT /api/settings` holds the one Settings row: play model, the provider and model of
each picture task, and per pool the
low-credit threshold (percent, default 20) and the credit cap it is a percent of (default $22
text, $8 image, the spec's split of the $30 cap).

`GET /api/usage` returns this month's spend per pool from the usage records, the remaining credit
read from the providers, and whether each pool is low. The frontend shows a banner on every page
while a pool is low, and a Drift warning on the Settings page when the play model is changed.

## Map and Rooms

A Story's Places can be laid out on a **Map**, opened from a Chat or from the Story. It shows where
the Chat is now and who is there.

- **The author** puts each Place on the Map and gives it a Floor (wood, stone, grass or rug), and
  paints the Terrain between them: grass, water and road on a grid of 20 x 25 cells. Water and road
  may not touch.
- **A Room** is a Place drawn as one isometric room of 15 x 18 tiles, with furniture and doors. It
  opens in a Chat only for a Place the Chat is at or has been to, and the user walks around in it.
- **Walking changes only what the user sees.** The story alone moves the Place, and nothing about a
  Room reaches the Narrator.

The Terrain pictures are pinned by hash: `next dev` and `next build` run
`apps/web/scripts/verify-terrain-assets.mjs` first and stop when a file does not match.

## Migrations

Migrations live in `apps/api/src/migration/` and are listed by hand in
`apps/api/src/migration/index.ts`. To generate one from entity changes, with the dev database
running:

```bash
npm run migration:generate -w apps/api -- src/migration/AddSomething
```

Then add the new class to `index.ts`. `npm run migrate -w apps/api` applies the pending
migrations of the last build (`npm run build -w apps/api`) to whatever `DATABASE_URL` points at.

## Live on the Oracle VM

Since 2026-11-13 the live app runs on a small Oracle Cloud VM (Ubuntu, Caddy in front) and not on
the home PC. The files for it are in `scripts/vm/`.

| On the VM | |
|---|---|
| Everything | belongs to the `storytell` user, under `/srv/storytell` |
| `/srv/storytell/app` | the running release; `app-prev` is the one before |
| `/srv/storytell/images`, `speech`, `backup`, `logs` | pictures, read-aloud audio, restore points, logs |
| Settings | `/etc/storytell/api.env` |
| Services | systemd runs `storytell-api` and `storytell-web` |

### Deploying a commit

```bash
npm run vm:deploy                  # the checked-out commit; or: npm run vm:deploy -- <ref>
```

It reads where the VM is from `.env.vm` (git-ignored; copy the VM block of `.env.example`). It
refuses uncommitted changes to tracked files and a commit that is not pushed, archives the commit,
uploads it with `scripts/vm/deploy.sh`, runs that script on the VM, and ends by saying which commit
live runs and what health answers.

> [!IMPORTANT]
> If the commits going live change a prompt builder (the turn prompt, the Judge, Memory
> extraction, Story so far, Line repair) and no prompt eval run measured that exact commit with a
> clean tree, the deploy stops and names the files. Run the eval first:
>
> ```bash
> npm run eval:live -w apps/api -- all --spend --samples 3 --host nanogpt
> ```
>
> On NanoGPT's Weekly allowance it costs nothing; without `--host` it goes to OpenRouter and
> spends credit. Or go ahead on purpose with `npm run vm:deploy -- --unmeasured`. The deploy never
> starts an eval run itself.

`deploy.sh` builds the release beside the running one, makes a restore point of what is live,
stops the app, runs the migrations, swaps the folders and starts the app. It prints `BUILD_OK`,
`RESTORE_POINT_OK`, `MIGRATE_OK`, the units' state, the commit and the health check. The work runs
detached from the SSH session, so a dropped connection never stops a deploy halfway: it carries on,
and `tail -f /tmp/st-deploy.log` on the VM shows the rest.

<details>
<summary>The same steps by hand</summary>

```bash
git archive --format=tar.gz -o release.tar.gz <commit>
scp release.tar.gz scripts/vm/deploy.sh ubuntu@<vm>:/tmp/
ssh -o ServerAliveInterval=30 ubuntu@<vm> "bash /tmp/deploy.sh <commit>"
```

</details>

**Restore points.** A restore point is the database and the images as they were just before the
deploy, in `/srv/storytell/backup/restore-points`, the newest 3 kept (`backup.mjs
--restore-point`, run from the new release). It takes a couple of seconds. It is not the day's
backup: it goes to no off-site copy and does not count against the 14 kept. Until 2026-11-15 a
deploy made a full backup instead, which waited ten minutes or so on the Drive upload each time,
dropped the SSH connection twice, and filled Drive and the 14 kept with copies an hour apart.

### Backups

The same job as on the PC (`scripts/backup.mjs`, see [Daily backup](#daily-backup)), copied to
`/srv/storytell/backup.mjs` by each deploy.

- `storytell-backup.timer` runs it every hour; it makes one backup a day, and the other runs only
  retry a failed day.
- Its settings are in `/srv/storytell/live.env` (`scripts/vm/live.env.example`). `DATABASE_URL` is
  not there: the unit hands it over from `api.env`.
- Backups go to `/var/backups/storytell`, the newest 14 kept. A failed one shows as the banner on
  Usage and Settings (`BACKUP_STATUS_FILE`, set by the API unit's drop-in).

There are three copies:

| Copy | Where | Guards against |
|---|---|---|
| On the VM | `/var/backups/storytell`, on the VM's own disk | a bad deploy or a mistake, not losing the VM |
| **The NAS** (the main off-site copy) | the Synology NAS at home, pulled once a day, in the clear | losing the VM |
| Google Drive (a second one) | `gdrive:Storytell`, through an rclone crypt remote, so only encrypted files leave the VM ([ADR 0003](docs/adr/0003-backups-are-full-copies-encrypted-by-rclone-crypt.md)) | losing the VM and the NAS |

**Setting up the Drive copy.** Do it once from the PC, in Git Bash: `bash
scripts/vm/setup-drive-backup.sh` walks you through the Google sign-in (over an SSH tunnel to
rclone on the VM) and the passphrase and salt. Then set `BACKUP_REMOTE=storytell-backup:` in
`live.env`.

> [!WARNING]
> Keep the passphrase and salt in your password manager: without them no backup on Drive can be
> read.

**The Drive upload is slow.** rclone signs in to Google with its own shared client ID, whose
request quota is used by every rclone user (`RATE_LIMIT_EXCEEDED` in `rclone -vv`). On 2026-11-15
a backup of 85 files (17 MB) took 9 minutes to reach Drive, against 2 seconds to the disk folder,
and the time grows with the Gallery, since every backup sends every image. The cure rclone
documents is a Google client ID of your own (`client_id` and `client_secret` on the `gdrive`
remote); until then a slow backup is normal and a failed one shows in the banner. With the NAS as
the main copy, a slow or failed Drive upload costs nothing but the second copy of that day.

#### A copy on the NAS

The NAS, on day and night, pulls the backups from the VM over SSH once a day
(`scripts/vm/nas-pull.sh`). The NAS connects out, so nothing at home is opened to the internet,
and it keeps its own newest 30: a backup the VM has dropped, or lost, stays on the NAS. On the VM
the NAS signs in as `storytell-pull`, whose one key may only read `/var/backups/storytell`
(`rrsync -ro`; no shell, no writing).

1. In DSM: Control Panel → Task Scheduler → Create → Scheduled Task → User-defined script. User
   `root`; daily at 09:00 (the VM makes the day's backup just after 07:00 Thai time); as the
   command, paste the whole of `scripts/vm/nas-pull.sh`, with `SHARE` set to the shared folder to use.
2. Run the task once. It makes the NAS's SSH key and stops, leaving the public half in
   `<share>/StorytellBackup/storytell-pull.pub`.
3. On the VM: `bash authorize-nas-pull.sh "<that public key>"` (`scripts/vm/authorize-nas-pull.sh`).
4. Run the task again. `StorytellBackup/backups` now holds the backups and `last-pull.txt` says
   which is newest. A failed run ends with `FAILED: …` and a non-zero status, which DSM can email.

If a DSM update removes `/root/.ssh`, the next run makes a new key and fails until step 3 is done
again with the new public key.

<details>
<summary>One-time install of the backup job on the VM</summary>

As the `ubuntu` user, with the files of `scripts/vm/` and `scripts/backup.mjs` uploaded to `/tmp`:

```bash
sudo install -d -o storytell -g storytell -m 700 /var/backups/storytell
sudo install -o storytell -g storytell -m 644 /tmp/backup.mjs /srv/storytell/backup.mjs
sudo install -o storytell -g storytell -m 640 /tmp/live.env.example /srv/storytell/live.env
sudo install -m 644 /tmp/storytell-backup.service /tmp/storytell-backup.timer /etc/systemd/system/
sudo install -d /etc/systemd/system/storytell-api.service.d
sudo install -m 644 /tmp/storytell-api-backup-status.conf /etc/systemd/system/storytell-api.service.d/backup-status.conf
sudo systemctl daemon-reload
sudo systemctl enable --now storytell-backup.timer
sudo systemctl restart storytell-api
```

</details>

`sudo systemctl start storytell-backup.service` runs the job now (it does nothing if today's
backup exists); `sudo tail /srv/storytell/logs/backup.log` says what happened.

### Restoring

A backup is a folder `storytell-YYYYMMDD-HHMMSS` holding `storytell.dump`, `images/` and
`manifest.json`. A deploy's restore point is the same, under `/srv/storytell/backup/restore-points`
(use `sudo ls` to see them), and is the one to put back when a deploy went wrong. To put one back,
as the `ubuntu` user, with `B` set to its folder:

```bash
B=/var/backups/storytell/storytell-YYYYMMDD-HHMMSS
sudo systemctl stop storytell-web storytell-api
sudo -u postgres psql -c "alter database storytell_live rename to storytell_before_restore"
sudo -u postgres psql -c "create database storytell_live owner storytell"
sudo cat $B/storytell.dump | sudo -u postgres pg_restore --no-owner --role=storytell --dbname storytell_live
sudo -u storytell -H bash -c "mv /srv/storytell/images /srv/storytell/images-before-restore && cp -r $B/images /srv/storytell/images"
sudo systemctl start storytell-api storytell-web
```

- The app's release must be the one that made the backup, or a newer one whose deploy then runs
  the missing migrations.
- Once the app is checked, drop `storytell_before_restore` and remove `images-before-restore`.
- Thumbnails and Read aloud audio are not in a backup; they are made again when next asked for.

**A restore drill.** To check a backup without touching live, restore it into a scratch database
(`create database storytell_restore_drill`, the `pg_restore` line with that name, then
`drop database`) and compare its row counts with `storytell_live`.

### What the Regenerates say

The play-signals report reads the live database and prints counts: by play model and by week, the
AI Messages written, those with a reply a Regenerate replaced, and how often the kept and the
replaced replies have each fault code can see (no speech line, an unknown speaker, a stage direction
in a speech line, a phrase shared with the three replies before, overused words a thousand). It
prints no reply's words, no title and no name, and it runs in a read-only transaction. On the VM:

```bash
sudo -u storytell -H bash -lc 'cd /srv/storytell/app/apps/api && ENV_FILE=/etc/storytell/api.env node dist/play-signals.js'
```

`--user <id>` reads one account; `--min <n>` gives a rate from `n` replies up (20 unless told). A
replaced reply is counted from 2026-11-24, when the app began to keep its counts (never its words)
at the moment it is replaced; the reply itself is dropped when the next Message is sent.

## Where your text and images go

What each host's own policy page said on 2026-11-04. Through OpenRouter, each text model is pinned
to one host (`provider.only`, no fallbacks), so only the hosts below see a request sent there.
Hosts added since then are not in this table yet: NanoGPT and
Kyrune (text), NanoGPT, Alibaba and ModelScope (pictures) and Cloudflare (embeddings). Nor is
`seedream-v5-pro`, which now draws the Reference images on Venice.

| Host | What | Prompts and outputs | Training |
|---|---|---|---|
| [OpenRouter](https://openrouter.ai/docs/guides/privacy/data-collection) | routes text calls | Not stored unless you opt in to logging (off by default). Metadata such as token counts is kept, no period stated. | Only if you opt in. With training opted out in account settings, it won't route to providers that train. |
| [DeepInfra](https://docs.deepinfra.com/account/data-privacy) | GLM-5.3 and DeepSeek V4 Pro (play), DeepSeek V4 Flash (background calls) | Not stored on disk; outputs deleted once returned. Only metadata (request ID, cost) is logged. | No. |
| [GMICloud](https://www.gmicloud.ai/en/legal/console-terms-of-service) | No longer used: DeepSeek V4 Pro moved to DeepInfra on 2026-11-05, as GMICloud's terms ban "obscene" material and it ignored `stop`. Before that: | Unclear. Its terms say inputs aren't stored without opting in to prompt logging, but OpenRouter flags it as retaining prompts, with no period. | No general-purpose training. |
| [Venice](https://docs.venice.ai/overview/privacy) | Snapshots and Reference images | Venice says it doesn't store prompt or response content; it keeps metadata (key ID, IP, timestamps). But `seedream-v4-edit`, `seedream-v4` and `qwen-image-3` are Venice "anonymized" models, not "private" ones: the upstream image provider still sees the prompt and reference images, under terms Venice doesn't state. | Not mentioned. |

> [!TIP]
> In OpenRouter → Settings → Privacy, keep prompt logging off and opt out of providers that
> train. Stricter options exist (OpenRouter's "ZDR only" setting, Venice models marked
> "private"), but check first that the pinned hosts and the image models qualify: with fallbacks
> off, a request to a host that doesn't qualify fails instead of rerouting.

## Tests

There are two test seams (spec: Testing Decisions). Both fake only the **Model Gateway**. A few unit
tests cover the web app's own logic, such as the Map and the Rooms.

| | Command | What runs |
|---|---|---|
| API tests (Vitest) | `npm run test:api` | the real NestJS app over HTTP, a throwaway PostgreSQL per run |
| Browser tests (Playwright) | `npm run test:e2e` | the built API and Next.js in Chrome |
| Web unit tests (Vitest) | `npm run test:unit -w apps/web` | functions of the web app, with no browser or API |
| Types | `npm run typecheck` | both apps |

### On GitHub

[check.yml](.github/workflows/check.yml) runs `npm ci`, the typecheck and the API tests on Linux, on
every push to `main` and every pull request. It uses no secrets, deploys nothing and calls no paid
model. The browser tests and the web unit tests are not in it: run them here when a change touches
`apps/web`.

A red run warns but does not stop a push. `main` itself can't be deleted or force-pushed.

### API tests (Vitest)

Each run starts a throwaway PostgreSQL server and migrates a template database once. Every test
file then boots the real NestJS app against its own fresh copy of that database and an empty
temporary image folder. Nothing touches the dev database.

Write a test like this:

```ts
import { startTestApp, TestApp } from './harness/test-app.js';

let t: TestApp;
beforeAll(async () => (t = await startTestApp()));
afterAll(() => t.close());

it('...', async () => {
    t.gateway.scriptText('turn', 'The door creaks open.');   // script the fake
    const response = await t.http.post('/api/...').send({}); // drive the HTTP API
    expect(t.gateway.textCalls('turn')).toHaveLength(1);    // inspect what it was sent
});
```

The fake (`apps/api/src/service/model-gateway/fake-model-gateway.ts`) replays replies per call
kind, in order, and can reject with any typed gateway error (outage, refusal, out of credit,
unparseable). A call with nothing scripted fails the test. `t.imageDir` is the app's image folder,
for tests that put files in it or check what was written.

### Browser tests (Playwright)

The first time only, install the browser:

```bash
npx playwright install chromium
```

Global setup builds the API into its own folder, `apps/api/dist-e2e`, starts a throwaway
PostgreSQL, migrates it, and runs the built API on port 4101 with the fake gateway. Playwright
starts Next.js on port 3101 (built in `.next-e2e`), proxying to it. Neither touches `dist` or
`.next`, so the browser tests can run while `npm run dev` is up.

- Tests run one at a time because some stop and restart the shared API
  (`apps/web/e2e/harness/api-server.ts`). The report is written to `apps/web/playwright-report/`.
- To run two suites at once (two worktrees, say), give the second one its own ports:
  `E2E_WEB_PORT=3151 E2E_API_PORT=4151 npm run test:e2e`.

**Faster, in shards.** The whole suite takes about 16 minutes one test at a time. To share it out,
run it in shards, each a whole stack of its own (PostgreSQL, API and Next.js on ports 3301/4301,
3311/4311, …):

```bash
node apps/web/scripts/e2e-shards.mjs                 # 3 shards, about 8 minutes
node apps/web/scripts/e2e-shards.mjs --shards 2      # each stack takes about 2 GB
node apps/web/scripts/e2e-shards.mjs --of 5 --first 4 --shards 2   # shards 4 and 5 of 5, on a second computer
```

Each shard's output is in `apps/web/e2e-shards/shard-<n>.log`. Run the suite from a worktree
outside this checkout when `npm run dev` is up here: the dev Next.js watches nested worktrees and
reloads under the tests.

**Scripting the fake.** Browser tests script and inspect the fake through test-only routes,
mounted only when `MODEL_GATEWAY=fake`. Keep this suite small: behaviour detail belongs in the API
tests.

<details>
<summary>The fake gateway's test routes</summary>

| Route | Body |
|---|---|
| `POST /api/testing/fake-gateway/text` | `{ kind, replies: [ "text" \| { text, model } \| { error: "outage" \| "refusal" \| "out_of_credit" \| "unparseable", pool? } ] }` |
| `POST /api/testing/fake-gateway/image` | `{ kind, replies: [ { imageBase64?, mimeType? } \| { error, pool? } ] }` |
| `POST /api/testing/fake-gateway/transcription` | `{ replies: [ "text" \| { text?, delayMs? } \| { error, pool? } ] }` (Dictation; the calls list shows a recording as `{ mimeType, size }`) |
| `POST /api/testing/fake-gateway/speech` | `{ kind: "read_aloud" \| "voice_preview", replies: [ { audioBase64?, characters?, delayMs? } \| { error, pool? } ] }` (Read aloud and voice samples; an unscripted call fails, and the calls list shows each request's kind, voice and text) |
| `PUT /api/testing/fake-gateway/credit` | `{ text?: { remainingUsd, limitUsd }, image?: { ... } }` |
| `GET /api/testing/fake-gateway/calls` | Returns the calls received and any replies not yet used |
| `DELETE /api/testing/fake-gateway` | Resets the fake |

</details>

## The PWA

- **Manifest and icons.** The manifest is `apps/web/app/manifest.ts`. The icons are rendered from
  the artwork `apps/web/icon-art/storytell-icon.png` by `node apps/web/scripts/make-icons.mjs`.
- **Online only.** Nothing is cached for offline use and nothing is queued, except an autosaved
  edit that was on its way when the API went away: the open tab holds it and Retry sends it first.
- **The API can't be reached:** the app swaps the page for the "can't connect" screen. Its Retry
  checks the API and reloads the page.
- **The app itself can't be loaded** (the server is down): the service worker (`public/sw.js`)
  serves `public/offline.html`, the same screen as a static page. That page is the only thing the
  worker caches.
- **HTTPS.** Installing needs HTTPS: Caddy provides it on the VM, Tailscale serve on the tailnet.
  `localhost` also counts, so `npm run test:e2e` checks installability with Chrome's own checks.

## Running live on the home PC

Until 2026-11-13 live ran on the home Windows PC, reachable only over a private Tailscale tailnet.
The VM replaced it; this is how that setup works, kept for reference and for running it again.

The live instance is a production build of a commit of this repository, with its own PostgreSQL
database, ports and image folder, started by Windows at boot and published on the tailnet by
Tailscale serve. Nothing in dev touches it: `npm run dev` only ever migrates its own `.data/dev`
database, and the deploy refuses a `.env.live` that points at dev's database, ports or folders.

```
LIVE_HOME/            C:\StorytellLive by default; keep it outside this checkout
  releases/<commit>-<time>/   built releases: git worktrees of deployed commits
  current             names the release that runs
  previous            names the one before it, kept for live:rollback
  live-run.mjs        the supervisor the startup task runs (copied by each deploy)
  backup.mjs          the daily backup job (copied by each deploy)
  backup/             status.json (what the app's banner reads), last-run, staging
  live.env            a copy of .env.live, made by each deploy
  images/             Reference images and Snapshots (LIVE_IMAGE_DIR moves it)
  speech/             Read aloud audio and voice samples, beside images/; never backed up
  logs/               live.log (the supervisor), api.log, web.log, backup.log
```

<details>
<summary>One-time setup (your steps)</summary>

1. **PostgreSQL.** Install PostgreSQL 18 from the EDB installer (postgresql.org/download/windows).
   It runs as a Windows service that starts with Windows (`Get-Service postgresql*` shows it as
   Automatic). Then, in `psql -U postgres`, create the live database and its owner:

   ```sql
   CREATE ROLE storytell LOGIN PASSWORD '<a new password>';
   CREATE DATABASE storytell_live OWNER storytell ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C';
   ```

   The encoding matters: on Windows the installer's own databases follow the machine's locale,
   which is usually WIN1252, and that refuses Thai and emoji. `\l storytell_live` in `psql` should
   show `UTF8`. Migrations, and so `npm run live:deploy`, refuse a database that isn't UTF-8.

   The installer also brings `pg_dump` and `psql`, which the backup and restore steps use.
2. **`.env.live`.** Copy the "Live instance" block of `.env.example` into `.env.live` in this
   checkout (git-ignored), uncomment it, and fill in `DATABASE_URL` with that password and the
   provider keys. Keep `LIVE_HOME` outside this checkout.
3. **First deploy:** `npm run live:deploy`. Then open http://127.0.0.1:3000 on the PC.
4. **Startup task.** From an elevated PowerShell in this checkout:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\live-task.ps1
   ```

   It registers "Storytell Live", which runs `LIVE_HOME\live-run.mjs` as your account (S4U: no
   stored password) at startup and every 5 minutes after: a supervisor that died comes back, and
   a running one makes the new copy exit at once. The supervisor itself restarts the API or the
   frontend if either dies. The script prints the task's time limit back: `PT0S` means none.
   Remove the task with `-Unregister`.
5. **Tailscale.** Install Tailscale on the PC and the phone, in one tailnet. In the admin console
   enable MagicDNS and HTTPS certificates. Give the PC a neutral machine name first: certificate
   names are published in public certificate-transparency logs. On the PC turn on
   Preferences → **Run unattended** (or `tailscale set --unattended=true`), so the tailnet is up
   before anyone logs on, and consider disabling key expiry for the PC. Then publish the app:

   ```powershell
   tailscale serve --bg 3000
   tailscale serve status
   ```

   With `--bg` the setting persists across reboots. `tailscale serve reset` removes the setting.

   **Never use `tailscale funnel` without `LOGIN_PASSWORD` in `.env.live`:** Funnel puts the app
   on the public internet, and without the password every route answers anyone. The API can't
   tell, since Funnel reaches it on loopback.
6. **Install the PWA** from `https://<machine>.<tailnet>.ts.net` on the phone (Chrome → Add to
   Home screen) and on the desktop (Chrome or Edge → Install).
7. **Check autostart:** reboot, don't log on, and open the PWA on the phone: it should list your
   Stories. If it doesn't, `npm run live:status` and `LIVE_HOME\logs\live.log` say which part
   didn't start.

</details>

### Deploying a change

```bash
npm run live:deploy
```

It deploys `master` (or `npm run live:deploy -- <ref>`). Uncommitted changes are never deployed:
commit first. The steps:

1. Build the commit as a new release in `LIVE_HOME/releases` (`npm ci` and both builds) while
   live keeps serving. If the build fails, the half-built release is removed and live was never
   touched.
2. Stop live (a few seconds of downtime start here) and run the pending migrations against the
   live database with the new build.
3. Point `LIVE_HOME/current` at the new release, start it, and wait until `/api/health` answers
   through the frontend's proxy. Releases older than the one before are removed.

If a migration fails, the running release is started again. Each migration runs in its own
transaction, so migrations before the failing one stay applied. If the new release starts but
misbehaves, `npm run live:rollback` switches back to the one before. Rollback never undoes
migrations, so it only helps while the older code still works with the newer schema.

`npm run live:status`, `npm run live:stop` and `npm run live:start` do what they say. With the
startup task registered, stop and start go through Task Scheduler.

### Daily backup

Live backs itself up: the supervisor runs `LIVE_HOME\backup.mjs` when it starts and every hour,
and the job makes at most one backup a day (a `LIVE_HOME\backup\last-run` stamp), so the hourly
runs only retry a day whose database dump failed. `npm run live:backup` makes one now.

A backup is one folder, `storytell-YYYYMMDD-HHMMSS`, holding `storytell.dump` (`pg_dump`, custom
format), `images\` (the whole image folder, relative paths intact) and `manifest.json`. It goes to:

- **the second disk**, `BACKUP_DISK_DIR` (e.g. `D:/StorytellBackups`), and
- **Google Drive, encrypted on the PC first**, through an rclone crypt remote, `BACKUP_REMOTE`.

Each keeps the newest `BACKUP_KEEP` backups (default 14). If one target fails the other still
completes, the failure goes to `LIVE_HOME\logs\backup.log`, and the Usage and Settings pages show
a banner until a later run succeeds. A failed backup never blocks play.

<details>
<summary>Setting up the Drive copy (your steps, once)</summary>

1. Install rclone: `winget install Rclone.Rclone`.
2. `rclone config` → new remote `gdrive`, type `drive`, scope `drive.file` (rclone can only see
   what it created), and sign in in the browser.
3. `rclone config` → new remote `storytell-backup`, type `crypt`, remote `gdrive:Storytell`,
   filename encryption `standard`, directory name encryption `true`, and a long passphrase plus
   a salt (password2). **Save both in your password manager**: without them the Drive copy can't
   be read, by anyone, you included. rclone keeps them obscured in its config in your profile.
4. Check: `rclone mkdir storytell-backup:` then `rclone lsf gdrive:Storytell` shows only
   scrambled names.
5. In `.env.live` set `BACKUP_DISK_DIR`, `BACKUP_REMOTE=storytell-backup:` and, unless the EDB
   installer put PostgreSQL in `C:\Program Files\PostgreSQL\<version>`, `PG_BIN` (the folder
   holding `pg_dump.exe`). Deploy once so `LIVE_HOME` gets the new settings, then run
   `npm run live:backup` and look for the backup in both places.

</details>

Restoring is in ticket 34's steps.
