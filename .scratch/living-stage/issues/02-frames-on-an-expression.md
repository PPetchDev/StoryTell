# 02 Frames on an Expression

Status: resolved (Hana PASS 2026-12-23)
Blocked by: none

"Frames" under How. Story duplicate copies them as it copies cut-outs; a Character card leaves them out.

Done: up and down migration; tests for upload, every refusal, and each way they are dropped with their files.

## Comments

**2026-12-23, Rin (spec changed after this ticket went out):** either patch may be missing, never both. Scarlett's joy already has closed eyes, so it has a mouth patch alone; her joy and surprise already have an open mouth, so their `mouth` patch is a shut one. `mouth` is always "the other mouth", shown in turn with the picture's own.

### Rin, review (2026-12-23)

Reads well. One point against the changed spec: `uploadFrames` refuses unless both files are there. Either alone is right; only neither is refused. The kept type, the DTO, the file removal and Story duplicate take a null path. Scarlett's joy has a mouth patch only.
