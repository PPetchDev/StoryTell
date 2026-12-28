# 01: Holes in the figure where it has the background's colour

Status: third round built after QA's FAIL on pictures the rules had not seen, not yet through QA again (API, 2026-12-28). Nothing on live changed by this ticket.

## What was wrong

The soft cut-out clears every pixel close to the background's colour, wherever it lies, so that a closed gap opens. Shaded skin and cloth can have that very colour: the Place then shows through the middle of a Character (the owner, on Mira; Cordelia lost most of her corset).

## What it does now

Where the model file of the app's own remover (`isnet-anime.onnx`, `CUTOUT_MODEL`) is there, the model is asked where the figure is. Where it is sure of figure, well inside its outline, the cut-out is filled from the picture. The outline stays as the colour key cut it. Nothing ever becomes less opaque. Without the file, the cut-out is what it was.

A real gap stays open. One rule (`GAP` in `figure-fill.ts`) says what a gap is, in place of round two's table: a patch within 18 of the background's colour that ends at a drawn line or another colour all round. Shaded cloth, fur and skin fade out of the background's colour instead, whatever their size. Two limits on it: where the model has no doubt at all the patch must be broader than about nine pixels at 832 wide (the edging of a sash is drawn round too), and a patch much yellower than the background is a gap only where the model doubts it (skin, pale cloth, gold).

A hole shut in by the figure whose middle is far from the background's colour (25 or more) is filled whatever the model says: a gap shows the background, a little off. That is what a blue stone and pale cloth at a hem are.

- `figure-matte.ts` asks the model, `figure-fill.ts` fills, `softCutout(picture, matte?)` joins them.
- **The process is ended by the API** (`SIGKILL`) once its answer is there. Left to end by itself it could hang after `process.exit` for good, with some 200 MB (QA: 12 of 66 on Windows under load). Where the API goes away first, the process ends itself the same way.
- **A model file that cannot be used** (broken, half downloaded) is a warning in the log, and the cut-out is made by colour alone.
- All of it runs in the cut-out's own process. The model is asked of the picture as drawn, before an enlargement, and its memory is given back before the enlargement starts.

## Known limits

- **A small piece of skin or cloth with a line all round it**, near the background's colour, is still taken for a gap: the bare wrist in Cordelia's cuff (proud), her neck under the chin (thinking), the frill and the cuff linings of Solenne (violet background, 18 off), a little of June's petticoat. The largest is 158 pixels at 832 wide.
- **A flat panel of cloth in the background's colour with a sharp outline all round** would be opened, whatever its size. None of the 260 pictures has one.
- **A gap between things as pale as the background** has no line round it and stays filled: the white hair of the player's Role in Story 8 (hurt, love).
- **A narrow gap in dark clothes where the model has no doubt** stays filled: beside Vespera's glove (hurt, proud, sadness), Cordelia's sleeve (surprise, worried), the line under Blanche's hair (teasing). It cannot be told from the edging of a sash.
- A sliver right at the outline (inside a cat ear, a thin ribbon loop) is where the key and not the model decides.
- A hole that runs into the open background is no shut-in hole: the edge of Ysolde's cape at the picture's side.
- A model that crashes its whole process, and not only fails, still fails the cut-out; the old one stays.

## Checked, third round

QA's 86 unseen pictures: 56 to tune on, 30 kept aside (seven Characters and the Role never tuned on, two outfits, 4 of Vespera, 3 of Blanche; picked at random, `split.json`) and looked at only once the rule was fixed.

- The 30 kept aside, at Chat size: no hole in the figure in any. 24 clean; 6 keep a small patch of old background that the live maker opens (the Role of Story 8 hurt and love, Vespera hurt, proud, sadness and annoyed).
- The 56: no hole at Chat size. Of what the live maker opens, a thin red line under Blanche's hair is left (teasing, 76 pixels).
- The eight Characters (174 pictures) against round two, every changed place of 15 pixels or more looked at: 99 real gaps newly open (4670 pixels at 832 wide), 36 places newly open that are figure (2382 pixels, listed above by kind), two real gaps closed again (263).
- Tried and dropped: a shorter reach (16) and a stricter line (60). Each mends Solenne's frill in part and brings back the large patch beside Vespera's skirt.

## Checked, second round

Measured against the hand-mended files QA passed, 150 pictures (4 of the 154 left out: their mended file comes from another cut-out of the picture). Pixels at 832 wide, differences of more than 50 in alpha, single specks not counted. The mended files themselves keep old background in many gaps (between Mira's legs, in the crowns, in curls) and holes at hems, so every changed place of 6 pixels or more was looked at; "reviewed" is with those places put right.

| | wrongly open, reviewed | wrongly closed, reviewed | open, files as they are | closed, files as they are |
|---|---|---|---|---|
| Cordelia | 3295 to 2866 | 1124 to 454 | 2976 to 2990 | 1030 to 798 |
| June | 6141 to 5074 | 818 to 408 | 5050 to 5403 | 511 to 1512 |
| Liliane | 630 to 623 | 281 to 230 | 630 to 737 | 165 to 230 |
| Mira | 9832 to 9813 | 4347 to 245 | 9787 to 13065 | 1110 to 290 |
| Mirelle | 170 to 55 | 43 to 34 | 131 to 91 | 7 to 73 |
| Severine | 1414 to 907 | 1789 to 43 | 1414 to 2237 | 508 to 43 |
| Solenne | 2521 to 944 | 1906 to 817 | 927 to 1244 | 1624 to 2433 |
| Ysolde | 1516 to 808 | 1058 to 978 | 1341 to 951 | 910 to 1145 |

What is left as "wrongly open" is mostly places the first round opened too, and the mended file keeps closed.

## Checked, first round

- The 66 originals of Mira, June and Cordelia (enlarged on the graphics card to save time) and Rin's Joy, looked at on loud green. See-through spots shut in by the figure: Mira 1111 to 434, June 2769 to 399, Cordelia 1912 to 242, Rin's Joy 4 to 4.
- Cost on two cores of the PC, one cut-out: a wide picture 3.2 to 9.1 seconds, peak memory 233 to 988 MB; a small one enlarged first 246 to 263 seconds, 644 to 968 MB. Not measured on the VM.
- Tests: `test/figure-fill.spec.ts`.
