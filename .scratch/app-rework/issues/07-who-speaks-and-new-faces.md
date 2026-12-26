# 07 Who speaks, on every line; a new picture for a new feeling (web)

Status: resolved (on live 2026-12-26, 611163e)
Type: AFK
Blocked by: nothing; the brief is `2026-12-25-who-speaks-new-faces-brief.md` in Shared\UI Design\briefs

The owner, 2026-12-25 (seq 9865), after the first look at the new thread on live: "ต้นประโยคบอกด้วยสิว่าประโยคนี้ใครพูด และถ้าตัวละครนั้นๆ มีการแสดงสีหน้าใหม่ ต้องมีใหม่เพิ่มขึ้นมาด้วย" (say at the start of a line who speaks it, and when that Character shows a new expression, a new one must be added too).

## What it is

1. In novel text every line a Character speaks begins with their name, in their colour. Today the name stands only where the speaker changes, and not under a banner.
2. Within one reply, a Character whose feeling is another than at their last picture there gets a new picture above that line, in the new feeling. This takes the place of "a change of feeling adds none" and of "at most two" in the brief of 2026-12-24.

Both switches stay: Pictures off has names and no pictures.

## Facts (live, read only, last 30 days)

- Chat 9: 102 replies, 5.6 spoken lines and 3.4 speakers each. Changes of feeling in one reply: 1.5 on average, at most 4; none in 25, 1 or 2 in 53, 3 or 4 in 24.
- With the cap of two, a third and fourth speaker had no picture at all.
- 15 of 570 lines have no feeling.
- **The feelings come late:** the Judge tags the lines about 10 seconds after the reply is written (middle; 14 for one in ten). So a new picture is not known while the text streams, and putting one in moves what stands under it.
- The pictures of the whole Chat 9 were 34 MB with the cap; more of them needs a smaller file for the banner.

## Must hold

- A player who reads does not lose their place when the feelings arrive: the line they look at stays where it is.
- An old reply opens with all its pictures from the first paint.

**2026-12-25, built (Airi, seq 9886).** The copy to check: `C:\Users\titiw\OpenBot\Shared\who-speaks-build-1-2026-12-25\` (15 files on 2d1f9c7). With the feelings late, the text on the screen moved at most 0.19 px. A test Chat of 200 Messages scrolled from end to start: 66.6 MB before, 9.5 after, since the round faces and the pictures without a Cut-out no longer use the full file.

**2026-12-25, the owner (seq 9899): "ไม่ต้องแสดงชื่ออารมณ์"** (do not show the feeling's name). Rin: the plate of a large picture has the name only, a small picture has no plate. The feeling's name stays where it is a choice: Your face, and the faces on the Story page. In the same change, from Nao's review (seq 9895, FIX 1): the small picture uses the 1280 file, the same as the large one. Build 2: `C:\Users\titiw\OpenBot\Shared\who-speaks-build-2-2026-12-25\`.

**2026-12-25, the owner (seq 9902):** why does Scarlett's hat stand out over the place in some pictures and not in others; standing out is prettier. The small picture had no room above the place (the brief, part 4), so hats were cut. Rin: it has the same 28 px (35 at `lg`) as the large one, and is 148 px high (185), the place in it still 120 (150). A picture without a Cut-out fills the whole height, as before. Build 3: `C:\Users\titiw\OpenBot\Shared\who-speaks-build-3-2026-12-25\`.

**2026-12-25, Hana on build 1 (seq 9913): PASS in all she measured.** Late feelings: 0 px on the screen, every picture there once. Chat 9 on a phone, live to build 1: opening 18.8 to 7.6 MB, the whole Chat 31.1 to 24.0 MB, frames as before. Build 3 is still to be measured: its small pictures use a larger file.

To look at: in the WebKit engine a tap on Send does not send, on the code of live too, while a click does. Probably the emulation; it cannot be told apart from a fault on a real iPhone without one.

**2026-12-25, Hana on build 3 (seq 9924):** no feeling is named in a reply; sizes, late pictures and Chat 9 as before (opening 18.8 to 7.8 MB, the whole Chat 31.1 to 24.0). FAIL on one test, `e2e/theme.spec.ts`, which looked for the name's colour on the paragraph and not on the name. Rin: fixed; and the player's own round face no longer names its feeling in a tooltip or to a screen reader. Build 4: `C:\Users\titiw\OpenBot\Shared\who-speaks-build-4-2026-12-25\` (17 files).

**2026-12-25, hats and ears (Hana, seq 9930):** with the real art, nobody's head, hat, ear or crown is cut in The Silver Fox of the Hushwood, 9 Characters, every everyday feeling, both sizes, 390 and 1280. Next round: the halo of Seraphiel (The Morning Star's Familiar) is cut at the top edge, plainest in `thinking` and `smug`, on live today too; the raised hand of Nara (Welcome To Her Tribe) in `tired`, about 20 px.

**2026-12-25, the owner (seq 9944): "ย่อให้สั้น"** (make it short), to Rin's question about the full name at the start of each line. Rin: a line starts with what the Character is called: the nickname in quotes, else the given name after any title (`lib/short-name.ts`). Two in one cast who would be called the same keep their whole names, and so does anyone who is not of the cast. The plate on the large picture, the profile, what is stored and every prompt keep the whole name. Build 5: `C:\Users\titiw\OpenBot\Shared\who-speaks-build-5-2026-12-25\`.

**2026-12-26, Hana on build 5 (seq 9952): PASS.** The 35 real names are right. Next round: the API does not know a nickname in a tag (`@June:` for Juniper "June" Verdane), so such a line would have no colour and no picture; it has not happened in a real Chat.

**2026-12-26, on live (Hana, seq 9996).** Chat 9: 130 changes of feeling, 111 new pictures. The other 19 are lines in an outfit drawn in one feeling only (Aurelie 16, Isolde 3), so there is no other face to show. To look at: on the first opening of a Moonfox Chat the last picture had its place but no figure after about 4 seconds; the second time it was whole.

**2026-12-26, the owner (seq 9999): "ขนาดมันไม่เท่ากันอ่ะ แล้วก็เพิ่มความยาวกว่านี้หน่อยสิ"** (they are not the same size; and make them a bit longer), with a phone screenshot of a first picture and a new-feeling one. Rin: one size for every picture, 240 px on a phone (196 and 148 before) and 300 px at `lg` (245 and 185); the faces are as large as in the first picture before, and may stand up to 40 px lower, so more of the body shows. The width was the whole screen already. The plate stays on the first picture alone. Build 1: `C:\Users\titiw\OpenBot\Shared\same-size-build-1-2026-12-26\`.

**2026-12-26, Hana on same-size build 1 (seq 10022): PASS.** One height at five widths; late feelings 0 px; Chat 9 as heavy as before (7.75 MB, 24.02 in all) and about 10% longer; Seraphiel's halo is whole in every feeling, the tips of her wings are still cut. Next round (Airi): `e2e/story-map-arrange.spec.ts:314` fails now and then, on the code of live too (11 of 12): probably its click falls in the 60 ms after a drop in which `arrange-screen.tsx` takes none. The test at `who-speaks.spec.ts:264` is still named "both sizes".
