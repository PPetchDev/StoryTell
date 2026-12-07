# Spec: Wardrobe References

Status: built, committed (1bc986f) and deployed. Measured 2026-12-07 on deepseek-v4-flash via NanoGPT: 60 of 66 picks as expected, none invented, no broken JSON (the other 6 are a night-after-coronation scene that reads either way). Rule text changed from "name it and its clothing" to "describe its clothing" the same day (not yet committed). Writing the first Wardrobes to live waits for the user's OK.

Naming (2026-12-06): the author-written clothes are called **Wardrobe**, chosen by the user ("ตามแนะนำได้เลย"), because CONTEXT.md's **Outfit** already means the clothes a Character wears right now in one Chat. Limits chosen by Haru and accepted: name 80, words 1500, empty words cannot be drawn. This folder keeps its old name, `outfit-references`; the code says wardrobe.

## Problem Statement

Snapshots dress Characters in whatever their Reference image and Appearance show. In The Moonfox of Selvaria every princess's Reference image and Appearance is court dress, so a breakfast in the kitchen or a walk in the garden comes out as six women in gowns, tiaras and a crown. The player asked "where even is this?": the scene does not fit the place.

Two fixes were tried by hand on live chat 4 (2026-12-05):

- **Words only.** The scene writer was told to dress each Character for the place in the spirit of their Appearance, keeping regalia for occasions. The clothes did not change: the Reference image and the Appearance's court dress won.
- **Wardrobe pictures.** Wan 2.7 edited each Reference image into an everyday outfit (same person, pose and plain background, only the clothing changed), and the Snapshot sent that picture instead of the Reference image. Mireille came out in her everyday dress. Tamsin changed only in part: she kept her cape and tiara, which her Appearance still described. Empress Ysolde stayed in regalia, correctly, because the Chat tracked that outfit.

So a picture of the outfit is what moves the image model, and the Appearance must stop describing clothes for it to work.

## Solution

Each Character can have up to four **Wardrobes**, written by the author in the Character editor: a name ("Day to day", "Court", "Riding") and the words for the clothing. A Wardrobe can have a picture, drawn on Wan 2.7 from the Character's Reference image with one press, the same person with only the clothing changed.

When a Snapshot is taken, the scene writer sees each in-frame Character's Wardrobes and picks the one that fits what the story says they wear, or, where the story has not said, the place, time and occasion. The Snapshot then sends that Wardrobe's picture in place of the Reference image, and the scene names the Wardrobe's clothing. A Character with no Wardrobes, or none that fits, is drawn as today.

The Appearance keeps the face, body, hair, ears, tails and marks. Clothing moves into Wardrobes.

## User Stories

1. As an author, I want to give a Character several Wardrobes, each with a name and words, so that the app knows what they wear at court and what they wear day to day.
2. As an author, I want to draw a Wardrobe's picture from the Character's Reference image with one press, so that I don't have to make it outside the app.
3. As an author, I want the drawn Wardrobe to keep the Character's face, hair, build, ears, tails and art style, so that it is clearly the same person.
4. As an author, I want the drawn Wardrobe to keep the Reference image's pose, framing and plain background, so that the image model reads it like a Reference image.
5. As an author, I want nothing from the old outfit (gown, crown, tiara, cape) to stay unless the Wardrobe's words name it, so that an everyday Wardrobe really is everyday.
6. As an author, I want to draw a Wardrobe's picture again when I don't like it, so that a bad draw is not final.
7. As an author, I want to remove a Wardrobe's picture and keep its words, so that the Wardrobe still guides the scene writer.
8. As an author, I want to delete a Wardrobe, so that one I no longer need stops being picked.
9. As an author, I want to rename a Wardrobe and change its words, so that I can refine it.
10. As an author, I want a Wardrobe whose words changed after its picture was drawn to tell me the picture may no longer match, so that I know to draw it again.
11. As an author, I want the Draw press shown only when the Character has a Reference image and an Alibaba key is set, so that I never press a button that cannot work.
12. As an author, I want the Draw press to say it is working and to show an error in words when Alibaba refuses or times out, so that a failure is never silent.
13. As an author, I want at most four Wardrobes per Character, so that the scene writer's list stays short.
14. As an author on a 360px phone, I want the Wardrobes section to fit without sideways scrolling, so that I can edit it where I play.
15. As a player, I want a Snapshot of a kitchen breakfast to show the cast in their day-to-day Wardrobes, so that the picture fits the place.
16. As a player, I want a Snapshot of a court ball to show court Wardrobes, so that regalia appears when the occasion calls for it.
17. As a player, I want a Character whose outfit the story has tracked (for example the Empress in regalia) to be drawn in that tracked outfit, so that the Snapshot follows the story over the author's defaults.
18. As a player, I want a tracked outfit that matches one of the Character's Wardrobes to use that Wardrobe's picture, so that the tracked outfit is drawn faithfully too.
19. As a player, I want a tracked outfit that matches none of the Wardrobes to be drawn from the Reference image with the tracked words, as today, so that a robe or a disguise still shows.
20. As a player, I want a Character with no Wardrobes drawn exactly as today, so that Stories without Wardrobes do not change.
21. As a player, I want the Snapshot's scene text to describe the clothing of the Wardrobe each Character wears, so that the picture and the text agree. (Changed 2026-12-07 from "name the Wardrobe": a real-model run of 66 picks never wrote the name, and the image prompt already carries the picked Wardrobe's words. Showing the name on screen is not built.)
22. As a player, I want a Character whose Wardrobe picture file has gone missing drawn from the Reference image and the Wardrobe's words, so that a lost file never fails the Snapshot.
23. As a player, I want the Picture rating still to hold whatever Wardrobe is picked, so that a Wardrobe never pushes a Snapshot past 16+.
24. As the Owner, I want Wardrobe drawing to go to Alibaba only on an author's press, never in the background, so that the plan's rule against automation holds.
25. As the Owner, I want a Wardrobe draw recorded in the cost view at no charge, as Wan Snapshots are, so that I can count the Token Plan draws.
26. As the Owner, I want the Alibaba key never written to logs, errors or the database by this feature, so that it stays secret.
27. As the Owner, I want Wardrobe pictures stored like Reference images and deleted with their Wardrobe, Character or Story, so that no orphan files pile up.
28. As the Owner, I want a Story copy or Branch that copies Characters to copy their Wardrobes and pictures too, so that a copy is complete.
29. As an author, I want the Character card export to leave Wardrobes out, so that cards stay in the shared format.

## Implementation Decisions

- **Schema:** a new table of Character Wardrobes: Character, position (0 to 3), name, words, picture path (null until drawn), and the words the picture was drawn from (to tell when they have changed). Unique on Character and position, and on Character and lower-cased name. Deleting a Character deletes its Wardrobes.
- **Character response:** each Character carries its Wardrobes in position order: id, name, words, picture path, and whether the picture is stale (the words changed since it was drawn).
- **API:** under the Story's Character:
  - create a Wardrobe (name and words; refused past four);
  - update a Wardrobe's name, words or position;
  - delete a Wardrobe (and its picture file);
  - draw a Wardrobe's picture: one Wan 2.7 edit, waited on in the request, stored, then returned in the Character response;
  - remove a Wardrobe's picture.
  - Only the Story's owner may do any of these.
- **Drawing:** the same model, endpoint and size as the hand test (Wan 2.7 image edit through the Token Plan endpoint, 1024 by 1536, no watermark), through the Model gateway's existing Alibaba path. The prompt, from the hand-test prototype:

  ```text
  The same person as in the reference image: the same face, hair, build, ears, tail and art style,
  the same pose, framing and plain background.
  Change only the clothing to: <Wardrobe words> Nothing else from the old outfit stays:
  no gown, no crown or tiara unless named here.
  A grown adult with adult proportions. No text, no watermark.
  ```

  The picture URL Alibaba returns is downloaded at once and stored, as Wan Snapshots are. No retry and no Venice fallback: a failure is returned to the author in words. It is recorded as a new image call kind, priced at zero.
- **Alibaba rule:** the Alibaba Snapshots spec says Expressions, Place pictures and Outfit sprites never go to Alibaba and nothing in the background calls it. Wardrobe References are drawn only on the author's press, so they keep that rule. The spec's list gains Wardrobe References as an allowed press, and the Dressed stage's per-Chat outfit sprites stay on Venice.
- **Scene writer:** each in-frame Character's cast line lists their Wardrobes by name with their words, after the Appearance and the tracked outfit. The writer is told:
  - a tracked outfit wins; if it matches one of the Wardrobes, pick that Wardrobe;
  - with no tracked outfit, pick the Wardrobe that fits the place, time and occasion;
  - with a Wardrobe picked, the Wardrobe replaces every piece of clothing and jewellery the Appearance describes;
  - with none fitting, pick none and describe the clothing as today.

  The writer's structured output gains, per in-frame Character, the picked Wardrobe's name or none. A name that is not one of that Character's Wardrobes counts as none.
- **Image call:** for a Character with a picked Wardrobe that has a picture, that picture is sent in place of the Reference image, and the image prompt says the Character is the same person as in that reference image, wearing exactly its clothing. With a picked Wardrobe and no picture, the Reference image is sent and the scene names the Wardrobe's words. The cap of three Characters with one picture each is unchanged.
- **Appearance:** nothing in code strips clothing from Appearances. Moving clothing out of the Appearance is the author's work. The Character editor's hint under Appearance says to keep clothing in Wardrobes.
- **Character editor:** a Wardrobes section under the Appearance, one row per Wardrobe with its picture thumbnail, name, words, Draw (or Draw again), Remove picture and Delete. A stale picture shows a short note. Laid out to fit 320px.
- **Copying:** wherever a Story or Character is copied, its Wardrobes and their picture files are copied with it.

## Testing Decisions

- A good test drives the app from outside: an HTTP request with the fake Model gateway, then the response and the calls the gateway saw. No test reads private methods or the database directly to check behaviour.
- **Seams** (confirmed by the user, 2026-12-05):
  1. **The Snapshot prompt functions** (the scene writer's messages and the image prompt), as `test/snapshots.spec.ts` already does: Wardrobes in the cast line, the pick rules, and the image prompt's line for a Character drawn from a Wardrobe picture.
  2. **HTTP with the fake gateway:** the Wardrobe endpoints (create, the four-Wardrobe limit, update, delete removing the file, draw sending the Reference image and the Wardrobe words to the Alibaba edit, a failure returned in words, stale after the words change, owner only), and a Snapshot press where the fake writer picks a Wardrobe and the gateway receives that Wardrobe's picture in place of the Reference image; a missing picture file falls back to the Reference image; a Character with no Wardrobes is unchanged.
  3. **e2e:** the Wardrobes section in the Character editor at 390, 360 and 320px: add a Wardrobe, draw it (fake gateway), see the thumbnail and the stale note after editing the words.
- **Prior art:** `test/snapshots.spec.ts` (prompts and the Snapshot press with the fake gateway), `test/dressed-stage.spec.ts` (an edit of the Reference image, files deleted with their owner), the Alibaba Snapshots tests (the Wan path and the key never in errors), and `e2e/snapshots.spec.ts`.

## Out of Scope

- Writing the Moonfox Wardrobes to live. That is a live write and needs the user's OK; see Further Notes.
- Changing the Dressed stage. Its per-Chat outfit sprites stay on Venice and are drawn from the Reference image as now.
- Drawing Wardrobes on Venice or any host but Alibaba.
- Expressions per Wardrobe.
- Wardrobes in the Character card export or import.
- The Judge creating Wardrobes from the story by itself.
- The uncommitted Snapshot camera and clothing fixes of 2026-12-05 (the viewer line, the "dress for the place" rule, the viewer allowed in frame when the story puts them there). They ship on their own and this feature builds on them.

## Further Notes

- **Hand-test evidence (2026-12-05, live chat 4, The Moonfox of Selvaria):** about eight Wan 2.7 draws on the Token Plan. Wardrobe pictures edited from the Reference images were clean. With them in place of the Reference image, Mireille wore her everyday dress. Tamsin kept her cape and tiara, which her Appearance still described: this is why the Appearance must lose its clothing and the writer must be told a Wardrobe replaces it. The words-only fix changed nothing.
- **Not yet measured:** the hand test passed the Wardrobe picture in by hand. The scene writer picking a Wardrobe by name has not been tried; deepseek-v4-flash's choice on a kitchen breakfast is an assumption until the first build runs it.
- **First Wardrobes for live:** the draft "Day to day" outfits for Severine, Mireille, Tamsin, Odile, Ines and Empress Ysolde in the hand test's notes become each Character's "Day to day" Wardrobe, and the court dress in today's Appearances becomes their "Court" Wardrobe, leaving the Appearance with no clothing. That write to live waits for the user's OK.
- **Token Plan cost:** a Wardrobe draw costs about as much as a Wan Snapshot from the plan's Credits. Four Wardrobes for six Characters is 24 draws, plus redraws.
