import { describe, expect, it } from 'vitest';

import { reachesWide } from '../lib/figure';

/** RGBA of a picture 20 wide and 30 high, drawn where `at` says so. */
const drawn = (at: (x: number, y: number) => number) => Array.from({ length: 20 * 30 }, (_, index) => [0, 0, 0, at(index % 20, Math.floor(index / 20))]).flat();

describe('a wide figure', () => {
    it('reaches over nine tenths of the width in the upper part', () => {
        expect(reachesWide(drawn((x) => (x >= 1 && x < 19 ? 255 : 0)), 20, 30)).toBe(true);
        expect(reachesWide(drawn((x) => (x >= 1 && x < 18 ? 255 : 0)), 20, 30)).toBe(false);
        // Two wings with air between.
        expect(reachesWide(drawn((x) => (x < 3 || x > 16 ? 255 : 0)), 20, 30)).toBe(true);
    });

    it('is not one for a wide skirt, a soft edge, or nothing at all', () => {
        expect(reachesWide(drawn((x, y) => (y >= 12 ? 255 : x > 5 && x < 14 ? 255 : 0)), 20, 30)).toBe(false);
        expect(reachesWide(drawn((x) => (x > 5 && x < 14 ? 255 : 12)), 20, 30)).toBe(false);
        expect(reachesWide(drawn(() => 0), 20, 30)).toBe(false);
    });
});
