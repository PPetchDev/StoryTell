Status: ready-for-agent

# Spec: Bring a line back

From: [.scratch/backlog/issues/11-bring-a-line-back.md](../backlog/issues/11-bring-a-line-back.md)
Builds on: [Spec: Cue](../cue/spec.md)
Needs: no model
Grilled with the user: 2026-12-03 (every recommended answer taken).

## Problem Statement

Something said many replies ago is worth picking up again: a promise, a joke, a line that hinted at more. Today the user has to scroll back, remember the exact words, and retype them into the Cue. Bookmarks only jump to a Message, and the Cue takes free text only.

## Solution

Every Message gets a **Bring back** Message action. The user picks the line they mean from that Message, and the Cue sheet opens with that line already quoted in it, ready to edit or set. From there it is an ordinary Cue: it steers the next reply only and is never kept.

## User Stories

1. As a player, I want to bring an older line back into the story, so that a moment I liked gets picked up again.
2. As a player, I want to choose the exact line inside a reply, so that the Narrator knows which part I mean and not the whole reply.
3. As a player, I want a Message with only one line to skip the choosing step, so that bringing it back takes one tap less.
4. As a player, I want the quote to land in the Cue sheet rather than being set at once, so that I can add a few words on what I want done with it.
5. As a player who already set a Cue, I want my Cue kept and the quote added after it, so that bringing a line back never throws away what I wrote.
6. As a player, I want a long line shortened to fit the Cue's limit, so that the Cue sheet never refuses it.
7. As a player, I want the quote to name who said the line, so that the Narrator gives it back to the right Character.
8. As a player, I want to bring back my own earlier Message too, so that something my Role said can come up again.
9. As a player, I want the brought-back line to ride on whichever turn comes next (Send, Continue, Again), so that it works like any Cue.
10. As a player, I want nothing kept after that one reply, so that the quote never sits in the story as a fact or a standing direction.
11. As a player on a 360px phone, I want Bring back to sit in the Message actions' overflow menu like Bookmark and Branch, so that the action row doesn't get crowded.
12. As a player using a screen reader, I want the line chooser to be a list of buttons each reading its line, so that I can pick a line without seeing it.
13. As a player, I want to back out of the chooser without changing anything, so that opening it by mistake costs nothing.
14. As a player, I want the line quoted as the thread shows it, after my Replace rules, so that the Cue holds what I actually read.
15. As a player with a Message's Thai reading open, I want the English line quoted, so that the Narrator gets the words it wrote, not a translation.
16. As a player, I want to edit or delete the "Bring back this moment:" words in the Cue sheet, so that I can say exactly what I want done with the line.

## Implementation Decisions

- **The action.** "Bring back" is a new Message action on every Message, AI and user alike. It sits with Bookmark and Branch and falls into the ⋯ overflow on a narrow row, as they do. A "long-press an older line" gesture is not added: the app has no line-level long-press today, and the Message actions row is where per-Message actions live.
- **The lines.** The lines of a Message are the units the thread already renders. In an AI reply these are each narration paragraph and each Character's `@Name:` line. A user Message is one line per paragraph. The text is used as shown, after Replace rules. It is always the English original: a Thai reading shown for that Message is a reading aid, and is never quoted.
- **The chooser.** With more than one line, a sheet lists each line as a button, with the speaker's name before a speech line. Tapping a line goes on. Close or Escape backs out. With one line the sheet is skipped.
- **The quote.** `Bring back this moment: <Name>: "<line>"` for a speech line, and `Bring back this moment: "<line>"` for narration or a user line. When added to a Cue already set, it goes after that Cue with a space between.
- **Length.** The whole Cue fits the existing Cue limit (300 characters). The line is shortened at a word boundary with "…" so it fits. The user's existing Cue text is never cut. If the existing Cue alone leaves no room for a useful quote (under 40 characters), the quote replaces nothing and the sheet opens with the Cue unchanged, plus a note that the Cue is full.
- **Then.** The existing Cue sheet opens with that text in it. Setting it, clearing it, or running ↺ Again from it work exactly as today. Nothing new is stored, and nothing changes in the API or the turn prompt: the Narrator already reads the Cue for the next reply.

## Testing Decisions

- A good test does what the user does (open a Message's actions, choose Bring back and a line, set the Cue, send) and checks what the user sees and what the next turn carried. It never reaches into component state.
- Seam: Playwright e2e at the Chat screen against the e2e API, as in the cue-and-style spec. That spec already checks that a set Cue rides on the next turn.
- Cases:
  - a speech line from a multi-line reply ends up quoted with its speaker's name in the Cue sheet;
  - a one-line Message skips the chooser;
  - an existing Cue is kept, with the quote after it;
  - a very long line is shortened with "…" and the Cue fits 300 characters;
  - the next Send carries that Cue, and after it the Cue band is gone;
  - Escape in the chooser leaves the Cue as it was;
  - the action is reachable from the ⋯ overflow at 360px.

## Out of Scope

- A long-press gesture on a single line.
- Keeping brought-back lines as Memories, Established facts or Author's note text.
- Any prompt change to how the Narrator reads a Cue.
- Bringing back several lines at once.

## Further Notes

Whether the Narrator really picks the moment up depends on the play model reading the Cue, which the Cue spec already relies on. If play shows the quote being echoed word for word instead of picked up, a short prompt line for quoted Cues can follow, with its own model check.
