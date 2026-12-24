# Per-task provider + model (Settings) — spec by Rin, 2026-12-08

Status: done, on live (1bb93de); status line added 2026-12-23 from the commit history.

Owner words: "setting เลือก text และ image provider ต้องเลือกได้ว่าจะใช้ model ไหน จากเจ้าไหนทำอะไร
เช่นใช้ qwen image 3 pro ของ alibaba วาด snapshot แต่ใช้ model จาก modelscope วาด expression".
Owner accepted all recommended answers ("ตามแนะนำ"). No change to flows; only where a picture/reply is drawn.

## Slots (each = provider + model)
Image: snapshot, expression, place (Place picture), outfit_sprite, wardrobe.
  - Not slots (stay fixed): Reference image (seedream-v5-pro), Cutout, cover.
  - A slot left empty = "Same as Snapshot" (today Snapshot model already drives expression/place/outfit sprite).
Text: play (Play model). Judge/background stay fixed.
Store as new settings column `image_routes` jsonb {slot: {provider, model}|null} + `play_provider`; migration moves the
current `imageModel` into snapshot.route, keeps the rest empty. Never touch Story/Character/Chat text.

## Image providers and what each may offer
- venice: GET https://api.venice.ai/api/v1/models?type=inpaint (edit-capable) keep only ids that have a text-to-image sibling
  (strip `-edit`, present in ?type=image) + the current fixed ones. Cache the list (e.g. 1 h), fall back to the fixed list.
- nanogpt: GET https://nano-gpt.com/api/subscription/v1/image-models (public; exactly the 4 free ones: z-image-turbo, qwen-image,
  hidream, chroma). qwen-image takes up to 3 reference images (edit); the other 3 are text-only, 1K, no 2:3 at 2K. NEW client needed
  (generation endpoint format NOT checked yet: read nano-gpt docs first). Usage record $0, host nanogpt.
- alibaba: fixed list, only `qwen-image-3.0-pro` (tested, 116 s, up to 3 reference images). Already in code (Haru task 61c5e625, uncommitted).
- modelscope: NEW client. Fixed suggestions + a free-text model id (a LoRA id goes straight in `model`):
    Qwen/Qwen-Image-2.1 (edit from ONE reference picture; use for expression, outfit_sprite, place relight),
    Trapdaar/ClearAnime_ZiT2 (text-only, ignores outfit text: snapshot only),
    Trapdaar/ClearAnime_MossSft (text-only), Qwen/Qwen-Image-Edit-2511 (edit, one picture).
  Base URL: env MODELSCOPE_BASE_URL default https://api-inference.modelscope.ai/v1 (.cn rejects our token).
  Token: env MODELSCOPE_API_TOKEN (already in root .env). Read it from config only. NEVER print it, log it or edit .env.
  Flow: POST {base}/images/generations with header `X-ModelScope-Async-Mode: true`, body {model, prompt, size, image_url?: [data URL]};
  poll GET {base}/tasks/{task_id} every 5 s with header `X-ModelScope-Task-Type: image_generation` until SUCCEED (output_images[0] URL, download it)
  or FAILED. Timeout 170 s. Max 5 parallel calls per model (a 6th waits; HTTP 429 otherwise = retry with backoff).
  429 whose text says "insufficient balance" = today's free quota used up: do NOT retry, do NOT fall back to a paid host, show a plain
  message "Today's free ModelScope quota is used up." Usage record $0, host modelscope. Size for 2:3: 832x1248.

## Rules per slot
- Needs a reference picture (expression, outfit_sprite, place relight, wardrobe, snapshot with References): model must be edit-capable.
  Offer only edit-capable models there (flag `takesReference` + `maxReferences` per model; modelscope takes 1, so snapshot with 2-3
  Reference images must not pick it: hide or mark "one picture only").
- Text-only models are allowed only where there is no reference (snapshot without Reference, daytime Place picture). If a text-only
  model is chosen on snapshot and a call carries References, use today's paired fallback (TEXT_ONLY_SNAPSHOT_MODELS / Venice default).
- Other failure (refused, down): fall back to the slot's Venice default once, record the real host in UsageRecords (existing Snapshot→Venice behaviour);
  wardrobe has no fallback (plain error). Quota-used-up on modelscope: no fallback (above).
- Saved model no longer in a fetched list: keep working with it, show "no longer offered" in Settings, never crash.
- DTO: replace @IsIn(SNAPSHOT_MODELS) (settings.request.dto.ts:27) with a check against provider's cached/fixed list.

## Text (Part 2, after Part 1 is shown)
Play provider: "Built-in list" (today's PLAY_MODELS, unchanged) or "NanoGPT subscription" (GET https://nano-gpt.com/api/subscription/v1/models?detailed=true,
299 models, search box in web). Fetched models get safe defaults: zdr=false (Settings shows `Not private.`), samplers temperature/top_p only,
lowest reasoning effort, standIn glm-5.3, fall back to the default if the saved model disappears. No eval:live for them (owner accepted).
OpenRouter fetched list: later, not now.

## API shape for the web (Haru: send Airi/Rin the final JSON before Part 2)
GET /api/settings returns per slot: current {provider, model|null}, and `providers[]` each with `models[]`
{id, label, takesReference, maxReferences, priceNote, free, onlyOn?} plus `status` (listFetchedAt, listFailed).
PATCH takes {imageRoutes: {slot: {provider, model}|null}, playProvider?}. Keep old `imageModel` readable for one release.

## Not in this change
Reference image route, Cutout, cover, Judge model, OpenRouter list. Owner's WIP files stay untouched
(character-card.tsx, other modified apps/api files from before). No commit / push / deploy without the owner's words.
When built: add one row to C:\Users\titiw\Downloads\Storytell Characters\REQUESTS.md (From Rin, To Sora) saying Expression/Snapshot can now be drawn on ModelScope.
Tests: unit/contract tests for both new clients with fake fetch; one real ModelScope call (free) for expression edit on localhost; one real NanoGPT call only
if the endpoint is documented; no Venice calls (credit ~$0.02).
