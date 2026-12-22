# 09 A late Diary entry writes over a taken-back reply

Status: resolved (Hana PASS 2026-12-22)
Blocked by: none

The user, 2026-12-22: "แก้ Diary เลย" (fix the Diary). Found while fixing 02: the entries Characters write by themselves (`autoDiaries`) check only the newest AI Message's id before the model call, and nothing after it. A Regenerate keeps the id, so an entry about the old reply is kept on the new one, and that Character then counts as having written there.

1. An entry about a reply since taken back or replaced (Regenerate, another Reply version, an edit, delete, Reset, Rewind) is dropped: checked and written in one transaction, by `state_revision` and position, as `recordMeanwhile` does.
2. The loop over the writers stops too: the reply read at its start may be a new revision by the second Character.
3. **A newer Message is no reason to drop it.** The user may send the next turn while an entry is being written; that entry is still true of its reply. Today it is kept, and it stays kept. So not `replyStillCurrent` as it is. A Character who has not started yet does not start at a reply with a newer reply after it, as before: they would write from Bonds, Memories and a Place that come later.
4. The entry the user asks for (`writeDiaryEntry`) runs under the turn lock and stays as it is, errors included.

Done: tests for each way in 1, for the second writer, for a next turn sent meanwhile (kept), and for the user's own entry; the new reply gets its own entry when due. No prompt line, no migration, no API shape.
