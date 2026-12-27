# 05 A piece under every picture (web)

Status: built, not committed (Airi, 2026-12-28)
Blocked by: nothing; the same files as `.scratch/speed/issues/05-opening-a-long-chat.md`

The owner saw Hazel's sunflower on one balloon and not on the next, and took it for a fault (seq 10580: "ทำไมบางอันมี บางอันไม่มี?").
They chose the new rule (seq 10584: "เอาแบบนี้").

## The rule
- A balloon in the Chat has its speaker's piece whenever a picture stands right above it, and never otherwise.
- The same for the Characters and the player, for a first line and for a new face later in a reply.
- A picture that comes late brings the piece and the tail with it, in the same frame, where nobody is looking (late-pictures.tsx).
- No piece: with Pictures in the Chat off, for a speaker with no picture (the player's drawn frame too), on a later line
  without a picture, and for someone who has no piece in their Signature.
- Home's balloon stays as it is.

This takes the place of the count in the brief of 2026-12-26 (the first line, then one with eight others between) and of
"Pieces by the same count" in 04. Nothing is counted over the thread any more.
