# More free image routes, beyond research.md (checked 2026-11-26)

Same use case as `research.md`: full-body anime character pictures (~832x1248), 30–100 on a busy day, ideally from a Node script with a key. A free GPU we can run our own anime model on also counts. The user is in Thailand.

Only the provider's own pages count as evidence. Nothing was signed up for, no key was used, and no paid endpoint was called. Many of these sites render their docs with JavaScript or block automated fetches (403). When the primary page could not be read, the row says **not verified** and does not repeat third-party claims as fact.

## Summary table

| Provider | Truly free? | Allowance & reset | Card | Thai sign-up OK? | Anime models | Edit | API? | Source |
|---|---|---|---|---|---|---|---|---|
| **Kaggle Notebooks** (own model) | **Yes** | GPU quota "resets weekly", ~30 h/week "or sometimes higher" (seen only in the search index of Kaggle's doc; the page itself did not render) | Not stated | Not stated (no region rule found) | Any model we load (Illustrious/WAI SDXL via diffusers) | Any model that fits a T4 (16 GB) | Batch only: push a notebook with the Kaggle CLI (`kernels push`), download outputs | [efficient-gpu-usage](https://www.kaggle.com/docs/efficient-gpu-usage), [kaggle-api](https://github.com/Kaggle/kaggle-api) |
| **Modal** (own model, serverless GPU) | **Yes, recurring credits** | "$30 / month free credits" on Starter. T4 $0.000164/s (~$0.59/h), L4 $0.000222/s (~$0.80/h) | **Yes**: "you must have a payment method on file in order to use Modal". Billed beyond $30; a "Workspace budget" can cap it | Not stated | Any model we deploy | Any model we deploy | **Yes**, a real HTTPS endpoint | [pricing](https://modal.com/pricing), [billing](https://modal.com/docs/guide/billing) |
| **Civitai** (orchestration API, Buzz) | **Partly** (free "Blue Buzz") | New accounts get 100 Blue Buzz. Blue Buzz is "Claimable once daily from the Image Generator" (amount not given). SDXL ≈ 8 Buzz per 1024² image | No (for Blue Buzz) | Not stated | **Any Civitai SDXL checkpoint** by AIR URN (Illustrious/Pony/anime included); 832×1216 is a listed size | Upscale, background removal; no instruction-edit recipe found | **Yes**, bearer-token API and CLI. Blue Buzz pays **SFW only** | [submitting-work](https://developer.civitai.com/orchestration/guide/submitting-work), [sdxl](https://developer.civitai.com/orchestration/recipes/sdxl.md), [Buzz guide](https://education.civitai.com/civitais-guide-to-on-site-currency-buzz-%E2%9A%A1/) |
| Google Colab (free) | Free, but **not for this use** | Limits "not published", "not guaranteed" | No | Yes | Own model | Own model | **No**: free tier restricts web UIs and "web service offerings" | [FAQ](https://research.google.com/colaboratory/faq.html) |
| SageMaker Studio Lab | **Closed** | Was 4 GPU-h per 24 h | – | – | – | – | "no longer open to new customers" | [AWS docs](https://docs.aws.amazon.com/sagemaker/latest/dg/studio-lab-overview.html) |
| Lightning AI | **One-time** | "Up to 30 credits to start" (5 on sign-up + 25 after adding a card), ~50 GPU-h on interruptible machines, expire in 12 months | Card for the 25 | Phone number required | Own model | Own model | Studio (notebook/IDE) | [pricing](https://lightning.ai/pricing) |
| Oracle Cloud Always Free | **No GPU** | A1 Arm: 2 OCPU / 12 GB; E2 micro ×2 | – | – | CPU only (far too slow for SDXL) | – | – | [Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) |
| Paperspace (DigitalOcean) | **Ambiguous** | Free plan labelled "FREE GPU", 12 h auto-shutdown, public projects; which GPUs is not stated | Not stated | Not stated | Own model | Own model | Notebook | [pricing](https://www.paperspace.com/pricing) |
| Saturn Cloud | **Ambiguous** | "Hosted Free" plan exists; GPU hours not stated | Not stated | Not stated | – | – | – | [plans](https://saturncloud.io/plans/hosted/) |
| Beam | **No** | Developer plan is $20/month (includes $20 credits) | – | – | – | – | – | [pricing](https://www.beam.cloud/pricing) |
| Baidu AI Studio (飞桨星河) | **Ambiguous / stale** | A 2024-03-20 page: 8 compute points per day for running a project (1 point = 2 h V100 16GB). A 2024-04-23 page says compute runs on paid "A币" | No | Unclear (Baidu account; real-name prompt seen in console) | Own model | Own model | Notebook | [算力卡](https://ai.baidu.com/ai-doc/AISTUDIO/nk39v9kec), [权益说明](https://ai.baidu.com/ai-doc/AISTUDIO/1lu5r7wzw) |
| Tencent Hunyuan image (China) | **One-time** | 50 calls each for 混元生图 3.0 / 2.0 / 极速版 (and 50 for stylize, line-art etc.), valid 1 year, never refills | – | **No**: China site real-name accepts only mainland ID / HK-Macau / Taiwan permits | General (Hunyuan) | 图像风格化 (img2img) | Yes | [免费额度](https://cloud.tencent.com/document/product/1668/90897), [实名认证](https://cloud.tencent.com/document/product/378/3629) |
| Volcengine Ark (Doubao Seedream, China) | **One-time trial** | A per-model "免费推理额度" exists; the amount for Seedream is not on the page. After it is used up you must do real-name verification and turn on paid service. Seedream 5.0 flash 0.12 yuan/image | Not stated | **Doubtful** (real-name required to continue; overseas rules not found) | Seedream (general) | Seedream (reference editing) | Yes | [免费额度规则](https://docs.volcengine.com/docs/82379/1399514), [价格](https://docs.volcengine.com/docs/82379/1544106) |
| BytePlus ModelArk (Seedream, intl) | **Not verified** | "Inference free trial" page exists but did not render | – | – | Seedream | Seedream | Yes | [free-inference-quota](https://docs.byteplus.com/en/docs/ModelArk/free-inference-quota) |
| Kling API (Kuaishou) | **Not verified** | Docs mention a "Trial Resource Package"; whether it is free is not stated on the readable page | – | Email login | Kling image / Kolors | – | Yes | [quick start](https://kling.ai/document-api/guides/get-started/quick-start.md) |
| Novita AI | **One-time voucher** at most | Docs say only "check your available credit"; the voucher amount is not on the readable page | – | – | – | – | Yes | [quickstart](https://docs.novita.ai/guides/quickstart.md) |
| DeepInfra | **No** | "To get started, add a card or pre-pay." | Yes | – | FLUX only | – | Yes | [pricing](https://deepinfra.com/pricing) |
| Fireworks | **No** (for images) | Inference "draws down prepaid credits"; no image price list | – | – | – | – | – | [pricing](https://fireworks.ai/pricing) |
| Hyperbolic | **No** (no image models) | Pay per token from credit balance | – | – | – | – | – | [docs](https://hyperbolic.ai/docs/) |
| Segmind | **No** | "Get started with $10" | – | – | – | – | – | [pricing](https://www.segmind.com/pricing) |
| getimg.ai | **No** | Lowest plan $15/month; API billed separately | – | – | – | – | – | [pricing](https://getimg.ai/pricing) |
| DeepAI | **No** (for API) | Free web plan "Limited"; API $0.01 per HD image | – | – | – | – | – | [pricing](https://deepai.org/pricing) |
| Ideogram | **No** (for API) | "API usage is prepaid", top-up from $10 | Yes (Stripe) | – | – | – | – | [API setup](https://developer.ideogram.ai/v2/ideogram-api/api-setup) |
| Recraft | **No** (for API) | API Units "purchased separately from subscription credits" | – | – | – | – | – | [pricing](https://www.recraft.ai/pricing) |
| Freepik / Magnific API | **No** | API calls draw from the organisation's credit balance (paid plans); "Unlimited" covers the web app only | – | – | – | – | – | [pricing](https://docs.magnific.com/pricing) |
| OpenArt | **No** | Lowest listed plan is paid Starter (4,000 credits/month); no API, only MCP | – | – | – | – | – | [pricing](https://openart.ai/pricing) |
| Chutes | **No** | "We do not offer a free tier at this time." | – | – | – | – | – | [pricing](https://chutes.ai/pricing) |
| OpenRouter | **No free image model confirmed** | Free models: 50 requests/day (1,000 after buying 10 credits). No free image model could be confirmed | – | – | – | – | – | [FAQ](https://openrouter.ai/docs/faq) |
| Puter.js | **No** (for a server) | Image calls draw on a balance ("insufficient_funds" 402); `testMode` returns a sample image only | – | – | – | – | Browser SDK | [txt2img](https://docs.puter.com/AI/txt2img/) |
| Prodia | **Not verified** | Pricing page shows only video models, no free offer | – | – | – | – | – | [pricing](https://prodia.com/pricing) |
| Tensor.art, SeaArt, Liblib, StepFun, Baidu Qianfan (image), Jimeng, Gitee AI/MoArk, MiniMax, Krea, Nebius | **Not verified** | Primary pages returned 403/404, did not render, or did not state a free allowance | – | – | – | – | – | see below |

---

## Kaggle Notebooks

- The search index of Kaggle's own page, https://www.kaggle.com/docs/efficient-gpu-usage, shows the quota "resets weekly" and is "30 hours or sometimes higher depending on demand and resources". The page renders with JavaScript and could not be read in full, so session length (9 or 12 h; third-party pages disagree) and phone verification for GPU are **not confirmed** here.
- The official Kaggle CLI README (https://github.com/Kaggle/kaggle-api) has `kernels` commands. A Node script can push a notebook containing that day's prompts, Kaggle runs it on a GPU, and the script downloads the output images. That gives a **batch** route (minutes of queue and model load per run), not a live per-request API.
- The Terms of Use page (https://www.kaggle.com/terms) did not render, so whether image generation for an outside app is allowed is **not confirmed**.
- Hardware is a T4 (16 GB), so it fits an SDXL/Illustrious anime checkpoint, but not Qwen-Image-Edit (20B) without heavy quantisation.

## Modal

- https://modal.com/pricing: Starter is "$0 + compute / month • $30 / month free credits". "You're billed when you exceed that." "If you want to limit your monthly spend, you can set a Workspace budget." Starter allows 10 concurrent GPUs.
- https://modal.com/docs/guide/billing: "you must have a payment method on file in order to use Modal."
- At the listed rates, $30 is about 50 h on a T4 or 37 h on an L4 each month. For a hobby app at 30–100 SDXL pictures a day, that is plenty, but cold starts (loading the model) also use paid seconds. This is an estimate, not a published figure.
- Whether unused credit rolls over is not stated. Whether Thai cards/accounts are accepted is not stated.
- **Risk:** a card is on file and usage above $30 is billed. Set the Workspace budget before deploying anything.

## Civitai (orchestration API)

- https://developer.civitai.com/orchestration/guide/submitting-work: Blue Buzz is "Earned by interacting on civitai.com", valid for SFW workflows only. Green and Yellow are bought. By default the orchestrator draws blue first. Requests use a bearer token.
- https://developer.civitai.com/orchestration/recipes/sdxl.md: about 8 Buzz for a default 1024×1024 SDXL image; cost scales with area and steps; 832×1216 is a listed size; any SDXL checkpoint can be used by AIR URN (`urn:air:sdxl:checkpoint:civitai:<modelId>@<versionId>`), so Civitai's own anime checkpoints work.
- https://education.civitai.com/civitais-guide-to-on-site-currency-buzz-%E2%9A%A1/ (updated Apr 1 2026, marked out of date by Civitai itself): new accounts get 100 Blue Buzz; Blue Buzz is "Claimable once daily from the Image Generator"; ads give 0.25 Buzz per impression. **The daily claim amount is not on the page.**
- There is also a `GetFreeTier` operation ("the free-tier models and the caller's remaining quota", https://developer.civitai.com/orchestration/reference/operations/GetFreeTier.md), but its models, quota and reset are **not documented**.
- Verdict: free, anime-native and API-callable, but only as much as the daily Blue Buzz allows (if the claim is still ~25 Buzz, that is about 3 pictures a day). Good for a small daily top-up, not a main route. NSFW needs bought Yellow Buzz.

## Google Colab (free tier)

https://research.google.com/colaboratory/faq.html: limits "can vary over time" and are not published; free runtimes restrict "bypassing the notebook UI to interact primarily via a web UI" and "file hosting, media serving, or other web service offerings not related to interactive compute". Running ComfyUI/A1111 or serving our app from it is against these rules. **Not usable.**

## SageMaker Studio Lab

https://docs.aws.amazon.com/sagemaker/latest/dg/studio-lab-overview.html: "Amazon SageMaker Studio Lab is no longer open to new customers." (GPU was 4 h per 24 h.)

## Lightning AI

https://lightning.ai/pricing: Free plan "Up to 30 credits to start"; 5 credits on registration and 25 more when you add a card; "~50 GPU hours on interruptible machines"; credits "expire in 12 months"; phone number required. **One-time**, not recurring.

## Oracle Cloud Always Free

https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm: Always Free compute is two E2.1.Micro VMs and A1.Flex Arm up to 2 OCPUs / 12 GB. No GPU shape. (Our live VM already runs on Oracle; CPU-only SDXL would take minutes per picture.)

## Paperspace, Saturn Cloud, Beam

- Paperspace (https://www.paperspace.com/pricing): a Free plan marked "FREE GPU" with a 12-hour auto-shutdown and public projects; which machines are free and whether a card is needed are not stated. **Ambiguous.**
- Saturn Cloud (https://saturncloud.io/plans/hosted/): "Hosted Free" exists; free GPU hours not stated. **Ambiguous.**
- Beam (https://www.beam.cloud/pricing): no free tier; Developer is $20/month with $20 credits.

## Baidu AI Studio (飞桨星河社区)

- https://ai.baidu.com/ai-doc/AISTUDIO/nk39v9kec (updated 2024-03-20): "每日运行项目即送8点算力"; 1 point = 2 h on V100 16GB or 1 h on V100 32GB.
- https://ai.baidu.com/ai-doc/AISTUDIO/1lu5r7wzw (updated 2024-04-23): project compute "为A币消耗机制" (paid with A-coins).
- The two pages conflict and both are old. Whether the daily points still exist, and whether a Thai phone number can register, are **not confirmed**.

## Tencent Hunyuan image (China site)

- https://cloud.tencent.com/document/product/1668/90897: a **one-time** free package, valid 1 year: 50 calls each for 混元生图 3.0, 2.0 and 极速版, plus 50 each for stylize/line-art/etc. It does not convert to paid automatically.
- https://cloud.tencent.com/document/product/378/3629: "腾讯云账号需要完成账号实名认证才能购买和使用云产品", and individual verification on the China site accepts only mainland ID and HK/Macau/Taiwan permits ("其他类型国际证件请前往国际站"). **A Thai user cannot use it.**

## Volcengine Ark / BytePlus ModelArk (Seedream)

- https://docs.volcengine.com/docs/82379/1399514: "免费推理额度，不同模型分别计算"; once used up "需要进行实名认证并手动开通对应的模型推理服务". The Seedream amount is not on this page. **One-time trial**, real-name required to continue.
- https://docs.volcengine.com/docs/82379/1544106: doubao-seedream-5-0-flash 0.12 yuan per output image, 4.0 0.20 yuan; no recurring free tier.
- BytePlus (international) has an "Inference free trial" page (https://docs.byteplus.com/en/docs/ModelArk/free-inference-quota) but it did not render. **Not verified.** The 200-free-images figure seen on blogs is unconfirmed.

## Kling, Novita, MiniMax

- Kling (https://kling.ai/document-api/guides/get-started/quick-start.md): resource packages "available for purchase" and a "Trial Resource Package" for testing; whether it is free is **not stated** on the readable page.
- Novita (https://docs.novita.ai/guides/quickstart.md): only "Check your available credit on Billing and Payments". The new-user voucher amount is not stated. At most a one-time voucher.
- MiniMax: the official pay-as-you-go pages returned 404. **Not verified.** No sign of a free image tier.

## Not free (short list)

| Provider | What the source says |
|---|---|
| DeepInfra | "To get started, add a card or pre-pay." FLUX-1-schnell $0.0005 per 1024² step. https://deepinfra.com/pricing |
| Fireworks | Serverless "draws down prepaid credits"; only a training promo is free. https://fireworks.ai/pricing |
| Hyperbolic | Pay "per token from your credit balance"; no image models. https://hyperbolic.ai/docs/ |
| Segmind | "Get started with $10." https://www.segmind.com/pricing |
| getimg.ai | Entry $15/month; "Subscription is not required to use the API", API billed separately. https://getimg.ai/pricing |
| DeepAI | Free web plan "Limited"; API pay-per-call, $0.01 per HD image. https://deepai.org/pricing |
| Ideogram | "API usage is prepaid"; credits from $10. https://developer.ideogram.ai/v2/ideogram-api/api-setup |
| Recraft | API Units "purchased separately from subscription credits". https://www.recraft.ai/pricing |
| Freepik / Magnific | API draws from credit balance on paid plans; web "Unlimited" does not cover the API. https://docs.magnific.com/pricing |
| OpenArt | No free plan listed; no API (MCP only on paid plans). https://openart.ai/pricing |
| Chutes | "We do not offer a free tier at this time." https://chutes.ai/pricing |
| Puter.js | Calls draw on a balance (402 "insufficient_funds"); free only in `testMode` (sample image). https://docs.puter.com/AI/txt2img/ |
| OpenRouter | Free text models 50 req/day; no free image model confirmed. https://openrouter.ai/docs/faq |

## Not verified (primary page unreachable or silent)

- **Tensor.art**: pricing page 403; TAMS API docs (https://tams-docs.tensor.art/) show no prices; billing page 404.
- **SeaArt**: developer docs domain did not resolve.
- **Liblib AI**, **StepFun**, **Baidu Qianfan image (iRAG)**, **Jimeng**: no official pricing/quota page found or reachable. These are China platforms and likely need a Chinese phone number/real-name verification, but that is **not confirmed** for each.
- **Gitee AI / MoArk**: text-to-image docs (https://moark.com/docs/products/apis/images-vision/text2image) list image-edit features but no free quota; pricing page 404.
- **Krea**, **Nebius**: API pricing pages 404 / 403.
- **Prodia**: pricing page lists video only.

---

## Best additions to our free stack (in order)

1. **Kaggle Notebooks as a nightly/batch drawer.** Free with no card, ~30 GPU-hours a week on a T4, enough for hundreds of WAI/Illustrious SDXL pictures. A Node script can push a notebook with the prompts via the Kaggle CLI and pull the images back. It is batch-only (not per-request), and the session limits, phone check and Terms of Use need confirming in the Kaggle UI before relying on it.
2. **Modal Starter, if a card on file is acceptable.** $30 of GPU every month, enough for an on-demand anime SDXL endpoint (our own checkpoint, our own LoRA, even a small edit model). Set a **Workspace budget** first, since usage above $30 is billed to the card.
3. **Civitai Blue Buzz, as a small daily top-up.** Free, API-callable, and runs real Civitai anime checkpoints (SFW only), but the daily free amount is small and undocumented.
4. Everything else checked here is either one-time (Tencent Hunyuan, Volcengine Ark, Lightning, Novita), closed (SageMaker Studio Lab), banned for this use (Colab free), GPU-less (Oracle), unavailable to a Thai ID (Tencent China) or paid. Baidu AI Studio's daily V100 points would be very generous if still offered, but its own pages conflict, so it needs a check before counting on it.
