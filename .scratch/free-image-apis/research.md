# Free text-to-image / image-edit APIs: what is really free (checked 2026-11-26)

Use case: full-body anime character pictures (~832x1248 portrait), 30–100 a day on a busy day, called from a Node script with a key in `.env`. No card, no per-image charge.

Only primary sources (the provider's own pricing page, docs, README or API) count as evidence. Nothing was signed up for, and no key was used. The only API call made was AI Horde's public read-only model list (`GET /api/v2/status/models`).

## Summary table

| Provider | Truly free? | Allowance & reset | Card needed | Anime-capable models | Edit model | Source |
|---|---|---|---|---|---|---|
| ModelScope API-Inference (intl) | **Yes, but now paid in "Magicubes"** (free points, not money) | 200 Magicubes/day for signing in, plus 50/day once Alibaba Cloud is linked. These are short-term and only valid that day. A call costs ~0.5, ~1 or ~2 Magicubes depending on the model's tier, so roughly 125–500 calls a day | No card. Needs a verified email, a linked Alibaba Cloud account and real-name verification | Trapdaar/ClearAnime_MossSft (LoRA) and the other AIGC models | Qwen/Qwen-Image-2.1 edit | [limits](https://www.modelscope.ai/docs/model-service/API-Inference/limits), [Magicube](https://www.modelscope.ai/docs/magicube/intro) |
| Cloudflare Workers AI | **Yes** | 10,000 neurons/day, resets at 00:00 UTC. That buys about 64–96 klein-4b pictures, about 7 klein-9b pictures, or only 1–3 flux-2-dev pictures | Not stated on the pricing pages (Free plan just works) | flux-2-klein-4b/9b, flux-2-dev (general-purpose models, not anime-tuned) | FLUX.2 models do both generation and editing | [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) |
| AI Horde (Stable Horde) | **Yes** (volunteer GPUs, run by a non-profit) | No quota. A queue decides who goes first: anonymous users go last, registered users start with 25 kudos. Requests can time out | No (no account needed at all; registration is free) | Many: WAI-illustrious-SDXL, Nova Anime XL, Pony Diffusion XL, Animagine XL, noobEvo, MOSS-Image-SFT, Z-Image-Turbo… | Inpainting models only (not instruction editing) | [README](https://github.com/Haidra-Org/AI-Horde), [kudos](https://github.com/Haidra-Org/haidra-assets/blob/main/docs/kudos.md) |
| Hugging Face ZeroGPU Spaces | **Yes** (a GPU-time quota, not an API product) | 5 min of GPU time a day for a free account (2 min with no account). The quota resets 24 h after the first use | No | Any model a Space runs. A free account (older than 30 days, verified email) can host 2 Spaces of its own | Whatever the Space runs | [ZeroGPU docs](https://huggingface.co/docs/hub/spaces-zerogpu) |
| Hugging Face Inference Providers | **No** for free users | Free users get "None". PRO ($9/mo) gets $2/month | Card needed (buying credits) | – | – | [pricing](https://huggingface.co/docs/inference-providers/pricing) |
| Google Gemini API / AI Studio | **No** (for images) | Free Tier column says "Not available" for every Gemini image model | – | – | – | [pricing](https://aistudio.google.com/docs/pricing) |
| NVIDIA build.nvidia.com (NIM) | **Free, but for prototyping only** | No credit amount or rate limit is published officially. NVIDIA says limits vary by model and are shown in your account | Not stated | FLUX.1-schnell (general-purpose) | Not checked | [NIM product docs](https://docs.api.nvidia.com/nim/docs/product), [NVIDIA NIM FAQ](https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317) |
| Alibaba Model Studio (DashScope, Singapore) | **One-time trial only**, then pay-as-you-go | Valid 90 days and never renews: z-image-turbo 100 images, wan2.7-image 50, wan2.7-image-pro 50, qwen-image-2.1-pro/turbo 10 each. Free quotas for older qwen-image / wan t2i models were removed for new users (2026-10-29 list) | Not stated (you must "complete account information"). Charges start automatically once the quota runs out unless "Free Quota Only" is turned on | z-image-turbo, wan2.7-image, qwen-image-2.1 | qwen-image-2.1 (does image-to-image and editing) | [free quota](https://www.alibabacloud.com/help/en/model-studio/new-free-quota), [pricing](https://www.alibabacloud.com/help/en/model-studio/model-pricing) |
| SiliconFlow China (siliconflow.cn) | **Yes for Kolors only** | The pricing page shows Kolors as "免费" (free) per image. Rate limit not checked | Not stated. Sign-up and phone/region rules for a Thai user are not checked | Kwai-Kolors/Kolors (weak at anime) | None free | [pricing](https://siliconflow.cn/pricing) |
| Zhipu BigModel (China) | **Yes for CogView-3-Flash** (China site only) | Described as a "免费图像生成模型" (free image model). Rate limit is not on the page | Not stated. Whether a Thai user can sign up is not checked | CogView-3-Flash (general-purpose). Sizes include 768x1344 and 720x1440 | No | [CogView-3-Flash](https://docs.bigmodel.cn/cn/guide/models/free/cogview-3-flash) |
| Zhipu Z.ai (international) | **No** | GLM-Image $0.015, CogView-4 $0.01 per image | – | – | – | [pricing](https://docs.z.ai/guides/overview/pricing) |
| Together AI | **No** | No free image model listed. The cheapest is $0.0017/image | – | – | – | [pricing](https://www.together.ai/pricing) |
| fal | **No** | "drawn from prepaid credits" | Yes (prepaid) | – | – | [pricing](https://fal.ai/pricing) |
| Replicate | **No** (no free tier stated) | "You only pay for what you use" | – | – | – | [pricing](https://replicate.com/pricing) |
| Stability AI | **One-time trial** | "25 free credits" (SDXL from 0.9 credits, so roughly 27 images, once) | Not stated | SDXL / SD3.5 (general-purpose) | Paid edit APIs | [pricing](https://docs.stability.ai/pricing) |
| Leonardo API | **No** | API plans are separate from the free web plan. Getting started says "Buy Credit" before creating a key | Yes (buying credits) | – | – | [getting started](https://docs.leonardo.ai/docs/getting-started) |
| ModelsLab | **No** | "paid-only — there is no free tier, no free credits and no trial plan" | – | – | – | [pricing](https://modelslab.com/pricing) |
| Apiframe | **No** | One-time 100 starter credits after a phone check or a $1 payment, "not a monthly free plan" | Phone or $1 | – | – | [pricing](https://apiframe.ai/pricing) |
| GitHub Models | **Gone** | "As of July 30, 2026, GitHub Models has been fully retired." | – | – | – | [docs](https://docs.github.com/en/github-models/use-github-models/prototyping-with-ai-models) |

---

## ModelScope API-Inference (international): why it says "insufficient balance"

**Finding: on 2026-11-19 the docs switched from a free call quota to Magicubes.** The international limits page (doc build `2026-11-19_14-59-INTL_EN`, same date on the CN page) no longer mentions a fixed number of free calls a day. It now says:

> "API Inference calls can be redeemed by magicubes. The costs are grouped into three tiers based on model size and compute requirements: Lightweight models: ~0.5 Magicubes per call · Standard models: ~1 Magicube per call · Flagship models: ~2 Magicubes per call"
> — https://www.modelscope.ai/docs/model-service/API-Inference/limits

The CN page adds "魔粒余额充足即可调用任意次数" (you can call as many times as you like while your Magicube balance lasts). So "balance" means a **Magicube balance**. It does not mean money and it does not mean an Alibaba Cloud top-up.

The same page still requires: "Your ModelScope account must first bind to an Alibaba Cloud account … the corresponding cloud account must have completed real-name verification". It also says concurrency is limited, with the aim of "ensuring normal single-concurrency usage".

How Magicubes are earned (https://www.modelscope.ai/docs/magicube/intro):

| Action | Reward |
|---|---|
| Daily Login Bonus | "Sign in · 200 Magicubes/day short-term · Issued daily upon login; valid for the current day only (does not roll over)" |
| Account Linking Bonus | "Link Alibaba Cloud account · 50 Magicubes/day short-term · Issued daily upon login after linking" |
| One-time bonuses | Verify email +50, write a bio +50, customize profile +50 (these are long-term Magicubes, valid 90 days) |
| Engagement | Like or favorite +2 (up to 10× a day), publish a Civision creation +10 (up to 10× a day) |

Other rules on that page:
- "Prerequisite for using Magicube: Complete your personal profile with a verified email."
- "Short-term Magicubes expire 24 hours after issuance." The oldest-expiring Magicubes are spent first.
- If a call fails because of a system error, its Magicubes are refunded.

**What "insufficient balance" most likely means.** The 429 almost certainly means the account's Magicube balance is 0. There are two likely reasons:
1. **The daily 200 (+50) are "issued daily upon login".** The docs do not say whether an API call counts as a login. If it does not, the daily Magicubes only arrive after someone signs in on the website that day. This would explain a 429 every time today. The docs are ambiguous here, so it is not proven.
2. **The account is missing a prerequisite:** a verified email, a completed profile, or the Alibaba Cloud link.

How to check: sign in at modelscope.ai, open the Magicube page (`/magicube/usage?tab=earn`) and see the balance, then retry one call.

**Reset time zone.** The docs give no clock time or time zone. They only say "daily" and "valid for the current day". A UTC+8 midnight reset is often quoted, but only by third-party sites, so it is unconfirmed.

**Daily budget.** 200–250 Magicubes a day. If ClearAnime/Qwen-Image count as "standard" (1 each), that is about 200–250 pictures a day. If they count as "flagship" (2 each), it is about 100–125. The page says the exact cost is shown as "Estimated Magicube Cost" next to the code sample on each model page. Check it there.

## Cloudflare Workers AI

From https://developers.cloudflare.com/workers-ai/platform/pricing/ (dateModified 2026-11-18):
- "Our free allocation allows anyone to use a total of **10,000 Neurons per day at no charge**."
- "All limits reset daily at 00:00 UTC. If you exceed any one of the above limits, further operations will fail with an error."
- On Workers Free there is no overage, so going past the limit fails instead of charging ("N/A - Upgrade to Workers Paid"). That is the safe, no-surprise behaviour we want.

Per-image neuron rates, quoted from the pricing table:

| Model | Rate |
|---|---|
| `@cf/black-forest-labs/flux-2-klein-4b` | 5.37 neurons per input 512x512 tile; 26.05 per output 512x512 tile |
| `@cf/black-forest-labs/flux-2-klein-9b` | 1363.64 neurons for the first MP (1024x1024); 181.82 per extra MP; 181.82 per input image MP |
| `@cf/black-forest-labs/flux-2-dev` | 18.75 neurons per input 512x512 tile **per step**; 37.50 per output 512x512 tile **per step** |
| `@cf/black-forest-labs/flux-1-schnell` | 4.80 per 512x512 tile + 9.60 per step |

Pictures per day at 832x1248 (1.04 MP). The docs do not say how partial tiles are counted. Counting by area gives about 3.96 tiles; rounding each side up gives 2×3 = 6 tiles. So each figure is a range:

| Model | Neurons per picture | Free pictures per day |
|---|---|---|
| klein-4b, text-to-image | 104–156 | **about 64–96** |
| klein-4b, editing with one 832x1248 input | +21–32, so 125–188 | about 53–80 |
| klein-9b | ≈1,371 (+≈189 with an input image) | **about 6–7** |
| flux-2-dev | 37.5 × tiles × steps. At 20 steps: 3,000–4,500 | **about 2–3** (fewer with more steps) |
| flux-1-schnell (4 steps) | about 57–67 | about 150–175 (weak at anime) |

The model pages say klein-4b "unifies image generation and editing in a single model" and flux-2-dev has "multi-reference support". The published schemas only show a `multipart` body, so the exact edit field names are not documented there.

## AI Horde (aihorde.net, formerly Stable Horde)

- README: "You can make images and text with open models for free … no account or setup is needed." "Anyone can use the AI Horde for free, even anonymously." "Kudos cannot be bought or sold." https://github.com/Haidra-Org/AI-Horde
- Anonymous use: "Use the API key `0000000000`. Lowest priority in the generation queues … Anonymous use may be restricted when the Horde is under high load." Registering is free, gives "Minimum kudos balance of 25" and better queue priority.
- Kudos doc: requests from anonymous and zero-kudos users are served first-come, first-served and "If there are not enough resources … the request will time out". https://github.com/Haidra-Org/haidra-assets/blob/main/docs/kudos.md
- Things to know (from the API schema, https://aihorde.net/api/swagger.json):
  - For anonymous users, images are always shared with LAION ("For anonymous users, this is always True").
  - Large requests can "require upfront kudos". The `allow_downgrade` option then lowers steps and resolution. The exact size where this starts is not documented, so 832x1248 may need kudos or get downgraded.
  - Pictures are made by volunteers' GPUs. The FAQ has a "Can workers see my prompts?" entry, but its answer did not load.
- Live model list (`GET /api/v2/status/models?type=image`, today): 167 models. Anime ones include WAI-NSFW-illustrious-SDXL (9 workers), Nova Anime XL (8), WAI-ANI-PONYXL (7), Pony Diffusion XL, Animagine XL, noobEvo, Rag Illustrious Mix and KaynegIllustriousXL. **MOSS-Image-SFT (4 workers)** and Z-Image-Turbo (8) are also there.
- Speed varies. ETAs from 0 to about 360 s were listed today.
- Editing: only the inpainting checkpoints (e.g. "Anything Diffusion Inpainting"). There is no Qwen-Image-Edit style instruction editing.

## Hugging Face

- **Inference Providers** (https://huggingface.co/docs/inference-providers/pricing): the Free Users row reads "Monthly Credits: None … yes (credits purchase required)". PRO gets $2.00 a month. So this route is **not free** for a free account.
- **ZeroGPU Spaces** (https://huggingface.co/docs/hub/spaces-zerogpu):
  - "ZeroGPU Spaces are available to use for free to all users."
  - Daily quota: Unauthenticated 2 minutes, Free account 5 minutes, PRO 40 minutes. "Included daily quota resets exactly 24 hours after your first GPU usage."
  - Free accounts "in good standing (verified email, account older than 30 days) can host up to 2 ZeroGPU Spaces for free".
  - At about 5–10 s of GPU time per picture, 5 minutes is roughly 30–60 pictures a day. This is an estimate, not a published figure.
  - Calling a Space from Node (with `@gradio/client`) works, but the docs do not say whose quota is charged when you call your own Space with your own token.
  - This is a demo service, not an SLA'd API.

## Google Gemini API / AI Studio

From https://aistudio.google.com/docs/pricing (where ai.google.dev/gemini-api/docs/pricing now redirects), the Free Tier column reads **"Not available"** for `gemini-2.5-flash-image`, `gemini-3-pro-image`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image` and `gemini-nano-banana-2.1`. No Imagen entry was on the page. The rate-limits page (https://aistudio.google.com/docs/rate-limits) gives no free-tier image limits. **There is no free image generation through the API.**

## NVIDIA build.nvidia.com (NIM API catalog)

- "Members of the NVIDIA Developer Program have free access to NIM API endpoints for prototyping." https://docs.api.nvidia.com/nim/docs/product
- The pinned FAQ on NVIDIA's forum (posted by TomNVIDIA, an NVIDIA staff account; not a docs page):
  - Use is "for prototyping, research, development and testing purposes only".
  - "Using NIM in production requires an NVIDIA AI Enterprise license".
  - Rate limits "vary by model" and are shown in your account.
  - https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317
- The FLUX.1-schnell model page says the service is "governed by the NVIDIA API Trial Terms of Service". Supported sizes include 832x1216.
- The 40 RPM limit and 1,000 credits figures come only from user forum posts, so they are unconfirmed.
- **Verdict:** free, but the terms say evaluation only. Using it as the drawing engine of a running app goes beyond "prototyping", and it has no anime model.

## Alibaba Cloud Model Studio (DashScope, international, Singapore)

From https://www.alibabacloud.com/help/en/model-studio/new-free-quota:
- "The free quota is valid for 90 days" from activation. "Re-registering a new account does not grant an additional new user free quota."
- After the quota is used up: "you are automatically billed on a pay-as-you-go basis … enable Free Quota Only in advance". That setting is "disabled by default".
- The "Removed free quotas" list (tab 2026-10-29) includes qwen-image, qwen-image-2.0(-pro), qwen-image-edit(-plus/-max), qwen-image-plus/max, wan2.2-t2i-*, wan2.5-t2i-preview, wan2.6-image and wan2.6-t2i.

Image models that still have a free quota (https://www.alibabacloud.com/help/en/model-studio/model-pricing):

| Model | Price | Free quota (once) |
|---|---|---|
| z-image-turbo | $0.015/image | 100 images |
| wan2.7-image | $0.03 | 50 images |
| wan2.7-image-pro | $0.075 | 50 images |
| qwen-image-2.1-pro | $0.04 | 10 images |
| qwen-image-2.1-turbo | $0.016 | 10 images |

**Verdict:** a one-time trial of about 220 pictures that never refills. The account can be charged if Free Quota Only is not switched on. Not a lasting free route.

## SiliconFlow China / Zhipu BigModel (China sites)

- SiliconFlow China (https://siliconflow.cn/pricing) shows Kwai-Kolors/Kolors as "生成图片每图片免费" (free per picture). It is the only free image model there. Z-Image-Turbo is ¥0.10 and Qwen-Image(-Edit) ¥0.30. Kolors is a general model and weak at anime.
- Zhipu (https://docs.bigmodel.cn/cn/guide/models/free/cogview-3-flash): "CogView-3-Flash 是智谱推出的免费图像生成模型" (a free image model). Sizes include 768x1344 and 720x1440. The international Z.ai price list does not include it (https://docs.z.ai/guides/overview/pricing).
- **Ambiguous:** neither page says whether a Thai phone number can register or whether real-name verification is needed. Neither model is anime-tuned.

## The rest (not free)

| Provider | What the source says |
|---|---|
| Together AI | No free image model on the price list. The cheapest is Juggernaut Lightning Flux at $0.0017. FLUX.1-schnell-Free is no longer listed. https://www.together.ai/pricing |
| fal | "drawn from prepaid credits". FLUX.1 schnell is $0.003/MP. https://fal.ai/pricing |
| Replicate | "You only pay for what you use on Replicate." No free tier is stated. https://replicate.com/pricing |
| Stability AI | "Get started with 25 free credits", once. SDXL costs from 0.9 credits. https://docs.stability.ai/pricing |
| Leonardo | "API access is separate from free or web app subscriptions". Step 1 is "Buy Credit". https://docs.leonardo.ai/docs/getting-started |
| ModelsLab | "ModelsLab is paid-only — there is no free tier, no free credits and no trial plan." https://modelslab.com/pricing |
| Apiframe | "100 starter credits after a phone check or a one-time $1 payment … not a monthly free plan." https://apiframe.ai/pricing |
| GitHub Models | Retired on July 30, 2026. |

## Recommended order to use

1. **ModelScope (once the Magicube balance is fixed).** It is still the only free route with the ClearAnime LoRA and Qwen-Image edit, at about 100–250 calls a day. First sign in on the website, check the Magicube page, and confirm the profile, verified email and Alibaba link. Then test whether calls work again. If the daily Magicubes only arrive after a web sign-in, the busy-day routine needs a browser sign-in first.
2. **Cloudflare Workers AI, flux-2-klein-4b.** About 64–96 pictures a day, edits included. It fails instead of charging on the Free plan, and resets at 00:00 UTC (07:00 Thai time). Save klein-9b (about 7 a day) for key pictures. Skip flux-2-dev on the free allowance.
3. **AI Horde with a free registered key.** It has anime SDXL/Illustrious/Pony checkpoints and MOSS-Image-SFT with no quota, but speed is unpredictable and large sizes may need kudos or get downscaled. Use it as overflow when 1 and 2 are used up. Note that anonymous pictures are shared with LAION.
4. **Hugging Face ZeroGPU Space** (your own Space with the anime model, called via `@gradio/client`). About 5 GPU-minutes a day. Worth setting up only if 1–3 are not enough.
5. **One-off trials, only for emergencies:** Alibaba Model Studio (z-image-turbo 100 / wan2.7-image 50, 90 days; turn on Free Quota Only first) and Stability (25 credits). These do not refill.

Not usable for free: Google Gemini/Imagen API, Hugging Face Inference Providers, Together, fal, Replicate, Leonardo, ModelsLab, Apiframe and GitHub Models. NVIDIA NIM is free but limited by its terms to prototyping.
