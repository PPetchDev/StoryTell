Status: done

# Spec: Archive a Chat

From: [.scratch/backlog/issues/13-archive-a-chat.md](../backlog/issues/13-archive-a-chat.md)
Needs: no model
Grilled with the user: 2026-12-03 (every recommended answer taken).

## Problem Statement

A finished Chat, one that reached an Ending, or an abandoned try still sits in the Story's Chat list. If it was the last one played, it also stays on the Home Continue row. Chats are kept in order of last play, so old tries crowd the list. An abandoned Chat with "Characters message first" on keeps sending Reach-outs. The only way to clear a Chat away is to delete it, which loses the story, its Book and its Memories for good.

## Solution

A Chat can be **archived**: hidden from the Chat list and the Continue row, with everything in it kept. Its Reach-outs stop and a running Watch stops. The Story's Chat list ends with an "Archived (3)" link that opens the archived Chats, where each one can be opened to read or **unarchived** back into the list. Opening an archived Chat shows a band saying it is archived, with an Unarchive button. Playing in it unarchives it.

## User Stories

1. As a player, I want to archive a Chat I am done with, so that my Chat list shows only the stories I am still playing.
2. As a player, I want an archived Chat kept whole, with its Messages, Memories, Book, Bookmarks and pictures, so that archiving never loses anything.
3. As a player, I want an archived Chat gone from the Home Continue row, so that Continue takes me to a story I am still playing.
4. As a player whose newest Chat is archived, I want Continue to offer the Story's newest Chat that is not archived, or no Continue for that Story when none is left, so that Continue never opens an archived Chat.
5. As a player, I want an archived Chat to send no Reach-outs, so that a story I left alone stays quiet.
6. As a player, I want archiving to stop a Watch running in that Chat, so that nothing keeps writing in a Chat I put away.
7. As a player, I want to see how many Chats are archived at the end of the Chat list, so that I know where they went.
8. As a player, I want to open the archived Chats and read any of them, so that a finished story can still be reread.
9. As a player, I want to unarchive a Chat, so that I can pick an old try back up.
10. As a player, I want an archived Chat to say so when I open it, with an Unarchive button, so that I am not confused by a Chat missing from the list.
11. As a player, I want sending a Message, Continue or Watch in an archived Chat to unarchive it, so that a Chat I am playing is never hidden.
12. As a player, I want an unarchived Chat to come back with its own "Characters message first" setting as it was, so that unarchiving restores everything.
13. As a player, I want archiving to be one tap with an Undo, not a confirm dialog, so that putting a Chat away is quick and safe.
14. As a player, I want delete to stay available for a Chat I really want gone, so that archive is a choice, not a replacement.
15. As a player, I want a Branch of an archived Chat to start unarchived, so that a new path appears in my list.
16. As a player, I want a Chat that reached an Ending to stay in the list until I archive it, so that nothing hides on its own.
17. As a player on a 360px phone, I want the Archive action and the archived band to fit on one row, so that they do not crowd the screen.
18. As a player, I want Archive unavailable while a reply is being written, so that a reply never lands, with its alert, in a Chat I just put away.
19. As a player who archived every Chat of a Story, I want the Story to stay on Home without a Continue, and its Chat list to show only the "Archived (N)" link, so that the Story is still easy to reach.
20. As a player whose Chat reached an Ending, I want no prompt to archive it, so that the Epilogue stays where it is until I choose.

## Implementation Decisions

- **Glossary.** "Archived" is in CONTEXT.md and covers both meanings: an archived Chat and an archived Memory (put away, kept whole, brought back at will). The same word is used for both on purpose.
- **Not while writing.** Archive is refused (the API answers with a conflict) and shown disabled while a turn, Continue, Regenerate or Watch step is in flight in that Chat.
- **A Story with every Chat archived** stays on Home with no Continue. Its Chat list shows only the "Archived (N)" link.
- **Schema.** The Chat gets an archived-at timestamp column, null while not archived, added by a new migration.
- **API.**
  - Archive and Unarchive endpoints on the Chat, each returning the Chat detail. Archive also stops a running Watch, as deleting a Chat already does.
  - The Chat detail and the Chat list items carry `archivedAt`.
- **Lists.**
  - The Story's Chat list returns Chats that are not archived, plus a count of archived ones.
  - A separate query lists the archived Chats, newest archived first.
  - The Story list's newest-played Chat per Story (which feeds the Continue row and each Story's latest Chat) skips archived Chats.
- **Reach-outs.**
  - The candidate query and the final check before sending both skip archived Chats. The "Characters message first" row is left in place, so unarchiving brings the setting back as it was.
  - While a Chat is archived, its menu shows that setting as paused.
- **Playing unarchives.** A turn of any kind (Send, Continue, Regenerate, Watch step) on an archived Chat clears its archived-at first.
- **Branch.** A Branch starts unarchived. The copy never copies archived-at.
- **Endings.** Reaching an Ending does not archive, and nothing suggests archiving: no button on the Ending banner. The Chat list and the Chat menu are the only places to archive.
- **Web.**
  - "Archive" is an action on each Chat in the Chat list and an item in the Chat menu, beside Reset Chat.
  - Archiving shows a short "Archived · Undo" notice.
  - The Chat list ends with an "Archived (N)" link to the archived list page.
  - An archived Chat's screen shows a one-row band ("Archived") with an Unarchive button above the composer. The composer stays usable, and sending unarchives.

## Testing Decisions

- A good test works through the API the way the web does and checks what comes back. It never reads the column.
- **API seam** (the test app with the fake model gateway, as in the lists, chats, branch and reach-outs specs):
  - an archived Chat leaves the Chat list, and the archived count is right;
  - it appears in the archived list;
  - the Story list's latest Chat skips it and falls back to the next newest;
  - a Reach-out that would be due is not sent while archived, and is sent after Unarchive;
  - archiving stops a Watch;
  - a Send unarchives;
  - a Branch of an archived Chat is not archived;
  - Unarchive restores it to the list in last-played order;
  - Archive during a turn in flight is refused;
  - a Story with every Chat archived has no latest Chat in the Story list.
- **e2e seam** (the Chat list and Chat screen):
  - Archive from the list and Undo;
  - the "Archived (N)" link and the archived page;
  - the band and Unarchive on the Chat screen;
  - all of it at 360px.

## Out of Scope

- Archiving whole Stories.
- Archiving on a timer, or automatically after an Ending.
- Bulk archive.
- Hiding archived Chats from search, Lore from a Chat, or backups: they stay as they are.

## Further Notes

Delete already stops a Watch; Archive reuses that. The Continue row reads the Story list's newest-played Chat per Story, so skipping archived Chats in that one query covers both Home and the Story cards.

## Built (2026-12-04)

- The Chat has an `archived_at` column (migration ArchivedChats). Archive and Unarchive are POSTs on the Chat; `GET /stories/:id/chats/archived` lists the archived ones; the Chat list carries `archivedCount`.
- Any turn unarchives the Chat first: Send, Retry, Continue, Epilogue, a Watch step, Regenerate, and a Reach-out written again.
- Reach-outs skip an archived Chat in the due query, before the turn lock, and again inside it after the Chat is read again.
- Archive in the Chat list is one tap with an "Archived · Undo" notice; it stays until the page changes, so Undo is not timed away. From the Chat menu, the band's Unarchive is the way back, with no separate notice.
- The list's Archive button is not disabled during a reply written elsewhere: the API answers with a conflict and the list shows it.
- A refused Archive has still stopped a running Watch, as the Watch stop runs before the handler, the same as Delete.
