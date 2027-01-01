import { describe, expect, it } from 'vitest';

import { distance, Face, FACES, Spot } from '../lib/painted-room';
import { advance, OWNER_TURN_SPEED, settle, stroll, tilesOf, turn, Walker, walker } from '../lib/painted-walker';

const A = 1 / 60;
const someone = (face: Face, path: Spot[] = [], speed = 1.75): Walker => ({ ...walker('baker', { col: 0, row: 0 }, speed, face), path });
/** Every way they showed, one after the other, and how long it took. */
function seen(who: Walker, seconds: number, each: () => void = () => stroll(who, A), speed?: number) {
    const ways: Face[] = [who.shows];
    let last = 0;
    for (let t = A; t < seconds; t += A) {
        each();
        settle(who, A, speed);
        if (who.shows !== ways.at(-1)) {
            ways.push(who.shows);
            last = t;
        }
    }
    return { ways, last };
}
const beside = (a: Face, b: Face) => [1, 7].includes(Math.abs(FACES.indexOf(a) - FACES.indexOf(b)));

it('takes old Elsie shorter steps than everybody else, as she is drawn, so that her feet do not slide', () => {
    const elsie = walker('elsie', { col: 0, row: 0 }, 0.85, 'se');
    expect(tilesOf(elsie)).toBe(0.8);
    expect(tilesOf(someone('se'))).toBe(1.22);
});

describe('turning', () => {
    it('goes through every side between, the shorter way round, each side long enough to be seen, half a turn in under 1 s', () => {
        for (const from of FACES) for (const to of FACES) {
            const who = someone(from);
            turn(who, to);
            const { ways, last } = seen(who, 1);
            expect(who.shows).toBe(to);
            ways.slice(1).forEach((way, i) => expect(beside(way, ways[i]), ways.join(' ')).toBe(true));
            const off = Math.abs(FACES.indexOf(from) - FACES.indexOf(to));
            expect(ways).toHaveLength(Math.min(off, 8 - off) + 1);
            expect(last).toBeLessThan(1);
            if (off % 8 !== 0) expect(last).toBeGreaterThan(0.12 * (Math.min(off, 8 - off) - 0.5));
            if (Math.min(off, 8 - off) === 4 && from !== 'n' && to !== 'n') expect(ways, 'by the front').toContain('s');
        }
    });

    it('takes the owner a tenth of a second or so, who is on the way at once', () => {
        const owner = someone('nw', [{ col: 5, row: 0 }], 4.3);
        advance(owner, A);
        expect(distance(owner.at, { col: 0, row: 0 })).toBeCloseTo(4.3 * A);
        expect(owner.face).toBe('se');
        expect(seen(owner, 0.5, () => advance(owner, A), OWNER_TURN_SPEED).last).toBeLessThan(0.17);
    });

    it('is not seen with reduced motion', () => {
        const who = someone('nw');
        turn(who, 'se');
        settle(who, Infinity);
        expect(who.shows).toBe('se');
    });

    it('keeps one side on a path that zigzags', () => {
        // Half tiles straight on and aslant by turns, as a way round things comes out: 0 and 45 degrees.
        const path = Array.from({ length: 24 }, (_, i) => ({ col: (i + 1) * 0.5, row: Math.ceil(i / 2) * 0.5 }));
        const who = someone('se', path);
        const { ways } = seen(who, 9);
        expect(who.path).toHaveLength(0);
        expect(ways.length).toBeLessThanOrEqual(2);
    });

    it('does not turn straight back when the way only winds a little', () => {
        // Half a side round, and then most of it back again.
        const who = someone('se', [{ col: 2, row: 0 }, { col: 3, row: 1 }, { col: 7, row: 1.7 }], 1.5);
        const turns: Array<[Face, number]> = [];
        for (let t = 0; t < 6; t += A) {
            stroll(who, A);
            const before = who.shows;
            settle(who, A);
            if (who.shows !== before) turns.push([who.shows, t]);
        }
        expect(turns.map(([face]) => face)).toEqual(['s', 'se']);
        expect(turns[1][1] - turns[0][1]).toBeGreaterThan(1.3);
    });

    it('looks the way of its place with the last steps already, and never walks up to it backwards', () => {
        const who = { ...someone('se', [{ col: 4, row: 0 }], 1.5), ends: 's' as Face };
        while (who.path.length > 0) {
            stroll(who, A);
            settle(who, A);
        }
        expect(who.shows).toBe('s');
        const other = { ...someone('se', [{ col: 4, row: 0 }], 1.5), ends: 'nw' as Face };
        expect(seen(other, 4).ways).toEqual(['se']);
    });

    it('takes a corner side by side and never shows more than a side off the way they go', () => {
        const who = someone('se', [{ col: 4, row: 0 }, { col: 4, row: 4 }, { col: 0, row: 4 }]);
        const { ways } = seen(who, 9, () => {
            const { col, row } = who.at;
            stroll(who, A);
            if (distance(who.at, { col, row }) < 0.001) return;
            const off = Math.abs(FACES.indexOf(who.shows) - FACES.indexOf(who.face));
            expect(Math.min(off, 8 - off)).toBeLessThanOrEqual(2);
        });
        expect(ways).toEqual(['se', 's', 'sw', 'w', 'nw']);
    });
});

describe('walking', () => {
    it('starts and stops softly, and still gets there', () => {
        const who = someone('se', [{ col: 4, row: 0 }]);
        const speeds: number[] = [];
        for (let i = 0; i < 240 && who.path.length > 0; i++) {
            const { col } = who.at;
            stroll(who, A);
            settle(who, A);
            speeds.push((who.at.col - col) / A);
        }
        expect(who.at).toEqual({ col: 4, row: 0 });
        expect(speeds[0]).toBeLessThan(0.2);
        expect(Math.max(...speeds)).toBeCloseTo(1.75);
        expect(speeds.at(-2)).toBeLessThan(0.8);
        speeds.slice(1, -1).forEach((speed, i) => expect(Math.abs(speed - speeds[i])).toBeLessThan(0.25));
        expect(speeds.length * A, 'half a second later at most').toBeLessThan(4 / 1.75 + 0.5);
    });

    it('turns on the spot before going back, and is on the way for everybody else', () => {
        const who = someone('nw', [{ col: 4, row: 0 }]);
        stroll(who, A);
        expect([who.moving, who.onSpot, who.at.col]).toEqual([true, true, 0]);
        for (let t = 0; t < 0.5; t += A) {
            stroll(who, A);
            settle(who, A);
        }
        expect(who.onSpot).toBe(false);
        expect(who.at.col).toBeGreaterThan(0.1);
    });

    it('gets round a hairpin bend', () => {
        const who = someone('se', [{ col: 1, row: 0 }, { col: 0.9, row: 0 }, { col: 0.9, row: 0.05 }, { col: 1.5, row: 0.05 }, { col: 0, row: 0.1 }]);
        for (let i = 0; i < 600; i++) {
            stroll(who, A);
            settle(who, A);
        }
        expect(who.path).toHaveLength(0);
    });

    it('steps by the way covered, however fast they go', () => {
        for (const most of [1, 0.35]) {
            const who = someone('se', [{ col: 3, row: 0 }, { col: 3, row: 2 }]);
            for (let i = 0; i < 1200; i++) {
                stroll(who, A, most);
                settle(who, A);
            }
            // A little more or less, so that it begins and ends where one leg passes the other.
            expect(Math.abs(who.walked - 5)).toBeLessThan(0.75);
            expect((who.walked / tilesOf(who)) % 0.5).toBeCloseTo(0.3, 1);
        }
    });
});
