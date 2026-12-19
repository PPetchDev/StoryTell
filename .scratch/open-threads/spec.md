# Spec: Loose ends (Open threads)

Status: built, QA PASS 2026-12-19 (Hana: typecheck, API 3123 passed, e2e 566 passed). Not committed, not deployed; going live needs the owner order and a production migration. Spec: .scratch/open-threads/spec.md; Backlog 07.
Builds on: [Spec: People met](../people-met/spec.md) (a detail record per Chat, the Judge extracts and the code decides, a sheet from the Scene strip, the user's own record has no Message), [Spec: Items](../story-items/spec.md), [Spec: Bonds keep what is still open](../open-matters-in-bonds/spec.md) (matters between two people stay in the Bond), [Backlog 07](../backlog/issues/07-open-threads.md).

## Problem Statement

A story makes promises the player expects to see paid off: "I'll bring you the key by the festival", a plan to cross the ford at dawn, a question Nara asked and the user never answered. A few turns later the Narrator has forgotten them, or the plan quietly changes.

What exists does not hold them:

- **Bonds** keep what is open between a Character and the user (a grievance, a debt, an unkept promise, a Belief) in the Bond's description. They do not cover a plan that belongs to no Bond, a question nobody answered, or a promise between two Characters outside the user's sight.
- **Memories** may say "the user promised Nara the key", but a Memory is found only when it is close in meaning to the moment, and nothing says whether it was kept.
- **Established facts** are canon (numbers, dates, names, ties), not things still to happen.
- **Items, People met** track things and people, not what is owed or planned.

## Solution

A Chat keeps a short list of its **Loose ends**: each one line ("the user promised Nara the key by the festival", "plan: cross the ford at dawn", "Bram asked who sent the letter; unanswered") with a state: **open**, **kept** or **broken**. The Judge adds one when the story makes it, and moves it to kept or broken only when an event in the Chat settles it (as the Bond rule already says: time and friendly turns settle nothing). The Narrator reads the open ones every turn. The user sees all of them in a sheet from the Scene strip and can add, correct, mark or delete one.

A Loose end is never a Character, a Bond, a Memory or a Scene's move-on condition. It does not move the Scene on by itself.

(Name: the backlog says "threads", but CONTEXT.md lists "thread" under _Avoid_ for Chat, so this spec says **Loose end**. Needs the user's word.)

## User Stories

1. As a player, I want a promise I made to stay on the list until I keep or break it, so that it carries weight.
2. As a player, I want a plan the story made to be remembered, so that the Narrator does not drop or silently change it.
3. As a player, I want a question a Character asked and I left unanswered to be kept, so that it comes back.
4. As a player, I want a Loose end to close only on an event in the Chat, so that time does not erase it.
5. As a player, I want to see open, kept and broken ones, so that I can tell what the story still owes.
6. As a player, I want to add, edit, mark kept or broken, reopen, and delete one, and my change stays when a reply is taken back.
7. As a player, I want Again, an edit, a Reset and a Branch to treat the list like everything else the story changed.
8. As an author, I want a Bond's own open matter (a grudge, a debt between two) to stay in the Bond, so that one matter has one home.
9. As the owner, I want no new model call, so that a Chat costs what it did.

## Implementation Decisions

### Who owns a matter

- **Bond owns** a grievance, a debt and a Belief between two people, and a promise one of them holds against the other (existing spec; unchanged).
- **Loose ends own** what is not a standing between two people: a plan, a question nobody answered, a promise or errand made to a person outside the cast, a thing the story set up to happen ("the festival is in three days").
- A promise between the user and a Character stays in the Bond. The rule tells the Judge to list only what the Bond would not hold. (Open question 1.)

### The Judge adds and settles them, in the call it already makes

- **The field is named in the system message's reply shape**: `"loose":[{"text":"...","state":"open|kept|broken","cause":"..."}]`, with the other detail shapes (a field asked for only in the user message is not returned on DeepSeek V4 Flash).
- **The system message stays byte-identical**; the section `# Loose ends` goes in the closing user message after `# People met`: the open ones as they stand, one line each, then the rule.
- **The rule** asks for: a new one when the latest exchange makes a promise, plan or unanswered question; a change to kept or broken only when an event in that exchange settles it, with the event in `cause`. Never a feeling (Bond), a fact (Established fact), a guess, a Scene's goal, or something only imagined.
- **The code decides** (`applyLoose`, pure): names matched loosely by the text's opening words; the same state again is no change; at most `LOOSE_PER_TURN` (3) changes a judgement; a new one past `LOOSE_MAX` (30 open) is dropped and logged; text at most 120 characters; **a Loose end the user deleted stays deleted** unless the user's own words in that exchange raise it again, as for People met.
- **Token cap** rises by 120 for the answer (`LOOSE_EXTRA_TOKENS`).

### The record

- **A detail record** (`detail_change`, new kind `loose_end`), as an Item is. `value` is JSON `{"text", "state", "cause"}`; `{"text", "removed": true}` is the user deleting one. The newest record of a text wins.
- Recorded against the judged Message, so Regenerate, an edit or another Reply version takes the change back with the reply; Reset clears them; a Branch copies them. The user's own change has `message_id` NULL: no rewind takes it away.
- **One migration** adds `loose_end` to the kind check, rebuilt from the constraint as it stands (like People met). No new table.

### The Narrator

- The closing user message, in its trailing blocks right after `# People met`, under `# Loose ends`: the open ones, one line each (at most 15, `LOOSE_IN_PROMPT`), then one sentence: keep these in mind and pay them off when the story allows; never close one yourself. Kept and broken ones are not sent. Not the system message (it would make the next turn uncached).
- The Story so far trigger reserves the block's room. Suggested replies and Write for me read it as they read the Items.

### The API

- `PUT /api/stories/:storyId/chats/:chatId/loose-ends` with `{ text, state?, remove? }`: adds, changes the state, or deletes. Writing what is already there writes nothing. Errors with the next free codes in `docs/error-codes.md`: empty text; a new one when 30 are open.
- The Chat response carries `looseEnds: [{ text, state, cause, byUser }]`, in the order first recorded.

### The screen (apps/web, for Airi)

- The opened Scene strip gets a "Loose ends" row under "People met", with the count ("Loose ends · 2 open", or "none yet"). It opens a sheet: open ones first, then kept, then broken; each with a state control (Open / Kept / Broken), Edit, Delete; "Add a loose end". Phone size first; each one is one item for a screen reader.

### CONTEXT.md

- New term **Loose end**: a promise, plan or unanswered question of one Chat that belongs to no Bond, open until an event in the Chat keeps or breaks it. _Avoid_: thread, quest, to-do, open thread.

## Testing Decisions

- **API, pure** (`test/loose-ends.spec.ts`): state from records (newest wins, user delete, `byUser`); reading the Judge's answer loosely; `applyLoose` (new, state change, same again, caps, length, deleted by the user); the Judge's section and shape (system message byte-identical; the golden fixture untouched); the Narrator block (open only, 15-line cap, place after `# People met`).
- **API, HTTP with the fake gateway**: a judged reply adds one; Regenerate takes it back; Reset clears; a Branch copies; the user's add, state change and delete, and their survival over a rewind; the Chat response; error codes. **Migration** up and down.
- **Browser** (`apps/web/e2e/loose-ends.spec.ts`, phone size): the row, the sheet, add, mark kept, reopen, delete, reload.
- **Model check before shipping, free on NanoGPT** (the Judge's background model, made-up bookshop scenes, 5 samples a scene, read by eye): a made promise is added 5 of 5; a plan is added; a warm turn that settles nothing closes none (0 of 5 closed); a real event (the key delivered) marks kept 4 of 5; a Bond matter (a grudge) is not listed (wrong adds 0 of 15). Then a turn scene: with the list sent, the reply pays off or keeps the plan at least 4 of 5.

## Out of Scope

- Moving a Scene on from a Loose end; Scene gates stay as they are.
- Loose ends shared by all Chats of a Story, the Recap, the Diary, the Memory graph.
- Reminders or push alerts about an open Loose end.

## Further Notes

### Open questions for the user

1. **Bond overlap:** list a promise between the user and a Character here too, or only in the Bond? Recommendation: only in the Bond; Loose ends are for what no Bond holds.
2. **Name:** "Loose ends" (CONTEXT.md avoids "thread")? Recommendation: yes.
3. **Kept and broken:** keep them on the list (greyed) or remove them once closed? Recommendation: keep, so the user sees what was paid off; the Narrator sees only open ones.
4. **Caps:** 30 open, 15 sent a turn? Recommendation: yes.
5. **Order of work:** build after People met is on the main branch, since both touch the Judge's shape and the closing message. Recommendation: yes; they share the Owner-WIP files `chat.service.ts` and `turn/prompt.ts`.

### Risks

- The Judge may list every line anyone says "later" about. The cap, the 15-line block and the rule (a promise, plan or unanswered question only) bound the cost.
- A promise settled off-screen is never closed; the user's own state control is the fix.
- Overlap with a Bond's description if the Judge writes the same matter in both; the model check counts it as a wrong add.
