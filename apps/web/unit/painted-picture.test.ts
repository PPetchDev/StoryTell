import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { pictureOf } from '../lib/painted-picture';
import { Face, faceOf } from '../lib/painted-room';
import { turn, walker } from '../lib/painted-walker';
import { characterSheet, ownerSheet } from '../lib/walk-sheet';

const atlas = JSON.parse(readFileSync(new URL('../public/room/painted/valcrest-2/things-4.json', import.meta.url), 'utf8')) as { rects: Record<string, number[]> };
const names = new Set([...Object.keys(atlas.rects), ...[ownerSheet, characterSheet('liora')].flatMap((sheet) => sheet.pictures.map((one) => one.name))]);
const has = (name: string) => names.has(name);
const FACES: Face[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

/** Every picture somebody shows in two rounds of steps that way, as "ne" or "ne mirrored". */
function shown(look: string, face: Face, options: { moving?: boolean; person?: boolean; before?: Face } = {}): string[] {
    const who = { ...walker(look, { col: 0, row: 0 }, 1, options.before ?? 'se'), ...(options.person ? { person: {} } : {}) };
    turn(who, face);
    who.moving = options.moving ?? true;
    const out = new Set<string>();
    for (; who.walked < 1.6; who.walked += 1 / 60) {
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

    it('is Liora from the front, and the nearest side where she has no picture', () => {
        const way = (face: Face, before?: Face) => shown('liora', face, { before })[0].replace(/walk_(\w+)_0/, '$1');
        expect(FACES.map((face) => way(face))).toEqual(['ne', 'ne', 'se', 'se', 's', 'sw', 'sw', 'nw']);
        expect(way('n', 'sw'), 'on the side she last looked to').toBe('nw');
        expect(way('n', 'e')).toBe('ne');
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

    it('is a letter for a Character without a sprite', () => expect(pictureOf(walker('letter-1', { col: 0, row: 0 }, 1, 's'), has)).toEqual({ name: 'letter-1', mirrored: false }));
});
