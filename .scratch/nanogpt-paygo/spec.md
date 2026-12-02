Status: ready-for-agent

# NanoGPT balance after the Weekly allowance

## Problem

The user tops up a small NanoGPT balance (2026-12-02: two Nano deposits, $0.40) as a reserve for when the Weekly allowance runs out. Today a used-up allowance makes the text chain pass NanoGPT over for OpenRouter and the free model, so that balance is never spent.

## Facts (2026-12-02)

- `GET /api/subscription/v1/usage` with tokens left reads `routing.recommendedMode: "subscription"` and `paidSpendPolicyAllowsBalance: true`.
- NanoGPT's docs:
  - `paygo` means "Subscription use is unavailable or exhausted and the key's policy permits paid-balance spending";
  - `unavailable` means "Neither billing mode is usable".
- A request is billed to the balance with the body field `billing_mode: "paygo"` (or the header `X-Billing-Mode`). The docs say "Pay-as-you-go balance checks apply as normal".
- `POST /api/check-balance` answers `usd_balance`, `usd_spendable_balance` and `nano_balance`. The probe read a spendable balance of $0.797.
- A subscription call answers `usage.cost: 0, currency: "USD"`. The docs say a paid call's cost is in `usage.cost`.
- A balance that runs out answers 402 "Insufficient balance".
- **Paid probe (2026-12-02, with the user's OK).** DeepSeek V4 Flash with `billing_mode: "paygo"` and `provider: { zdr: true }`, using 7 prompt and 5 completion tokens:
  - it answered 200 with `usage.cost: 0.000002261`;
  - the spendable balance went from 0.7967399 to 0.79673764;
  - so Zero Data Retention works on the paid route, and the cost is reported.
- **Not yet observed:** what `recommendedMode` reads once the allowance is really used up. The spec of 2026-11-28 recorded `paygo` or `unavailable`. If it reads `unavailable`, the balance is not used, and the chain moves on as before.

## Decisions

- **When the balance is used.** It is used only once the subscription is active, its allowance reads used up (`recommendedMode` is not `subscription`, or no tokens remain), `recommendedMode` is `paygo`, and the spendable balance is at least $0.01. NanoGPT's balance is then that host's credit, so the chain does not pass it over.
- **How a call pays.** While in that state, every text call to NanoGPT carries `billing_mode: "paygo"`. Zero Data Retention is still required. A paid route that refuses ZDR fails the call, and the chain moves on.
- **The cost.** A NanoGPT call's cost is `usage.cost`, so the Usage page shows what the balance paid. That is $0 under the subscription.
- **When the balance runs out.** A 402 is out of credit: the chain moves on to OpenRouter and passes NanoGPT over for the usual time.
- **Otherwise as before.** `unavailable`, an inactive subscription, or a balance below $0.01 reads NanoGPT as $0 and passes it over.
- **The Weekly allowance still reads "used up"** in the app. The text pool's balance becomes NanoGPT's dollars.
- **No setting.** The key's own billing policy (`paidSpendPolicyAllowsBalance`) is NanoGPT's switch.

## Testing

Contract tests through the real gateway with a scripted fetch:

- When the allowance is used up with `paygo` and a balance, the call goes to NanoGPT with `billing_mode: "paygo"` and ZDR, and its `usage.cost` is recorded.
- With tokens left, no `billing_mode` is sent, and the cost of 0 is recorded.
- When `paygo` comes with a balance under $0.01, NanoGPT is passed over for OpenRouter.
- A paid call answering 402 moves on to OpenRouter.
- The text pool reads NanoGPT's balance while it pays.

## Out of scope

- Models outside the subscription.
- Showing the balance anywhere new in the UI.
