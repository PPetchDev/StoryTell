import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

// The one copy of the data is the API's: read here, never repeated.
import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import { boxOf, fillPools, heartOf, indoorAim, indoorZoom, insideRoom, lookNow, onlyLook, PaintedIndoors, poolMap, towards, withThem } from '../lib/painted-indoors';
import { AIM_UP, CLOSEST, Ground, PaintedRoomData, Spot, toPoint } from '../lib/painted-room';
import { Town } from '../lib/painted-town';
import { ownerSheet } from '../lib/walk-sheet';

const KEYS = ['cathedral-1', 'brambleford-tea-house-1', 'brambleford-guild-hall-1', 'brambleford-guild-hall-6', 'thornburys-store-2', 'valcrest-guild-hq-4', 'aurum-exchange-2'] as const;
const rooms = KEYS.map((key) => {
    const room = paintedRoomOf(key) as PaintedRoomData;
    return { key, room, indoors: room.indoors as PaintedIndoors, folder: path.resolve(import.meta.dirname, '../public/room/painted', key) };
});
const cathedral = rooms[0];
const PHONES = [[390, 844], [360, 640], [320, 568], [430, 932]] as const;

describe.each(rooms)('the pictures of $key', ({ room, indoors, folder }) => {
    const atlas = JSON.parse(readFileSync(path.join(folder, 'things-4.json'), 'utf8')) as { bytes: Record<string, number>; rects: Record<string, number[]> };

    it('has one for every thing, and all 14 for everybody who walks there and has no picture of their own', () => {
        // Of who has one, a Room made before keeps the old drawings, and a new one has none.
        const { walkers, sheets = {} } = room.townspeople;
        const people = walkers.filter(({ person, look }) => !((look ?? person) in sheets)).flatMap(({ person }) => [...'01234567', 's0', 's1', 's2', 'n0', 'n1', 'n2'].map((step) => `${person}_${step}`));
        expect(walkers.length).toBeGreaterThan(0);
        expect([...room.things.map((thing) => thing.picture), ...people, 'dot', 'disc', 'ring'].filter((name) => !atlas.rects[name])).toEqual([]);
    });

    it('has the window glass, the sun and the fire its data names, and weighs under 1.5 MB with the owner: all that the Room waits for', () => {
        const light = ['glass', indoors.looks.day.sun?.picture, indoors.looks.evening.sun?.picture, indoors.fire?.picture].flatMap((name) => (name ? [`${name}.webp`] : []));
        const own = [...Object.keys(atlas.bytes), ...light].map((name) => statSync(path.join(folder, name)).size);
        const owner = statSync(path.resolve(import.meta.dirname, `../public${ownerSheet.url}`)).size;
        expect([...own, owner].reduce((sum, one) => sum + one, 0)).toBeLessThan(1_500_000);
    });
});

describe('the light', () => {
    it('goes over to another Time of day in parts that always make one, and ends on it', () => {
        let look = onlyLook('day');
        for (let i = 0; i < 400; i++) {
            look = towards(look, 'night', 0.03);
            expect(look.day + look.evening + look.night).toBeCloseTo(1, 6);
        }
        expect(look).toEqual({ day: 0, evening: 0, night: 1 });
    });

    it.each(rooms)('is the numbers of the data in $key: sun by day and in the evening, none at night, and a brighter night than outdoors', ({ indoors }) => {
        for (const name of ['day', 'evening', 'night'] as const) {
            const now = lookNow(indoors, onlyLook(name));
            const { colour, glass, glimmer, sun } = indoors.looks[name];
            expect(now.colour).toEqual(colour);
            expect(now.glass).toEqual(glass);
            expect(now.glimmer).toEqual(glimmer === undefined ? glass : [glimmer, glimmer, glimmer]);
            expect(now.sun).toEqual({ day: name === 'day' ? sun?.strength : 0, evening: name === 'evening' ? sun?.strength : 0 });
            expect(now.fire).toBe(indoors.fire?.burns[name] ?? 0);
        }
        expect(indoors.looks.night.sun).toBeNull();
        expect(indoors.looks.night.colour[0]).toBeGreaterThan(84 / 255);
    });

    it.each(rooms)('adds up every lamp of $key as the rule says it, to a hundredth, and nothing where none burns', ({ room, indoors }) => {
        for (const halo of [false, true]) {
            const pools = indoors.lights.filter((one) => (one.halo ?? false) === halo);
            const map = poolMap(room.art, halo ? 2 : 6);
            for (const name of ['day', 'evening', 'night'] as const) {
                fillPools(map, room.art, pools, onlyLook(name));
                for (let i = 0; i < map.width * map.height; i += 97) {
                    const [x, y] = [room.art.left + ((i % map.width) + 0.5) * map.step, room.art.top + (Math.floor(i / map.width) + 0.5) * map.step];
                    const red = pools.reduce((sum, one) => sum + one.colour[0] * one.burns[name] * Math.max(0, 1 - Math.hypot((x - one.x) / one.across, (y - one.y) / one.down)) ** 1.6, 0);
                    expect(map.light[i * 4]).toBeCloseTo(red, 2);
                }
            }
        }
    });
});

describe('the camera', () => {
    const view = (room: (typeof rooms)[number], width: number, height: number, at: Spot, closer = 1) => {
        const zoom = indoorZoom(width, height, room.indoors) * closer;
        const middle = indoorAim(at, AIM_UP, width / zoom, height / zoom, closer, room.indoors);
        return { zoom, on: ({ x, y }: { x: number; y: number }) => ({ x: (x - middle.x) * zoom + width / 2, y: (y - middle.y) * zoom + height / 2 }) };
    };

    it('shows the altar and the owner at once from the door of the Cathedral, on every phone', () => {
        const heart = heartOf(cathedral.indoors)!;
        expect(Math.hypot(heart.x - 154.6, heart.y - 50.9)).toBeLessThan(1);
        for (const [width, height] of PHONES) {
            for (const at of [cathedral.room.doors[0].step, cathedral.room.start]) {
                const { on } = view(cathedral, width, height, at);
                expect(on(heart).x, `${width}`).toBeLessThan(width - 30);
                expect(on(toPoint(at)).x, `${width}`).toBeGreaterThan(30);
            }
        }
    });

    it.each(rooms)('has the way out, the owner and the hearth or altar of $key in the first look on every phone', ({ room, indoors }) => {
        for (const [width, height] of PHONES) {
            const zoom = indoorZoom(width, height, indoors);
            const middle = indoorAim(room.start, AIM_UP, width / zoom, height / zoom, 1, indoors, room.doors[0]);
            for (const { x } of [toPoint(room.doors[0]), toPoint(room.start), heartOf(indoors)!]) expect(Math.abs(x - middle.x) * zoom, `${width}`).toBeLessThan(width / 2 - 7);
        }
    });

    it('looks as ever at a room whose way out is in sight already, and at an owner who stands too far from it', () => {
        const look = (one: (typeof rooms)[number], at: Spot, width: number, height: number, door?: Spot) => {
            const zoom = indoorZoom(width, height, one.indoors);
            return indoorAim(at, AIM_UP, width / zoom, height / zoom, 1, one.indoors, door);
        };
        expect(look(cathedral, cathedral.room.start, 390, 844, cathedral.room.doors[0])).toEqual(look(cathedral, cathedral.room.start, 390, 844));
        expect(look(rooms[1], { col: 9.5, row: 1.5 }, 390, 844, rooms[1].room.doors[0])).toEqual(look(rooms[1], { col: 9.5, row: 1.5 }, 390, 844));
        expect(look(rooms[1], rooms[1].room.start, 1440, 900, rooms[1].room.doors[0])).toEqual(look(rooms[1], rooms[1].room.start, 1440, 900));
    });

    it('has whom the owner talks to in view as well, on every phone, and does not move when they are', () => {
        for (const [key, before] of [['valcrest-guild-hq-4', { col: 6.5, row: 16.5 }], ['aurum-exchange-2', { col: 27.5, row: 7 }], ['brambleford-guild-hall-6', { col: 4, row: 4.5 }], ['thornburys-store-2', { col: 3.5, row: 4 }]] as const) {
            const { room, indoors } = rooms.find((one) => one.key === key)!;
            const [own] = room.standing!;
            for (const [width, height] of PHONES) {
                const zoom = indoorZoom(width, height, indoors);
                const look = indoorAim(before, AIM_UP, width / zoom, height / zoom, 1, indoors);
                const now = withThem(look, own, before, width / zoom, height / zoom, indoors);
                for (const spot of [own, before]) expect(Math.abs(toPoint(spot).x - now.x) * zoom, `${key} ${width}`).toBeLessThan(width / 2 - 20);
                if (Math.abs(toPoint(own).x - look.x) * zoom < width / 2 - 40) expect(now).toBe(look);
            }
        }
    });

    it.each(rooms)('keeps the owner in sight wherever they can stand in $key, near or far', (one) => {
        const { fromCol, fromRow, step, rows } = one.room.ground;
        const ground = new Ground(one.room.ground);
        for (const [width, height] of [...PHONES, [844, 390], [1440, 900]] as const) {
            for (const closer of [1, CLOSEST]) {
                for (let row = fromRow; row < fromRow + rows.length * step; row += 1) {
                    for (let col = fromCol; col < fromCol + rows[0].length * step; col += 1) {
                        if (!ground.isGround({ col, row })) continue;
                        const { on } = view(one, width, height, { col, row }, closer);
                        const feet = on(toPoint({ col, row }));
                        expect(feet.x >= 18 && feet.x <= width - 18 && feet.y >= 40 && feet.y <= height - 4, `${width} x ${height}, ${closer}: ${col}, ${row} at ${feet.x}, ${feet.y}`).toBe(true);
                    }
                }
            }
        }
    });

    it('shows a whole room on a desk, in its middle, and never less of a phone than it must', () => {
        for (const one of rooms) {
            const box = boxOf(one.indoors);
            const zoom = indoorZoom(1440, 900, one.indoors);
            expect(box.width * zoom).toBeLessThan(1440);
            expect(box.height * zoom).toBeLessThan(900);
            expect(insideRoom(9999, 9999, 1440 / zoom, 900 / zoom, one.indoors).x).toBeCloseTo(box.left + box.width / 2, 6);
            // The Exchange fits with a little less of the dark around it than the others.
            expect(Math.abs(insideRoom(9999, 9999, 1440 / zoom, 900 / zoom, one.indoors).y - box.top - box.height / 2)).toBeLessThan(8);
            expect(indoorZoom(390, 844, one.indoors)).toBeGreaterThan(0.84);
        }
    });
});

describe('the doors', () => {
    const events = () => ({ say: vi.fn(), enter: vi.fn(), stopped: vi.fn(), effect: vi.fn() });
    const inChat = (room: PaintedRoomData, to: number) => ({ key: room.key, timeOfDay: null, doors: room.doors.map(({ key }) => ({ key, toPlaceId: to, open: true })) });
    const valcrest = paintedRoomOf('valcrest-2') as PaintedRoomData;

    it.each([['cathedral-1', cathedral.room, 'valcrest'], ['brambleford-tea-house-1', rooms[1].room, 'village'], ['valcrest-2', valcrest, 'cathedral']])('stands whoever comes into %s inside its door, facing the room, whatever spot was saved', (_, room, key) => {
        const door = room.doors.find((one) => one.key === key)!;
        const chat = { key: room.key, timeOfDay: null, doors: room.doors.map((one) => ({ key: one.key, toPlaceId: one === door ? 7 : null, open: true })) };
        const { owner, ground } = new Town(room, chat, { owner: room.start, from: 7, characters: [] }, events());
        expect(owner.at).toEqual({ col: door.step.col, row: door.step.row });
        expect(owner.face).toBe(door.step.face);
        expect(ground.isGround(owner.at)).toBe(true);
    });

    it.each(rooms)('lets the owner walk out of $key from the far end of it', ({ room }) => {
        const heard = events();
        const town = new Town(room, inChat(room, 9), { owner: null, from: null, characters: [] }, heard);
        town.owner.at = town.ground.best((spot) => -spot.col - spot.row)!;
        town.walkToUse(town.doors[0]);
        for (let i = 0; i < 60 * 20 && heard.enter.mock.calls.length === 0; i++) town.step(1 / 60, null);
        expect(heard.enter).toHaveBeenCalledOnce();
        expect(heard.enter.mock.calls[0][0]).toMatchObject({ toPlaceId: 9 });
    });
});
