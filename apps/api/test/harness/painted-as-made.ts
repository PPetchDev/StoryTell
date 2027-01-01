/**
 * What GET /api/painted-rooms/:key answers, with the pace the townspeople had until 2026-12-31 (1.75 to 2.23 tiles a second, in the order of
 * the list), without Elsie's third stop of the morning in the Tea House, without the Exchange on Valcrest's signpost, without the files of who has a picture of their own and without
 * Mother Liora's own spot in the Cathedral. The hashes of the Rooms on live were taken then: held against
 * this text they still say that nothing else has changed.
 */
export function asMade(text: string): string {
    let n = 0;
    return text
        .replace(/"speed":[\d.]+,"rounds"/g, () => `"speed":${Number((1.75 + (n++ % 5) * 0.12).toFixed(2))},"rounds"`)
        .replace(/,"sheets":\{[^}]*\}/, '')
        .replaceAll('[{"stop":"window"},{"stop":"by-the-fire"},{"stop":"far-table"}]', '[{"stop":"window"},{"stop":"by-the-fire"}]')
        .replace('"standing":[{"col":5,"row":12,"face":"sw","for":"Mother Liora Halvendel"}],', '')
        .replace(' The Aurum Exchange is down a side lane: open In this Place to go in.', '');
}
