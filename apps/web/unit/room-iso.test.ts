import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
    characterSprite,
    characterSpriteFile,
    characterSpriteFiles,
    ISO_HEAD,
    ISO_H,
    ISO_ORIGIN_X,
    ISO_ORIGIN_Y,
    ISO_SPRITE,
    ISO_TALL,
    ISO_WALL_H,
    ISO_WORLD_H,
    ISO_WORLD_W,
    ISO_W,
    IsoDrawable,
    isoBox,
    isoCellAt,
    isoCentre,
    isoDepth,
    isoDoorAt,
    isoDrawOrder,
    isoTap,
    isoTop,
    mirroredInstance,
    mirroredWalkDir,
    ownerHidden,
    ownerSpriteDir,
    pieceHeight,
    WALK_CANVAS,
} from '../lib/room-iso';
import { COLS, ROWS, ROOM_H, ROOM_W, TILE } from '../lib/room-walk';

// The Room's iso numbers (brief 2026-12-21-room-isometric-brief, sections 1, 2 and 6): the locked grid
// stays as it is, the world around it is the diamonds' reach, a tap lands on the diamond under it, and
// what is nearer the front draws on top of what is behind it.

describe('the locked Room numbers are untouched', () => {
    it('keeps the grid and the old square room the walking logic uses', () => {
        expect(COLS).toBe(15);
        expect(ROWS).toBe(18);
        expect(TILE).toBe(32);
        expect(ROOM_W).toBe(480);
        expect(ROOM_H).toBe(576);
    });
});

describe('the iso world', () => {
    it('is 792 x 444: every diamond\'s reach plus the headroom', () => {
        expect(ISO_W).toBe(48);
        expect(ISO_H).toBe(24);
        expect(ISO_HEAD).toBe(48);
        expect(ISO_ORIGIN_X).toBe(432);
        expect(ISO_ORIGIN_Y).toBe(48);
        expect(ISO_WORLD_W).toBe(792);
        expect(ISO_WORLD_H).toBe(444);
        expect(ISO_WALL_H).toBe(28);
        expect(ISO_SPRITE).toBe(64);
    });

    it('places cell (2,4) with its centre at (384,132), as the brief checks', () => {
        const top = isoBox({ col: 2, row: 4 }).T;
        expect(top).toEqual({ x: 384, y: 120 });
        expect(isoCentre({ col: 2, row: 4 })).toEqual({ x: 384, y: 132 });
    });
});

describe('a tap becomes the diamond under it', () => {
    it('finds the four corner cells by their centres', () => {
        expect(isoCellAt(isoCentre({ col: 0, row: 0 }).x, isoCentre({ col: 0, row: 0 }).y)).toEqual({ col: 0, row: 0 });
        expect(isoCellAt(isoCentre({ col: 14, row: 0 }).x, isoCentre({ col: 14, row: 0 }).y)).toEqual({ col: 14, row: 0 });
        expect(isoCellAt(isoCentre({ col: 0, row: 17 }).x, isoCentre({ col: 0, row: 17 }).y)).toEqual({ col: 0, row: 17 });
        expect(isoCellAt(isoCentre({ col: 14, row: 17 }).x, isoCentre({ col: 14, row: 17 }).y)).toEqual({ col: 14, row: 17 });
    });

    it('finds a cell by its centre and by a point well inside it', () => {
        expect(isoCellAt(384, 132)).toEqual({ col: 2, row: 4 });
        expect(isoCellAt(390, 134)).toEqual({ col: 2, row: 4 });
    });

    it('puts a point on a shared edge in the cell it opens into', () => {
        // The right corner of (2,4), shared with (3,4): the top corner of (3,4).
        expect(isoCellAt(408, 132)).toEqual({ col: 3, row: 4 });
        // The midpoint of the top-right edge of (2,4) stays in (2,4).
        expect(isoCellAt(396, 126)).toEqual({ col: 2, row: 4 });
    });

    it('says no walk for a point off the Floor, even inside the world', () => {
        expect(isoCellAt(100, 100)).toBeNull();
        expect(isoCellAt(780, 440)).toBeNull();
        expect(isoCellAt(10, 10)).toBeNull();
    });

    it('works through the Floor\'s rectangle, wherever the window has panned', () => {
        const panned = { left: -376, top: -240 };
        const spot = isoCentre({ col: 5, row: 9 });
        expect(isoTap(spot.x + panned.left, spot.y + panned.top, panned)).toEqual({ col: 5, row: 9 });
        expect(isoTap(-276, -140, panned)).toBeNull();
    });
});

describe('what draws on top of what', () => {
    it('sorts by the far-front cell, then pieces under Characters under the owner', () => {
        const bed: IsoDrawable = { kind: 'piece', box: { col: 2, row: 4, w: 1, h: 2 } };
        const walker: IsoDrawable = { kind: 'character', box: { col: 3, row: 6 } };
        const owner: IsoDrawable = { kind: 'owner', box: { col: 3, row: 6 } };
        expect(isoDepth(bed.box)).toBe(7);
        expect([walker, owner, bed].sort(isoDrawOrder)).toEqual([bed, walker, owner]);
        expect(isoDrawOrder(bed, walker)).toBeLessThan(0);
    });

    it('gives a 2 x 2 piece the depth of its far-front cell', () => {
        expect(isoDepth({ col: 7, row: 6, w: 2, h: 2 })).toBe(15);
        expect(pieceHeight('tree')).toBe(ISO_TALL);
        expect(pieceHeight('bed')).toBe(24);
    });

    it('hides the owner behind a tall piece in front, and not behind one behind', () => {
        const tree = { piece: 'tree', col: 7, row: 6, w: 2, h: 2 };
        expect(ownerHidden({ col: 7, row: 5 }, [tree])).toBe(true);
        expect(ownerHidden({ col: 7, row: 8 }, [tree])).toBe(false);
        // What the owner walks over never hides anyone.
        expect(ownerHidden({ col: 7, row: 5 }, [{ piece: 'carpet-runner', col: 6, row: 4, w: 1, h: 3 }])).toBe(false);
    });

    it('mirrors a stored instance whose footprint is swapped from the central size (furniture addendum, section 2)', () => {
        // A table stored rotated (the central size is 2 x 1) draws its one sprite mirrored.
        expect(mirroredInstance({ piece: 'table', col: 8, row: 8, w: 1, h: 2 })).toBe(true);
        // A bed's central size is 1 x 2, so a 2 x 1 instance is the swapped one.
        expect(mirroredInstance({ piece: 'bed', col: 2, row: 4, w: 2, h: 1 })).toBe(true);
        // Matching the central size draws as stored, and a square footprint never mirrors however it is stored.
        expect(mirroredInstance({ piece: 'table', col: 8, row: 8, w: 2, h: 1 })).toBe(false);
        expect(mirroredInstance({ piece: 'bed', col: 2, row: 4, w: 1, h: 2 })).toBe(false);
        expect(mirroredInstance({ piece: 'round-table', col: 4, row: 4, w: 2, h: 2 })).toBe(false);
    });
});

describe('the owner\'s sprite direction', () => {
    it('maps every move to its on-screen diagonal', () => {
        expect(ownerSpriteDir('up', 8)).toBe('north-east');
        expect(ownerSpriteDir('right', 8)).toBe('south-east');
        expect(ownerSpriteDir('down', 8)).toBe('south-west');
        expect(ownerSpriteDir('left', 8)).toBe('north-west');
    });

    it('walks south-west with the south-east frames mirrored, at the south-east canvas size', () => {
        const walkDir = mirroredWalkDir('south-west') ?? 'south-west';
        expect(mirroredWalkDir('south-west')).toBe('south-east');
        // The borrowed frames keep their own canvas: 88px drawn, feet at 75 (Hana's review, seq 7252).
        expect(WALK_CANVAS[walkDir]).toEqual({ drawn: 88, feetY: 75 });
        expect(mirroredWalkDir('north-east')).toBeNull();
    });
});

describe('a Character\'s own sprite', () => {
    it('is found by the exact name only', () => {
        expect(characterSprite('Mother Liora Halvendel')).toBe('liora');
        for (const name of ['Liora', 'mother liora halvendel', 'Mira', 'constructor']) expect(characterSprite(name)).toBeNull();
    });

    it('faces the on-screen diagonal of the move, standing and walking', () => {
        expect(characterSpriteFile('liora', 'up', null)).toBe('/room/characters/liora/stand_ne.png');
        expect(characterSpriteFile('liora', 'right', 0)).toBe('/room/characters/liora/walk_se_0.png');
        expect(characterSpriteFile('liora', 'down', 7)).toBe('/room/characters/liora/walk_sw_7.png');
        expect(characterSpriteFile('liora', 'left', 3)).toBe('/room/characters/liora/walk_nw_3.png');
    });

    it('has every one of its 36 files', () => {
        const files = characterSpriteFiles('liora');
        expect(new Set(files).size).toBe(36);
        for (const file of files) expect(existsSync(new URL(`../public${file}`, import.meta.url)), file).toBe(true);
    });
});

describe('a tap on a door in a back wall', () => {
    const top = { col: 6, row: 0, w: 2, h: 1 };
    const left = { col: 0, row: 5, w: 1, h: 2 };
    const near = { col: 6, row: ROWS - 1, w: 2, h: 1 };
    const doors = [near, top, left];
    /** The middle of the opening, on the wall. */
    const middle = (from: { x: number; y: number }, to: { x: number; y: number }) => ({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - ISO_WALL_H / 2 });
    const onTop = middle(isoTop(6, 0), isoTop(8, 0));
    const onLeft = middle(isoTop(0, 5), isoTop(0, 7));

    it('is for the door, though no diamond of the Floor is there', () => {
        expect(isoCellAt(onTop.x, onTop.y)).toBeNull();
        expect(isoDoorAt(onTop.x, onTop.y, doors)).toBe(top);
        expect(isoCellAt(onLeft.x, onLeft.y)).toBeNull();
        expect(isoDoorAt(onLeft.x, onLeft.y, doors)).toBe(left);
    });

    it('is not for one beside it, unless the finger only just missed', () => {
        expect(isoDoorAt(onTop.x + 32, onTop.y + 16, doors)).toBeNull();
        expect(isoDoorAt(onTop.x + 32, onTop.y + 16, doors, 12)).toBe(top);
        expect(isoDoorAt(onTop.x, onTop.y - 20, doors)).toBeNull();
        expect(isoDoorAt(onTop.x, onTop.y - 20, doors, 12)).toBe(top);
        expect(isoDoorAt(onTop.x + 72, onTop.y + 36, doors, 12)).toBeNull();
    });

    it('never takes a diamond of the Floor, nor a mat at a near edge', () => {
        for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) {
            const { x, y } = isoCentre({ col, row });
            expect(isoDoorAt(x, y, doors)).toBeNull();
        }
    });
});
