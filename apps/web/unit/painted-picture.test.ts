import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { Townsperson } from '../lib/painted-day';
import { pictureOf, riseOf } from '../lib/painted-picture';
import { Face, faceOf } from '../lib/painted-room';
import { settle, turn, walker } from '../lib/painted-walker';
import { ownerSheet } from '../lib/walk-sheet';

const atlas = JSON.parse(readFileSync(new URL('../public/room/painted/valcrest-2/things-4.json', import.meta.url), 'utf8')) as { rects: Record<string, number[]> };
/** Somebody drawn from the four corners and the front only. */
const FOUR_WAYS = ['ne', 'nw', 'se', 'sw', 's'].flatMap((way) => [`guest_stand_${way}`, ...Array.from({ length: 8 }, (_, k) => `guest_walk_${way}_${k}`)]);
const names = new Set([...Object.keys(atlas.rects), ...ownerSheet.pictures.map((one) => one.name), ...FOUR_WAYS]);
const has = (name: string) => names.has(name);
const FACES: Face[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

/** Every picture somebody shows in two rounds of steps that way, as "ne" or "ne mirrored". */
function shown(look: string, face: Face, options: { moving?: boolean; person?: boolean; before?: Face } = {}): string[] {
    const who = { ...walker(look, { col: 0, row: 0 }, 1, options.before ?? 'se'), ...(options.person ? { person: {} } : {}) };
    turn(who, face);
    settle(who, Infinity);
    who.moving = options.moving ?? true;
    const out = new Set<string>();
    for (; who.walked < 4; who.walked += 1 / 30) {
        const { name, mirrored } = pictureOf(who, has);
        expect(has(name), name).toBe(true);
        out.add(name.replace(`${look}_`, '') + (mirrored ? ' mirrored' : ''));
    }
    return [...out];
}

describe('which way they face', () => {
    it('is one of eight, by where they go on the ground', () => {
        for (const [cols, rows, face] of [[1, 0, 'se'], [1, 1, 's'], [0, 1, 'sw'], [-1, 1, 'w'], [-1, 0, 'nw'], [-1, -1, 'n'], [0, -1, 'ne'], [1, -1, 'e']] as const) {
            expect(faceOf(cols, rows)).toBe(face);
            expect(faceOf(cols * 0.01, rows * 0.01, 'n')).toBe(face);
        }
        expect(faceOf(0, 0, 's')).toBeNull();
    });

    it('turns eight times in a circle, however the hand shakes, 8 degrees past each border', () => {
        let face: Face = 'se';
        const turns: Face[] = [];
        for (let degree = 0; degree < 360; degree += 0.5) {
            for (const shake of [-7, 7, 0]) {
                const way = ((degree + shake) * Math.PI) / 180;
                const now: Face = faceOf(Math.cos(way), Math.sin(way), face)!;
                if (now !== face) turns.push(now);
                face = now;
            }
        }
        expect(turns).toEqual(['s', 'sw', 'w', 'nw', 'n', 'ne', 'e', 'se']);
        const at = (degree: number) => faceOf(Math.cos((degree * Math.PI) / 180), Math.sin((degree * Math.PI) / 180), 'se');
        expect([at(30), at(31), at(-30), at(-31)]).toEqual(['se', 's', 'se', 'e']);
    });
});

describe('the picture of somebody who walks', () => {
    it('is the owner from that side, all eight ways and in every step', () => {
        const drawn: Record<Face, [string, boolean]> = { n: ['n', false], ne: ['ne', false], e: ['e', false], se: ['se', false], s: ['s', false], sw: ['se', true], w: ['e', true], nw: ['ne', true] };
        for (const face of FACES) {
            const [way, mirrored] = drawn[face];
            const steps = way === 'e' ? 6 : 8;
            expect(shown('owner', face)).toEqual(Array.from({ length: steps }, (_, i) => `walk_${way}_${i}${mirrored ? ' mirrored' : ''}`));
        }
        expect(FACES.map((face) => shown('owner', face, { moving: false })[0])).toEqual(['stand_n', 'stand_ne', 'stand_e', 'stand_se', 'stand_s', 'stand_sw', 'stand_e mirrored', 'stand_ne mirrored']);
    });

    it('is somebody without all ways from the front, and the nearest side where they have no picture', () => {
        const way = (face: Face, before?: Face) => shown('guest', face, { before })[0].replace(/walk_(\w+)_0/, '$1');
        expect(FACES.map((face) => way(face))).toEqual(['ne', 'ne', 'se', 'se', 's', 'sw', 'sw', 'nw']);
        expect(way('n', 'sw'), 'on the side they last looked to').toBe('nw');
        expect(way('n', 'e')).toBe('ne');
        expect(way('e', 'ne'), 'from behind still, who came from there').toBe('ne');
        expect(way('w', 'nw')).toBe('nw');
    });

    it('is a townsperson from the front, from behind or from the side, with both legs', () => {
        for (const look of ['market', 'market2', 'smith', 'smith2', 'guard', 'lady', 'lady2', 'scholar', 'scholar2', 'sister', 'docker', 'baker', 'courier']) {
            expect(shown(look, 's', { person: true })).toEqual(['s0', 's1', 's2']);
            expect(shown(look, 'n', { person: true })).toEqual(['n0', 'n1', 'n2']);
            expect(shown(look, 'e', { person: true })).toEqual(['0', '1', '2', '3']);
            expect(shown(look, 'w', { person: true })).toEqual(['0 mirrored', '1 mirrored', '2 mirrored', '3 mirrored']);
            expect(shown(look, 'nw', { person: true, moving: false })).toEqual(['5 mirrored']);
            expect(shown(look, 's', { person: true, moving: false })).toEqual(['s1']);
        }
    });

    it('is a townsperson drawn all eight ways as soon as their pictures are there', () => {
        const drawn = new Set(['stand', ...Array.from({ length: 8 }, (_, i) => `walk_${i}`)].flatMap((act) => ['s', 'se', 'e', 'ne', 'n'].map((way) => `courtier_${act.replace('walk', `walk_${way}`).replace('stand', `stand_${way}`)}`)));
        const who = { ...walker('courtier', { col: 0, row: 0 }, 1.75, 'e'), person: {} } as unknown as Townsperson;
        expect(pictureOf(who, (name) => drawn.has(name))).toEqual({ name: 'courtier_stand_e', mirrored: false });
        turn(who, 'sw');
        settle(who, Infinity);
        who.moving = true;
        const steps = Array.from({ length: 8 }, (_, i) => pictureOf({ ...who, walked: (i + 0.5) * 0.1525 }, (name) => drawn.has(name)));
        expect(steps).toEqual(Array.from({ length: 8 }, (_, i) => ({ name: `courtier_walk_se_${i}`, mirrored: true })));
    });

    it('has as many pictures a walk as there are: sixteen, eight or six, in as many tiles', () => {
        for (const many of [6, 8, 16]) {
            const drawn = new Set(['jory_stand_se', ...Array.from({ length: many }, (_, i) => `jory_walk_se_${i}`)]);
            const who = { ...walker('jory', { col: 0, row: 0 }, 1.5, 'se'), person: {}, moving: true, pace: 1 } as unknown as Townsperson;
            const seen: string[] = [];
            for (let i = 0; i < many; i++) {
                who.walked = ((i + 0.5) / many) * 1.22;
                seen.push(pictureOf(who, (name) => drawn.has(name)).name);
            }
            expect(seen).toEqual(Array.from({ length: many }, (_, i) => `jory_walk_se_${i}`));
            expect(riseOf(who, (name) => drawn.has(name)), 'theirs is in the pictures').toBe(0);
        }
    });

    it('comes up with every step where the pictures do not, and not when they stand', () => {
        const who = { ...walker('baker', { col: 0, row: 0 }, 1.5, 'se'), person: {}, moving: true, pace: 1 } as unknown as Townsperson;
        const up = Array.from({ length: 9 }, (_, i) => riseOf(Object.assign(who, { walked: ((i + 1) / 8) * 1.22 }), has));
        [0, 0.8, 1.6, 0.8, 0, 0.8, 1.6, 0.8, 0].forEach((much, i) => expect(up[i]).toBeCloseTo(much));
        expect(riseOf(Object.assign(who, { moving: false }), has)).toBe(0);
    });

    it('is a letter for a Character without a sprite', () => expect(pictureOf(walker('letter-1', { col: 0, row: 0 }, 1, 's'), has)).toEqual({ name: 'letter-1', mirrored: false }));
});
