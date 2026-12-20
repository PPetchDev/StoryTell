Status: done

# Spec: Snapshots drawn by Alibaba Wan 2.7

> Changed 2026-12-08: at the owner's word, Qwen Image 3 Pro (`qwen-image-3.0-pro`) replaces Wan 2.7 for Snapshots and Wardrobe pictures. Migration `QwenImageOnAlibaba1764680000000` moves a saved `wan2.7-image` choice to it. It draws in 61-208 s (so the draw now gives up after 170 s, before the web's 180 s rewrite limit), allows 5 a minute, costs about 45-55 Credits a picture, and its moderation is stricter than Wan's. Where this spec says Wan 2.7, read Qwen Image 3 Pro.

Research and test pictures: [.scratch/alibaba-key-models.md](../alibaba-key-models.md). The user's decision and the risks they accepted are recorded there and in the session of 2026-12-04.

## Problem Statement

Every Snapshot is drawn on Venice and paid per picture, $0.04–$0.11. The user already pays for an Alibaba Token Plan (Essential, 45,000 Credits a month). Its `wan2.7-image` model was tried by hand on 2026-12-04:
- it kept Character likeness from Reference pictures, including two Characters in one picture and an Expression edit;
- it drew in about 10 seconds;
- it cost about 45 Credits a picture, so the plan covers roughly 1,000 Snapshots a month at no extra money.

The user wants Snapshots drawn this way from inside the app. Today they would have to draw by hand and have no way to put the result in the Gallery.

The user has explicitly accepted two risks:
- The Personal Token Plan's terms ban production services, so Alibaba may disable the key.
- Snapshot prompts, which are written from Chat text, now go to Alibaba. This is an exception to the standing rule that live Chat text never goes to new providers, and it covers Snapshots only.

## Solution

Settings gains one more Snapshot model, "Wan 2.7 (Alibaba plan)". When it is chosen, pressing Snapshot draws the picture on Alibaba with the same prompt and up to three Reference pictures as today.

If Alibaba refuses the picture (its moderation drops anything showing nudity) or the call fails, the same draw redraws it once on Venice with `qwen-edit-uncensored`. The user still gets a picture from one press, and the Gallery records which model drew it.

Alibaba is called only from a user's press:
- Nothing in the background calls it.
- There is no automatic retry to it.
- Expressions, Place pictures and Outfit sprites never go to it.

The option appears only when an Alibaba key is configured.

## User Stories

1. As the Owner, I want "Wan 2.7 (Alibaba plan)" in the Snapshot model list in Settings, so that I can choose to draw Snapshots on the plan I already pay for.
2. As the Owner, I want that option's label to say it uses the Alibaba plan, not a dollar price, so that I know it costs plan Credits rather than Venice money.
3. As the Owner, I want to pick 1K or 2K for Wan like the other models, so that I can trade detail for Credits.
4. As the Owner, I want the Wan option hidden when no Alibaba key is configured, so that I cannot choose a model the server cannot reach.
5. As the Owner, if the key is later removed while Wan is still chosen, I want Snapshots to be drawn with `qwen-edit-uncensored` instead of failing, so that play keeps working.
6. As a player, I want pressing Snapshot with Wan chosen to give me a picture of the scene that looks like my Characters' Reference pictures, so that the Gallery stays consistent.
7. As a player, I want a Snapshot with two or three Characters in frame to send all their Reference pictures, up to three as today, so that each Character keeps their face.
8. As a player, I want a Snapshot where nobody in frame has a Reference picture to be drawn by Wan from text alone, so that Wan works for every Snapshot.
9. As a player, I want a Snapshot Alibaba refuses to be redrawn at once with `qwen-edit-uncensored`, so that mature scenes still get a picture without another press.
10. As a player, I want a Snapshot whose Alibaba call fails for any other reason (timeout, outage, bad key, rate limit) to fall back the same way, so that a hiccup on Alibaba never costs me the picture.
11. As a player, I want the Gallery and the Snapshot's details to show the model that actually drew it (Wan or `qwen-edit-uncensored`), so that I can tell which pictures came from where.
12. As a player, if both Wan and the fallback fail, I want the usual failed placeholder with Retry, so that I can try again myself.
13. As a player, I want Retry on a failed Wan Snapshot to try Wan again, then the fallback, so that a retry follows my choice.
14. As the Owner, I want no automatic background retry ever sent to Alibaba, so that the app makes no calls the plan's terms call automation.
15. As the Owner, I want Expressions, Place pictures and Outfit sprites drawn on Venice even when Wan is the Snapshot model, so that pictures the app draws by itself never reach Alibaba.
16. As the Owner, I want those other pictures drawn with `qwen-edit-uncensored` while Wan is chosen, so that they still have a sensible Venice model.
17. As the Owner, I want a Wan Snapshot recorded in usage under its own host with a cost of $0, so that the spend figures stay true to Venice money.
18. As the Owner, I want the fallback draw recorded with its normal Venice price, so that spend shows what the fallback cost.
19. As a Member with a spend cap, I want Wan Snapshots to count as $0 against my cap, so that the plan's pictures do not use up my allowance.
20. As the Owner, I want the Venice image-credit check to stop blocking a Wan Snapshot while Venice credit is low, so that Wan still draws then. A fallback without credit then fails as it does today.
21. As the Owner, I want the Alibaba key read from the environment and never written to logs, errors or the database, so that it stays secret.
22. As the Owner, I want Alibaba's picture URLs downloaded at once and stored like any Snapshot, so that the 24-hour expiry of Alibaba's links never breaks the Gallery.
23. As the Owner, I want Wan pictures drawn without Alibaba's watermark, so that they match the other Snapshots.
24. As the Owner, I want the Snapshot prompt fitted to Wan's prompt limit the way Venice prompts are, so that long scenes do not fail.
25. As a player on my 360px phone, I want the Settings select to show the new option without overflowing, so that I can choose it on my phone.

## Implementation Decisions

**Picture host client**
- Add a picture host client for Alibaba DashScope, next to the Venice client in the model gateway's real layer.
- It sends one `POST` to the multimodal-generation endpoint under a configurable base URL. The default is the Token Plan Singapore host, `https://token-plan.ap-southeast-1.maas.aliyuncs.com`, path `/api/v1/services/aigc/multimodal-generation/generation`.
- Request body (from the working hand test):

  ```json
  {"model":"wan2.7-image",
   "input":{"messages":[{"role":"user","content":[{"image":"data:image/jpeg;base64,..."},{"text":"..."}]}]},
   "parameters":{"size":"1024*1536","watermark":false}}
  ```

  Reference pictures come first, one `image` item each, then the text.
- The answer is synchronous. The picture URL is at `output.choices[0].message.content[0].image`, and the client downloads it at once and returns the bytes.

**Errors**

| What happens | Becomes |
|---|---|
| HTTP 400 with `code: "DataInspectionFailed"` | `ModelRefusalError` |
| 401 or 403 | a provider error naming the bad key, never echoing it |
| 429, 5xx or a timeout | `ProviderOutageError` |

- The client does not retry. The fallback is the retry.

**Model choice**
- `SNAPSHOT_MODELS` gains `wan2.7-image`, and its text-only sibling is itself.
- It is priced at $0 for 1K and 2K. Settings labels it "Wan 2.7 (Alibaba plan)" instead of the Venice dollar label.
- Sizes map to 2:3 pixel sizes: 1K is `1024*1536` and 2K is `1344*2016`, inside Wan's 2K limit for edits. The exact 2K pixels should be confirmed against the docs or one test call.

**Routing**
- The real gateway sends only the `snapshot_image` kind to Alibaba, when the Settings model is Wan.
- Every other image kind resolves the Settings model `wan2.7-image` to `qwen-edit-uncensored`, or its text-only sibling `qwen-image-3`.

**Fallback**
- It lives inside the real gateway's image draw for `snapshot_image`.
- On any Alibaba error it draws once with `qwen-edit-uncensored` (or `qwen-image-3` when there are no references) on Venice.
- It returns that model and its cost. The returned `model` is what the Snapshot record keeps.

**No automatic retry**
- The Snapshot manager's one automatic background retry (`backgroundRetryMs`) is skipped when the Settings model is Wan.
- The fallback already gave the draw a second chance, so no background call ever reaches Alibaba.
- The Retry button and a fresh press still run the full Wan-then-fallback path.

**Key and availability**
- A new optional provider key comes from `ALIBABA_API_KEY`, with an optional `ALIBABA_BASE_URL`. Both go into `.env.example`.
- Without a key, the Settings list omits Wan. Saving Wan is refused by the request DTO's allowed list.
- A stored Wan choice with no key is treated as `qwen-edit-uncensored` at draw time.

**Usage and spend**
- A Wan call records usage in the `image` pool under host `alibaba` with `costUsd` 0. The spend cap sees $0.
- The Venice image-credit precheck is skipped when the Settings model is Wan.

**Prompt and reference limits**
- Wan's prompt limit goes in the model table, and the existing prompt fitting applies.
- References stay capped at 3 (`MAX_REFERENCE_IMAGES`).

**Out of the turn**
- Nothing else in the app calls the new client.

## Testing Decisions

A good test here checks what the user or the gateway's caller sees: the request Alibaba would receive, the picture and model a Snapshot ends up with, and the options Settings offers. It never checks private helpers. No test calls Alibaba for real.

These are the three seams the user confirmed:

1. **Alibaba client contract**, against a local stub server, in the style of `apps/api/test/gateway/venice.contract.spec.ts`. It covers:
   - the body: model, references before the text as data URIs, size, `watermark: false`, and the bearer header;
   - downloading the returned URL into bytes;
   - `DataInspectionFailed` becoming a refusal, and 401, 429, 5xx and a timeout mapping as above;
   - the key never appearing in an error message.
2. **Snapshot through the real gateway**, extending the "through the real gateway" block in `apps/api/test/snapshots.spec.ts` with stubbed Alibaba and Venice hosts. It covers:
   - with Wan chosen, a Snapshot is drawn by Wan and recorded as `wan2.7-image` with usage under `alibaba` at $0;
   - a refusal falls back to `qwen-edit-uncensored` and is recorded as that model with its Venice price;
   - a failure of both leaves a failed job, and no automatic retry reaches the Alibaba stub;
   - Retry tries Wan again;
   - an Expression drawn while Wan is chosen goes to Venice as `qwen-edit-uncensored`;
   - Wan is not offered without a key.
3. **Settings e2e** at 360px, extending `apps/web/e2e/settings.spec.ts`: the Owner can choose "Wan 2.7 (Alibaba plan)" and a size, it saves, and the select fits the phone. The e2e server needs an Alibaba key configured (a dummy value is enough; nothing draws).

## Out of Scope

- Uploading hand-drawn pictures into the Gallery.
- Wan for Expressions, Place pictures, Outfit sprites, Reference pictures or Covers.
- `qwen-image-3.0-pro` on Alibaba (13 times slower, and it lost tails in the two-Character test).
- Alibaba text models, or any other use of the key by the app.
- Reading the plan's remaining Credits, or showing Credits per Snapshot.
- A pay-as-you-go Alibaba key or Team Edition.
- Choosing a different fallback model in Settings.

## Further Notes

- On the VM, the key goes into `/etc/storytell/api.env` by the user's hand or an agreed step, never printed. The user was advised to make a second Token Plan key for the app so that a ban does not also cut off coding use.
- Wan's own moderation passed a bath scene the Qwen model refused. Romance and lingerie pass on both, and nudity is refused. Expect the fallback to carry mature scenes.
- If Alibaba disables the key, every Wan Snapshot falls back to Venice. The Owner can switch the Settings model back.

## Built

Built on 2026-12-04.

- A new picture host client draws with `wan2.7-image`. The real gateway sends only `snapshot_image` to it, and only when Wan is the Settings model and `ALIBABA_API_KEY` is set. Any Alibaba error redraws once on Venice with `qwen-edit-uncensored`, or `qwen-image-3` when there are no References.
- Settings offers "Wan 2.7 (Alibaba plan)" at 1K and 2K with no dollar price, and only where a key is set. Saving it without a key is refused with `409.002.017`, `AlibabaNotSetUpError`, in the Settings manager rather than the DTO, because the DTO cannot see the key.
- The Snapshot manager skips its automatic background retry and the Venice credit check while Wan draws. A Wan Snapshot prompt is priced at $0.
- Tests:
  - the client contract and gateway routing in `apps/api/test/gateway/alibaba.contract.spec.ts`, using `recordedFetch` (a thrown fetch stands in for a timeout);
  - the HTTP path in `apps/api/test/snapshots.spec.ts`. The no-retry test was seen red without its guard;
  - the Settings e2e at 360px.
- Left open:
  - The 2K size `1344*2016` and the prompt limit of 5,000 are still unconfirmed against a real call.
  - The prompt is cut in the client, not through the model table's prompt fitting.
  - On the VM, the key must be added to `/etc/storytell/api.env` before Wan appears there.
