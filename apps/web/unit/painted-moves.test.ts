import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

// The one copy of the data is the API's: read here, never repeated.
import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import { onlyLook } from '../lib/painted-indoors';
import { banksNow, fliesNow, FLIES_STAND_AT, PaintedSway, puffsNow, Swinging, swayNow, swingOn } from '../lib/painted-moves';
import { PaintedRoomData, placeThings } from '../lib/painted-room';
import { Town } from '../lib/painted-town';
import { characterSheet, ownerSheet } from '../lib/walk-sheet';

const cottage = paintedRoomOf('lakeside-cottage-2') as PaintedRoomData;
const hushwood = paintedRoomOf('hushwood-2') as PaintedRoomData;

describe('the pictures', () => {
    it.each([['the Cottage', cottage], ['The Hushwood', hushwood]])('of %s: one for every thing, flame and lantern, and light enough for a first visit with Liora there', (_, room) => {
        const folder = path.resolve(import.meta.dirname, `../public/room/painted/${room.key}`);
        const atlas = JSON.parse(readFileSync(path.join(folder, 'things-4.json'), 'utf8')) as { bytes: Record<string, number>; rects: Record<string, number[]> };
        expect(room.things.filter((thing) => !atlas.rects[thing.picture])).toEqual([]);
        const flames = [...new Set([...(room.fire ? [room.fire] : []), ...room.lanterns!].map((one) => `${one.picture}.webp`))];
        expect(flames.filter((name) => !existsSync(path.join(folder, name)))).toEqual([]);
        const own = [...Object.keys(atlas.bytes), ...flames].map((name) => statSync(path.join(folder, name)).size);
        const walking = [ownerSheet, characterSheet('liora')].map(({ url }) => statSync(path.resolve(import.meta.dirname, `../public${url}`)).size);
        expect([...own, ...walking].reduce((sum, one) => sum + one, 0)).toBeLessThan(1_500_000);
    });

    it('keeps for each thing its place in the data, which its lanterns name', () => {
        const placed = placeThings(cottage.things, () => ({ width: 10, height: 10 }));
        expect(placed.every((thing) => cottage.things[thing.index].picture === thing.picture && cottage.things[thing.index].col === thing.col)).toBe(true);
        const holds = new Set(cottage.lanterns!.flatMap(({ on }) => (on === undefined ? [] : [cottage.things[on].picture])));
        expect(holds).toContain('swingoak');
        expect(holds).toContain('hottub');
    });
});

describe('mist and steam', () => {
    it('a bank goes to and fro within its drift and never leaves, thin as its data says', () => {
        const mist = cottage.mist!;
        for (let time = 0; time < 200; time += 1.7) {
            banksNow(mist, onlyLook('night'), time).forEach((bank, i) => {
                expect(Math.abs(bank.x - mist.banks[i].x)).toBeLessThanOrEqual(mist.drift + 1e-9);
                expect(bank.y).toBe(mist.banks[i].y);
                expect(bank.alpha).toBeLessThanOrEqual(mist.alpha.night + 1e-9);
                expect(bank.alpha).toBeGreaterThanOrEqual(mist.alpha.night * (1 - mist.breathes) - 1e-9);
            });
        }
        expect(banksNow(mist, onlyLook('day'), 0)[0].x).not.toBe(banksNow(mist, onlyLook('day'), 5)[0].x);
    });

    it('a puff is nothing where it begins and where it ends, and wider the higher it is', () => {
        const [steam] = cottage.steam!;
        const puffs = Array.from({ length: 500 }, (_, i) => puffsNow(steam, onlyLook('day'), i / 100)[0]);
        expect(puffs[0].alpha).toBe(0);
        expect(puffs.at(-1)!.alpha).toBeLessThan(0.01);
        for (let i = 1; i < puffs.length; i++) {
            expect(puffs[i].y).toBeLessThan(puffs[i - 1].y);
            expect(puffs[i].width).toBeGreaterThan(puffs[i - 1].width);
        }
        expect(steam.y - puffs.at(-1)!.y).toBeCloseTo(steam.rise, 0);
    });
});

describe('the fireflies of The Hushwood', () => {
    const flies = hushwood.fireflies!;

    it('keep to their spots, glow by turns, and never leave the wood without one', () => {
        const all = flies.swarms.reduce((sum, one) => sum + one.count, 0);
        for (let time = 0; time < 60; time += 0.7) {
            const now = fliesNow(flies, onlyLook('night'), time);
            expect(now.length).toBeGreaterThan(0);
            expect(now.length).toBeLessThan(all);
            for (const { x, y, shine } of now) {
                expect(shine).toBeLessThanOrEqual(1);
                expect(flies.swarms.some((one) => Math.abs(x - one.x) <= one.across * 1.25 && Math.abs(y - one.y) <= one.down * 1.3)).toBe(true);
            }
        }
    });

    it('sleep by day, are faint in the evening, and shine where they stand with reduced motion', () => {
        expect(fliesNow(flies, onlyLook('day'), 5)).toEqual([]);
        const most = (light: 'evening' | 'night') => Math.max(...fliesNow(flies, onlyLook(light), FLIES_STAND_AT).map((one) => one.shine));
        expect(most('evening')).toBeCloseTo(most('night') * flies.alpha.evening, 9);
        expect(most('night')).toBeGreaterThan(0.7);
    });
});

describe('the swing', () => {
    const sway = cottage.things.find((thing) => thing.sways)!.sways as PaintedSway;
    /** Its seat, 60 times a second; pushed at the seconds given. */
    const swinging = (pushes: number[], seconds: number) => {
        let now: Swinging = { left: 0, felt: 0 };
        return Array.from({ length: seconds * 60 }, (_, i) => {
            now = swingOn(now, sway, 1 / 60, pushes.some((at) => Math.round(at * 60) === i));
            return swayNow(sway, now, i / 60);
        });
    };
    const widest = (seat: number[]) => Math.max(...seat.map(Math.abs));

    it('hangs in the air a little, swings wide after a push, and is as before when that has died', () => {
        expect(widest(swinging([], 10))).toBeCloseTo(sway.most, 1);
        const pushed = swinging([2], 20);
        expect(widest(pushed.slice(120, 120 + 60 * 3))).toBeGreaterThan(sway.pushed * 0.7);
        expect(widest(pushed)).toBeLessThanOrEqual(sway.pushed);
        expect(widest(pushed.slice((2 + sway.dies + 1.5) * 60))).toBeLessThan(sway.most + 0.2);
    });

    it('never jumps, whenever it is pushed, or pushed again', () => {
        const calm = (2 * Math.PI * sway.pushed) / sway.seconds / 60;
        for (let at = 0; at < 3.4; at += 0.2) {
            const seat = swinging([at, at + 1.3], 6);
            seat.forEach((x, i) => i > 0 && expect(Math.abs(x - seat[i - 1])).toBeLessThan(calm * 2));
        }
    });

    it('knows of a push by what the owner used', () => {
        const town = new Town(cottage, { key: cottage.key, timeOfDay: null, doors: [] }, { owner: null, from: null, characters: [] }, { say: vi.fn(), enter: vi.fn(), stopped: vi.fn(), effect: vi.fn() });
        town.reduced = true;
        town.walkToUse(town.things.find((one) => one.kind === 'thing' && one.use.key === 'swing')!);
        expect(town.used.get('swing')).toBe(1);
    });
});
