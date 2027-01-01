import { describe, expect, it } from 'vitest';

import { onlyLook } from '../lib/painted-indoors';
import { distance, toPoint } from '../lib/painted-room';
import { bubblesNow, Fish, PaintedBubbles, PaintedShoal, PaintedWell, Shoal } from '../lib/painted-underwater';

const day = onlyLook('day');
const well: PaintedWell = { col: 6.6, row: 12.4, up: 84, rise: 120, count: 7, seconds: 5.5, across: 9 };
const bubbles: PaintedBubbles = { size: { from: 6, to: 13 }, alpha: { day: 0.9, evening: 0.8, night: 0 }, wells: [well] };
const shoal: PaintedShoal = {
    col: 30.4, row: 10, cols: 2.6, rows: 5.6, seconds: 26, spread: 1, up: { from: 34, to: 62 }, length: 21,
    fish: [{ count: 6, back: [0.5, 0.7, 0.8], belly: [1, 1, 1] }, { count: 3, back: [0.9, 0.6, 0.3], belly: [1, 0.9, 0.7] }],
};

describe('bubbles', () => {
    it('rise straight enough from their well to where they are gone, no larger than the data says, and never all at once', () => {
        const from = toPoint(well);
        const counts = new Set<number>();
        for (let time = 0; time < 120; time += 0.37) {
            const now = bubblesNow(bubbles, well, day, time);
            counts.add(now.length);
            for (const { x, y, size, alpha } of now) {
                expect(Math.abs(x - from.x)).toBeLessThanOrEqual(well.across + 3.5);
                expect(from.y - y).toBeGreaterThanOrEqual(well.up);
                expect(from.y - y).toBeLessThanOrEqual(well.up + well.rise);
                expect(size).toBeLessThanOrEqual(13);
                expect(alpha).toBeLessThanOrEqual(0.9);
            }
        }
        expect(Math.min(...counts)).toBeLessThan(4);
        expect(Math.max(...counts)).toBeLessThanOrEqual(well.count);
    });

    it('none pops up or vanishes at once, and none shows at an hour without', () => {
        let before = bubblesNow(bubbles, well, day, 0);
        for (let time = 1 / 60; time < 60; time += 1 / 60) {
            const now = bubblesNow(bubbles, well, day, time);
            const near = (all: typeof now, { x, y }: (typeof now)[number]) => all.some((one) => Math.hypot(one.x - x, one.y - y) < 3);
            for (const one of now) if (!near(before, one)) expect(one.alpha).toBeLessThan(0.1);
            for (const one of before) if (!near(now, one)) expect(one.alpha).toBeLessThan(0.1);
            before = now;
        }
        expect(bubblesNow(bubbles, well, onlyLook('night'), 3).every((one) => one.alpha === 0)).toBe(true);
    });
});

describe('a shoal', () => {
    /** Every fish of every frame, 30 a second, after the first five seconds. */
    const swim = (seconds: number, people: Array<{ col: number; row: number }>, each: (now: Fish[], before: Fish[]) => void) => {
        const one = new Shoal(shoal);
        let before = one.now(0, 0, people);
        for (let i = 1; i < seconds * 30; i++) {
            const now = one.now(i / 30, 1 / 30, people);
            if (i > 150) each(now, before);
            before = now;
        }
    };

    it('is as many as the data says, keeps near its round, and swims without a jump', () => {
        swim(60, [], (now, before) => {
            expect(now).toHaveLength(9);
            now.forEach((fish, i) => {
                expect(Math.abs(fish.at.col - shoal.col)).toBeLessThan(shoal.cols + shoal.spread + 0.3);
                expect(Math.abs(fish.at.row - shoal.row)).toBeLessThan(shoal.rows + shoal.spread + 0.3);
                expect(distance(fish.at, before[i].at)).toBeLessThan(0.1);
                expect(fish.up).toBeGreaterThan(30);
                expect(fish.up).toBeLessThan(66);
            });
        });
    });

    it('swims round somebody who stands on its way: over none of their picture but a moment, and still without a jump', () => {
        for (const who of [{ col: 28.5, row: 11 }, { col: 31, row: 15.4 }, { col: 32.8, row: 8 }]) {
            const feet = toPoint(who);
            let [all, over] = [0, 0];
            swim(78, [who], (now, before) =>
                now.forEach((fish, i) => {
                    const { x, y } = toPoint(fish.at);
                    const [across, up] = [Math.abs(x - feet.x), feet.y - (y - fish.up)];
                    all++;
                    if (across < 14 && up > 4 && up < 62) over++;
                    // No faster than somebody in a hurry, in px of the drawing for a frame.
                    const last = toPoint(before[i].at);
                    expect(Math.hypot(x - last.x, y - last.y)).toBeLessThan(4);
                }),
            );
            expect(over / all, JSON.stringify(who)).toBeLessThan(0.004);
        }
    });
});
