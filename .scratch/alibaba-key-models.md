# What the Alibaba Cloud test key can use

Checked 2026-12-04. Research only: no app code, config or `.env` was changed, and nothing was committed.
The key (then in `.data/alibaba-test-key`, 114 characters, starts with `sk-sp-`) was sent only in Authorization headers. It was reset on 2026-12-04; the new key is `ALIBABA_API_KEY` in the root `.env`. No Storytell text was sent anywhere.

## Bottom line

- **This is a Token Plan key (Singapore), not a Coding Plan key and not a pay-as-you-go DashScope key.** Only the Token Plan endpoint lists models for it, and that endpoint refuses requests with no key or a fake one. So the 200 really does depend on this key.
- **22 models.** They include Qwen text (up to `qwen4-max`), Qwen and Wan image generation, Wan video, Qwen audio, DeepSeek and GLM. The list matches the **Token Plan Personal** edition.
- **No Qwen image-edit model, no embeddings, and no Qwen-VL-style vision model is listed.** Vision is only stated for some chat models (see below).
- **Big catch for Storytell:** the Token Plan terms forbid "automation scripts, custom application backends". The penalty is subscription suspension or the API key being banned. A NestJS backend calling it would break those terms. Treat this key as usable only inside an interactive coding tool, unless Alibaba says in writing that this test key is exempt.
- So **no chat or image call was made with it** (step 3 skipped). A `curl` test call is the kind of scripted use the terms ban. It would spend plan Credits rather than a paid balance, but it would put the key at risk.

## Endpoints probed (`GET <base>/models`, one call each)

| Base URL | Status | Result |
|---|---|---|
| `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` (Token Plan, Singapore) | **200** | 22 models (below). With no key: 401 `InvalidApiKey` "No API-key provided." With a fake key: 401 "Invalid API-key provided." **So the key is valid here.** |
| `https://coding-intl.dashscope.aliyuncs.com/v1` (Coding Plan, international) | 200 | 6 models. **Proves nothing:** it gives the same 200 with no key or a fake key. The list is public. |
| `https://coding.dashscope.aliyuncs.com/v1` (Coding Plan, mainland) | 200 | Same public 6-model list. Proves nothing either. |
| `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` (pay-as-you-go, international) | 401 | `invalid_api_key`, "Incorrect API key provided." |
| `https://dashscope.aliyuncs.com/compatible-mode/v1` (pay-as-you-go, mainland) | 401 | `invalid_api_key`, "Incorrect API key provided." |

Whether the key would also work for chat on the Coding Plan host is unknown. That needs a generation call, and the Coding Plan FAQ bans `curl` use. The docs say plan keys and base URLs must be paired, and a mismatch gives 401.

Response headers: no rate-limit or quota headers on any of them, only `x-request-id` / `x-envoy-upstream-service-time`.

## Models the key can list (Token Plan endpoint)

None of these has been proven to work by a call (none was made). "Listed" means the authenticated `/models` returned it.

- **Text (chat):** `auto`, `qwen4-max`, `qwen3.8-max`, `qwen3.8-flash`, `qwen3.7-max`, `qwen3.7-plus`, `qwen3.6-flash`, `deepseek-v4-pro`, `deepseek-v4-pro-0813`, `deepseek-v4-flash-0731`, `glm-5.3`, `glm-5.2`
- **Vision (image understanding, per the Personal doc):** `deepseek-v4.1-flash`, `deepseek-v4.1-flash-1017`, `decision-model` (text and visual). The doc gives no vision mark to the Qwen chat models on this plan.
- **Image generation:** `qwen-image-3.0-pro`, `wan2.7-image`, `wan2.7-image-pro`
- **Image editing:** none listed (no `qwen-image-edit*`). Whether `wan2.7-image*` takes an input image is not stated in the plan docs.
- **Video:** `wan3.0-video`. The doc also lists `happyhorse-1.1-i2v/t2v/r2v`, but they are **not** in this key's list.
- **Audio:** `qwen-audio-3.0-tts-plus`, `qwen-audio-3.0-realtime-plus`, `qwen-audio-3.0-asr-flash`
- **Embedding:** none
- **Other:** `decision-model` (domain model)

For comparison, the public Coding Plan list is `qwen3.7-plus`, `qwen3.6-plus`, `qwen3.5-plus`, `kimi-k2.5`, `glm-5`, `MiniMax-M2.5`. It is text only, plus image understanding on the Qwen and Kimi models.

## Plan limits (from the docs; the API returned no quota headers)

Token Plan Personal, Singapore only. Monthly Credits, no weekly cap since 2026-09-22:

| Tier | Price/month | Credits | Concurrent agents |
|---|---|---|---|
| Lite | $6 | 20,000 | 1–2 |
| Essential | $10 | 45,000 | 2–3 |
| Standard | $18 | 80,000 | 3–4 |
| Pro | $43 | 200,000 | 6–8 |

- When Credits run out, "the service is paused until the next subscription month". It never falls back to pay-as-you-go. Extra bundles cost $15 for 20,000 Credits, up to 5.
- Which tier this test key is on is not visible from the API.
- How many Credits each model costs per call is not stated on the pages read.
- Terms: "must not be used for automation scripts, custom application backends". Breaking them "may result in subscription suspension or API Key banning". Calls made "interactively within a tool are considered normal use."

## What this means for Storytell (for a later decision, not acted on)

- Wiring this key into the API (Chat text, Qwen-Image Covers or Expressions) is exactly the "custom application backend" use the plan bans.
- To use Qwen or Wan models from the app legally, Storytell would need a **pay-as-you-go Model Studio key** (`sk-…` on `dashscope-intl.aliyuncs.com`), billed per call. That key is a different product from this one.
- The house rule "no Chat text to a new provider" also still applies until the user decides otherwise.

## Using the key by hand: coding tools and pictures (added 2026-12-04)

This section is from the docs only. No generation call was made.

### Tools the Token Plan officially supports

- The Personal plan names "Claude Code, Grok Build, Qwen Code, Qoder and OpenClaw" as example tools. The overview also lists Codex, Hermes Agent, Trae, WorkBuddy and DeepSeek Harness.
- Alibaba gives its own setup pages for **Claude Code, Qwen Code, OpenCode and Codex**.
- **Cline and Cursor have no official page.** The generic guide says any tool that speaks the OpenAI or Anthropic API can connect with the two base URLs below. It also says workflow platforms (Dify, n8n, Coze), API testers (Postman, Insomnia) and custom apps are "not supported".

| Protocol | Base URL |
|---|---|
| Anthropic-compatible | `https://token-plan.ap-southeast-1.maas.aliyuncs.com/apps/anthropic` |
| OpenAI-compatible | `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` |

All four tools run on Windows. Alibaba's pages give Windows only as a config file path (`C:\Users\<username>\...`), with no PowerShell steps. The steps below are mine, written for this PC.

> ⚠️ **Do not put these settings in `C:\Users\titiw\.claude\settings.json`.** Alibaba's page suggests that file, but Claude Code on this PC is the work account. Putting the Token Plan `env` there would point every Claude Code session at Alibaba. Set the variables only in one PowerShell window instead. They disappear when that window closes.

**Reading the key without printing it** (any PowerShell window):

```powershell
$k = ((Get-Content "$HOME\Downloads\Storytell AI\.env" | Select-String '^ALIBABA_API_KEY=').Line -split '=', 2)[1].Trim()
```

#### 1. Claude Code with Token Plan models (one PowerShell window only)

Source: claude-code-token-plan page. The variable names and models are Alibaba's; the per-window approach is mine.

```powershell
$env:ANTHROPIC_AUTH_TOKEN = ((Get-Content "$HOME\Downloads\Storytell AI\.env" | Select-String '^ALIBABA_API_KEY=').Line -split '=', 2)[1].Trim()
$env:ANTHROPIC_BASE_URL = "https://token-plan.ap-southeast-1.maas.aliyuncs.com/apps/anthropic"
$env:ANTHROPIC_MODEL = "auto"
$env:ANTHROPIC_DEFAULT_HAIKU_MODEL = "qwen3.6-flash"
$env:ANTHROPIC_DEFAULT_SONNET_MODEL = "qwen3.8-flash"
$env:ANTHROPIC_DEFAULT_OPUS_MODEL = "qwen4-max"
$env:CLAUDE_CODE_SUBAGENT_MODEL = "auto"
claude
```

- Inside Claude Code, `/status` should show that base URL.
- The doc warns that Claude Code's own "auto" permission mode "may fail to return a result" on this endpoint. Use the `default` or `acceptEdits` mode.
- The `auto` model does not support `tool_choice` or thinking-budget fields.

#### 2. Qwen Code

Source: qwen-code page.

- Alibaba's page does not give the install command. The usual one is `npm install -g @qwen-code/qwen-code` (from Qwen Code's own project, not from Alibaba's docs).
- Run `qwen`, then choose **Alibaba ModelStudio** → the Token Plan billing option → **Singapore**, and paste the key when asked.
- It saves the key in plain text in `C:\Users\titiw\.qwen\settings.json` (the `BAILIAN_TOKEN_PLAN_API_KEY` env entry, `"model": {"name": "auto"}`). Keep that file private.
- If `qwen` is not found after installing, close and reopen the terminal.
- Qwen Code's provider list on that page also includes the three image models.

#### 3. OpenCode

Source: opencode-token-plan page.

- The install command is not on Alibaba's page. The usual one is `npm install -g opencode-ai`.
- Run `opencode`, then `/connect`, then pick **Alibaba Token Plan**. The page labels it "(China)" but its URL is Singapore.
- Paste the key, then use `/models` to choose one.
- Or configure it by hand in `C:\Users\titiw\.config\opencode\opencode.json`: provider `bailian-token-plan`, `npm: "@ai-sdk/anthropic"`, `baseURL` set to `https://token-plan.ap-southeast-1.maas.aliyuncs.com/apps/anthropic/v1`, and the key under `options.apiKey`.

#### 4. Codex

Source: codex page.

- Config goes in `C:\Users\titiw\.codex\config.toml`: `model_provider = "Token_Plan"`, `model = "auto"`, `base_url` set to the OpenAI-compatible URL above, `env_key = "OPENAI_API_KEY"`, `wire_api = "responses"`.
- It also needs a `model-catalog.local.json` that the page describes.
- Set `OPENAI_API_KEY` only in that window: `$env:OPENAI_API_KEY = $k`.

#### Cline / Cursor (not officially documented)

- Choose an "OpenAI Compatible" provider with the OpenAI-compatible base URL, paste the key, and use a model id from the list above (for example `qwen3.8-flash`).
- Untested, and outside Alibaba's named tool list. It is still interactive use inside a coding tool.

### Pictures under the plan's terms

- **No console or playground for the plan is documented.** The plan is "intended for interactive use only within coding tools and agent tools". Models are reached "through the tools' extension mechanisms (Skill, Slash Command, or Agent)" (Personal quick start).
- **The official picture route is an agent tool.** The image page's own words: "Call a Token Plan image generation model from an Agent tool".
  - For Claude Code it gives a slash command file, `.claude/commands/text-to-image.md`.
  - For Qwen Code it gives a skill, `~/.qwen/skills/text-to-image/SKILL.md`.
  - For OpenCode it gives an agent file, `.opencode/agents/text-to-image.md`.
  - That command has the agent send `POST https://token-plan.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation`. The answer is synchronous and returns an image URL in `output.choices[0].message.content[0].image`.
  - The doc warns "Image URLs expire. Download the image promptly."
  - The example uses `curl` and bash syntax. Claude Code on Windows runs bash commands through Git Bash, so the doc's command should work there (not tried).
- **A normal chat message does not make a picture.** It has to go through that command, skill or agent.
- **Using a picture model from a script or the Storytell backend is not allowed.** Per the earlier section, that is "custom application backends".
- **Input images:**
  - **`qwen-image-3.0-pro`:** yes. The Token Plan image page says it "supports text-to-image and image-to-image". The Qwen-Image API reference says the 3.0 series "supports 1-3 images", each up to 10 MB, with output between 512×512 and 2048×2048 total pixels.
  - **`wan2.7-image` / `wan2.7-image-pro`:** the general Wan 2.7 reference and the Wan image-editing guide say both models take **0 to 9 input images** (up to 20 MB each) for editing. With an input image, the output follows the aspect ratio of the last input image. `wan2.7-image-pro` reaches 4K only for text-to-image; editing tops out at 2K. These facts come from the search summary of those pages, not a full read.
  - The Token Plan image page itself only shows a text prompt, so passing input images through the plan endpoint is not shown there. Its example body uses the same multimodal `messages` format, which is how the general API passes images.
- **Credits per picture: not stated.** The image page only says "Billing is based on the number of output images". The real Credits show on the console's Usage page. Make one picture by hand and read that page to learn the price.

### Credits per coding request

- **Not stated for the Personal edition.** The only worked example is from the usage-quota page (Team, `qwen3.6-plus`): 8,349 input tokens = 1.67 Credits, 40,794 cached tokens = 0.82, 573 output tokens = 0.69. That totals about **3.18 Credits for one request**.
- Cost depends on the model's unit price, input, cached and output tokens, thinking mode and tool calls.
- At about 3 Credits a request, Lite's 20,000 Credits is roughly 6,000 such requests a month. Bigger models, longer context or thinking cost more. This is only a rough guide.

## Could it draw Snapshots? (added 2026-12-04)

From docs only, with no generation calls. Several prices and limits come from summaries of very long pages; they are marked *(summary)*. Check them against the live pricing page and console before building anything.

**Short answer:**
- **Not with this Token Plan key.** Snapshots are drawn by the API backend, and the plan bans that.
- **With a separate pay-as-you-go Model Studio key, technically yes, and at about Venice's price.** But Alibaba checks every input and output image for "inappropriate content". Its red-line policy cannot be turned off. So it **cannot replace `qwen-edit-uncensored`** for mature scenes. At most it could be an extra option for tame scenes.

### 1. Token Plan terms
Not allowed. The Personal plan "must not be used for automation scripts, custom application backends". It is for "interactive use only within coding tools and agent tools" (Personal quick start). A Storytell server drawing a Snapshot when a player asks is backend use.

### 2. Pay-as-you-go prices (Singapore / international, list prices)

Source: model-pricing page *(summary)*. The page also says "Go to the Model Studio console to view promotional offers."

| Model | Text-to-image | Editing with reference images | Free quota for new accounts |
|---|---|---|---|
| `qwen-image-3.0-pro` | $0.04 per image at 1K, $0.075 at 2K | output price + **$0.003 per input image** | 10 images *(summary)* |
| `qwen-image-3.0` (the cheaper 3.0 tier) | $0.03 per image (1K and 2K) | not stated separately | 10 images *(summary)* |
| `wan2.7-image` | $0.03 per image | listed together with generation | 50 images *(summary)* |
| `wan2.7-image-pro` | $0.075 per image | listed together with generation | 50 images *(summary)* |
| `qwen-image-2.0` / `-2.0-pro` | $0.035 / $0.075 | — | removed for new users |
| `qwen-image-edit` / `-edit-plus` / `-edit-max` | price not found on the readable pricing page | — | removed for new users |

- **Free quota:** Singapore only, valid for 90 days, and "Each model has its own independent free quota". On 2026-10-29 the free quota was removed for new users on the qwen-image 2.0 models, all `qwen-image-edit*` models, and `qwen-image` / `-plus` / `-max`. The 3.0 and Wan 2.7 models are not on that removed list (new-free-quota page).
- **Rate limits** *(summary, rate-limit page):*
  - `qwen-image-3.0-pro`: 5 per minute
  - `qwen-image-3.0`: 20 per minute
  - `qwen-image-2.1-turbo`: 120 per minute
  - async concurrency: 10 for most qwen-image models
  - `wan2.7-image` / `-pro`: 5 per second and 5 tasks at once
  - That is enough for one player pressing a button.

### 3. Reference images and keeping a Character the same
- **`qwen-image-3.0` series:** "supports 1-3 images". The 2.1 series takes 1–10. The `qwen-image-edit` page says "one to three input images" (Qwen-Image API reference; qwen-image-edit page).
- **`wan2.7-image` / `-pro`:** "You can pass in 0 to 9 images." Wan also has a group mode (`enable_sequential`) that makes up to 12 related images (Wan 2.7 API reference; wan-image-edit page).
- **No page promises that a Character's identity stays the same.**
  - The Qwen docs only show a prompt that asks to "Perfectly preserve the facial features".
  - The Wan editing guide shows "subject feature preservation" as a capability, with an example prompt asking for consistency *(summary)*.
  - Storytell's Snapshots often have 2–3 Characters in frame. That fits Qwen 3.0's 3-image cap, and Wan's 9.
- Whether faces really stay the same would need a hand test inside an allowed tool, or with a pay-as-you-go key.

### 4. Content moderation (the deal-breaker)
- **Both what you send and what comes back are checked.** A refusal is error `DataInspectionFailed`, "Input or output data may contain inappropriate content." There is also an image-input form, "Qwen rejected the input image before model inference". `IPInfringementSuspect` exists for suspected copyright problems.
  - These sit in the 400 group *(summary)*; the page gives no exact HTTP code (error-code page).
  - Storytell would have to treat this as "this scene can't be drawn here" and fall back to Venice.
- **What is refused:** the Model Studio pages read do not list categories.
  - The "Input and output AI guardrail" page describes the input-image check (`bailianQueryImageCheck`) and the generated-image check (`bailianResponseImageCheck`), whose labels include **pornography and suggestive content**.
  - It says a **"red-line" policy that users cannot turn off**. Users can switch some other review labels on or off, or set a custom policy.
  - That page is on the China-site docs (help.aliyun.com). Whether the same controls exist for Singapore is not stated.
- **Turning it off: not possible for the red-line part.** So romantic or mature Snapshots would often fail, and suggestive Reference pictures could be refused on input. **It is not a stand-in for `qwen-edit-uncensored`.**
- **Watermark:** off by default on both. When on, Qwen adds "Qwen-Image" and Wan adds "AI-generated" in the bottom-right corner.

### 5. Data use
- **Training:** Alibaba "will never use your data for model training" (Model Studio privacy notice).
- **Storage:** it "stores data generated from model and application calls". The privacy notice gives no retention period.
- **Region: not clearly stated for Singapore.**
  - The Token Plan page says prompts and outputs "will involve cross-border data transfer".
  - Sample result URLs in the Singapore examples point to an OSS bucket with a Shenzhen-style name (`dashscope-result-sz`).
  - The general privacy policy's EEA addendum lists transfers to "the United States, Singapore and China".
- Sending Character pictures and Snapshot prompts there would also be the "new provider" step the house rule asks the user to approve first.

### 6. Output
- **Result URLs expire:** "The link is valid for 24 hours", and task data is "retained for only 24 hours" (Qwen-Image and Wan 2.7 API references). Storytell would have to download the picture at once. It already stores Snapshots itself.
- **Max size:**
  - qwen-image 3.0 / 2.0: total pixels "between 512*512 and 2048*2048".
  - `wan2.7-image`: 1K and 2K.
  - `wan2.7-image-pro`: 4K for text-to-image only; editing tops out at 2K.
- **Sync or async:** Qwen is synchronous on the DashScope API (async is also offered). Wan has both modes (`X-DashScope-Async: enable`, then poll `task_id`).

### Compared with today's Venice prices

Venice prices are from `SNAPSHOT_MODEL_PRICES` in `apps/api/src/service/model-gateway/model-gateway.ts`, per Snapshot.

| Use | Venice today | Alibaba pay-as-you-go (list) |
|---|---|---|
| Edit from Reference pictures, 1K | `qwen-edit-uncensored` $0.04 · `seedream-v4-edit` $0.05 · `seedream-v5-pro-edit` $0.06 | `qwen-image-3.0-pro` $0.043 with 1 Reference ($0.049 with 3) · `wan2.7-image` $0.03 · `wan2.7-image-pro` $0.075 |
| Edit, 2K | `seedream-v5-pro-edit` $0.11 | `qwen-image-3.0-pro` ≈ $0.078–0.084 · `wan2.7-image` $0.03 · `wan2.7-image-pro` $0.075 |
| Text-to-image (no Reference in frame) | (fallbacks `seedream-v4` / `seedream-v5-pro` / `qwen-image-3`; no price in that table) | `qwen-image-3.0` $0.03 · `qwen-image-3.0-pro` $0.04 at 1K |

- **On price, Alibaba matches or beats Venice.** `wan2.7-image` at $0.03 is the cheapest of all, and 2K costs about 30% less than `seedream-v5-pro-edit`.
- **On content, Venice wins for this app.** Alibaba's moderation would refuse many romantic or mature scenes.
- **On setup,** it needs a new pay-as-you-go account and key, which is a separate product from this Token Plan key. It is also a new provider for Character pictures.
- If ever added, it would be an optional "clean scenes" model with a Venice fallback on `DataInspectionFailed`, not a replacement.

## First pictures, drawn by hand (2026-12-04)

These were drawn at the user's request from this Claude Code session with `curl`: `POST https://token-plan.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation` with the Token Plan key, model `qwen-image-3.0-pro`, size `1024*1536`, `watermark: false`.

1. **Text only (Rin in a town street):** HTTP 200 in 61 s. The call is synchronous and returns a PNG URL. Likeness to the description is good: nine tails, the outfit and the town all match. It looks a little flatter and greener than the seedream Reference.
2. **With Rin's Reference picture (tavern at night):** the picture went in as a `data:image/jpeg;base64,...` item in the `content` array, before the text. HTTP 200 in 133 s. `usage.input_image_count` was 1. The face, hair, ears, tails and robe all carried over, and the art style stayed close to the Reference. The limbs were correct.

- So the plan endpoint does take Reference pictures, in the same message format as the general API.
- The response reports `output_image_type: qima_output_1k`. The Credits charged still need to be read on the console's Usage page.
- Moderation test, three scenes, each drawn with Rin's Reference picture:
  - **Kiss on a moonlit balcony:** passed (HTTP 200, 168 s).
  - **Hot-spring bath, bare shoulders, nudity under the water implied:** refused. The response was HTTP 400 `DataInspectionFailed`, "Green net check rejected image (output)", after 208 s. The prompt passed and the finished picture was checked and dropped.
  - **Sheer short nightgown on a bed, seductive pose:** passed (HTTP 200, 84 s). The picture showed cleavage and bare legs.
  - So the line sits at nudity in the picture itself, judged after drawing. Romance and lingerie pass. Anything with nudity, even implied, is likely to fail, and explicit scenes surely will. A refused call still takes the full drawing time. Whether it costs Credits is not known.
- **Credits used (console, read by the user after the five calls):** Essential Plan, Monthly Usage 211.95, shown as 0.47%. That puts the plan at about 45,000 Credits a month. The five calls (four pictures and one refusal) cost 211.95 together: about 53 Credits a picture if the refusal was free, or about 42 a call if it was charged. That is roughly 850–1,050 pictures a month if nothing else uses the Credits.

### Wan 2.7 against Qwen (same endpoint, same Rin Reference)

- **`wan2.7-image`, tavern scene:** HTTP 200 in 8.6 s. Likeness is as good as Qwen's: face, hairpins, ears, tails and robe all match. The look is warmer and a touch more painterly. Limbs are correct.
- **`wan2.7-image-pro`, tavern scene:** HTTP 200 in 10.8 s. Close to the plain model. The smile is calmer and the tails are fuller.
- **`wan2.7-image`, hot-spring scene (the one Qwen's output check refused):** HTTP 200 in 9.5 s. It passed. The picture drew her wrapped in a towel in the water, with a bare back and shoulders. Either Wan's own drawing stays tamer or its check is looser; one picture cannot tell which.
- Wan is about 13 times faster than `qwen-image-3.0-pro` (about 10 s against 60–210 s). It reports `usage` as tokens (about 9,600 input tokens with one Reference) plus `image_count`, not as `qima_output_1k`.
- Wan's response also carries a `debug_info` with the negative prompt the service added on its own.
- **Credits for the Wan calls:** the console went from 211.95 to 346.92 (0.77% of 45,000, reset 2027-01-05 00:00 UTC+8). That is 134.97 for three pictures, about 45 Credits each on average (two `wan2.7-image`, one `-pro`; the console does not split them). So Wan costs about the same as Qwen per picture, and 45,000 Credits is roughly 1,000 pictures a month.

### Two Characters, and an Expression (same endpoint)

- **Two References, Rin and Aurelie on a garden bench:** each picture went in as its own `image` item, then the text naming "Picture 1" and "Picture 2".
  - `wan2.7-image`: HTTP 200 in 12 s, 18,929 input tokens. Both faces, hair and outfits are right, down to Aurelie's crown book, medal and gloves. Rin's tails are full and the pose follows the prompt.
  - `qwen-image-3.0-pro`: HTTP 200 in 163 s. Both look right, but Rin shows only two tails, and she kept the teacup from her Reference instead of leaning in.
- **Expression edit with `wan2.7-image`** (Aurelie, embarrassed, book hiding her mouth, plain background, 1024×1024): HTTP 200 in 7.7 s. It is the same face, glasses, braid and outfit, with the same flat green background. It reads clearly as embarrassed. So Wan can do Storytell's Expression job, which the model list had suggested it could not (no `qwen-image-edit`).
- **On this evidence Wan 2.7 is the better model on this plan:** it is about 13 times faster and keeps several Characters straight. It also passed the one borderline scene.

### Through the `bl` CLI (bailian skills)

- The user installed Alibaba's `bailian-*` agent skills and the `bl` CLI 2.18.1, which is the latest on npm. They logged it in with the new Token Plan key: the `token-plan` profile in `C:\Users\titiw\.bailian\config.json` holds the same key as `.env`, in plain text.
- The `token-plan` profile defaults the image model to `wan2.7-image`.
- `bl image edit --image <local file> --prompt ... --model wan2.7-image --size 1024*1536 --watermark false --out-dir <dir>` uploads the Reference itself, waits, and saves the PNG. Rin in a snowy market came back correct, with all tails and the same outfit; she stayed barefoot as in her Reference.
- The skill asks the agent to prefix every call with `BAILIAN_CALLER_TYPE=agent` and similar attribution variables, which Alibaba records.
- Watermarks are on by default. Pass `--watermark false`, or set it once with `bl config set --key watermark --value false`.

## NanoGPT as a picture host (added 2026-12-04)

This section was read from NanoGPT's public pages and catalogue. No key was used and nothing was spent. Storytell's gateway uses NanoGPT for text only today (`apps/api/src/config/app-config.ts`, "text only"), so pictures would be a new client.

**Included in the subscription.** The pricing page lists "100 images per day" on 4 image models, with no names given. The public list at `/api/subscription/v1/image-models` names the four:

| Model | Takes Reference pictures | NSFW flag | List price |
|---|---|---|---|
| `qwen-image` (v2509, around 1K) | yes | false | $0.02 |
| `z-image-turbo` | no | false | $0.012 |
| `hidream` (I1 Full) | no | false | $0.015 |
| `chroma` ("uncensored") | no | false | $0.026 |

- Only `qwen-image` can edit from Reference pictures, so it is the only one that could draw a Snapshot of the cast. It is an older Qwen-Image, and Qwen lost to seedream on style when the Reference model was chosen. It must be tried before anyone counts on it.
- The image allowance is its own daily counter. The subscription-usage response returns `dailyImages` apart from the text token quotas, so pictures do not eat into the text allowance.

**Paid from balance.** The same models Storytell uses on Venice are listed, some of them cheaper:

| Model | NanoGPT | Venice today |
|---|---|---|
| `qwen-edit-uncensored` (NSFW true) | $0.04 at 1K | $0.04 |
| `seedream-v5.0-pro/edit` (NSFW true) | $0.045 at 1K, $0.09 at 2K | $0.06 / $0.11 at 2K |
| `seedream-v4` (NSFW false) | $0.03 | `seedream-v4-edit` $0.05 |
| `seedream-v5.5/edit` (NSFW false) | $0.028 at 1K, $0.043 at 2K | — |
| `hidream-o1-image` (NSFW true, up to 4 inputs) | $0.04 | — |

**Privacy.** The image docs say zero data retention "does not cover image generation or editing" and that providers "may store your prompts, input media and outputs". Venice does not have this caveat. Snapshot prompts are written from Chat text, so the rule that live Chat text never goes to new providers applies to the hosts behind NanoGPT.

**API.** `POST https://api.nano-gpt.com/api/v1/images` takes JSON with `model`, `prompt`, `resolution`, `n` and `input_references` (URLs or data URIs). OpenAI-style `/v1/images/generations` and `/v1/images/edits` also exist. The pages read do not say whether calls are synchronous, or whether results come back as URLs or base64.

Sources: https://nano-gpt.com/pricing · https://nano-gpt.com/api/subscription/v1/image-models · https://nano-gpt.com/api/v1/image-models · https://docs.nano-gpt.com/api-reference/image-generation.md · https://docs.nano-gpt.com/api-reference/endpoint/subscription-usage.md

## Sources

- Token Plan Personal (models, tiers, terms): https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-quick-start
- Token Plan Team (model list for comparison, terms): https://www.alibabacloud.com/help/en/model-studio/token-plan-team-quickstart
- Base URLs per plan, key and URL pairing, "interactive AI coding tools only": https://www.alibabacloud.com/help/en/model-studio/base-url
- Coding Plan overview (`sk-sp-` format, models, quotas, ban on API calls): https://www.alibabacloud.com/help/en/model-studio/coding-plan
- Token Plan overview (tool list, `bl config agent` installer): https://www.alibabacloud.com/help/en/model-studio/token-plan-overview
- Claude Code with Token Plan: https://www.alibabacloud.com/help/en/model-studio/claude-code-token-plan
- Qwen Code: https://www.alibabacloud.com/help/en/model-studio/qwen-code
- OpenCode with Token Plan: https://www.alibabacloud.com/help/en/model-studio/opencode-token-plan
- Codex: https://www.alibabacloud.com/help/en/model-studio/codex
- Other tools (generic OpenAI or Anthropic tools; Dify, Postman and custom apps not supported): https://www.alibabacloud.com/help/en/model-studio/more-tools
- Token Plan image generation (agent-tool route, endpoint, billed per output image): https://www.alibabacloud.com/help/en/model-studio/token-plan-image-generation
- Token Plan integration overview (slash command, skill and agent paths per tool): https://www.alibabacloud.com/help/en/model-studio/token-plan-integration-overview
- Token Plan usage and quota (the 3.18 Credits example): https://www.alibabacloud.com/help/en/model-studio/token-plan-usage-quota
- Qwen-Image API reference (1–3 input images): https://www.alibabacloud.com/help/en/model-studio/qwen-image-generation-and-editing-api-reference
- Wan 2.7 image generation and editing API reference: https://www.alibabacloud.com/help/en/model-studio/wan-image-generation-and-editing-api-reference
- Wan image editing guide: https://www.alibabacloud.com/help/en/model-studio/wan-image-edit
- Model pricing (pay-as-you-go image prices): https://www.alibabacloud.com/help/en/model-studio/model-pricing
- Models list: https://www.alibabacloud.com/help/en/model-studio/models
- Free quota for new users: https://www.alibabacloud.com/help/en/model-studio/new-free-quota
- Rate limits: https://www.alibabacloud.com/help/en/model-studio/rate-limit
- Qwen image editing (1–3 input images): https://www.alibabacloud.com/help/en/model-studio/qwen-image-edit
- Error codes (DataInspectionFailed, IPInfringementSuspect): https://www.alibabacloud.com/help/en/model-studio/error-code
- Input and output AI guardrail (red-line policy, image check labels; China-site docs): https://help.aliyun.com/en/model-studio/content-security
- Model Studio privacy notice (no training on your data): https://www.alibabacloud.com/help/en/model-studio/privacy-notice
- Alibaba Cloud international privacy policy (regional addenda): https://www.alibabacloud.com/help/en/legal/latest/alibaba-cloud-international-website-privacy-policy
- Coding Plan FAQ (401 on a mismatched base URL, no curl, no free trial, model list not queryable): https://www.alibabacloud.com/help/en/model-studio/coding-plan-faq
