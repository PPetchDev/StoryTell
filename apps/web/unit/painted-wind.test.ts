import { describe, expect, it } from 'vitest';

import { streakOf } from '../lib/painted-river';
import { downwind, gust, lean } from '../lib/painted-wind';

/** Every moment of ten minutes at a place, 20 a second. */
const moments = Array.from({ length: 600 * 20 }, (_, i) => i / 20);

describe('the wind', () => {
    it('is calm most of the time, and a gust comes about every 15 s', () => {
        const felt = moments.map((time) => gust(300, 900, time));
        expect(felt.filter((push) => push > 0.1).length / felt.length).toBeLessThan(0.35);
        const starts = moments.filter((_, i) => i > 0 && felt[i - 1] <= 0.3 && felt[i] > 0.3);
        expect(starts.length).toBeGreaterThanOrEqual(38);
        expect(starts.length).toBeLessThanOrEqual(41);
        starts.slice(1).forEach((start, i) => expect(start - starts[i]).toBeGreaterThan(11));
        expect(Math.max(...felt)).toBeGreaterThan(0.9);
        expect(Math.max(...felt)).toBeLessThanOrEqual(1);
    });

    it('is one gust that crosses the town from left to right: the same push at each place, later the further on', () => {
        for (const time of [3, 4.5, 7, 21.3, 50]) {
            for (const [x, y] of [[-900, 200], [0, 700], [800, 1100]]) {
                expect(gust(x, y, time + downwind(x, y))).toBeCloseTo(gust(0, 0, time), 9);
            }
        }
        expect(downwind(370, 0) - downwind(0, 0), 'across a phone').toBeCloseTo(1.54, 1);
    });

    it('leans the trees one way in a gust, never jumps, and never out of the free edge of their picture', () => {
        const leans = moments.map((time) => lean(300, 900, time));
        moments.forEach((time, i) => {
            if (gust(300, 900, time) > 0.7) expect(leans[i]).toBeGreaterThan(1.8);
            expect(Math.abs(leans[i])).toBeLessThanOrEqual(5.3);
            if (i > 0) expect(Math.abs(leans[i] - leans[i - 1])).toBeLessThan(0.7);
        });
    });
});

describe('a lantern in the river', () => {
    /** A river from 100 to 220 px down, with a boat from x 40 on. */
    const river = (x: number, y: number) => y >= 100 && y < 220 && x < 40;

    it('shines down from the bank behind and up from the one in front, no further than the water goes', () => {
        expect(streakOf({ x: 0, y: 60 }, river)).toEqual({ x: 0, near: 100, far: 218 });
        expect(streakOf({ x: 0, y: 250 }, river)).toEqual({ x: 0, near: 218, far: 100 });
    });

    it('is not there over a boat, away from the river, or in a puddle of it', () => {
        expect(streakOf({ x: 50, y: 60 }, river)).toBeNull();
        expect(streakOf({ x: 0, y: 10 }, river)).toBeNull();
        expect(streakOf({ x: 0, y: 290 }, river)).toBeNull();
        expect(streakOf({ x: 0, y: 60 }, (_, y) => y >= 100 && y < 110)).toBeNull();
    });
});
