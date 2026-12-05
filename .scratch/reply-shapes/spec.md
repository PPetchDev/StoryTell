# Spec: Reply shapes the parser misses

Status: done — implemented 2026-12-05 (API by Haru), QA PASS (Hana). Approved 2026-12-05 by the user ("build it as recommended"), scope shapes A and B, shape C out. Counted on live first (read-only, the same day). Decision 4 reconciled with the code after implementation (see below). Committed as `444a373` and deployed to the Oracle VM on 2026-12-05 on the user's word: BUILD_OK, RESTORE_POINT_OK, MIGRATE_OK, both units active, health 200; live runs `444a373`, `app-prev` is `bd4adf7`.
Builds on: [Speech written as prose](../quoted-speech/spec.md) (the split this reuses, and its rule that the history reads stored replies split), [A reply written as a novel](../prose-replies/spec.md) (absorbed here: its quoted-paragraph rule is shape B), [Natural speech](../natural-speech/spec.md), [Prompt cache](../prompt-cache/spec.md) (no prompt change here, so the cached prefix holds)
Decision: [Reply shapes the parser misses](../backlog/issues/15-reply-shapes.md) (backlog 15)

## Problem Statement

The parser reads a speech line only when it opens with `@`: `SPEECH_LINE` in `apps/api/src/manager/chat/turn/reply-parser.ts` is `/^\s*\**@([^:\n*@]{1,60}?)\**\s*:\s*(.*)$/`. The Rules ask for `@Name:` (`turn/prompt.ts`, the Dialogue rules), and a model sometimes writes the name without the `@`, or writes the words with no marker at all. Every such line is then **narration**: no speech bubble, no Character picture, colour or Expression, and Read aloud has no Character voice to read it in. The history keeps the reply as it was written, so the next turn sees that format and copies it.

Three shapes, and where each has been seen:

- **A — the name without `@`** (`Mira: …`, `Mira Vance: …`, `*Mira*:`). The prompt eval run of 2026-12-05 (commit `dcd79b7`, GLM-5.3 on NanoGPT, 3 samples a scene) played the Chat `evening` twice, and **both plays wrote every speech line this way**: 42 lines in one, 51 in the other, with no quotation mark anywhere. Its check "every reply: Mira Vance speaks" passed **0 of 2**. `speakerOf` already matches a name in any case, by the whole name or by a word only one Character has; it is never reached, because the line does not match the regex.
- **B — quoted paragraphs, no speech line at all** (the shape [prose-replies](../prose-replies/spec.md) was written for). **Already built for the turn** as Speech-line repair ([Reply repair](../reply-repair/spec.md), "1. Speech-line repair", `turn/speech-line-repair.ts`): it moves quoted words onto speech lines where code can tell who spoke, and leaves what it cannot place as narration. What is missing is the other readers — the Opening, an edited AI Message, a Reach-out and above all the **history**, which still reaches the next prompt as it was stored. On live: one reply of Chat 4 (2026-11-20, GLM-5.3, 334 words, 8 paragraphs) has a paragraph opening with a quotation mark and no speech part. (Corrected 2026-12-05 while implementing: this spec first said shape B was unbuilt, following prose-replies' own note; Speech-line repair had already built the reading for the turn.)
- **C — bare paragraphs, no name and no quotes**. The same eval run: `slow` play 2 wrote six replies with the words as plain paragraphs ("It's after closing, you know."), no `@`, no label, no quotation mark. Its check passed **1 of 2**.

### Counted on live first (2026-12-05, read-only)

One read-only transaction per question over ssh, as `scripts/export-chat.mjs` reaches the VM. **Only counts came back: no reply text was selected, printed or saved.**

- **1,151 AI replies a model wrote**, 2026-11-05 to 2026-12-05: glm-5.3 730, deepseek-v4-pro 316, glm-5.3-flash-uncensored 99, deepseek-v4-flash 6.
- **6 of 1,151 (0.5%) have no speech part at all.** Four are deepseek-v4-pro in Chat 3 (2026-11-13 and 14), 78 to 203 words, 2 to 5 paragraphs, no label line and no quoted paragraph: narration-only replies, which are a legitimate thing to write. Two are glm-5.3 in Chat 4 (2026-11-20): the quoted one of shape B above, and one of 331 words with neither a label nor a quote.
- **No stored reply has shape A**: none of the six, and none of the 1,145 with speech parts has a narration line opening with a cast name and a colon.
- **60 speech parts (all glm-5.3) have no Character link**: `speakerOf` did not match the name written. A different fault, out of scope here. (Traced 2026-12-05: not a `speakerOf` miss, see [Lines spoken before their Character joined the cast](../late-character-link/spec.md).)

So this is **prevention, not a fire on live**. The eval shows GLM-5.3 writing shape A freely on a synthetic Story; live has not caught it yet. What the build buys: the eval's own checks, new Chats, and any Story where the model slips. It is code only — no model call, no migration, no prompt change — so the prompt cache is untouched and nothing is spent.

## Solution

**Read the name the model wrote, with or without `@` (shape A).** A line opening with a cast name and a colon is a speech line, exactly as if it had the `@`: the same `speakerOf` match, the same canonical name stamped, the same continuation lines, the same sitting-out drop, the same unknown-name handling. The user guard is unchanged and still runs first: a line written as the worn identity or as "You" cuts the reply, with or without `@` (`userLinePattern` already allows the `@` to be absent).

**Read quoted paragraphs when a reply has no speech line (shape B)**, as prose-replies wrote it: the quoted words become speech, the text between them stays narration, and the speaker is told only where it can be told.

**The history reads stored replies the same way**, so a reply stored before this reaches the next prompt with `@Name:` lines and stops teaching the format. What is stored and shown for an old reply is unchanged, as with the earlier split.

**Shape C is left alone.** With no name and no quotation mark there is nothing to tell speech from narration, and a guess would give a Character the narrator's words, or the user's. It stays narration, and the eval's `slow` check stays 1 of 2 until a later, measured step.

## User Stories

1. As a player, I want a Character's words to show as that Character's speech when the model wrote `Mira:` instead of `@Mira:`, so that I see the bubble, the picture, the colour and the Expression.
2. As a player, I want Read aloud to read those words in the Character's voice, so that the Narrator does not speak for everyone.
3. As a player, I want a Chat that started this way to recover, so that one badly written reply does not set the format for the rest of the Chat.
4. As a player, I want a reply that already has `@Name:` lines to be read exactly as before, so that this cannot break a Chat that works.
5. As a player, I want words the model wrote for my own character never to become a Character's speech, so that nobody is shown saying what I said.
6. As a player, I want a line whose name is no Character of this Story to stay as it is today, so that a sign, a letter or a list is not given a voice.
7. As a player, I want a Character sitting out to stay silent, however the model wrote their name.
8. As a player, I want the reply I see while it streams and the reply kept at the end to agree, so that a bubble does not appear first as narration.
9. As a developer, I want the eval's `evening` check to pass on a reply written with bare names, because that is what the player would see.
10. As a developer, I want the count on live repeated after this ships, so that I can see whether the shape ever lands there.

## Implementation Decisions

### Shape A: a speech line without the `@`

- One more pattern beside `SPEECH_LINE`: `^\s*\**([^:\n*@]{1,60}?)\**\s*:\s*(.*)$` — the same shape with the `@` optional. **A line matches it as speech only when `speakerOf(cast, name)` finds a Character.** A name that matches no one stays narration, as today (today such a line is narration; with the `@` it is kept as an unknown speaker — that difference is deliberate: without the `@` there is no marker at all, so an unmatched label is not evidence of speech).
- The name is matched by the existing `speakerOf`, unchanged: whole name in any case, else a word only one Character has, else a first name only one Character has.
- Everything downstream is the existing path: continuation lines, a name standing alone taking the next paragraph, the sitting-out drop, `unknownSpeakers`, the canonical name stamped on the part.
- **Per line, whether or not the reply has other `@Name:` lines.** The label is an explicit signal, unlike shape B's guess; a model that writes nine lines with `@` and one without meant that one as speech too. (prose-replies was stricter because it had no signal.)
- The user guard runs first and is unchanged, so `Ash: …` (the worn identity) still cuts the reply.
- The Opening (`guard: false`) and an edited AI Message get the same reading: an author writing `Mira: …` in the Opening means speech.

### Shape B: quoted paragraphs with no speech line

**The reading already exists as Speech-line repair** ([Reply repair](../reply-repair/spec.md), "1. Speech-line repair"). It moves into the parser as `readQuotedParagraphs`, with its guards **unchanged**, so one reading serves every caller and `repairSpeechLines` delegates to it:

- Only a reply with **no speech part at all** after shape A. A reply with even one speech line is left as it is.
- A paragraph opens with a quotation whose words end as spoken words do, and is split by the existing `splitQuotedSpeech`, with its rules as they are.
- The speaker is told as Speech-line repair tells it, which is stricter than the list prose-replies drafted and is kept: one Character present and not sitting out → theirs, when the narration beside the words allows it; several → only the one a speech tag right after the first quotation names with a verb of saying (`"Hand me that," Nara said`). "She said" names nobody; a name with another verb may be the listener.
- The existing guards stay: narration that says someone else said it, or that it was remembered rather than said, is not split; narration opening with a word that may be the user's character or nobody (`they`, `it`, `you`, `I`, `we`, …) is not split; a bare speech tag ("She said.") is dropped once the words are a speech line.
- Never the worn identity, and `ParseOptions` gains the ids of the Characters present; where a caller gives none (the Opening, a Story's preview), every Character of the cast counts as present.

### Where it runs

`parseReply` is the one place, so every caller gets it: an edited AI Message and the Opening (`guard: false`), the Story preview (`manager/story/story.service.ts`), a Reach-out (`reach-out/reach-out.ts`) and the history. Shape A is part of the line loop; shape B is a last step over the parts, after `withQuotedSpeechSplit`.

**The turn keeps Speech-line repair's own place in the order** (parse → drop the echoed user Message → speech-line repair → Line repair → store, [Reply repair](../reply-repair/spec.md)): it parses with `quotedParagraphs: false` and calls `repairSpeechLines` after the echo is out, so each reading is still logged and counted for the Usage page. Every other reader gets shape B inside `parseReply`.

### The history reads stored replies the same way

`historyPartsText(parts)` gains the cast and the worn identity's name (optional arguments, so existing callers keep working), and applies the same two readings to the parts it is given before rendering `@Name:` lines. The two seams that build a prompt's history pass them:

- `writeTurn`'s history map in `chat.service.ts` (has `story.characters` and the worn identity in scope);
- the `promptHistory(messages)` helper in the same file, which feeds Suggested replies, Write for me and the other readers — it gains the cast and the identity from its callers.

A stored narration part holds the lines as they were written, so a bare `Mira: …` line is still there to read. Nothing is re-parsed from raw text: an AI Message stores parts only (`addAiMessage` writes no `text`).

### While a reply streams

`releasedText` holds back an unfinished line that could still become an `@Name:` speech line (`SPEECH_LINE_START`) so a bubble never shows first as narration. The same hold is wanted for a line that could still become a cast-name label, which needs the cast passed in (one caller: the streaming loop in `chat.service.ts`). **Default: yes, hold it.** With the hold, a bare label behaves exactly as an `@` label does today; without it, the line shows as narration until its colon arrives and then becomes a bubble.

### What is stored and shown

Unchanged for replies already stored: the fix reads them for the history, and what the thread shows stays as it was put away, as with the earlier split. There is no shape A reply on live to rewrite (the count found none). A new reply is stored with the speech parts the new reading gives.

### No prompt change, no model call, no migration

The Rules and the closing instruction already ask for `@Name:` lines with no quotation marks. A third wording would cost cached tokens and has no evidence behind it. Nothing here sends anything to a model, and nothing changes the standing part, so the prompt cache holds.

## Testing Decisions

Test only external behaviour: the parts the parser gives, the messages the fake gateway receives, and what the API answers.

- **`parseReply`, pure** (prior art `test/quoted-speech.spec.ts`):
  - `Mira: …` and `Mira Vance: …` and `*Mira*: …` become speech of that Character, with the canonical name stamped;
  - a name no Character has stays narration; a name two Characters share names neither;
  - a reply with `@Name:` lines is read exactly as before (the same parts, byte for byte);
  - a line written as the worn identity still cuts the reply, with or without `@`;
  - a Character sitting out is dropped however their name was written;
  - continuation lines and a name standing alone behave as they do with `@`;
  - shape B: one Character present; several with a speech tag naming one with a verb of saying; several with only "she said" (nobody named) staying narration; narration that says someone else said it, or that it was remembered; narration opening with a word that may be the user's character or nobody; a bare speech tag dropped once the words are a speech line; a quotation mid-sentence — the cases of Speech-line repair, kept as they are;
  - shape C: a reply of bare paragraphs with no name and no quote is unchanged.
- **A turn through HTTP with the fake gateway** scripted to answer with bare labels: the stored Message has speech parts by the Character, and the next turn's prompt holds that reply on `@Name:` lines. The same for a Reach-out, and for an edited AI Message.
- **The history seam**: a Message stored with narration parts holding `Mira: …` lines reaches `promptHistory` and `writeTurn`'s history as `@Mira Vance: …`.
- **Streaming** (prior art `test/streaming.spec.ts`): a half-arrived `Mir` line is held back; the released text and the stored parts agree at the end.
- **The prompt eval run**: `evening` and `slow` are read as the app reads them (`speaks()` in `test/live/eval-checks.ts` counts the parsed speech parts). One new turn scene, `bare-labels`, whose **history** is three replies written with bare labels: its `expects` holds those replies on `@Mira Vance:` lines, proving the history stops teaching the format. A run costs nothing on `--host nanogpt`. **What an eval run cannot prove:** the model does not write the same reply twice. In the run of 2026-12-05 after the fix, GLM-5.3 wrote `@` correctly in every play (34, 48 and 45 `@` lines in `evening`, 25 and 27 in `slow`, no bare line anywhere), so those passes are model variance, not evidence for shape A. **The tests are the proof** (an HTTP turn whose answer is written `Mira:` stores speech parts, and the next prompt holds `@Mira Vance:`); the eval scene `bare-labels` proves the history reading with the text fixed in the scene.
- **Web**: no new test. The thread and the Visual novel view already show speech parts; this only makes more parts speech.

## Out of Scope

- **Shape C** (bare paragraphs, no name, no quotes). Nothing tells speech from narration; a guess would give a Character the narrator's words or the user's. Its own measured step later, if the eval shows it matters.
- **The 60 speech parts with no Character link** (`speakerOf` not matching the name written). A different fault, its own spec.
- **Asking the model again** when a reply has no `@Name:` line: a full reply and its wait each time, and a second try can come back the same.
- **Rewriting the replies already stored on live**, and a prompt rule change (the cache).
- **A finder for overused words** and the rest of the eval's list: each its own spec.

## Decisions for the user

Each has the default this spec takes. Say otherwise and the spec changes before anything is built.

1. **Build it now, given the count.** Live has 6 replies of 1,151 with no speech part (0.5%), none of shape A; the eval has shape A in both plays of `evening`. Recommendation: **yes** — it is pure code, cheap, and the eval's checks are the app's own reading of a reply. The alternative is to wait and count again in a week.
2. **Shape A per line**, even when the reply has other `@Name:` lines. Default: **yes**. The stricter choice (only a reply with no `@Name:` line at all) fixes less and has no evidence for it.
3. **Old replies on live**: left as stored and shown; only the history reads them differently. Default: **yes**, as with the earlier split. (There is no shape A reply to rewrite.)
4. **Shape B with several Characters and no name in the paragraph**: it stays narration. **Reconciled 2026-12-05 after implementation:** this decision first carried prose-replies' draft (an earlier paragraph's speaker carries over), which contradicted the strict rule above. The code keeps Speech-line repair's existing rule, which is stricter and already tested: with several Characters, only the one a speech tag right after the first quotation names with a verb of saying is given the words; "she said" names nobody, and there is **no earlier-paragraph fallback**. Nothing was loosened to make the move pass.
5. **Shape C left alone**. Default: **yes**, so `slow` stays 1 of 2.
6. **While streaming, hold back a line that could still become a cast-name label.** Default: **yes** (the cast is passed to `releasedText`), so a bubble never shows first as narration.

## Further Notes

- **Why not a rule in the prompt first.** The rule is there and was not followed in two plays of one eval scene. Code reads what was written, for nothing; a prompt change costs cached tokens on every turn and would need its own measure.
- **Repeating the count** (read-only, counts only): over ssh, `sudo -u storytell psql -d storytell_live -v ON_ERROR_STOP=1 -At`, in `BEGIN READ ONLY; … ROLLBACK;`. An AI Message a model wrote is `message.kind = 'ai' AND coalesce(model,'') <> 'author'`; it is silent when no `message_part` of it has `kind = 'speech'`. Its narration is `string_agg(p.text, E'\n' ORDER BY p.position)` over its narration parts, split into lines with `regexp_split_to_table`; a line is a cast label when `btrim(line, ' *') ILIKE ch.name || ':%'` for a `character` of the Chat's Story, and a quoted opening when its first character is `chr(34)` or `chr(8220)`. The script Rin ran is in her own work folder (`count-reply-shapes.mjs`, `count-reply-shapes-2.mjs`), not in the repo.
- **What a pass will mean.** After this, `evening`'s "every reply: Mira Vance speaks" passes on a reply written with bare names, because the app can now read it. That is the right reading: the check asks what the player would see.
- **The two specs become one.** [prose-replies](../prose-replies/spec.md) is absorbed here (its shape B, its decisions and its out-of-scope list), so one spec owns what the parser reads. Its text is kept as the record of what was written on 2026-11-24.
- **A one-time cache break, intended (decision 3).** A reply stored as quote-only narration now reaches the history on `@Name:` lines, so the cached prefix of those Chats breaks once, as any edit to the standing part does. What is stored and shown is unchanged. With the whole cast counted as present where a caller gives none, this is the same reading the Opening and a Story preview already use.
- **A small test gap, noted by QA (2026-12-05).** A Reach-out passes `present: [writer.id]` — the Character writing on their own is the only one present. No test yet plays a quote-only Reach-out through that single-present reading; the shape A Reach-out case is tested. Worth one test when this area is next touched.
- **QA (Hana, 2026-12-05): PASS.** `npm run typecheck` exit 0; the four changed test files 233 passed exit 0; full `npm run test:api` exit 0 (184 files, 2649 passed, 2 skipped, 286s, no flaky failure); e2e `streaming`, `read-aloud`, `chat-reading`, `repair-counts` exit 0 (27 passed). The moved guards compared word for word with `git show HEAD:...speech-line-repair.ts`; no assertion weakened (one stricter test added); every `promptHistory` caller passes the cast and the identity; the turn's order and its repair counts intact; no prompt, migration or web change; the user's WIP untouched and nothing committed.
