# 01 Trial on ModelScope

Status: resolved (the user said yes to the pictures, 2026-12-24)
Blocked by: none

Decision 4. No production code. With the app's own prompts and client: two Silver Fox places (one outdoors, one indoors with a window) in rain, snow, fog, storm and an eclipse, edited from their clear picture; three noted outfits from the Reference image, one of them with a feeling after it. Compare the two edit models the app offers. Pictures and a contact sheet in `.data/living-stage/trial/`.

Done: the sheet, seconds per picture, failures, how much of the day's quota it took, and a plain judgement per picture: same place or person, right weather or clothes, no people added.

## Comments

### Rin, first round looked at (2026-12-23)

**Host and model: Qwen-Image-2.1** for both uses. It keeps the place and the face, about 32 s a picture, no timeouts. Edit-2511 replaced the guild hall's roof with sky and changed Scarlett's face.

Outdoors: right in all five. Two faults, both in the prompts, so a second round before anything is built:

1. **Indoors it rains on the floor.** The prompt has to say what an inside is: weather only through windows and open doors, on the panes, and in the light and shadows; floor, furniture and air stay dry and clear; walls and roof stay. One prompt for both kinds of place, so nobody has to know which it is. Sun patches on the floor go when there is no sun (rain, fog and the eclipse still show them).
2. **The old clothes stay.** Isolde kept her armour and Aurelie her coral dress: `outfitPrompt` gives the whole Appearance, clothing included, after asking to leave it out. Take the sentences that describe clothing out of it (`garmentWords`), and say that everything worn in the picture is replaced. What is not named in the outfit but would leave her undressed gets plain matching clothes. A thing held (a wand, a sword, a ledger) is not clothing: `wornOnly` let a wand through and it became a broom.

Second round, Qwen-Image-2.1 only: the guild hall in all five, Mirror Lake in rain and fog again, the three outfits, one feeling on Isolde's new outfit.

### Rin, second round looked at (2026-12-23)

**Outfits: right way.** Isolde's leathers and Aurelie's cloak are what the story says. Left:

1. Scarlett's "cherry red dress" got trousers under it. The rule for missing clothes is too wide: add plain clothes only when the outfit names nothing that covers the body (a cloak alone, boots alone). A dress, a robe or a gown covers it.
2. Hers is her usual gown with ruined gloves, so nothing should be drawn at all: show what `isUsualOutfit` says, and mend it if it says no.
3. **`expressionPrompt` for ordinary Expressions goes back to what it was, word for word.** They are drawn from the Reference image, whose clothes the Appearance describes rightly, and `looksOnly` can drop a tail or hair "over her shoulders" with the clothes. The new wording is for a feeling in a drawn outfit only.

**Places: two prompts, not one.** Naming what must not be in the room puts it there, and the indoor words made the lake a veranda.

- Outdoors: the first round's prompt, as it was. All five were right.
- Indoors: never name the weather in the room, never say what is not there. Say only the light and what the windows and open doors show. Rain: a dull grey day, soft dim light, the lamps brighter, grey rain behind wet panes. Snow: cool white light, white branches and roofs outside. Fog: flat pale light, the panes white and blank. Storm: near dark outside, blue-white light at the windows, the lamps strong. Eclipse: deep dusk outside, the room lit by its candles; the ring is not mentioned.
- The Judge says `indoors` true or false beside the weather (ticket 03).

Third and last round for places: the guild hall in all five, one more indoor place with small windows in rain and storm, and Scarlett's dress. If indoors still fails, an indoor place keeps its clear picture and the user is told.
