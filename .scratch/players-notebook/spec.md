Status: done

# Spec: Player's notebook

From: [.scratch/backlog/issues/12-players-notebook.md](../backlog/issues/12-players-notebook.md)
Needs: no model
Grilled with the user: 2026-12-03 (every recommended answer taken).

## Problem Statement

While playing, the user has theories ("Aurelie knows about the tails"), plans ("ask Isolde about the ball after supper") and things to remember. Nowhere in a Chat can they write these down privately.
- **Author's note:** read by the Narrator on every turn, so writing a theory there turns it into direction.
- **Cue:** steers the next reply only.
- **Message:** becomes part of the story.

So the user keeps notes outside the app, or not at all.

## Solution

Each Chat gets a **Player's notebook**: free text that only the user reads. The Chat menu opens it, next to the Author's note. No prompt ever reads it, whether the Narrator, the Judge or any background call. It is kept on the server with the Chat, so it is on every device, and a Branch copies it.

## User Stories

1. As a player, I want a private place in each Chat for my theories and plans, so that I can keep track of the story as I play.
2. As a player, I want the AI never to read my notebook, so that writing down a guess never steers the story toward or away from it.
3. As a player, I want to open the notebook from the Chat menu, near the Author's note, so that I can find it where the other Chat-wide texts are.
4. As a player, I want the notebook saved without a Save step I can forget, so that a note is never lost when I close the sheet.
5. As a player, I want the notebook on every device I play on, so that a note written on the PC is there on my phone.
6. As a player, I want a Branch to start with a copy of the notebook as it is now, so that my theories carry into the other path of the story.
7. As a player, I want editing a Branch's notebook to leave the original Chat's alone, so that each path keeps its own notes.
8. As a player, I want room for a long notebook (several thousand characters), so that it doesn't fill up in a long story.
9. As a player, I want to be told plainly when I reach the length limit, so that nothing I type is cut off without a word.
10. As a player, I want the menu item to show that the notebook has something in it, so that I remember it is there.
11. As a player, I want Reset Chat to leave my notebook alone, so that starting the story over keeps my notes about it.
12. As a player, I want deleting a Chat to delete its notebook, so that nothing is left behind.
13. As a player on a 360px phone, I want the notebook sheet to fit the screen with the keyboard open, so that I can see what I am typing.
14. As a player using a screen reader, I want the notebook to be a labelled text box, so that I know what I am writing in.

## Implementation Decisions

- **Glossary.** "Player's notebook" is in CONTEXT.md, next to the Author's note. The menu item reads "Notebook".
- **One per Chat.** There is no per-Story notebook shared between Chats.
- **Schema.** The Chat gets a notebook text column: not null, default empty, added by a new migration in the usual style.
- **API.** A set-notebook endpoint on the Chat, shaped like the Author's note endpoint: it takes the text, trims it, and returns the Chat detail. The Chat detail carries the notebook.
- **Length limit.** 8,000 characters, checked by the request validation. The web shows a counter near the limit.
- **Never in a prompt.** Nothing that builds a model request receives the notebook: the turn prompt, the Judge, Suggested replies, Write for me, Story so far, Snapshots, Diaries, Meanwhile, Reach-outs and the Book. It is never passed to the prompt builders at all, rather than passed and dropped.
- **Branch.** The Branch copy copies the notebook alongside the Author's note.
- **Reset Chat** keeps the notebook. **Deleting a Chat** removes it with the row.
- **Web.** A "Notebook" item in the Chat menu, beside "Author's note", marked when the notebook is not empty. It opens a sheet with one text area that saves itself a moment after typing stops and when the sheet closes, the same way the Story editor autosaves. The sheet says in one line: "The AI never reads this."
- **Download as text** leaves the notebook out: that download is the story's Transcript.

## Testing Decisions

- A good test works through the API (or the screen) the way the user does, and checks only what comes back or what is sent to the models.
- **API seam** (the test app with the fake model gateway, as in the chats, branch and authors-note specs):
  - the notebook is saved and read back;
  - text over 8,000 characters is refused;
  - after a turn, a Continue and the background calls run with a marker word in the notebook, no recorded model call contains the marker;
  - a Branch has a copy, and editing either Chat's notebook leaves the other's alone;
  - Reset keeps it;
  - deleting the Chat removes it.
- **e2e seam** (the Chat screen, as in the authors-note spec):
  - the menu item opens the sheet;
  - text typed and the sheet closed is there after a reload;
  - the item shows it has text;
  - the sheet fits at 360px.

## Out of Scope

- Notes per Message, or notes pinned to a line.
- Sharing the notebook, or exporting it on its own.
- Any way to let the AI read it ("send this note to the Narrator"). Copying it into the Author's note or a Cue by hand stays the way to do that.
- Formatting (headings, lists) beyond plain text.

## Further Notes

The Author's note is the nearest prior art: a per-Chat text with its own endpoint, copied by a Branch. The notebook mirrors it in every way except that no prompt builder may receive it.

## Built (2026-12-04)

- The Chat has a `notebook` text column (migration PlayersNotebook), empty for every Chat to begin with. `PUT /stories/:id/chats/:chatId/notebook` takes `{ text }`, trims it and answers the Chat detail, which carries `notebook`. The request validation caps it at 8,000 characters, checked before the trim (as for the Author's note), so 8,000 characters plus surrounding spaces is refused.
- No prompt builder reads it. The builders that take the whole Chat entity, as they already do for the Author's note, pick named fields and never the notebook. The API test puts a marker word in the notebook and checks every recorded model call of a send, a Continue, the Judge, Memory extraction, Suggested replies and Write for me. Diaries, Thoughts, checked replies, Story so far, Snapshots, Meanwhile, Reach-outs and the Book are not run in that test.
- A Branch copies it. Reset keeps it, and deleting the Chat removes it.
- Web: a "Notebook" row in the Chat menu, right after "Author's note". Its quiet line says only "Has notes" or "Empty: notes only you read", never the notes' words. The sheet saves itself a moment after typing stops, through the Story editor's autosave hook kept in the top bar so a save sent as the sheet closes still lands. It shows Saving/Saved and the line "The AI never reads this." A counter shows from 7,000 characters. Past 8,000 nothing is cut: it says how many characters over and holds the save until the notes are short enough.
