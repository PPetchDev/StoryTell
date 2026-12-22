# 05 Aims and traces

Status: resolved (Hana PASS 2026-12-22)
Blocked by: none (04 resolved)

Decisions 6 to 8. Holds in every Story, Quiet or Natural.

1. **An aim from their own life.** Today a Goal comes from the latest exchange only, so nearly every one is about the Role. Each Character also has one aim that is not about the Role (work, family, a craft, a worry on their card), kept while the errand of the moment changes. The Narrator sees both. Smallest way that works; no new background call.
2. **Meanwhile is mostly about that life.** The step is toward the aim of their own unless something urgent with the Role is open. It always starts with the Character's name, checked when read, not only asked for: "Went to the stables..." with no name reached Memory twice.
3. **Nobody in two places.** A Character on stage in the latest reply, narrated and silent as well as speaking, has no Meanwhile somewhere else at that reply.
4. **Traces.** A Character present may now and then mention what one who is away is doing, from the Meanwhiles in play. Never a Secret, never something the speaker could not know. Not in every reply.
5. **Busy when invited.** Called or invited, a Character is sometimes busy: puts it off or leaves early, with a reason from their own life. Not when it is urgent, not for a standing appointment, and never twice in a row for the same Character.

The turn prompt may change in Natural by these lines only. Lines that do not change by turn go in the cached system message.

Done: unit tests; eval scenes, 6 samples each, for an own aim kept beside an errand, a named Meanwhile, busy-when-invited, an urgent call that is answered, a trace, and a trace that does not leak a Secret.

## Comments

### Rin, review before QA (2026-12-22)

1. **What a Character is called.** Two places take the first word as the first name, so "Dame Isolde Blauvelt" answers to "Dame", "Lady Aurelie Vellacourt" to "Lady" (any "Lady Fox" makes her present), and `Juniper "June" Verdane` never to "June". It is in `company/quiet.ts` (an appointment with "Isolde" is missed) and `memory/present.ts` (who knows a Memory, and now who is on stage). The new Meanwhile check knows only the full name: "Isolde brushed her mare." becomes "Dame Isolde Blauvelt isolde brushed her mare."
   One helper in `names.ts`, used by all three: the full name, the quoted nickname, the given name after any title. Never a title alone, never a word two cast members share.
2. **Spoken of is not on stage.** `presentAtLatest` counts a name in anyone's speech, so a trace ("Isolde is at the archive") stops Isolde's own Meanwhile. Count who speaks and who is named in narration, not in speech.
3. **A late Meanwhile writes over a Regenerate**, as the stretch did. Use the same revision check in `recordMeanwhile`. The Diary has the same hole from before this feature: leave it, it goes to the user as its own fix.
