# 06 Introduced as: a name for the Story page that gives nothing away (API, then web)

Status: Hana PASS (2026-12-25), build 8; waits for the owner's word to go live
Type: AFK
Blocked by: nothing for the API; the web part after 05's fixes (same files)

The owner, 2026-12-25 (seq 9793): "ซ่อนชื่อ", to Rin's question about a Character whose card name is itself her Secret. In play she goes by another name, and the Story page must show that one.

## What it is

**Introduced as**: the name a Character has on the Story page, where the card's own name gives something away. The author writes it; empty means the card's name. Like an Introduction it is for the player only: no prompt ever holds it.

- `introducedAs` on a Character, a string, `''` for none, at most 80 characters, trimmed; the same refusals as `introduction`.
- Kept by Duplicate, and by our own Character card's export and import; another app's card leaves it empty.
- The Assistant and Draft from idea neither read nor write it.
- Wherever the card's name stands on the Story page, this one stands instead: the caption, the full screen, the initial, what a screen reader hears, an error, an address. The Chat, the Map and the editor keep the card's name.
- The editor: one field under the Character's Introduction, "Introduced as", with the line "The name on the Story page. Leave empty to use their Name."

## Acceptance

- [ ] No prompt of any kind holds it (the canary test of 01), and every prompt is byte for byte as before
- [ ] The migration goes up, down and up; the code on live (b8df936) runs with the column there
- [ ] With it filled in, the card's name is nowhere on the Story page, neither in its text nor in its labels
- [ ] Empty: the page is as it was

Setting it on live is a change to live content, which the owner's word covers for this one Character and this one field. It is done with the release, after a look at the live value.

**2026-12-25, Airi (seq 9821).** The card's name also stood in a Draft's "Fill in" line and in an error of the API: both closed. Left as it is: the card of a Draft on Home can still say "Fill in: <card name>", since the list of Stories does not bring this field; a Story that can be played is not touched by it.

For live: The Morning Star's Familiar, the Character whose Secret names her cover name: Introduced as "Clara".
