Status: done

# Spec: Hide Characters you haven't met

From: [.scratch/backlog/issues/14-hide-characters-not-met.md](../backlog/issues/14-hide-characters-not-met.md)
Needs: no model
Grilled with the user: 2026-12-03 (every recommended answer taken).

## Problem Statement

A Chat shows the whole cast from the first reply: in the Dashboard, the Character profiles, the Memory graph, the Nudge row and every list that picks a Character. So in a Story whose every detail the user doesn't know, a glance gives away who is coming. The Duke who turns up in Chapter 4 already has a profile, a picture and a Bond bar. Profiles hide only Secrets and Arc directions.

## Solution

A Character is **met** (CONTEXT.md) in a Chat once they speak in, or are named in, one of its AI Messages, the Opening included. In a Chat that hides the unmet, every view of the cast in that Chat shows only met Characters, plus one "Not met yet" entry in place of the rest, with no names, no pictures and no count.

New Chats hide the unmet. Chats that exist before this ships keep showing the whole cast. A Chat menu switch, "Show the whole cast", turns hiding off or on for one Chat. The Story editor and the Story's own page always show everyone, and the Narrator always knows the whole cast.

## User Stories

1. As a player, I want a new Chat to show only the Characters I have met, so that the cast doesn't spoil who is coming.
2. As a player with Chats already under way, I want them to keep showing the whole cast, so that no one vanishes from a story I am in the middle of.
3. As a player, I want a Character to count as met once they speak in a reply, so that someone who has just appeared shows up at once.
4. As a player, I want a Character named in a reply to count as met too, so that someone the story is talking about can be looked up.
5. As a player, I want the Characters in the Opening counted as met from the start, so that the first scene's people are there when the Chat begins.
6. As a player, I want my own typing of a name not to meet anyone, so that a guess of mine never opens a profile early.
7. As a player, I want one "Not met yet" entry in place of all the unmet, with no count, so that I know there is more to come without learning how many.
8. As a player, I want unmet Characters' profiles not openable, so that their pictures, Appearance and Personality stay a surprise.
9. As a player, I want the Dashboard, the Memory graph and the Nudge row to leave out unmet Characters, so that no view gives them away.
10. As a player, I want the Items holder choice, Who's in this Chat and the Find sheet to leave them out too, so that no list in the Chat names them.
11. As a player who really needs to sit out an unmet Character, I want to turn on "Show the whole cast" to do it, so that the rare case still has a way.
12. As a player, I want a "Show the whole cast" switch per Chat, so that I can turn hiding off in a Story I wrote myself, or on in an old Chat.
13. As a player, I want taking back a reply to un-meet a Character it alone introduced, so that the cast matches the story as it now stands.
14. As a player, I want a Branch to show the Characters met up to its Branch point, with its source's switch, so that each path reveals the cast on its own.
15. As a player, I want the Story editor and the Story page to show the whole cast always, so that writing and setting up a Story is not hampered.
16. As a player, I want portraits in the thread and sprites on the stage to work as now, so that hiding never breaks a reply where someone new appears.
17. As a player, I want Reach-outs, Diaries, Meanwhile and every prompt to work as now, so that hiding is only about what I see, never how the story runs.
18. As a player using a screen reader, I want "Not met yet" read as such, so that I know the cast is not complete.
19. As a player on a 360px phone, I want "Not met yet" to take one slot, so that no view gets longer.

## Implementation Decisions

- **Glossary.** "Met" is now in CONTEXT.md.
- **How met is worked out.**
  - The API reads it off the Chat's AI Messages: the Characters of their speech parts, plus the cast names found in their text.
  - Name matching is the same whole-word matching of full name or first name that the presence helpers already use for Memories.
  - The user's own Messages never count.
  - It is never stored, so a Regenerate, a taken-back reply or a Branch changes it with no extra step.
- **The setting.**
  - A Chat column, "hide unmet": boolean, not null.
  - The migration sets it false on every existing Chat and true as the default for new ones.
  - It has a set endpoint like the Chat's other switches, and the Branch copy copies it.
  - The Chat menu shows it as "Show the whole cast", which is on when hiding is off.
- **API.** The Chat detail carries the met Character ids and the setting. The cast views keep taking their cast from the Story as now; the web filters by the met ids.
- **Web: what hides.** These views, in a Chat that hides the unmet:
  - the Dashboard;
  - Character profiles (unmet ones cannot be opened);
  - the Memory graph;
  - the Nudge row;
  - the Items holder choice;
  - Who's in this Chat;
  - the Find sheet's Character choices.

  Each shows met Characters plus one "Not met yet" entry (not focusable as a Character, read as "Not met yet") whenever at least one is unmet. There is no count.
- **Sitting out an unmet Character** is not offered while hiding is on. "Show the whole cast" makes it possible.
- **Not affected:**
  - prompts and background calls;
  - portraits in the thread and sprites on the stage;
  - Beliefs and the Scene strip, which only ever show what the story has already shown;
  - the Story editor and Story page;
  - Lore, Places and Endings.

## Testing Decisions

- A good test plays a Chat through the API (or the screen) and checks which Characters the user is shown. It never calls the matcher directly.
- **API seam** (the test app with the fake model gateway, as in the chats and branch specs), with scripted fake replies:
  - after an Opening that names one Character, only they are met;
  - a reply where a second Character speaks meets them;
  - a reply that only names a third meets them;
  - the user's Message naming a fourth does not;
  - a Regenerate that drops the second Character's lines un-meets them;
  - a Branch made before the second Character's reply has only the first met, and copies the setting;
  - a new Chat hides by default;
  - the setting can be turned off and on.
- **Migration check:** a Chat created before the migration reads "Show the whole cast" on.
- **e2e seam** (the Chat screen, as in the dashboard and character-profile specs):
  - the Dashboard, Nudge row, Items holder choice and Who's in this Chat show met Characters plus one "Not met yet";
  - an unmet profile does not open;
  - "Show the whole cast" shows everyone;
  - all of it at 360px.

## Out of Scope

- Hiding unmet Characters from prompts or from the story itself.
- Partial reveals, such as a name with no picture or a silhouette per Character.
- Hiding Places, Lore entries or Endings not reached yet.
- Meeting a Character because the user named them.

## Further Notes

The matcher counts any whole-word mention of a full or first name. A common first name used as an ordinary word in a reply could meet a Character early. The current cast names make that unlikely, and the switch is there if it happens. A model check is not needed, because nothing about the replies changes.

## Built (2026-12-04)

- The Chat has a `hide_unmet` column (migration HideUnmet): existing Chats get false and keep showing the whole cast; new Chats default to true. A Branch copies its source's setting. The Chat detail carries `hideUnmet` and `metCharacterIds`, worked out on each read from the Opening and the AI Messages; nothing about who was met is stored.
- The web filters by those ids: the Dashboard and its side glance (Characters, and Bonds toward anyone unmet), the Memory graph (colours still come from the whole cast), the Nudge row, the Items holder choice, Who's in this Chat and the Character profiles. Each shows one "Not met yet" with no name, picture or count. The Find sheet has no Character choices, so nothing changed there.
- "Show the whole cast" is a switch in the Chat menu, before "Characters live their own lives".
- A Character sat out while the whole cast showed is not counted in the Nudge row's "N sitting out" once hiding is back on.
- Not covered by e2e: an unmet profile cannot be opened from the UI at all (no chip, row or name leads to one), so only the code path guards it. A picked Memory card under the graph could still name an unmet Character in "known by"; Memories come from exchanges the Character was in, so in practice they are met.
- An Item held by a name outside the shown cast reads "Held by <name>". The Judge records holders only as the story shows them, so a holder is met by then.
