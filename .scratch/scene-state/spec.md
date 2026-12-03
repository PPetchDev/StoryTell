Status: done

# Spec: Scene state (Conditions, and what the Scene note and the Reply check are shown)

Builds on: [Characters think first](../characters-think-first/spec.md) (the Scene note and the Reply check), [Place, Weather and Outfits](../info-box/spec.md) (detail records and the Scene strip), [Items](../story-items/spec.md), [Story quality](../story-quality/spec.md) (Established facts; the Judge extracts, the code decides), [Growing cards](../growing-cards/spec.md) (Now notes; a user's own record has no Message), [Prompt cache](../prompt-cache/spec.md) (what changes goes in the closing user message).

## Problem Statement

Characters still break plain common sense about the state of the moment. The audit of 48 live replies (2026-12-03) found about one reply in eight wrong, most often a contradiction of what the story had set up or a Character ignoring an injury or the dark.

Most of the story's state is already kept for each Chat: the Place, the Time of day, the Weather, each Outfit, the Items and who holds them, the Established facts, each Character's Now note and Goal. Two gaps remain.

1. **Nothing keeps how someone is right now.** A twisted ankle, exhaustion, being soaked, drunk, bound, blindfolded or asleep lasts from a few minutes to a few days. It is not clothing (an Outfit), not a lasting change to someone's life (a Now note), and not a canon number or name (an Established fact). Today it lives only in the replies, so once those scroll out of what a call reads, the story forgets it: the Character with the twisted ankle runs up the stairs.
2. **The Scene note and the Reply check see only the latest story.** Each reads about 4,000 tokens of the recent replies, and neither is shown the state the Chat keeps. A reply that has the user holding a ring they gave away thirty turns ago passes the check, because the giving is no longer in what the check reads.

## Solution

1. **Conditions.** A Chat keeps, for the user and for each Character, at most one **Condition**: a short phrase of how they are right now in body or senses ("left ankle twisted, cannot run", "soaked and shivering", "drunk", "hands bound"). There is none until the story shows one.
   - The Judge records it, changes it, and clears it when it passes, as it does a Goal.
   - The Narrator reads it every turn.
   - The user sees it in the Scene strip beside the Outfit, and can change or clear it.
2. **Shown the state.** The Scene note and the Reply check are each given what the Chat keeps for the people present and the moment:
   - the Place, the Time of day and the Weather;
   - each person's Outfit and Condition;
   - the Items, and who holds them;
   - the Established facts.
   The Scene note keeps to what still holds now. The Reply check treats a reply that contradicts this state as a fault (`ignored_state` or `contradiction`).

## User Stories

1. As a player, I want a Character with a twisted ankle to keep limping until the story says it healed, so that the story does not forget an injury after a few replies.
2. As a player, I want my own character's state remembered too (soaked, exhausted, tied up), so that Characters react to how I am.
3. As a player, I want a Condition to clear when the story ends it (dried off by the fire, slept it off), so that no one stays drunk for days.
4. As a player, I want to see each Condition in the Scene strip beside the Outfit, so that I know what the Narrator holds to be true.
5. As a player, I want to correct or clear a Condition the Judge got wrong, so that one misreading does not shape every later reply.
6. As a player, I want my own correction to survive an Again on the reply after it, so that I do not have to make it twice.
7. As a player, I want Again, an edit, or another Reply version to take back the Condition changes of the reply it undoes, so that a discarded reply leaves nothing behind.
8. As a player, I want Reset to clear Conditions, and a Branch to carry them as they stood at its Message (with my own edits, which belong to no Message, as Items' do), so that they behave like the rest of the Chat's state.
9. As a player, I want the Reply check to catch a reply that contradicts the Items, the Outfits, the Established facts or the Conditions, even when the scene that set them is long past, so that old facts stay true.
10. As a player, I want the Scene note to remember what the Chat already keeps rather than guess it from the latest replies, so that the note is right in a long Chat.
11. As a player on a 360px phone, I want the Condition to fit in the Scene strip down to 320px, so that nothing overflows.
12. As a player, I want an Epilogue years later not to carry a sprained ankle from the night of the ending, so that the Epilogue reads true.
13. As the owner, I want the Judge's Condition answers to cost nothing extra, as one more field in a call it already makes, so that the turn's cost does not grow.
14. As the owner, I want the logs of the Reply check to show which kept state a fault contradicted, so that I can judge on live whether showing the state helps.

## Implementation Decisions

### Conditions

- **A Condition is a detail record** of a new kind `condition`. Its value is the phrase, and an empty value clears it.
  - A Character's Condition carries their Character id. The user's carries none, as a Place or Weather record does: the kind alone tells it apart.
  - The ledger then takes a Judge's change back with the reply that made it. Reset clears every Condition, and a Branch copies them, with no code of their own.
  - One migration adds `condition` to the kind check. As the Items and Now-note migrations did, it rebuilds the check from the constraint as it stands.
- **What counts.** A Condition is how someone's body or senses are, right now, in a way that limits or changes what they can do or notice. It lasts from minutes to days. It is never:
  - a feeling or a mood (Bonds and Expressions carry those);
  - clothing (the Outfit);
  - a lasting change to someone's life, such as a scar for good, a new title or a marriage (the Now note);
  - a canon number or name (an Established fact).
  It is at most 120 characters.
- **The Judge keeps them.** Its details section, sent after the exchange as for Goals and Now notes, lists each Condition as it stands, or "none". It asks for `"conditions": [{"who": "Name" | "{user}", "condition": "..."}]` whenever the latest exchange begins, changes or ends one. The system message's reply shape names the field on every judgement, so the system message never changes from call to call.
  - **The Judge extracts; the code decides.** A Condition is taken only for the user or a Character of the cast who is not sitting out, as a Now note is: an injury still holds for someone who stepped out of the room. It is matched to a name loosely, and an unknown name is dropped. At most three changes are taken in a turn.
  - **Age.** A Condition noted 20 or more Messages ago is shown to the Judge with its age, as an old Place is, so that the Judge looks again at whether it still holds.
- **The user's own edit** is a detail record with no Message, as a Now-note edit is. No rewind of a Message takes it away, and it is current until the Judge changes that Condition again.
- **The Narrator reads them** in the closing user message's trailing blocks, right after the Items, under `# Conditions`. It is told that each limits what that person can do or notice until the story ends it. Without any Condition, the prompt is byte for byte what it was.
- **Never on an Epilogue.** The Epilogue's prompt leaves Conditions out, because an Epilogue may run weeks or years past the ending.
- **The Scene strip**, opened, shows a line per Condition under the Outfits, the user's as "You", in the same small style. A "Conditions" row under it, like the Items row, opens a Conditions sheet: a field for the user and for each Character, with Save and Clear. (The Outfits have no edit sheet to share, and the strip's lines sit inside its own toggle button, so they cannot be buttons themselves.)

### What the Scene note and the Reply check are shown

- Both prompt inputs gain one **kept-state block**, built by one shared pure function from what the Chat manager already gathers for the turn:
  - the Place, the Time of day and the Weather;
  - the Outfit and Condition of each person in the cast who has one, and the user's;
  - the Items with their holders, and the gone ones with how they ended, so a burned letter does not come back;
  - the Established facts.
  The block is capped at about 800 tokens; past that the oldest facts are dropped first, then the oldest Items. The moment, the Conditions and the Outfits always stay. With nothing kept, the block is absent and both prompts are as before.
- **The Scene note** is told the block is what the Chat records as true. It still writes at most five lines of what still holds right now, and may repeat any of it that bears on this moment.
- **The Reply check** is told that a reply which contradicts the block, and is not explained by the user's turn, is a fault: `ignored_state` for a Condition, the dark or the Place, and `contradiction` for an Item, an Outfit or a fact. A fault's `why` names what the block says. The fault kinds, the rewrite and the timeouts are unchanged.
- **Logs.** The Reply check's log line keeps its form. A fault's `why` already carries what was contradicted.

### Cost

- Conditions add one field to the Judge's existing call.
- The kept-state block adds at most about 800 input tokens to each Scene-note and Reply-check call. Both run on the play model on the NanoGPT subscription.
- No new call is made.

## Testing Decisions

A good test checks what a caller can see: a prompt's text, a reader's result, or what the HTTP API returns and what the fake gateway was asked. It never checks how the code is arranged inside. The tests sit at the three seams already agreed for the Scene note.

1. **Pure functions.**
   - Conditions:
     - the current list from records: newest wins, an empty value clears, the user's record has no Character;
     - reading and applying the Judge's answer: a loose name match, a name not present dropped, the cap of three, an empty value clearing;
     - the Judge's details section, including the age line;
     - the Narrator's block.
   - The kept-state block: what it holds, in what order, its cap, and its absence when nothing is kept.
   - The Scene note and Reply check builders with the block, and byte for byte unchanged without it.
   - Prior art: the Items, Now-note and Established-fact tests, and `scene-note.spec.ts` and `reply-check.spec.ts`.
2. **The turn prompt.**
   - With a Condition, the trailing block holds it.
   - Without one, the prompt equals the prompt as before.
   - An Epilogue never has one.
   - Prior art: the Scene note's block test.
3. **HTTP with the fake gateway.**
   - A scripted Judge answer sets a Condition. The next turn's closing message reads it, and so do the Scene note and the Reply check calls.
   - Again takes it back. A user edit survives an Again. Reset clears it. A Branch carries it.
   - The Reply check call is shown an Item set many turns before.
   - Prior art: `scene-note-reply-check.spec.ts` and the Items HTTP tests.

## Out of Scope

- Who knows what. Memories already carry who witnessed or learned each one. Passing that to the Reply check is a later step, to be judged from what the live check finds.
- Physical position (who stands where, who is in the room). The present cast and the Place cover this for now.
- Showing the user what the Reply check found.
- Conditions in background calls (Diary entries, Meanwhile, Reach-outs).
- A rewrite of a Condition into a lasting Now note when an injury turns out to be for good. The Judge can write both.

## Further Notes

- When this is built, `CONTEXT.md` gains **Condition** beside Outfit, and its entry avoids "status", "debuff" and "state".
- This spec rests on what the code shows on 2026-12-03:
  - the Scene note's and the Reply check's inputs carry no kept state, only the setting, the cast, the Place and Time of day (Scene note only) and about 4,000 tokens of story;
  - detail records already carry the Place, Weather, Outfit, Goal, Fact, Slip, Now, Item and Pressing kinds.
- Whether showing the state cuts the faults the Reply check finds on live has not been measured. Judge that from the live logs, together with the planned review of "Reply check found" lines.
