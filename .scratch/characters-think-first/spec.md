Status: done

# Characters think first: the Scene note and the Reply check

## Problem Statement

Characters sometimes break plain common sense. An audit of 48 recent live replies (2026-12-03) found real mistakes in about one reply in eight. Most were contradictions of what the story had already set up (an object picked up twice, a fact said otherwise) and lines written for the user's character. Fewer were a Character knowing what they never saw, or ignoring an injury or the dark. Thinking effort on the play model gave no measurable gain at twice the wait, so the fix has to come from around the call, not from a bigger model.

## Solution

Two play-model calls around each reply.

1. **Scene note.** It runs before the reply, beside the Thoughts. It reads the latest of the story and writes at most five short lines of what still holds right now: where people are and what they hold, anything that limits what someone can do or see, who was not there or was not told, and what is already settled. It never suggests what happens next. The Narrator reads it as its own block in the trailing instruction: "As the story has set things up, this still holds right now; keep to it".
2. **Reply check.** It runs after the reply is written and before it is shown. It reads the reply against the story and lists faults of six kinds: `unseen_knowledge`, `ignored_state`, `no_first_reaction`, `pleases_user`, `contradiction` and `speaks_for_user`. Each fault quotes the reply. A reply with any fault is written once more, as the same turn request followed by the draft and a message naming each fault. The rewrite is what is stored and shown.

## Decisions

- Both calls are on the play model. Their call kinds are `scene_note`, `reply_check` and `reply_rewrite`. All three count toward the turn's cost; the rewrite also sends the user's Sampling, as it is the reply.
- The Scene note runs under the Chat's "Characters think for themselves" setting. It is never written for an Epilogue. A note that fails, comes back empty, says there is nothing to note, or takes longer than 12 seconds is left out, and the reply goes on.
- The Reply check has its own Chat setting, "Check each reply" (`checkReplies`). It is on by default, also for Chats already played, and a Branch copies it. It never runs on an Epilogue.
- **Check before showing.** With the check on, a streamed turn still sends `start`, but no parts are shown while the reply is written. Only the final, checked reply is sent. With the check off, the reply streams as before.
- A check that fails, takes longer than 20 seconds, or answers something that cannot be read leaves the reply as written. So does a rewrite that fails, comes back empty, or takes longer than 60 seconds. There is at most one rewrite per reply.
- The reply's usual repairs (an echoed user message, speech lines, line repair) run on whichever reply is kept.
- What the check found, and the draft and rewrite, are logged, so the check can be judged on live.

## Foreign letters (2026-12-31)

GLM-5.3 lets a word of another language slip into an English reply now and then: Chinese in 7 of 202 eval replies on 2026-12-24, and one Chinese letter, one Russian word and one Thai heading in the run of 2026-12-31. The check is not asked to look for it. Code does (`thoughts/foreign-letters.ts`), in the same step:

- A letter that is not Latin is a slip when its writing (Han, Cyrillic, Thai ...) is in none of these: what the user just wrote; the Story's own words, with the worn identity, the Author's note, the Place's `looks` and the Document passages in play; the language of the telling. Lore keywords do not count as the Story's words.
- The language of the telling is a writing with 5% or more of the letters of the newest 6 replies, or half or more of the reply's own: a reply told whole in Thai because the user asked for it is no slip. So a reply told whole in the wrong language is not caught.
- Latin letters are never a slip, so a story told in Thai is not touched for its Thai or for a name in it.
- A slip is one more fault for the one rewrite there is, also when the check failed or found nothing. A reply without one costs no call.
- When the rewrite has foreign letters too, whichever of the two has fewer is shown. There is no third try, and a rewrite that fails leaves the reply as written.
- With "Check each reply" off, and on an Epilogue, nothing is looked for: such a reply is on the screen as it is written.

## Testing Decisions

The tests sit at three seams:

1. the pure prompt builders and readers (`scene-note.spec.ts`, `reply-check.spec.ts`);
2. the turn prompt builder, for the note's block;
3. the send-a-Message HTTP path with the fake gateway (`scene-note-reply-check.spec.ts`, `foreign-letters.spec.ts`, plus the muted stream in `streaming.spec.ts`).

## Out of Scope

- A second rewrite, or checking the rewrite itself.
- Showing the user what the check found.
- Running the check on background calls (Diary entries, Meanwhile, Reach-outs).
