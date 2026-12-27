# 04 The look of the Chat (web)

Status: ready-for-agent
Type: AFK
Blocked by: nothing; the player's Signature comes from 03

The brief: `C:\Users\titiw\OpenBot\Shared\UI Design\briefs\2026-12-26-ink-step-2-chat.md`. Where this ticket differs, this ticket wins.

## The player has a picture too (the owner, seq 10150)

"แสดงรูปของฉันให้เหมือนตัวละครอืนได้ไหม?": the player's picture shows like the other Characters'. This replaces "The player's message" in section 5 of the brief wherever the player has a picture.

- Every Message of the player with words has a picture above it, like a Character's first line: the same height, Place, slant, lines, label, balloon with a tail, and the player's piece by the same rule.
- The figure is the Cut-out of the Message's face. Without a face: the Role image's own Cut-out, else the proud one, else the joy one, as on the Story page. No feeling is named.
- A face the Judge gives later changes the figure and nothing else: no box moves, on the screen or off it.
- A Message written as a Persona has the Persona's picture. A player without a picture, or with a picture and no Cut-out: as the Characters' states in section 3; without any, the drawn frame of section 5.
- The side, and how two pictures in a row look (the player's, then the first speaker's): Nao's addition to the brief.
- "Pictures in the Chat" off: none, for the player either.

## Decided by Rin

- The credit warning as in section 8 of the brief; the mark on Me not being seen inside a Chat on a phone is accepted, since the warning stands where the credit is spent.
- The fox tail is for the player of The Silver Fox of the Hushwood only, and must be black with a white tip: so are the tails in the Role's pictures.

**2026-12-26, built (Airi, seq 10194, 10209).** Build 2 holds the Chat and Hana's points on step 1. Continue on a slow line is 0.27 to 0.35 s later than live, from 1.27. The quick tap that did not take was the second-tap guard meeting a test that scrolled by script; the buttons are sound.

**2026-12-26, Nao on the Chat (seq 10203): FIX, two; the rest passes.** `briefs\2026-12-26-ink-step-2-review.md`, picture `review-step-2.png`.

1. Names under the round faces are the short ones, on one line: Who speaks next, About this Chat, the "… next" chip.
2. Home: a speaker whose figure is wide (0.9 of the frame or more in its upper 40%) stands behind the others; place and size stay. Today only Seraphiel.

And four new pieces in `handoff\pieces\`, sizes and offsets in the review: `royal-seal`, `fan`, `amethyst-lantern`, `lily-shield` (instead of `ribbon-clasp` for Isolde). All ten of The Silver Fox have one now.

**2026-12-26, Hana on build 3 (seq 10260): FAIL, four.**

1. Long Chats open slower than live, processor slowed 4x: Chat 9 (107 of the player's Messages) 3.1 to 4.3 s, Moonfox 6.9 to 13.1 s. Most of it is the balloon's line, `-webkit-mask-box-image` in `ink.css`: without it Chat 9 is 3.0 s. About 0.7 s more of style work on a first opening, perhaps `data-come` on `<html>` (not proven).
2. A Branch lost the faces of the player's Messages (on live too). Mended by Rin: `copyMessages` in `branch.service.ts` copies `face` and `face_by`; the new test in `branch.spec.ts` fails without it.
3. The picture and voice warning is gone from places that spend the credit. Decided by Rin, in place of "the mark on Me is enough":
   - Chat: the Dictate row of the + sheet says it in its note; a tap on Read aloud brings `PictureCreditBand` above the writing box, with Hide. The snapshot sheet and the door keep theirs.
   - Story editor (Characters, Cover, Places) and Personas: `PictureCreditBand` at the top of the page or by the button that spends.
   - Make and the Story page's New Chat or Start: low text credit is said there.
   - Home, Me and Settings: no band; the mark on Me stays.
4. `story-authoring.spec.ts:74` did not know the Role's Signature. Mended by Rin.

**2026-12-27, live as `678a29a`** (Hana: PASS on build 4, seq 10293; the owner's order, seq 10277). The balloon's line was not what slowed long Chats: all pictures were painted at once, their outlines worked out again, and two Thai fonts came late. After it (Rin): the Role tab says the picture credit too, above its picture; not on live yet.

**2026-12-27, the pieces drawn again** (the owner, seq 10329: "เอาชุดใหม่"). The ten of The Silver Fox are the ChatGPT set 2 (`Shared\UI Design\screens\ink-chatgpt-2026-12-26\handoff\pieces.md`), in `/ink/2/pieces/`, since `/ink/1/` is kept for good by browsers. Same names, so nothing on live's data changes. `ribbon-clasp`, which nobody has, is still the old hand.

**2026-12-27, the fox tail drawn whole** (the owner, seq 10351: "กรอบหางของ rin แบบนี้ปกติไหม? มันเหมือนโดนตัดนะ"). It was drawn as coming from behind a square corner, so its two straight cuts showed at the balloon's round one. The new one lies over the corner, both ends to be seen; the lantern's strap and shadow are mended for the same reason. Both in `/ink/3/pieces/` (`Shared\UI Design\screens\ink-tail-2026-12-27\pieces.md`). A piece is judged on the app's own balloon, at 3x: no straight cut may show.

**2026-12-27, every spoken line in the balloon** (the owner, seq 10363: "ทำไมบางอันมันกลับไปเป็น bubble chat ล่ะ???"). This wins over the brief, sections 3 to 5, where a later line had a round face and plain words.

- With Pictures in the Chat on, every spoken line is the drawn balloon in the speaker's colour, in Novel and in Bubbles, from its first word on; also for a Character with no picture, and for someone outside the cast (the neutral colour). Between Novel and Bubbles only the narration differs.
- The picture above a line comes by the same rule as before: a Character's first line in a reply, and a new face later in it.
- A line without a picture above has no round face and no tail; its width, line, name and type are the same.
- The name on a line opens the profile wherever no label does: on a line without a picture, and under the picture of a new face, which has no label.
- Pieces by the same count: only a first line under its picture may hold one.
- A late face adds its picture and the tail where nobody is looking, as before. On the screen nothing changes until then: there is no round face any more to show the new feeling first.
- Pictures off: as before, no faces and no balloons. The Opening preview in the Story editor keeps its round pictures.
