# 09 Which outfits are drawn

Status: resolved (Hana PASS, released on the user's word 2026-12-24)
Blocked by: none

The first round on live drew nine pictures and only two were right. What the Judge notes is often not a whole outfit, and the stage took every note for one:

- the usual clothes gone wet became a new outfit (a word for a state counted as a garment);
- "not described yet" was drawn;
- a cloak taken off and held was read as the outfit, so she got plain clothes in place of her own;
- an apron alone replaced the whole dress;
- a note that says a Character wears nothing was drawn.

## The rule

**Unsure means nothing is drawn**: their Expressions show, in their own clothes. One function decides, used by the drawing and by what the Chat answers, so pictures drawn wrongly before are no longer shown (their rows and files stay).

1. Only what is worn now counts. Left out: anything in brackets, held, carried, taken off, set aside, worn before, hair and body, and a state (wet, torn, dirty, open, rolled up).
2. **It names something that covers the body** (`coversBody`: a dress, leathers, a robe, a shirt with trousers): a whole outfit. Their usual one when its garments are the card's, whatever state they are in; else drawn as today.
3. **It names only something worn over clothes** (a cloak, a cape, a mantle, a shawl, a long coat): drawn from the Reference image as their own clothes, kept as they are, with that over them. Not when the card's usual look already has it.
4. **Anything else** (boots, gloves, an apron, glasses, jewellery, no garment at all): usual, nothing drawn.
5. **Unclothed, naked, bare, underwear or a towel alone: never drawn**, whatever else is named. The plain-clothes sentence in `outfitPrompt` has no use left: take it out.

A coat can be either: with nothing under it named, it is the outer layer.

## Done

- A table test, one row per case above and per rule, in made-up words: never the Chat's own text in the repo.
- The real notes: `C:\Users\titiw\OpenBot\Agents\agent-8d71f59f-6b90-4c1a-9e99-b547b23b3412\chat-review\outfits-expected.md` has all 13 with what each must give. Run them by a script outside the repo, all 13 right.
- An old wrong picture in the table is not answered by the Chat nor by `/stage`.
- Two real pictures on ModelScope's free quota: a cloak over her own clothes, on Aurelie's Reference image (`.data/living-stage/source/`), and the same for one other Character. Look at both: same person, own clothes visible under it.

## Comments

### Hana, first QA (2026-12-24): FAIL

All 13 notes of the first Chat right, but of 42 notes of other Chats 3 were drawn wrongly, and of 42 made-up ones 25. Listing what must not be drawn never ends.

### Rin: turn the rule round (2026-12-24)

**A note is drawn only when every word of it is understood.** This replaces the lists of what to refuse; points 1 to 5 above still say what is drawn once it is understood.

- Understood words: garments, colours, materials, patterns, cut and size, trims, small worn things (jewellery, glasses, belts), a harmless state (wet, muddy, torn at the hem), held props, joining words.
- A piece that is plainly held, taken off or worn before is left out as now, but only in a form that is known.
- **One word that is not understood, anywhere in the note: nothing is drawn**, the same answer as their usual clothes. So "exposed", "transparent", "lifted", "pooled", "birthday", "bared" need no list of their own.
- "Usual", "own", "same", "signature", "as always": their usual clothes.
- Places on the body or the garment ("at the top", "at the waist") are not garments. A cape, a capelet, a cloak and a mantle on the card are the same outer layer.
- The words that a prompt gets are only understood garment words, never the note's own free text.
- The rule gets shorter with this: take out every pattern that the new rule makes needless.

A true outfit left undrawn is fine. A wrong one is not.

Done, besides the list above: Hana's made-up notes in the table test, none drawn wrongly; and the 13 again.

### Hana, second QA (2026-12-24): FAIL on one point

No undressed Character and nothing taken off or held is drawn any more (682,614 forms searched; 42 real notes, none wrong). Left: their own clothes in other words are drawn anew ("elegant teal gown" for a "teal velvet gown"), and two outfits that differ in colour share one picture.

### Rin: colour and material decide (2026-12-24)

- **Their own clothes:** the card's clothing names a garment of the same kind, and the note names no colour and no material for it that the card's clothing does not have. Everything else said of it (elegant, plain, long, formal, court, school) counts for nothing. With no colour and no material named, it is their own.
- **Same kind:** dress, gown, ball gown, frock; coat, overcoat, greatcoat; shirt, blouse; skirt; trousers, pants, breeches, slacks; robe; cloak, cape, capelet, mantle.
- **Same colour:** one family for shades (navy, midnight, sapphire: blue; gold, golden; grey, gray, charcoal; and so on), the same for materials (wool, woollen). A shade of the card's family is the card's colour.
- Only the Appearance's clothing sentences count, never the colour of hair or eyes.
- **One picture for two notes** only when their colours and materials agree in the same way, besides the two thirds alike. No colour named agrees with any.
- **Lace** is a trim, not a cloth: a garment made of lace is not understood, so nothing is drawn.

Between the two mistakes, "their own clothes shown although it was another dress" is the one to make.

### Hana, third QA (2026-12-24): FAIL on one gap

55 real notes: none drawn wrongly, 11 true outfits left undrawn. Nothing undressed, taken off or held is drawn. Full API suite exit 0 (3401 passed, 2 skipped).

Left, 10 of 101 new made-up notes: their own clothes under a garment name the card does not use.

- "dress" for a card with a blouse, a bodice and a skirt; overskirt and underskirt are a skirt, a tailcoat is a coat, a jumper a sweater, dungarees are overalls, a kirtle a dress; mulberry is a purple.
- A long and a short dress of one colour share a picture.
- Rin's word on the unclear ones: a material the card does not name counts for nothing when the colour agrees; the model adds cloth of its own accord. A picture of a note without a colour is not used for one that names a colour.

### Hana, last gap (2026-12-24): PASS

55 real notes: none drawn wrongly, 11 true outfits undrawn. The 10 examples of the third QA right on the real cards, 62 new notes and 31 pairs without a wrong picture. Full API suite exit 0 (3412 passed, 2 skipped).

Small, for a later change: no test covers `KINDS.has(word)` in `usual look` reading (`outfit.ts:243`).
