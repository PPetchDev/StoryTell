# Draw and remove a Wardrobe's picture (Wan 2.7, on the author's press)

Type: task
Status: done (QA PASS, not committed, not deployed)
Spec: [spec.md](../spec.md)
Blocked by: 01

## What

Two endpoints on a Wardrobe: draw its picture, and remove its picture (words stay). Draw is one Wan 2.7 image edit of the Character's Reference image through the Model gateway's existing Alibaba path (1024 by 1536, no watermark), the prompt in the spec's "Drawing" section, waited on in the request, downloaded at once and stored like a Reference image, then the Character is returned. No retry, no Venice fallback: a failure comes back in words (Alibaba refusal, timeout, no Reference image, no Alibaba key). Drawing again replaces the picture and its file. Recorded as a new image call kind priced at zero (cost view). The Alibaba key never appears in logs, errors or the database. Only on an author's press, never in the background.

## Done when

- HTTP tests with the fake gateway: draw sends the Reference image and the Wardrobe's words to the Alibaba edit; the picture is stored and `stale` is false; redraw replaces the file; remove-picture deletes the file and keeps the words; each failure returns words and keeps the old picture; refused with no Reference image or no key; owner only; the call shows in the cost view at 0.
- `npm run typecheck` exit 0; new and touched test files pass. No real Alibaba call is made (no credit spent).

## Comments

- 2026-12-06 (Rin): Opened. Owner: Haru, after 01.
- 2026-12-06 (Haru): Built: `POST .../outfits/:outfitId/draw` and `DELETE .../outfits/:outfitId/picture`, new image call kind `wardrobe_reference` (Wan 2.7, 1024×1536, no Venice fallback, $0 in usage); `test/outfit-references.spec.ts` and `test/gateway/outfit-reference.contract.spec.ts` pass with fake/synthetic answers only, no real Alibaba call. Web cost view needs a label for `wardrobe_reference` (apps/web/lib/types.ts). Not committed.
- 2026-12-06 (Rin): QA PASS (Hana). No real Alibaba call. Small gap: no HTTP test reads /api/usage after a draw (the gateway contract test covers the $0 record).
- 2026-12-06 (Rin): Renamed Outfit -> Wardrobe (routes .../wardrobes, field wardrobes, cost kind wardrobe_reference, table character_wardrobe); older comments above keep the old names as history.
