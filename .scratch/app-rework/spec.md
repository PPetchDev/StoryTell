# Spec: Rework of the app, one door

Status: in progress
Design: `C:\Users\titiw\OpenBot\Shared\UI Design\briefs\2026-12-24-app-rework-direction.md` (shape A), `2026-12-24-chat-thread-novel-brief.md` (the thread). Facts: `2026-12-24-rework-facts.md`.

The user finds the app very hard to use: too much to choose from.

## Decisions (the user's, 2026-12-24)

1. **The thread:** a live picture above a speaker's first line, novel text, a device switch back for each. Suggested replies come on tap only, with a Send on each card.
2. **Shape A, one door:** round the text of a Chat stand only the things used while reading and answering; the rest is behind one door, sorted by what one wants. No tool is pinned beyond that.
3. **A tap on a Story opens its page**, not its newest Chat: what the Story is about, and its cast, shown beautifully; from there one goes on or starts anew. (This replaces the direction's "a tap plays".) The large Continue on Home still goes straight into the last Chat.
4. Nothing is removed without the user's word.
5. "The rest as recommended" (seq 9623): no tool is pinned, the build order below, each step on its own. Decision 3 stands over the direction's recommendation, since the user asked for the page in so many words.

6. **The Story page:** "แบบ A" (seq 9635), the line-up: the cast stands side by side, one in the light, a swipe brings the next. Design: `2026-12-24-story-page-direction.md`.

## The Story page: its words

Setting, Personality and Background are written for the model: long, and full of what a player should find out alone. So the page has words of its own:

- **Introduction** on a Story: two to four sentences for the player, at most 600 characters, may be empty.
- **Introduction** on a Character: one line, at most 140 characters, may be empty.
- No prompt ever holds them; every prompt stays byte for byte.
- They tell nothing from Secrets, Endings, Scenes to come or Loose ends.
- Empty: the page shows the picture and the name, and never the Setting or the Personality in its place.

The texts for the five Stories on live are written by the Story Design team and put there on the user's word.

## Order

0 the thread (Airi, in work) · 1 the composer and the row under a reply, with the thread brief's step 3 · 2 the door · 3 Home and the Story page · 4 Me · 5 Story editor and Make. Each goes live alone, on the user's word.

## Tickets

01 introductions (API)
