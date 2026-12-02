Status: ready-for-agent

# Worn running jokes, and Scenes that start toward where they happen

## Problem

Live Chat 9 was played on 2026-12-02 with the deeper Hushwood cards on GLM-5.3. The Characters sounded like people, but two things went wrong.

1. **A running joke wore thin.** In four replies in a row, Lady Aurelie brought her "ledger" back: "going in my ledger", "underlined twice", "still warm". She used different words every time, so the repeated-phrase detector (a run of four or more words) never caught it. The gesture detector looks only at body parts in narration, so it never caught it either.
2. **The Scene never started.** The Judge moved Chat 9 into "The Ball at the Opal Palace" when Aurelie handed Rin the invitation. Eight replies later the story was still at supper in Rin's cottage, and nobody had brought up the ball. Under the Lingering threshold, the Scene line tells the reply "Don't hurry toward it: give the Scene room for many exchanges of everyday moments". For a Scene set somewhere the story has not reached yet, that keeps the story where it is. The Lingering line, from 8 replies, comes too late.

## Decisions

### Worn topics

- A **worn topic** is a word one Character's own speech brings up in 3 of the last 4 replies.
  - Only that Character's `@Name:` lines count. Narration and other speakers do not.
  - The words are stemmed the way the gesture detector stems them.
  - Ignored: words shorter than four letters, common words, names, and a short list of speech fillers.
- **What it leaves alone, because it is the story's own material:**
  - a word in the current Scene's situation or move-on condition;
  - a word in the user's own recent Messages, since the user is driving that topic;
  - a word in the user's Persona description, so a nickname such as "Lady Fox" stays;
  - a word in that Character's own card (personality, voice, example lines).
- **The prompt line.** At most 3 worn topics are named. The line sits with the repeated phrases and gestures, just before the final instruction: `<Name> has brought up "<word>" in several recent replies: leave it out of this reply, and let <Name> talk about something else.` (one clause per topic).
- No model is asked. It is pure code, like the other two detectors.

### Scene openings

- An **opening Scene** is one the Judge has just moved the Chat into, which has fewer than 3 replies in it so far. A Move on chosen by the user already has its own line, which carries the story there.
- In an opening Scene, the Scene line drops "Don't hurry toward it…". It says instead that the story has only just moved into this Scene. If the story is not yet where the Scene takes place, the Characters, in character, start toward it in this reply. They can bring up what is coming, make plans, set a day, or set out, without cutting short what is happening now. The line never writes the user's part.
- So the first three replies in it open the Scene. From the fourth reply, with three before it, the line is the calm one again. From 8 replies it is the Lingering line, unchanged.

## Testing

Pure tests through `buildTurnPrompt` and the detector:

- Aurelie's ledger, told in other words in 3 of 4 replies, is named. Two of four replies are not enough.
- A word in the Scene's situation, in the user's Messages, in the Persona or on the Character's card is not named.
- Narration and other speakers do not count toward a Character's topic.
- An opening Scene moved on by the Judge has the start-toward line and no "Don't hurry". A Scene with 3 replies before the one being written, or one the user chose, does not have it. Through the API: the first three replies after the Judge moves the Scene on open it, and the fourth is calm.
- Replaying live Chat 9's six replies names "ledger" by the fourth reply.

## Model check (2026-12-02, GLM-5.3 on NanoGPT's Weekly allowance)

Live Chat 9 was replayed through the real prompt, three samples per arm (the results are in `.data/chat9-model-test-results.md`).

- **Opening, two replies into the Ball Scene.** With the old calm line, 2 of 3 replies jumped straight to the Opal Palace at night and wrote Rin's arrival. With the opening line, 3 of 3 stayed at the cottage and the Characters raised the ball in conversation: the invitation, the court, and what will happen there.
- **Worn topic, after the ledger replies.** With the line, 0 of 3 replies said "ledger". Without it, 1 of 3 did. By that point the model had mostly dropped "ledger" by itself, so this result is weak.
- **What the replay found.** The detector named how someone talks ("instead", "technically") and number words ("eighty", "four"). It now skips:
  - number words;
  - a short list of linking words;
  - any word of 7 or more letters ending in "-ly".

## Out of scope

- The Lingering threshold and the Lingering line.
- Repairing a reply after it is written.
