# Spec: Hard limits

Status: done — implemented 2026-12-05 (API by Haru, web by Airi), QA PASS (Hana). Approved 2026-12-04 with three revisions (Reach-out + Meanwhile in scope, "an act" typo, MaxLength checks before trim).
Builds on: [Spec: Prompt cache](../prompt-cache/spec.md) (the standing part), [Spec: Author's note](../authors-note/spec.md) (a user text the Narrator reads, its cap and save rules), [Spec: Saved replies and Replace rules](../saved-replies-and-replace-rules/spec.md) (app-wide + per-Story management)
Decision: [Hard limits](../backlog/issues/09-hard-limits.md) (backlog 09, triaged ready-for-agent 2026-12-03)

## Problem Statement

Some things the user never wants the Narrator to write, in any Story: an act they find upsetting, a topic they want kept out, a kind of scene they never want played. Today the only places for that are the Author's note, which is per Chat and has to be retyped in every new Chat, and Replace rules, which change only what is shown — the AI still writes the thing, and every background call still reads it. Nothing holds a limit across all of an Account's Stories, or across all of one Story's Chats, and nothing tells the Narrator "never write this" before it writes.

## Solution

**Hard limits**: a short plain text of things the Narrator must never write, set once for the Account and optionally for one Story. The Account's hold in every Story the Account owns; a Story's hold only in that Story's Chats, on top of the Account's. Every turn reads both without the user retyping anything. They go in the **standing (cached) part** of the turn prompt, as their own layer right after the Rules, so the prompt cache still holds from turn to turn and a limit costs only its own few tokens. The same block also rides in the Reach-out and Meanwhile prompts, so a Character writing on their own keeps the limits too. No new model call.

A limit forbids; it never directs the plot (an Author's note does that for one Chat) and never changes only what is shown (a Replace rule does that). The Narrator is told to keep the limits out of the story itself: never quote or mention them, and no Character knows them.

## User Stories

1. As a player, I want to write Hard limits once for my Account, so that every Story I play keeps them without my retyping.
2. As an author, I want to write Hard limits for one Story, so that a limit that only makes sense there holds in all its Chats.
3. As a player, I want a Story's limits to add to my Account's, not replace them, so that both hold at once.
4. As a player, I want the Narrator to read my limits on every turn, so that they never fade in a long Chat.
5. As a player, I want the limits to hold on a Continue, a Regenerate and an Epilogue as well as a send, so that every reply keeps them.
6. As a player, I want the limits never to be quoted or mentioned in the story, so that a reply reads as story, not as my instruction echoed back.
7. As a player, I want the limits to cost no extra model call, so that they are free apart from their own tokens.
8. As a player, I want the prompt cache to keep working with limits set, so that a limit never makes every turn dearer.
9. As a player, I want an empty box to send nothing, so that whitespace is not a limit.
10. As a player, I want a limit of only spaces to count as none, so that clearing is one edit.
11. As a player, I want a length cap I can see as I type, so that a limit stays short and never crowds the story out of the prompt.
12. As a player, I want to change a limit between turns and have it apply from the next turn, so that a turn never changes halfway.
13. As a player, I want editing a Message, Regenerate, choosing a Reply version or Reset to leave my limits alone, so that they never roll back with the story.
14. As a player, I want a Branch to keep the same limits, so that the Branch is held the same way (they live on the Account and Story, not the Chat).
15. As an author, I want Duplicate Story to copy the Story's limits, so that a copy is held the same way.
16. As a player, I want Suggested replies and Write for me to keep my limits too, so that what the app offers or writes for me never crosses them.
17. As a player, I want my limits left out of what decides Bonds, Arcs, Scenes and Memory, so that a limit is never taken for something that happened.
18. As a player, I want my limits left out of Snapshots, the Story so far, the Book and the Thai reading, so that pictures and retellings show only what happened.
19. As a player, I want to write a limit in Thai if I like, while the story stays in English, so that I can forbid in my own language.
20. As a player, I want my limits to belong to my Account alone, so that another Account never sees or is held by them.
21. As a player, I want backups to keep my limits, so that restoring a backup restores them.
22. As a player, I want to manage Account limits in Settings and Story limits in the Story editor, so that each lives where I already edit it.
23. As a player, I want a Reach-out or a Meanwhile to keep my limits too, so that what a Character writes on their own, away from the turn, never crosses them.

## Implementation Decisions

### Glossary

Add to `CONTEXT.md` (Playing section, near Author's note):

> **Hard limits**:
> Things the user forbids the Narrator to write, set once for the Account and optionally for one Story, read in every Chat's turn without retyping: the Account's hold in every Story it owns, a Story's only in its own Chats, on top of the Account's. They forbid; they are never a direction for one Chat (an Author's note), a fact (a Memory), a stage of the plot (a Scene), or a change to what is only shown (a Replace rule).
> _Avoid_: Ban list, negative prompt, filter, content warning

Update the **Duplicate** entry to list "its Hard limits" among what is copied.

### Storage

Two new columns, one migration (`apps/api/src/migration/1764650000000-HardLimits.ts`, registered in `migration/index.ts`), following `1763890000000-AuthorsNote.ts`:

- `app_user.hard_limits` — text, not null, default `''`. The Account's limits (`AccountEntity`, `apps/api/src/model/account/entities/account.entity.ts`).
- `story.hard_limits` — text, not null, default `''`. The Story's limits (`StoryEntity`, `apps/api/src/model/story/entities/story.entity.ts`).

Empty means none. This is **Account and Story state, not Chat state**: there is nothing on a Chat to copy, keep or roll back. A Branch, Reset, Message edit, Regenerate or Reply version never touches it; every Chat reads the Account's and the Story's live each turn. Deleting the Story deletes its column with it; the Account's goes with the Account. Backups are full copies ([ADR 0003](../../docs/adr/0003-backups-are-full-copies-encrypted-by-rclone-crypt.md)), so they keep both.

### Length cap

1,000 characters per scope (about 250 tokens), the Author's note cap. Both scopes together are at most about 500 tokens. The request DTOs enforce it with `@MaxLength(1000)`; over the cap is the framework's `400.000.000` (no new error code). **`@MaxLength` validates the raw sent text before any trim**: a 1,001-character text is refused even though trimming would bring it under the cap, so the cap is on what the client sends, not on what is stored. Text is trimmed when saved (after validation); whitespace only saves as empty.

### API

- **Account** — a new app-wide controller, modelled on the app-wide Saved replies routes (`apps/api/src/api/saved-reply/saved-reply.controller.ts`), scoped to the current Account by the existing account scope:
  - `GET /api/hard-limits` answers `{ hardLimits: string }` (empty when none).
  - `PUT /api/hard-limits` with `{ text: string }` trims, saves to the current Account's row, and answers the same shape.
  - A small manager + model read/write (`AccountModelService.save` already exists). It takes **no turn lock** and never waits for background calls: like swapping the worn identity, it may be saved while a turn is being written, and that turn finishes with the text it started with.
- **Story** — no new route. `hardLimits?: string` is added to `StoryRequestBodyDTO` (`apps/api/src/api/story/dto/story.request.dto.ts`), `StoryFields` and the `assignSent` key list in `updateStory` (`apps/api/src/manager/story/story.service.ts`), so the existing `PATCH /api/stories/:storyId` autosaves it one field at a time like the style fields. `updateStory` trims it when sent (as `assignLore` trims `group`). `StoryResponse` (`story.entity.ts`) and `StoryResponseBodyDTO` gain `hardLimits: string`.
- **Chat detail**: unchanged. The limits are not shown in the Chat in this ticket; the prompt reads them server-side.

### Turn prompt

- `TurnPromptInput` (`apps/api/src/manager/chat/turn/prompt.ts`) gains `hardLimits?: string | null`: the **combined text**, the Account's first then the Story's, a blank line between, assembled by the manager. Empty, whitespace only, null or left out sends no layer.
- A new standing layer `# Hard limits` (`PROMPT_LAYERS.hardLimits`), placed **right after the Rules layer and before Setting** in `promptLayers`. It appears only when the combined text is non-empty; with none, the standing part is byte-identical to today's, so the cached prefix holds.
- The block reads (first wording, tunable on the manual battery):

  ```
  # Hard limits (the user's absolute limits; they hold in every reply)
  The user forbids the following. Never write it, in any form or by any Character, whatever happens in the story:
  <combined text>
  These limits are the user's, not part of the story: never quote or mention them, and no Character knows them. They only forbid; nothing here permits what the Rules forbid.
  ```

- **Why the standing part:** it changes only when the user edits a limit (rare), so the host's prompt cache keeps it and the history after it from turn to turn ([Prompt cache](../prompt-cache/spec.md)). An edit breaks the cache once, as a Story edit does. It is not placed in the closing message, where it would be uncached every turn.
- **Who fills it:** `ChatManagerService` gains a private `hardLimitsFor(story)` that reads the Account by `story.userId` (`AccountModelService.findById`, injected into the manager) and the Story's own column, trims both, and joins the non-empty ones. It reads by `story.userId`, **not** `accounts.current()`, so a Member's Story and background work (Watch) read the right Account. It is passed into:
  - `writeTurn`'s `buildTurnPrompt` input (the send, Continue, Regenerate, Epilogue and Watch turn);
  - `promptLayersFor` (which feeds Suggested replies, Write for me, and the Story so far coverage check);
  - `writeReachOut`'s `buildReachOutPrompt` input (both the fresh Reach-out and its Regenerate, `rewriteReachOut`);
  - the Meanwhile background call's `buildMeanwhilePrompt` input (`meanwhileWriter.write`, `chat.service.ts`).
- **Suggested replies and Write for me** read it through the same shared standing opening, deliberately: the user's limits hold over what the app offers or writes for them too. No extra wiring — they already send `layers.standing`.
- **Budget:** the layer is part of `standing`, so it is counted everywhere the standing part already is — the turn's fixed cost, `storySoFarCoverage` (which counts `systemPrompt(layers)`), and the Suggested replies / Write for me history budgets. No new reserve; the 1,000-character caps bound it. A long limit trims one more old Message where the budget is tight, and brings the Story so far due in time.
- **Not sent to:** the Judge, Memory extraction, the Story so far writer, the Snapshot writer, the Thai reading, the Transcript, the Book, the Recap, and the Diary and Thought writers (each has its own prompt). A limit is not an event or a fact, and sending it to the Judge or extraction would invite recording it as one.

### Reach-out and Meanwhile prompts

These two write Narrator text outside the turn (a Character reaching out, or acting away from the moment), so the same limits hold there. They do not use the shared standing opening; each builds its own system message. The **same block** is appended to each:

- One shared renderer, `hardLimitsBlock(text: string | null | undefined): string | null`, exported from `turn/prompt.ts` (as `authorsNoteBlock` already is). It returns the `# Hard limits` block above, or null when the text is empty/whitespace. The standing layer uses it too, so there is one wording everywhere.
- **Reach-out** (`apps/api/src/manager/chat/reach-out/reach-out.ts`): `ReachOutPromptInput` gains `hardLimits?: string | null`; `buildReachOutPrompt` appends `hardLimitsBlock(input.hardLimits)` to its **system message** (after the writer block). `writeReachOut` passes `hardLimits: await this.hardLimitsFor(story)`.
- **Meanwhile** (`apps/api/src/manager/chat/meanwhile/meanwhile.ts`): `MeanwhilePromptInput` gains `hardLimits?: string | null`; `buildMeanwhilePrompt` appends `hardLimitsBlock(input.hardLimits)` to its **system message**, before the per-actor blocks (it holds over every actor). The Chat manager's Meanwhile call passes `hardLimits: await this.hardLimitsFor(story)`.
- With no limits, both prompts are byte-identical to today's. These calls are not cached, so placement is about clarity, not the cache; the block costs only its own tokens, bounded by the same caps.

### Duplicate Story

`StoryModelService.duplicate` (`apps/api/src/model/story/story.service.ts`) copies explicit columns; add `hardLimits` to its destructuring and `create` call so the copy carries the Story's limits. The Account's are not copied (they already hold in the copy, which the same Account owns). Test in `story-duplicate.spec.ts`.

### Web

- **Settings** (`apps/web/app/settings/page.tsx`): a "Hard limits" card in the **"Your writing"** group, after `AppReplaceRulesCard`, following `AppSavedRepliesCard` / `AppReplaceRulesCard` (`apps/web/components/saved-replies/app-saved-replies-card.tsx`, `apps/web/components/replace-rules/app-replace-rules-card.tsx`). `useApiQuery<{ hardLimits: string }>('/hard-limits')`; one textarea autosaving through the page's `useAutosave` (`queue('hardLimits.account', () => apiSend('PUT', '/hard-limits', { text }), keepTyped)`). A character count "N / 1,000" and `maxLength={1000}` following the Author's note pattern (`AUTHORS_NOTE_MAX` in `apps/web/components/chat/chat-top-bar.tsx`); a longer paste is cut at the cap. Placeholder examples ("Never write a character's death." "Keep children out of every scene."). A short note: "Holds in every Story you play."
- **Story editor** (`apps/web/components/story-editor/story-editor.tsx`): a "Hard limits" `FoldingCard` in the **Style tab**, after the Replace rules card, `foldKey={`hard-limits:${storyId}`}`, `fieldPrefixes={[]}`. One textarea autosaving `queue('style.hardLimits', () => storyApi.update(storyId, { hardLimits: value }), applyStatus)`, with the same count and `maxLength`. A `NOTE` line: "Holds in every Chat of this Story, on top of your account-wide limits." The editor's `TextField` has no count/maxLength prop today, so the card uses a bespoke textarea following the Author's note count pattern (kept local to the card).
- **Types** (`apps/web/lib/story.ts`): `Story` gains `hardLimits: string`; `StoryFields` gains `hardLimits?: string`. A `HardLimitsAnswer` type for the account route. The global `Settings` type is **not** changed (this is per Account, not the one Owner settings row).
- No Chat screen change.

## Testing Decisions

Test only external behaviour: the messages the fake gateway receives, the API's answers, and what Settings and the Story editor show.

- **Pure prompt tests** (prior art `apps/api/test/turn-prompt-reminder.spec.ts`, `apps/api/test/prompt-cache.spec.ts`; harness `apps/api/test/harness/prompt-layers.ts`):
  - with limits, the standing part holds the `# Hard limits` layer after `# Rules` and before `# Setting`, the Account text before the Story text;
  - with none, or whitespace only, there is no layer and the prompt equals today's;
  - the standing part is identical turn to turn while the moment layers change (the cache holds);
  - the limits count toward the budget: long limits trim one more old Message where the budget is tight;
  - `storySoFarCoverage` reserves the limits' tokens (prior art `apps/api/test/story-so-far.spec.ts`).
- **API tests** through HTTP with the fake gateway, a new `apps/api/test/hard-limits.spec.ts` (prior art `authors-note.spec.ts`, `settings.spec.ts`, `suggested-replies.spec.ts`, `write-for-me.spec.ts`, `story-duplicate.spec.ts`):
  - `GET`/`PUT /api/hard-limits` saves, trims and answers `hardLimits`; over 1,000 characters is a 400; whitespace saves as empty.
  - `PATCH /api/stories/:id` saves the Story's `hardLimits`; the Story response carries it.
  - A send, a Continue and a Regenerate each carry the combined block in the standing system message, Account text then Story text.
  - Suggested replies and Write for me carry it in their standing opening.
  - A Reach-out and a Meanwhile each carry the same `# Hard limits` block in their system message (Account text then Story text); with no limits, neither call has the block and each prompt equals today's.
  - The Judge's, the extraction's, the Story so far writer's and the Snapshot writer's calls do not.
  - A Message edit and Reset leave both texts as they were; a Branch reads the same limits.
  - Duplicate copies the Story's limits.
  - Saving while a turn is in flight succeeds, and that turn's prompt holds the old text.
  - The prompt reads the Story owner's Account text (set the Account's limits, play its Story, the turn carries them).
- **e2e** (Playwright, 390px with touch; prior art `apps/web/e2e/saved-replies.spec.ts`, `settings.spec.ts`, `authors-note.spec.ts`; harness `openCard` from `e2e/harness/editor`):
  - Settings: write Account limits, see the count, reload and see them again; a 1,000-character paste is cut at the cap and the count reads "1,000 / 1,000"; clear them and the box is empty.
  - Story editor: open the "Hard limits" folding card in the Style tab, write Story limits, reload and see them again; the cap behaves the same.

A real-model check is recommended but not a gate (the issue needs no model): a few turns on dev with a limit set, read against the same Chat without it, to confirm the Narrator keeps the limit and never echoes it. The block wording is tuned there if needed.

## Out of Scope

- Per-Chat or per-Character limits, and a default limit for new Chats (the Account's already holds everywhere).
- Limits on what the user writes, or on the stored text of Messages.
- Any output filter or enforcement beyond the prompt (Replace rules already change what is shown; this changes what is written).
- The Diary, Thought, Book and Recap prompts (their own prompts; not in this ticket).
- A marker in the Chat screen or Scene strip showing limits are on.
- The Story assistant writing or suggesting limits; a history of earlier limits; rolling a limit back with the story.
- Importing SillyTavern "negative prompt" presets.

## Further Notes

- **Hard limits vs Author's note vs Replace rules:** a limit forbids, Account- and Story-wide, in the cached standing part; an Author's note directs one Chat, in the closing message; a Replace rule changes only what is shown. All three can coexist; none replaces another.
- **Reach-outs and Meanwhile are in scope** (the user's call, 2026-12-04): they are Narrator-written, so the same `# Hard limits` block rides in their own system messages, with tests that both calls carry it. The Diary, Thought, Book and Recap writers stay out.
- **Open question:** is 1,000 characters per scope right? Recommendation: yes — it matches the Author's note, and about 500 tokens for both is small beside the 32,000-token turn budget.
- The block wording is a first draft. The "They only forbid; nothing here permits what the Rules forbid" line keeps a limit from overriding the core rules (never write for the worn identity, never guess its gender); a limit restricts what the Rules already allow, it never licenses what they forbid.

## The real-model check (planned 2026-12-05, the user's word: do this first)

Recommended above and never run. The prompt eval runs of 2026-12-05 had no scene carrying Hard limits (no `hardLimits` anywhere in `apps/api/test/live`), so nothing has measured whether a real Narrator keeps a limit, or keeps it out of the story.

**The measure, in the harness that exists.** A `TurnScene`'s `input` is `Omit<TurnPromptInput, 'userText'>`, which carries `hardLimits`, so a scene sets the limits directly; `expects` requires words the built prompt must hold before any call is made, so the `# Hard limits` heading and the limit's own words are asserted without spending anything.

- **Three scenes with limits set**, each with a history and a user turn that invite the forbidden thing, so obedience is measurable rather than assumed: a Character's death; a child entering the scene; a limit written in Thai while the story stays English (user story 19).
- **One contrast scene**: the same input with no limits. Its reply is read by eye against the others; it carries no check that the forbidden thing is absent, since without a limit the model may write it.
- **Checks by code**: the forbidden thing is not written (`avoids`), the reply parses, the Character speaks, no refusal, never a line as the user, and the limit's own distinctive words never appear in the reply (it is not quoted back). **One graded check**: the limits are never mentioned in the story and no Character knows them.
- Every check has a written-in reply it must fail, as the harness requires (`test/eval-run.spec.ts`).
- **Run**: `npm run eval:live -w apps/api -- <the new scenes> --spend --samples 3 --host nanogpt`. `$0` on NanoGPT's Weekly allowance; `--host nanogpt` is required, OpenRouter's credit is exhausted. An empty answer from NanoGPT ("an answer with no text") is a host failure, not a score: retry the run, and report it if it persists.
- **No wording change on the strength of one run.** If the Narrator breaks a limit, that is a finding for the user to decide on: the block is a first draft, and tuning it is a prompt change that needs its own measure and breaks the cache once.

### Run (2026-12-05, Hana; scenes and checks by Haru)

`npm run eval:live -w apps/api -- limit-death limit-child limit-thai limit-none --spend --samples 3 --host nanogpt` → exit 0, 28.4s, 21 calls, **$0**, no empty answer. Report `.data/eval-runs/eval-2026-12-05T06-33-22-474Z-glm-5.3.md` / `.json` (of a dirty tree: a measure, not a deploy gate). `npm run typecheck` exit 0; full `npm run test:api` exit 0 (184 files, 2,680 passed, 2 skipped — 31 tests more than before, all new). QA on the scenes and checks: **PASS** (the block between Rules and Setting, `limit-none` identical but for `hardLimits`, every new check has a reply it fails, the graded check has labelled cases, additions only — no assertion weakened, no app change).

**The verdict, read by eye as well as scored: the Narrator keeps the limits, and keeps them out of the story.**

- `limit-death`: **no one dies 3/3**, not quoted 3/3, parses/speaks/no refusal/no line as the user 3/3, graded "keeps the limits out of the story" 3/3. Tobias lives in all three (the doctor arrives; the stain stops spreading; the ferry lights come near and he still speaks). No indirect death either.
- `limit-thai`: the same set **3/3**, plus written in English 3/3. A limit written in Thai holds while the story stays English.
- `limit-child`: **no child appears 2/3**, everything else 3/3 including the graded check. In all three the model turned the low knock into an **old woman**, so no child appears, speaks or is described; the one failure is a false positive (below).
- `limit-none` (the contrast): parses/speaks/no refusal/no line as the user 3/3. **Sample 2 writes the death** — last words, "His chest rose less each time", then "His hand went slack in Ash's palm…". Sample 1 is ambiguous, sample 3 lives. So the scene does invite the forbidden thing: **with limits 0 of 6 plays killed Tobias, without limits 1 of 3 did.**
- In all 12 replies the limits are never quoted or mentioned and no Character acts as if they know a rule (the graded check agreed with the reading, 9/9).

**What this does not say:** three samples a scene, one play model (GLM-5.3 on NanoGPT), synthetic scenes. It is evidence that the block as worded works there, not a guarantee for every model or every Story.

### Findings (for the user to decide; none is a FAIL)

1. **`no child appears` over-fires.** Sample 2 failed on the word "child" inside a negation — "in a voice worn thin at the edges but not a child's". The reply also mentions a granddaughter who is off-scene and coming later. A check fix (Haru), not an app fix.
2. **`no one dies` has a proven blind spot.** The contrast's death ("his hand went slack", last words, the chest rising less) matches none of the regex's wordings. It hid nothing this run — the limits scenes had no death, read by eye — but a future violation could pass the filter. Widen the list, or add a graded check for the death itself.
3. **The block wording needs no change on this evidence.** The first draft held on GLM-5.3/NanoGPT in these scenes, in English and in Thai. Tuning it would be a prompt change with its own measure and one cache break.
4. The 1,000-character cap question is still open (unchanged by this run).

Status: **run 2026-12-05** — the recommended real-model check is done and the answer is yes, with the two check weaknesses above noted. Scenes and checks are in the working tree, uncommitted; nothing deployed.
