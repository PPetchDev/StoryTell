Status: ready-for-agent

# Spec: Keep a half-written message

From: [.scratch/backlog/issues/05-keep-a-half-written-message.md](../backlog/issues/05-keep-a-half-written-message.md)
Needs: no model
Grilled with the user: 2026-12-03 (every recommended answer taken).

## Problem Statement

The user writes half a Message on their phone, then the phone closes the app, or they switch to another Chat to check something. When they come back, the composer is empty and the half-written Message is gone. The composer's text lives only in the page's memory.

## Solution

The **Unsent text** (CONTEXT.md) is kept on the device, separately for each Chat. When the user opens that Chat again, it is back in the composer without any notice. It is cleared when the Message is sent, when the user erases it, and when anyone signs out on that device. Unsent text never sends itself. It waits in the composer until the user taps Send, the same as text typed just now (the MVP's rule against queued sends still holds).

## User Stories

1. As a player, I want my Unsent text to still be there after my phone closes the app, so that I don't have to write it again.
2. As a player, I want to switch to another Chat and back without losing what I was writing, so that I can check something mid-sentence.
3. As a player, I want each Chat to keep its own Unsent text, so that words meant for one Chat never show up in another.
4. As a player, I want the Unsent text cleared once my Message is sent, so that old words don't come back after I have sent them.
5. As a player, I want a send that fails to leave the text in the composer and still kept, so that a dropped connection never loses my words.
6. As a player, I want Unsent text never to send itself, so that nothing goes into the story without my tap.
7. As a player, I want erasing the composer by hand to clear the Unsent text too, so that erased words stay erased.
8. As a player who just made a Branch with a User Message's text, I want that text in the composer rather than older Unsent text, so that the Branch starts where I meant it to.
9. As a player in a private window, I want the composer to work as before even when nothing can be kept, so that a storage error never breaks typing.
10. As a player, I want a deleted Chat's Unsent text to go with it, so that nothing is left behind on the phone.
11. As a player, I want dictation and Write for me, which fill the composer, to be kept like typed text, so that every text in the composer is safe in the same way.
12. As a player who comes back to a Chat after weeks, I want my Unsent text still there, so that nothing I wrote disappears on a timer.
13. As a player, I want the text simply back in the composer, with no banner about it, so that the 360px screen doesn't gain another band.
14. As a player on a shared device, I want signing out to clear every Unsent text, so that what I wrote is not left in the browser for the next person.

## Implementation Decisions

- **Where it is kept.** It is kept in the browser's local storage on this device only, under one key per Chat. This is the same way the composer already keeps the closed Drift notice and the Book keeps its page. It is not kept on the server and does not follow the user to another device.
- **When it is written.** It is written each time the composer's text changes. An empty composer removes the key, so an empty string is never stored.
- **When it is read.** It is read once when the Chat screen opens for a Chat. It fills the composer only if the composer is empty at that point. Nothing is shown to say it was restored.
- **No expiry.** It stays until it is sent, erased, its Chat is deleted from this device, or someone signs out.
- **Branch handoff wins.** A Branch's handed-off User Message text fills the composer even when Unsent text exists. The composer's text changed, so it then becomes the Unsent text.
- **Sending.** The composer already empties itself when a send starts, so the key is removed then. A send the API never stored puts the text back in the composer (existing behaviour), and that writes the key again.
- **Deleting a Chat** removes its key when the delete is done from this device.
- **Signing out.** Settings' Sign out removes every Unsent text key on this device before the session ends. All keys share one prefix, so they can be found without a list of Chats. The Drift and Book keys are left as they are: they hold settings, not words the user wrote.
- **Storage errors** (a private window, a full quota) are swallowed, as the Drift and Book keys already do. The composer then works from memory only.
- **Only the composer's text is kept.** The Cue, the Roll, the Face and the Nudge are each set for one turn and shown in their own band, so they are left out. So is an Edit in progress of an existing Message.
- Nothing changes in the API.

## Testing Decisions

- A good test drives the real Chat screen the way the user does (typing, reloading, switching Chats, signing out) and checks what the composer shows. It never reads local storage keys directly.
- Seam: Playwright e2e at the Chat screen against the e2e API, as in the existing composer specs (composer-and-actions, composer-bands, branch). Sign out follows the accounts e2e spec, where sign-in is on.
- Cases:
  - text typed, then a page reload: the text is back, with no notice;
  - text typed in Chat A does not appear in Chat B, and is still in A on return;
  - after Send, the composer is empty after a reload;
  - a send the API refuses keeps the text through a reload;
  - erasing the text by hand leaves nothing after a reload;
  - a Branch with a User Message's text shows the handed-off text, not the older Unsent text;
  - text typed, then Sign out and sign back in: the composer is empty.

## Out of Scope

- Keeping Unsent text on the server or across devices.
- Keeping an Edit in progress of an existing Message.
- Keeping the Cue, Roll, Face or Nudge.
- The Story editor's fields, which already autosave.
- Any notice or Undo for restored text.

## Further Notes

The 360px phone is the main target. Nothing visible changes, so there is no layout work.
