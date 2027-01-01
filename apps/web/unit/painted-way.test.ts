import { describe, expect, it, vi } from 'vitest';

// The one copy of the data is the API's: read here, never repeated.
import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import type { PaintedRoomData } from '../lib/painted-room';
import { Town } from '../lib/painted-town';
import { Box, clearSpot, leavesAt } from '../lib/painted-way';

const SIGHT: Box = { left: 0, top: 70, right: 390, bottom: 844 };

describe('where the way to a door leaves the screen', () => {
    it('is its last point in sight, and its end when it never leaves', () => {
        const leaves = leavesAt([{ x: 200, y: 400 }, { x: 100, y: 400 }, { x: -300, y: 500 }], SIGHT);
        expect(leaves.leaves).toBe(true);
        expect(leaves.x).toBeGreaterThanOrEqual(0);
        expect(leaves.x).toBeLessThan(4);
        expect(leaves.y).toBeCloseTo(425, 0);
        expect(leavesAt([{ x: 200, y: 400 }, { x: 100, y: 300 }], SIGHT)).toEqual({ x: 100, y: 300, leaves: false });
        expect(leavesAt([{ x: 200, y: 400 }], SIGHT)).toEqual({ x: 200, y: 400, leaves: false });
    });

    it('is the first time it leaves, not where it comes back to', () => {
        const { x, y } = leavesAt([{ x: 200, y: 100 }, { x: 200, y: 20 }, { x: 300, y: 20 }, { x: 300, y: 300 }], SIGHT);
        expect(x).toBe(200);
        expect(y).toBeLessThan(75);
    });
});

describe('where its label stands', () => {
    const size = { width: 228, height: 44 };
    const area: Box = { left: 10, top: 78, right: 380, bottom: 834 };
    const others: Box[] = [
        { left: 16, top: 722, right: 266, bottom: 828 },
        { left: 282, top: 736, right: 374, bottom: 828 },
    ];

    it('is as wanted when nothing is there, and inside the screen when that is not', () => {
        expect(clearSpot({ x: 60, y: 300 }, size, area, others, 8)).toEqual({ x: 60, y: 300 });
        expect(clearSpot({ x: -90, y: 20 }, size, area, others, 8)).toEqual({ x: 10, y: 78 });
    });

    it('is never on the owner, a button or another label, wherever they and the way are', () => {
        for (let ownerX = 0; ownerX <= 390; ownerX += 65) {
            for (let ownerY = 80; ownerY <= 844; ownerY += 85) {
                const all = [...others, { left: ownerX - 19, top: ownerY - 70, right: ownerX + 19, bottom: ownerY + 4 }, { left: ownerX - 90, top: ownerY - 120, right: ownerX + 90, bottom: ownerY - 76 }];
                for (const wanted of [{ x: ownerX - 114, y: ownerY - 60 }, { x: -100, y: ownerY }, { x: 300, y: 800 }, { x: 100, y: 0 }]) {
                    const at = clearSpot(wanted, size, area, all, 8)!;
                    expect(at).not.toBeNull();
                    expect(at.x >= area.left && at.y >= area.top && at.x + size.width <= area.right && at.y + size.height <= area.bottom).toBe(true);
                    for (const one of all) expect(at.x >= one.right + 8 || at.x + size.width <= one.left - 8 || at.y >= one.bottom + 8 || at.y + size.height <= one.top - 8).toBe(true);
                }
            }
        }
    });

    it('is nowhere when there is no room for it', () => {
        expect(clearSpot({ x: 10, y: 80 }, { width: 380, height: 44 }, area, [], 8)).toBeNull();
    });
});

describe('the way out of a painted Room', () => {
    const KEYS = ['valcrest-2', 'brambleford-3', 'brambleford-tea-house-1', 'cathedral-1', 'lakeside-cottage-2', 'hushwood-2'];
    const open = (key: string, doors: (key: string, i: number) => boolean) => {
        const data = paintedRoomOf(key) as PaintedRoomData;
        return new Town(data, { key, timeOfDay: 'noon', doors: data.doors.map((door, i) => ({ key: door.key, toPlaceId: i + 1, open: doors(door.key, i) })) }, { owner: null, from: null, characters: [] }, { say: vi.fn(), enter: vi.fn(), stopped: vi.fn(), effect: vi.fn() }, () => 0.5);
    };

    it.each(KEYS)('%s: its first open door, by a way one can walk from where the Room opens', (key) => {
        const town = open(key, () => true);
        expect(town.wayOut!.door.key).toBe(town.data.doors[0].key);
        const way = town.wayTo(town.wayOut!.door);
        expect(way.length).toBeGreaterThan(1);
        for (let i = 1; i < way.length; i++) expect(town.ground.clear(way[i - 1], way[i])).toBe(true);
    });

    it('is the next one when the first is closed, and none when all are; it opens with the story', () => {
        expect(open('hushwood-2', (_, i) => i > 0).wayOut!.door.key).toBe('home-path');
        const town = open('hushwood-2', () => false);
        expect(town.wayOut).toBeNull();
        town.follow({ key: 'hushwood-2', timeOfDay: 'noon', doors: [{ key: 'lake-path', toPlaceId: 3, open: true }] });
        expect(town.wayOut!.door.key).toBe('lake-path');
    });

    it('is not named at another open door: each has its own label there; a closed one, or the only one, changes nothing', () => {
        const data = paintedRoomOf('valcrest-3') as PaintedRoomData;
        const at = (key: string, closed: readonly string[] = []) => {
            const { step } = data.doors.find((door) => door.key === key)!;
            return new Town(data, { key: data.key, timeOfDay: 'noon', doors: data.doors.map((door, i) => ({ key: door.key, toPlaceId: i + 1, open: !closed.includes(door.key) })) }, { owner: step, from: null, characters: [] }, { say: vi.fn(), enter: vi.fn(), stopped: vi.fn(), effect: vi.fn() }, () => 0.5);
        };
        expect(data.doors.length).toBeGreaterThan(5);
        expect(Object.fromEntries(data.doors.map(({ key }) => [key, at(key).atAnotherDoor]))).toEqual(Object.fromEntries(data.doors.map(({ key }, i) => [key, i > 0])));
        expect(at('palace', ['palace']).atAnotherDoor).toBe(false);
        expect(open('valcrest-3', () => true).atAnotherDoor, 'in the middle of the square').toBe(false);
        for (const key of ['cathedral-1', 'brambleford-tea-house-1']) expect(open(key, () => true).atAnotherDoor).toBe(false);
    });

    it('is only for the first look: a step ends it, standing or bumping into somebody does not', () => {
        const town = open('hushwood-2', () => true);
        for (let i = 0; i < 60; i++) town.step(1 / 60, null);
        expect(town.stepped).toBe(false);
        town.tapPush({ cols: 0, rows: -1 });
        for (let i = 0; i < 60; i++) town.step(1 / 60, null);
        expect(town.stepped).toBe(true);
    });
});
