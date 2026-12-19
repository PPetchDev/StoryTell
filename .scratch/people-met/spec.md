# Spec: People met

Status: built, QA PASS 2026-12-19 (Hana: typecheck, API 3123 passed, e2e 566 passed). Not committed, not deployed; going live needs the owner order and a production migration. Backlog 08.
Builds on: [Spec: Items](../story-items/spec.md) (a detail record per Chat, the Judge extracts and the code decides, a sheet from the Scene strip, the user's own record has no Message), [Spec: Story quality](../story-quality/spec.md) (Established facts; a field the Judge returns is named in the system message's reply shape), [Spec: Prompt cache](../prompt-cache/spec.md) (what changes goes in the closing user message), [Backlog 08](../backlog/issues/08-people-met.md).

## Problem Statement

The Narrator makes up people who are not in the cast: an innkeeper, a guard captain, a ferryman, a rival's sister. Once named, the story treats them as real. Nothing in a Chat keeps them, so a few turns later the innkeeper Bertram is called Bernard, the guard captain becomes a sergeant, or the ferryman the user paid is met again as a stranger.

What exists does not hold them:

- **Established facts** are canon numbers, ages, dates, names and ties, capped at 40, one line a topic. A fact can say "the innkeeper's name: Bertram", but it is not a list of people, and the Judge is asked only for checkable facts, never who someone is.
- **Memories** may say "Bertram the innkeeper lent {user} a horse", but a Memory reaches a turn only when it is close in meaning to the moment, and it is known only by the Characters who saw it.
- **Lore** is the author's, shared by every Chat; a person the Narrator made up in one Chat is not in it.
- **The Story so far** keeps events, and covers only the oldest Messages.

## Solution

A Chat keeps a short list of its **People met**: each a name and one line on who they are ("innkeeper of the Grey Stag in Velmar; lent {user} a horse"). The Judge adds a person the first time the story names them, and changes the line when the story changes who they are. The Narrator reads the list every turn, so names and roles stay the same. The user sees the list in a sheet from the Scene strip and can add, correct or delete a person.

A person met is never a Character: they have no card, no Bond, no Arc, no Secrets, no voice, no Expressions and no Diary. Making one into a Character is out of scope here.

## User Stories

1. As a player, I want a person the story named to keep their name, so that the innkeeper I met is the same innkeeper three scenes later.
2. As a player, I want a person to keep their role and what they did with me, so that the guard captain who let me through still knows me.
3. As a player, I want the list to change when the story shows someone is not who they seemed, so that a revealed spy stays revealed.
4. As a player, I want to see who I have met in this Chat, so that I can remember them myself.
5. As a player, I want to correct a name or a line, add someone, or delete someone, so that a mistake does not stick; and my change stays when a reply is taken back.
6. As a player, I want Again, an edit, a Reset and a Branch to treat the list like everything else the story changed, so that taking a reply back takes its new person back.
7. As a player, I want the cast's Characters, my own Role and nameless crowds never to appear in the list, so that it stays a list of people I met.
8. As an author, I want the people I wrote in Lore to stay mine, so that a Chat does not copy them into its own list.
9. As the owner, I want no new model call, so that a Chat costs what it did.

## Implementation Decisions

### Who owns a person

- **People met owns who a person outside the cast is:** their name and one line on their role, where they belong, and what they are to the user or the cast.
- **Established facts keep the checkable facts about anyone**, as now: a person met's age, how long ago they did something, a debt in coins. The Facts rule's "a name" becomes "a name of a place or thing"; the name of a person outside the cast goes to # People met instead. This is the one change to the Facts rule.
- **Not a person met:** a Character of the cast (also one sitting out), the user's Role or worn identity, a person a Lore entry of the Story or its Lore sets names (matched loosely by the entry's name), a nameless person ("a guard", "the old woman"), a crowd or a group ("the Order"), and a Persona's own people. The code checks the cast, the identity and the Lore names; the rule tells the Judge the rest.
- **Secrets stay where they are.** A Character's Secret about a person met never goes in the line; the Judge's Secret rules apply.

### The Judge adds them, in the call it already makes

- **The field is named in the system message's reply shape**: `"people":[{"name":"...","who":"..."}]`, added with the other detail shapes. On DeepSeek V4 Flash a field asked for only in the user message is not returned (story-quality spec).
- **The system message stays byte-identical** from call to call: the shape is added whenever the section is sent, and the section is sent on every judgement, with "(none yet)" for a Chat with no one.
- **The section** `# People met` goes in the closing user message after `# Items`: the people as they stand, one line each, then the rule.
- **The rule** asks for:
  - a person the latest exchange names for the first time who is not in the cast or the list, with who they are as the story showed it;
  - a listed person whose role or tie the latest exchange changes in fact (found out to be a spy, married, dead), with the whole line again.
  - Never a person only imagined, a nameless one, a crowd, a Character of the cast, the user; never a feeling (a Bond), never a guess. Write the line from what the story said, in at most one sentence.
- **The code decides** (`applyPeople`, pure):
  - Names are matched loosely (case, punctuation, a leading title such as "Captain" or "Old" aside); a listed name keeps its first wording.
  - A cast name, the identity's name or a Lore entry's name is dropped and logged.
  - **A person the user deleted stays deleted**: the Judge's new record of them is taken only when the user's own words in that exchange name them (`saidByUser`, from facts), as for Items.
  - The same line again is no change. At most `PEOPLE_PER_TURN` (3) changes a judgement; a new person past `PEOPLE_MAX` (40) is dropped and logged.
  - A name is at most 60 characters, a line 120.
- **Its token cap** rises by 120 for the answer (`PEOPLE_EXTRA_TOKENS`).

### The record

- **A person met is a detail record** (`detail_change`, new kind `person`), as an Item is. Its `value` is JSON `{"name", "who"}`; `{"name", "removed": true}` is the user deleting them. The newest record of a name wins.
- Recorded against the judged Message, so Regenerate, an edit or another Reply version takes the change back with the reply; Reset clears them; a Branch copies them (`branch.service.ts` copies every detail record). No code of their own for any of these.
- The user's own change is a record with no Message (`message_id` NULL): no rewind takes it away.
- **One migration** (`<timestamp>-PeopleMet`) adds `person` to the kind check. Like Items it rebuilds the check from the constraint as it stands, so a kind another branch adds is never undone. No new table, no new column.

### The Narrator

- **Where:** the closing user message, in its trailing blocks, right after `# Items` and before "Where things stand", under `# People met`. Not the system message: a new person would make the next turn uncached.
- **Short:** one line a person (`- Bertram: innkeeper of the Grey Stag in Velmar; lent {user} a horse`), `{user}` written as the worn identity's name, then one sentence: keep each name and role as listed; a person not listed may still be made up.
- **At most 20 lines** (`PEOPLE_IN_PROMPT`): everyone named in the latest exchange or the user's message first, then the most recently added or changed. About 500 tokens at most.
- The Story so far trigger reserves the block's room, as it does the Items'.
- Suggested replies and Write for me read it as they read the Items.

### The API

- **`PUT /api/stories/:storyId/chats/:chatId/people`** with `{ name, who }` sets the user's own person: adds them when no listed name matches, otherwise changes the line. With `{ name, remove: true }` it deletes them. Writing what is already there writes nothing.
- Errors, with the next free codes in `docs/error-codes.md`: a name with no letters or digits; a new person when 40 are listed; a cast Character's or the user's name.
- **The Chat response** carries `people: [{ name, who, byUser }]`, in the order first recorded. A new field, so Airi's side reads it; nothing else in the shape changes.

### The screen (apps/web, for Airi)

- **The Scene strip**, opened, has a "People met" row under "Items", with the count ("People met · 3", or "none yet"). It opens the People met sheet.
- **The sheet**: a line on what the list is, the people (name, then the line), then "Add a person". Edit opens one in place (name, who they are); Save, Delete, Cancel. Escape leaves the edit, not the sheet. Errors show under the form that caused them.
- Phone size first; a screen reader hears each person as one item.

### CONTEXT.md

- New term **Person met**: a named person the story made up who is not in the cast, kept for one Chat with one line on who they are; the Narrator keeps their name and role. _Avoid_: NPC, side character, extra.
- **Established fact** says names of places and things, and points to Person met for people.

## Testing Decisions

- A good test checks what the Judge is asked and what the code then keeps, through the Judge's own prompt builder and parser, and what the Narrator is sent, through the turn prompt builder.
- **API, pure** (`test/people-met.spec.ts`): the state from records (newest wins, loose names, the user's delete, `byUser`); reading the Judge's answer loosely; `applyPeople` (new, changed line, unchanged, cast name, identity name, Lore name, deleted by the user, caps, length); the Judge's section and shape (system message byte-identical with and without people, with Expressions and Items; the golden fixture `prompts-before-expressions.json` untouched); the Facts rule's one changed phrase; the Narrator's block, its 20-line cap and its place after `# Items` in a built turn prompt.
- **API, HTTP with the fake gateway**: a judged reply adds a person; Regenerate takes them back; Reset clears; a Branch copies; the user's add, change and delete, and their survival over a rewind; the Chat response; the error codes.
- **Migration**: up and down on an empty database and on one with Items records.
- **Browser** (`apps/web/e2e/people-met.spec.ts`, phone size): the row, the sheet, add, edit, delete, reload.
- **Model check before shipping, free on NanoGPT** (the Judge's background model, made-up bookshop-style scenes, 5 samples a scene, read by eye): a person named for the first time is added; a Character of the cast is not; a nameless guard is not; a Lore name is not; a revealed role changes the line; a quiet turn adds no one. Then a turn scene: with the list sent, the reply keeps the name and role (Bertram stays Bertram) where it did not without it. Pass: added 5 of 5, wrong adds 0 of 15, the turn keeps the name at least 4 of 5.

## Out of Scope

- Making a person met into a Character of the cast, or into a Lore entry of the Story.
- Bonds, Arcs, Beliefs, Expressions, voices or pictures for a person met.
- People met shown in the Memory graph, the Recap or a Diary.
- A list shared by all the Story's Chats.
- People the author wrote in Lore (they stay Lore).

## Further Notes

### Open questions for the user

1. **Who owns a person's name:** People met (this spec, and the Facts rule stops taking people's names) or both? Recommendation: People met alone, so one name has one home.
2. **Caps:** 40 people a Chat and 20 sent a turn? Recommendation: yes; a long Chat on live has not been counted for how many people it names, which a read-only count of live Chats can tell before building.
3. **The dead and the gone:** keep them listed with the line saying so ("died at the ford"), or mark them apart like gone Items? Recommendation: in the line, no mark, so the list stays one shape.
4. **The screen:** a row in the Scene strip like Items, or a tab in the Memories sheet? Recommendation: the Scene strip, next to Items.
5. **Lore names:** skip a person a Lore entry names (this spec), or list them too when the Chat changes who they are? Recommendation: skip; Lore is the author's.

### Risks

- The Judge may add every name a reply drops in passing. The rule asks for people the story names as met or as part of the Chat's world; the cap and the 20-line block bound the cost if it over-adds.
- One name for two people, or one person called two names: loose matching merges the first and cannot see the second. The user's edit is the fix.
- A Thai name and an English one for the same person are not matched.
