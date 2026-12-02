Status: ready-for-agent

# Spec: Pick up where you stopped reading

From: [.scratch/backlog/issues/06-pick-up-where-you-stopped.md](../backlog/issues/06-pick-up-where-you-stopped.md)
Needs: no model
Grilled with the user: 2026-12-03 (every recommended answer taken).

## Problem Statement

A Chat always opens at its newest reply. Sometimes replies came while the user was away:
- a Reach-out;
- a reply to their own Message that finished in the background (a Reply alert);
- Watch mode writing on;
- a long reply left half-read.

The user then lands below those replies and has to scroll up to find where they stopped, without knowing how far it is. Every alert opens the Chat at the same address, with nothing to say where to land. Only the Book remembers a place; the Chat and the Home Continue row do not.

## Solution

Each Chat remembers, on this device, the last Message the user read to the end. That is one place per Chat, shared by the thread and the Visual novel view. When the Chat opens and AI Messages came after that place, it opens at the first of them.
- **In the thread**, the first new Message sits under a line that reads "3 new replies".
- **In the Visual novel view**, the Chat opens at that Message's first step.

When nothing new came, the Chat opens as it does now.

## User Stories

1. As a player, I want a Chat to open where I stopped reading, so that I don't hunt for my place after being away.
2. As a player, I want a line telling me how many replies came while I was away, so that I know how much there is to catch up on.
3. As a player who gets a Reach-out, I want opening its alert to land me on the Reach-out, so that I read it first.
4. As a player who sent a Message and left before the reply finished, I want opening the Reply alert to land me at the start of that reply, so that I read it from its beginning.
5. As a player who left Watch mode running all night, I want to open the Chat at the first reply I haven't seen, even when there are thirty, so that I can read what was written in order.
6. As a player who read everything, I want the Chat to open as it does now, so that nothing changes when there is nothing new.
7. As a player, I want the Home Continue row and every alert to open the Chat the same way, so that every way in behaves alike.
8. As a player, I want a reply I followed while it streamed in to count as read, so that the line never names a reply I already saw.
9. As a player who read only half of a long reply, I want the Chat to open at the start of that reply, so that the unread half is not skipped.
10. As a player, I want the "new replies" line to stay put while I read on, so that the thread doesn't jump under me.
11. As a player, I want sending a Message to count everything before it as read, so that the line is gone once I have moved the story on.
12. As a player using the Visual novel view, I want the Chat to open at the first step of the first new reply, so that I can press Next through what I missed.
13. As a player who reads in the Visual novel view and then switches to the thread, I want the same place in both, so that switching views never loses or repeats replies.
14. As a player who opened a Chat from a Bookmark or a search result, I want to land where I asked, so that remembering my place never overrides a place I chose.
15. As a player, I want a taken-back or edited Message not to break the place, so that the Chat falls back to opening as it does now instead of landing somewhere wrong.
16. As a player using a screen reader, I want the new-replies line read as a separator with its count, so that I know where the new part starts.
17. As a player whose own Messages came from another device, I want only AI replies counted as new, so that the count means what others wrote.
18. As a player in a private window, I want the Chat to open as before, so that a storage error never breaks opening a Chat.

## Implementation Decisions

- **The place.** There is one place per Chat on this device: the id of the newest Message read to the end. It only moves forward, so scrolling back to reread something does not move it back.
- **Read, in the thread.** A Message is read once its bottom edge has been inside the thread's visible area.
- **Read, in the Visual novel view.** A Message is read once its last step has been shown.
- **Sending a Message, Continue or Regenerate** moves the place to the newest Message. Everything before the user's own turn counts as read.
- **Where the place is kept.** It is kept in the browser's local storage on this device only, one key per Chat, the same pattern as the Book's place. It is not stored on the server and does not sync between devices.
- **When it is written.** It is written as the user scrolls or steps (at most a few times a second), and when the page is hidden or left.
- **Opening a Chat in the thread.** Precedence, highest first:
  - the place the Visual novel view was showing, when switching views (existing behaviour);
  - the URL's hash (Bookmarks, search results);
  - the remembered place, when one or more AI Messages come after it;
  - the bottom.
  If the remembered Message no longer exists, the bottom is used. Alerts carry no hash, so a Reach-out, Reply alert or Watch alert lands through the remembered place.
- **Opening a Chat in the Visual novel view.** It opens at the first step of the first AI Message after the remembered place. When there is none, or the remembered Message is gone, it uses its current opening step (the newest reply's first step). There is no counter in this view.
- **How many.** However many new replies there are, the Chat opens at the first one. The existing way down to the end stays for skipping ahead.
- **The line.** "N new replies" ("1 new reply" for one) sits just above the first AI Message after the remembered one. The thread opens with that line at the top of the view. N counts only AI Messages. The line is a separator element whose accessible name carries the count. The words follow the app's existing "New reply" alert wording; no glossary term is added.
- **While open.** The line stays where it is for the whole visit, and goes when the user sends a Message, Continues or Regenerates. A reply that streams in while the user follows it at the bottom counts as read once its end is shown, so no line appears for it later.
- **Following new replies.** The existing "stay at the end while following" behaviour is unchanged. Opening at the remembered place leaves the user away from the end, so a streaming reply does not pull the view down until they scroll there.
- Nothing changes in the API. The Chat already returns every Message with its id and kind.

## Testing Decisions

- A good test opens a Chat the way the user does and checks what is in view and what the line says. It never reads the storage key.
- Seam: Playwright e2e at the Chat screen against the e2e API, as in the chat-reading, watch-mode and reach-outs specs. New replies arrive while "away" through the same e2e helpers those specs use (a Reach-out sent by the test clock, Watch replies).
- Cases in the thread:
  - read to the bottom, leave, a Reach-out arrives, open: the Reach-out is in view under "1 new reply";
  - two Watch replies arrive while away: "2 new replies", with the first of them at the top;
  - nothing new: opens at the bottom with no line;
  - half of a long reply read: opens at that reply's top;
  - a hash from a Bookmark wins over the remembered place;
  - the remembered Message was taken back: opens at the bottom;
  - after a Send, the line is gone and the next open shows no line;
  - a reply followed while streaming shows no line on the next open.
- Cases in the Visual novel view:
  - two new replies: opens at the first step of the first one;
  - stepped to the last step of a reply, switched to the thread: that reply counts as read there.
- Check the line at 360px and 320px as well as the e2e's 390px.

## Out of Scope

- Syncing the place between devices, or keeping it on the server.
- Unread counts on the Home list or the Chat list.
- Counting the user's own Messages as new.
- A place inside a long Message: the place is always a whole Message.
- Skipping straight to the newest reply when many came: scrolling down does it.

## Further Notes

Reach-outs, Reply alerts and Watch alerts all open the Chat at the same address, with no hash. The remembered place is what makes them land on what the user missed.
