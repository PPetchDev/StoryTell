import { describe, expect, it } from 'vitest';

import {
    aheadWords,
    blockedText,
    centreSpot,
    COLS,
    doorstepTiles,
    floorplan,
    followScroll,
    keepOrReroll,
    Occupants,
    ownerStart,
    pieceLabel,
    planDoor,
    planTap,
    randomSpot,
    ROWS,
    RoomDoor,
    RoomLayout,
    sameTile,
    stepFrom,
    thingAt,
    Tile,
    tileKey,
    walkerFree,
    wanderDelay,
    wanderPath,
} from '../lib/room-walk';

const door = (col: number, row: number, w: number, h: number, toPlaceId: number, open = true): RoomDoor => ({ col, row, w, h, toPlaceId, open });
const none: Occupants = new Map();
const at = (col: number, row: number): Tile => ({ col, row });
/** A repeatable "random": cycles through the given values. */
const rng = (...values: number[]) => {
    let at = 0;
    return () => values[at++ % values.length];
};

const LAYOUT: RoomLayout = {
    pieces: [
        { piece: 'bed', col: 3, row: 3, w: 1, h: 2 },
        { piece: 'long-table', col: 5, row: 8, w: 4, h: 1 },
        { piece: 'carpet-runner', col: 7, row: 2, w: 1, h: 3 },
    ],
    doors: [door(6, 0, 2, 1, 11), door(14, 8, 1, 2, 12, false), door(6, 17, 2, 1, 13)],
};
const plan = floorplan(LAYOUT);

describe('floor plan', () => {
    it('blocks the footprint of a piece, not a walkable one', () => {
        expect(plan.pieceAt(at(3, 4))?.piece).toBe('bed');
        expect(plan.pieceAt(at(3, 5))).toBeUndefined();
        expect(plan.pieceAt(at(7, 3))).toBeUndefined();
        expect(plan.isFloor(at(7, 3))).toBe(true);
        expect(plan.isFloor(at(6, 8))).toBe(false);
    });

    it('knows a door by each of its tiles and its doorstep just inside', () => {
        expect(plan.doorAt(at(6, 0))?.toPlaceId).toBe(11);
        expect(plan.doorAt(at(7, 0))?.toPlaceId).toBe(11);
        expect(plan.doorAt(at(14, 9))?.toPlaceId).toBe(12);
        expect(doorstepTiles(LAYOUT.doors[0])).toEqual([at(6, 1), at(7, 1)]);
        expect(doorstepTiles(LAYOUT.doors[1])).toEqual([at(13, 8), at(13, 9)]);
        expect(doorstepTiles(LAYOUT.doors[2])).toEqual([at(6, 16), at(7, 16)]);
        expect(plan.isDoorstep(at(6, 1))).toBe(true);
        expect(plan.isFloor(at(6, 0))).toBe(false);
    });

    it('says what is on a tile: floor, piece, door, Character, wall', () => {
        const ana: Occupants = new Map([[tileKey(at(1, 1)), 'Ana']]);
        expect(thingAt(plan, at(0, 0), none).kind).toBe('floor');
        expect(thingAt(plan, at(3, 3), none).kind).toBe('piece');
        expect(thingAt(plan, at(6, 17), none).kind).toBe('door');
        expect(thingAt(plan, at(1, 1), ana)).toEqual({ kind: 'character', name: 'Ana' });
        expect(thingAt(plan, at(-1, 4), none).kind).toBe('wall');
        expect(thingAt(plan, at(15, 4), none).kind).toBe('wall');
    });
});

describe('one step', () => {
    it('moves onto floor and onto a walkable piece', () => {
        expect(stepFrom(plan, at(7, 5), 'up', none)).toEqual({ kind: 'move', to: at(7, 4) });
    });

    it('is blocked by furniture, the wall and a Character, and says so', () => {
        const blocked = stepFrom(plan, at(2, 3), 'right', none);
        expect(blocked.kind).toBe('blocked');
        if (blocked.kind === 'blocked') expect(blockedText(blocked.thing, () => 'X').text).toBe('Bed is in the way.');
        const wall = stepFrom(plan, at(0, 5), 'left', none);
        expect(wall.kind === 'blocked' && blockedText(wall.thing, () => 'X').text).toBe("That's the wall.");
        const ana: Occupants = new Map([[tileKey(at(1, 5)), 'Ana']]);
        const people = stepFrom(plan, at(0, 5), 'right', ana);
        expect(people.kind === 'blocked' && blockedText(people.thing, () => 'X').text).toBe('Ana is in the way.');
        expect(pieceLabel('long-table')).toBe('Long table');
    });

    it('steps onto an open door and starts the walk into it', () => {
        expect(stepFrom(plan, at(6, 1), 'up', none)).toEqual({ kind: 'move', to: at(6, 0), door: LAYOUT.doors[0] });
    });

    it('does not step onto a closed door and gives its two lines', () => {
        const result = stepFrom(plan, at(13, 8), 'right', none);
        expect(result.kind).toBe('blocked');
        if (result.kind === 'blocked') {
            expect(blockedText(result.thing, () => 'The Moonwood')).toEqual({ text: 'The door to The Moonwood is closed.', more: "You haven't been there yet." });
            expect(aheadWords(result.thing, () => 'The Moonwood')).toBe('the closed door to The Moonwood');
        }
    });
});

describe('tap the floor', () => {
    it('walks the shortest route around furniture, 4 directions, one tile at a time', () => {
        const result = planTap(plan, at(5, 9), at(5, 7), none);
        expect(result.kind).toBe('walk');
        if (result.kind !== 'walk') return;
        // Around the long table (cols 5 to 8, row 8): west one, up two, east one.
        expect(result.path).toHaveLength(4);
        expect(sameTile(result.path[result.path.length - 1], at(5, 7))).toBe(true);
        let from = at(5, 9);
        for (const tile of result.path) {
            expect(Math.abs(tile.col - from.col) + Math.abs(tile.row - from.row)).toBe(1);
            expect(plan.isFloor(tile)).toBe(true);
            from = tile;
        }
    });

    it('goes straight when nothing is in the way', () => {
        const result = planTap(plan, at(0, 17), at(4, 17), none);
        expect(result.kind === 'walk' && result.path).toHaveLength(4);
    });

    it('tapping furniture does not move and names it', () => {
        const result = planTap(plan, at(0, 0), at(6, 8), none);
        expect(result.kind).toBe('blocked');
    });

    it('tapping a Character does nothing, tapping your own tile is an empty walk', () => {
        const ana: Occupants = new Map([[tileKey(at(2, 2)), 'Ana']]);
        expect(planTap(plan, at(0, 0), at(2, 2), ana).kind).toBe('nothing');
        expect(planTap(plan, at(0, 0), at(0, 0), none)).toEqual({ kind: 'walk', path: [] });
    });

    it('walks around a standing Character', () => {
        const wall: Occupants = new Map([[tileKey(at(1, 0)), 'Ana']]);
        const result = planTap(plan, at(0, 0), at(2, 0), wall);
        expect(result.kind === 'walk' && result.path.map(tileKey)).toEqual(['0,1', '1,1', '2,1', '2,0']);
    });

    it('says there is no route when a Character seals the only way', () => {
        const sealed: Occupants = new Map([[tileKey(at(1, 0)), 'Ana'], [tileKey(at(0, 1)), 'Bo']]);
        expect(planTap(plan, at(0, 0), at(5, 5), sealed).kind).toBe('no-route');
    });

    it('tapping an open door walks to the doorstep, then onto the door', () => {
        const result = planTap(plan, at(6, 5), at(6, 0), none);
        expect(result.kind).toBe('walk');
        if (result.kind === 'walk') {
            expect(result.door?.toPlaceId).toBe(11);
            expect(tileKey(result.path[result.path.length - 2])).toBe('6,1');
            expect(tileKey(result.path[result.path.length - 1])).toBe('6,0');
        }
    });

    it('a route never cuts through a door tile', () => {
        const result = planTap(plan, at(5, 1), at(8, 1), none);
        expect(result.kind === 'walk' && result.path.every((tile) => !plan.doorAt(tile))).toBe(true);
    });

    it('tapping a closed door walks to its doorstep only', () => {
        const result = planTap(plan, at(10, 9), at(14, 8), none);
        expect(result.kind).toBe('closed-door');
        if (result.kind === 'closed-door') expect(tileKey(result.path[result.path.length - 1])).toBe('13,8');
    });

    it('the Doors list walks to the nearest doorstep tile and through an open door', () => {
        const through = planDoor(plan, at(2, 12), LAYOUT.doors[2], none);
        expect(through.kind === 'walk' && through.path.slice(-2).map(tileKey)).toEqual(['6,16', '6,17']);
        const closed = planDoor(plan, at(2, 12), LAYOUT.doors[1], none);
        expect(closed.kind === 'closed-door' && tileKey(closed.path[closed.path.length - 1])).toMatch(/^13,/);
    });
});

describe('where Characters start', () => {
    it('rolls a free tile: not furniture, not a door, not a doorstep, not taken', () => {
        for (let roll = 0; roll < 40; roll++) {
            const spot = randomSpot(plan, [at(0, 0)], () => roll / 40)!;
            expect(walkerFree(plan, spot)).toBe(true);
            expect(sameTile(spot, at(0, 0))).toBe(false);
        }
    });

    it('is deterministic for a given roll and null when there is nothing free', () => {
        expect(randomSpot(plan, [], () => 0)).toEqual(at(0, 0));
        const everything: RoomLayout = { pieces: [{ piece: 'tree', col: 0, row: 0, w: 2, h: 2 }], doors: [] };
        const small = floorplan(everything);
        const all: Tile[] = [];
        for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) all.push(at(col, row));
        expect(randomSpot(small, all, () => 0.5)).toBeNull();
    });

    it('keeps a saved tile that is still free and re-rolls one that is now blocked', () => {
        expect(keepOrReroll(plan, at(10, 10), [], () => 0)).toEqual(at(10, 10));
        // Now furniture, a door tile, a doorstep or taken by another Character.
        expect(keepOrReroll(plan, at(3, 3), [], () => 0)).toEqual(at(0, 0));
        expect(keepOrReroll(plan, at(6, 0), [], () => 0)).toEqual(at(0, 0));
        expect(keepOrReroll(plan, at(6, 1), [], () => 0)).toEqual(at(0, 0));
        expect(keepOrReroll(plan, at(10, 10), [at(10, 10)], () => 0)).toEqual(at(0, 0));
        expect(keepOrReroll(plan, null, [], () => 0)).toEqual(at(0, 0));
    });
});

describe('where the owner starts', () => {
    it('is the free tile nearest the middle coming from the Map', () => {
        const start = ownerStart(plan, null, null, []);
        expect(Math.abs(start.col - 7)).toBeLessThanOrEqual(1);
        expect(Math.abs(start.row - 8.5)).toBeLessThanOrEqual(1);
        expect(plan.isFloor(start)).toBe(true);
        expect(centreSpot(floorplan({ pieces: [], doors: [] }))).toEqual(at(7, 8));
    });

    it('is the doorstep of the matching door coming through one', () => {
        expect(ownerStart(plan, at(10, 10), 11, [])).toEqual(at(6, 1));
        expect(ownerStart(plan, at(10, 10), 13, [at(6, 16)])).toEqual(at(7, 16));
        // No door back: the centre.
        expect(ownerStart(plan, at(10, 10), 99, [])).toEqual(ownerStart(plan, null, null, []));
    });

    it('is the saved tile next time, if it is still floor', () => {
        expect(ownerStart(plan, at(10, 10), null, [])).toEqual(at(10, 10));
        expect(ownerStart(plan, at(3, 3), null, [])).toEqual(ownerStart(plan, null, null, []));
    });
});

describe('wandering', () => {
    it('sometimes stays', () => {
        expect(wanderPath(plan, at(10, 10), [], rng(0.1))).toEqual([]);
    });

    it('walks 1 to 3 tiles over free tiles, one at a time, never onto a door, doorstep, piece or Character', () => {
        for (let roll = 0; roll < 60; roll++) {
            const random = rng(0.9, (roll % 10) / 10, (roll % 7) / 7, 0.3);
            const others = [at(10, 9)];
            const path = wanderPath(plan, at(10, 10), others, random);
            expect(path.length).toBeLessThanOrEqual(3);
            let from = at(10, 10);
            for (const tile of path) {
                expect(Math.abs(tile.col - from.col) + Math.abs(tile.row - from.row)).toBe(1);
                expect(walkerFree(plan, tile)).toBe(true);
                expect(others.some((one) => sameTile(one, tile))).toBe(false);
                from = tile;
            }
        }
    });

    it('never leaves a boxed-in tile', () => {
        const boxed = floorplan({ pieces: [{ piece: 'bush', col: 1, row: 0, w: 1, h: 1 }, { piece: 'bush', col: 0, row: 1, w: 1, h: 1 }], doors: [] });
        expect(wanderPath(boxed, at(0, 0), [], rng(0.9, 0.5, 0.5))).toEqual([]);
    });

    it('waits 2 to 5 seconds, or 6 to 10 with reduced motion', () => {
        expect(wanderDelay(() => 0, false)).toBe(2000);
        expect(wanderDelay(() => 0.9999, false)).toBeLessThanOrEqual(5000);
        expect(wanderDelay(() => 0, true)).toBe(6000);
        expect(wanderDelay(() => 0.9999, true)).toBeLessThanOrEqual(10000);
    });
});

describe('the camera', () => {
    it('leaves the window alone while the owner is in its middle third', () => {
        expect(followScroll(100, 100 + 164, 328, 480)).toBeNull();
    });

    it('scrolls to centre the owner, clamped at the room edges', () => {
        expect(followScroll(0, 300, 328, 480)).toBe(136);
        expect(followScroll(0, 470, 328, 480)).toBe(152);
        expect(followScroll(152, 10, 328, 480)).toBe(0);
    });

    it('does nothing when the whole room shows', () => {
        expect(followScroll(0, 470, 482, 480)).toBeNull();
    });
});
