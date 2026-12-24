# 04 Outfits ahead

Status: resolved (Hana PASS 2026-12-24)
Blocked by: 03 (same file)

Decisions 3, 4 and 5, "Outfits" and "Money" under How.

## What to build

- **Order in one round:** the place, clear then in its weather; the newest reply's speakers in their outfit, then their feelings (as today); then ahead, plain drawings only: every other Character's current outfit, then the Chat's earlier noted outfits, newest first. Skips: no Reference image, nothing worn, the usual clothes, an outfit already drawn in other words.
- **Ahead gives way:** when a newer reply has queued a round, stop after the picture in hand.
- **20 pictures a day per Chat** (places, weather, outfits, feelings; not cut-outs), over the same 24 hours as the USD cap, which stays for paid hosts. A draw the quota refused does not count.
- **`mayDraw` asks the host that will draw:** Venice's pool only when that slot draws on Venice.
- **Never a paid host in a free one's place** for `place_picture` and `outfit_sprite`: today any failure but a used-up quota goes on to Venice (`real-model-gateway.ts`, about line 787). Ordinary Expressions and Snapshots keep their fallback. Drawing a Place by hand in the Story editor then answers a plain error.
- **The cut-out too:** where the slot is free, only the app's own remover or the soft one; with neither, the drawing is kept uncut. Venice's costs $0.03.
- **Quota used up:** the round ends, nothing is lost, and it is tried again as a failed drawing is. No loop of calls.

## Done

Tests for the order, each skip, giving way, the twentieth and twenty-first picture, the quota used up, a free host failing (no paid call at all, the cut-out included), and a Chat with the switch off (nothing drawn).