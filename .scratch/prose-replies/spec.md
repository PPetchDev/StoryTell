# Spec: A reply written as a novel, with no `@Name:` line

Status: ready-for-human — absorbed into [Spec: Reply shapes the parser misses](../reply-shapes/spec.md) (2026-12-05): its quoted-paragraph rule is shape B there, beside the name written without `@` and the bare paragraph, with the count on live. This text is kept as the record of what was written on 2026-11-24.
Builds on: [Speech written as prose](../quoted-speech/spec.md) (the split of a speech line at its quotes, which this reuses), [Natural speech](../natural-speech/spec.md), [Prompt eval run](../prompt-evals/spec.md) ("One real play of both": where this was found)

Written 2026-11-24, on the user's word to build the next thing ourselves and to start from a spec. Nothing here is built. Three decisions are the user's; each has the default this spec takes if nothing is said (see "Decisions for the user").

## Problem Statement

A play model sometimes writes a whole reply the way a novel does: narration in paragraphs, and what a Character says in quotation marks inside them, with no `@Name:` line anywhere.

```
"Rowe." She leaned in the doorway, arms folded against the cold pushing in. "You know what the sign says. I'll give you a hint. It says closed."

She looked out at the street, then back.

"Well? You coming in, or are we doing this through the glass?"
```

- **Found by the prompt eval run** (2026-11-24, GLM-5.3, the `slow` played Chat): one Chat of the six played had no `@Name:` line in any of its six replies. The first reply was written this way and the five after it copied it.
- **What the app does with such a reply today.** The reply parser reads a line that does not start with `@Name:` as narration (read in the code: `parseReply`). So every word the Character says is a narration part: no speech bubble, no Character picture, colour or Expression, and Read aloud has no Character voice to read it in. (The last three are what a narration part means in the app; they were not looked at on screen for this spec.)
- **It teaches itself.** The next turn's history holds the reply as it was written, so the model sees its own earlier replies as the format to follow. The Rules already ask for `@Name:` lines and for no quotation marks; the model did not follow them, and nothing in code caught it.
- **How common it is on live is not known.** One Chat in six in the eval, on a synthetic Story with no earlier reply to copy. The first step of the build is to count it on live (see "Counting first").

The earlier fix, [Speech written as prose](../quoted-speech/spec.md), covers a `@Name:` line with narration inside it. It does nothing for a reply with no `@Name:` line at all, because without the name there is no speaker to give the words to.

## Solution

**When a reply has no speech line at all, the parser reads its quoted paragraphs as speech, wherever it can tell who is speaking.**

- A narration paragraph that opens with a quotation mark is split at its quotes, exactly as a prose speech line is split today: the quoted words become speech lines, and the text between them stays narration.
- **Who is speaking** is told in this order, and where it cannot be told the paragraph stays narration, as written:
  1. Only one Character is present and not sitting out: it is them.
  2. The narration of that paragraph names exactly one present Character (a word of their name): it is them.
  3. The paragraph names no one, and an earlier paragraph of the same reply was given to a speaker: it is the same speaker.
- **Never the user's character.** A paragraph whose narration opens with the worn identity's name (`"Fine," Ash said.`) is never split. The model writing the user's words is the user guard's business, not this.
- **Only a reply with no `@Name:` line.** A reply that has even one speech line is left exactly as it is today. This keeps the change away from the replies that already work.
- **The history reads stored replies the same way.** A reply stored before this, all narration, reaches the next prompt with its speech on `@Name:` lines, so it stops teaching the habit. What is stored and shown for it is unchanged.
- **Nothing is sent to a model.** It is code, like the split it reuses: no extra call, no wait, no cost.

## User Stories

1. As the user playing a Story, I want a Character's words to show as that Character's speech even when the model wrote the reply as a novel, so that I see their picture, colour and Expression and not one grey block of narration.
2. As the user, I want Read aloud to read those words in the Character's voice, so that the Narrator does not speak for everyone.
3. As the user, I want a Chat that started this way to recover, so that one badly written reply does not set the format for the rest of the Chat.
4. As the user, I want a reply that already has `@Name:` lines to be read exactly as before, so that this fix cannot break a Chat that works.
5. As the user, I want words the model wrote for my own character never to become a Character's speech, so that nobody is shown saying what I said.
6. As the user, I want a paragraph left as narration when the app cannot tell who is speaking, so that a line is never given to the wrong Character.
7. As the user with several Characters in a scene, I want a quoted paragraph that names one of them to be theirs, so that group scenes are read as well as they can be.
8. As the user, I want a quotation that is not speech (a sign, a letter, a remembered line quoted mid-sentence) to stay narration, so that the shop sign does not speak in a Character's voice.
9. As the user, I want the reply I see while it streams and the reply kept at the end to agree, so that text does not jump between narration and speech as it arrives.
10. As the developer, I want to know how many replies on live are written this way before changing the parser, so that the fix is sized to the problem.
11. As the developer, I want the split replayed over every stored reply on live before it ships, so that I can read what it would change and catch a wrong speaker by eye.
12. As the developer, I want an eval scene whose history is written as a novel, so that the prompt eval run says whether a Chat recovers.
13. As the developer, I want the `slow` played Chat's "Mira speaks" check to stay as it is, reading the reply as the app does, so that a reply the app can now read passes and one it cannot still fails.
14. As the developer, I want each reply read this way to leave one log line, so that I can see how often it happens on live after it ships.

## Implementation Decisions

- **Inside the reply parser,** as the last step, after the prose speech lines are split. So it covers every way a reply is parsed: a turn, an edited AI Message, the Opening and Reach-outs.
- **The parser is told who is present.** `ParseOptions` gains the ids of the Characters present; it already takes those sitting out. Where a caller gives none (the Opening, a Story's preview), every Character of the cast counts as present, so a one-Character Story still works there.
- **One function decides, pure:** from the parts, the cast, who is present and the worn identity's name, to the parts with the quoted paragraphs split, or the same parts untouched. The parser calls it; the history calls it on stored parts. No entity, no I/O.
- **It reuses `splitQuotedSpeech`** for the splitting itself, with its rules as they are: `“` opens and `”` closes, a straight quote does whichever is due, an unclosed quote is speech to its end, a trailing comma becomes a full stop, narration with no letter in it is dropped.
- **What counts as narration between the quotes is stricter here than on a `@Name:` line.** There, a piece may open with `A`, `An`, `The`, `It`. Here the speaker is a guess, so a paragraph is split only when no piece between its quotes opens with the worn identity's name. A paragraph that opens with a quote but whose narration names someone outside the cast (`"Closed," the sign said.`) is left alone under rules 2 and 3; under rule 1 it would be given to the one Character present. That case is what the replay on live is for: if it shows up, rule 1 gains the same "names nobody else" test.
- **While a reply streams, nothing changes.** Whether a reply has a `@Name:` line is only known when it ends, and giving paragraphs to a speaker and taking them back would make the text jump. The split is made when the turn ends, as Line repair's change is: the screen shows it then.
- **One log line a reply read this way:** the Chat, how many paragraphs were split and to whom, and how many were left as narration because the speaker could not be told.
- **No change to the prompt.** The Rules and the closing instruction already ask for `@Name:` lines with no quotation marks. A third wording would cost cached tokens and has no evidence behind it; the eval scene below will say if one is needed.
- **No migration, no change to what is stored for old replies.**

### Counting first

Before the parser changes, one read-only count on live and on dev: of the AI Messages stored, how many have no speech part and at least one narration paragraph opening with a quotation mark; by Chat and by play model. Then the pure function is replayed over those Messages and its output read by eye. Two outcomes change the plan:

- **It is rare on live (a handful of replies):** the build goes ahead as written; the gain is mostly the eval's and new Chats'.
- **It gives a line to the wrong speaker in the replay:** the rule that did it is tightened before anything ships, and the case becomes a test.

## Testing Decisions

- A good test here says what the parser gives for a reply, from outside: the parts and their speakers. It never tests the helper's internals.
- **Two seams, both already in use:**
  1. **`parseReply`, pure.** A reply written as a novel with one Character present becomes speech and narration; the same reply with one `@Name:` line anywhere is unchanged; with two Characters present, a paragraph naming one is theirs and a paragraph naming neither stays narration unless a speaker was already told; a paragraph whose narration opens with the worn identity's name stays narration; a quotation mid-sentence stays narration; a Character sitting out is never the speaker.
  2. **A turn through HTTP with the fake gateway** scripted to answer as a novel: the stored Message has speech parts by the Character, and the next turn's prompt holds that reply with `@Name:` lines.
- **Prior art:** `test/quoted-speech.spec.ts`, which tests the earlier split through the same two seams.
- **The prompt eval run:** one new turn scene, `novel`, whose history is three replies written as a novel. Its prompt must hold those replies with `@Mira Vance:` lines (the scene's `expects`), and its check is that Mira speaks. The `slow` played Chat stays as it is.
- **Web:** no new test. The thread and the Visual novel view already show speech parts; this only makes more parts speech. If the count on live shows this is common, one e2e test of a novel-written reply in the thread is added then.

## Out of Scope

- **Asking the model again when a reply has no `@Name:` line.** It would cost a full reply and its wait each time, and a second try can come back the same. Code reads what was written, for nothing.
- **Rewriting the replies already stored on live.** They are read split by the history; what is stored and shown stays, as with the earlier split, until the user says otherwise.
- **A reply with both `@Name:` lines and quoted paragraphs.** Left as today. The count on live will say whether it is worth its own rule.
- **Telling a speaker from "he said" and "she said".** The app never guesses the worn identity's gender, so a pronoun cannot tell the user's character from a Character.
- **The rest of the list from the prompt eval run,** each its own spec when its turn comes: a steadier check for one demand pressed every turn (the grader asked about each reply's closing line, the count made in code); a scene whose Character has no catchphrase, and the same plays on DeepSeek V4 Pro; a page for reading a run's replies side by side, built here and not taken from an outside harness; the user's Regenerate and Edit as a signal of a bad reply.

## Decisions for the user

Each has the default this spec takes. Say otherwise and the spec changes before anything is built.

1. **Count on live first, reading stored replies.** The count and the replay read the text of real Chats on the VM, locally, and send nothing anywhere. Default: yes, as the earlier split was replayed over live on 2026-11-20.
2. **Old replies on live.** Default: left as stored and shown; only the history reads them split. The other choice is to rewrite them once the replay has been read, as was offered for Chat 1 of The Moonfox of Selvaria.
3. **Several Characters and no name in the paragraph.** Default: the paragraph stays narration unless an earlier paragraph of the same reply was given to a speaker. The other choice is to leave every such reply untouched, which is safer and fixes less.

## Further Notes

- **Why not a rule in the prompt first.** The rule is there and was not followed in one Chat of six. The eval's `slow` scene and the new `novel` scene will show whether that share moves with a prompt change; that is a later, measured step.
- **What a pass will mean.** After this, the `slow` scene's "Mira speaks" passes on a novel-written reply, because the app can now read it. That is the right reading: the check asks what the player would see. The log line keeps the model's own failure visible.
- **Words.** No new word for `CONTEXT.md`: "a reply written as a novel" is developer-facing, and the player only sees speech where there was narration.
