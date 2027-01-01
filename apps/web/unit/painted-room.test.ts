import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

// The one copy of the data is the API's: read here, never repeated.
import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import {
    closedDoorWords,
    DrawOrder,
    distance,
    Ground,
    hides,
    InReach,
    keepInside,
    labelled,
    lightOf,
    meets,
    PaintedRoomData,
    peopleMeet,
    placeThings,
    sideOf,
    Spot,
    startZoom,
    toPoint,
    toSpot,
} from '../lib/painted-room';
import { characterSheet, ownerSheet } from '../lib/walk-sheet';

const room = paintedRoomOf('valcrest-2') as PaintedRoomData;
const ground = new Ground(room.ground);
const folder = path.resolve(import.meta.dirname, '../public/room/painted/valcrest-2');
const shared = path.resolve(import.meta.dirname, '../public');
const characters = readdirSync(path.join(shared, 'room/characters'));
const atlas = JSON.parse(readFileSync(path.join(folder, 'things-4.json'), 'utf8')) as { bytes: Record<string, number>; rects: Record<string, number[]>; middles: Record<string, [number, number]> };
const things = placeThings(room.things, (name) => {
    const rect = atlas.rects[name];
    return rect ? { width: rect[2] * rect[6], height: rect[3] * rect[6], middle: atlas.middles[name] } : null;
});
const everyHalfTile = room.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: room.ground.fromCol + i / 2, row: room.ground.fromRow + j / 2 }] : [])));

describe('the pictures', () => {
    it('has one for every thing and for every step of every townsperson the data names', () => {
        const wanted = [...room.things.map((thing) => thing.picture), ...room.townspeople.walkers.flatMap(({ person }) => Array.from({ length: 8 }, (_, k) => `${person}_${k}`)), 'dot', 'halo', 'disc', 'ring', ...room.townspeople.walkers.flatMap(({ person }) => ['s0', 's1', 's2', 'n0', 'n1', 'n2'].map((step) => `${person}_${step}`))];
        expect(wanted.filter((name) => !atlas.rects[name])).toEqual([]);
        expect(things).toHaveLength(room.things.length);
    });

    it('weighs under 3.4 MB with the owner and every Character who walks, so the first load stays under 4 MB whoever is there', () => {
        const names = Object.keys(atlas.bytes);
        for (const name of names) expect(statSync(path.join(folder, name)).size, name).toBe(atlas.bytes[name]);
        const walking = [ownerSheet, ...characters.map(characterSheet)].map(({ url }) => statSync(path.join(shared, url)).size);
        expect([...names.map((name) => atlas.bytes[name]), ...walking].reduce((sum, one) => sum + one, 0)).toBeLessThan(3_400_000);
    });

    it('has on every walking sheet the pictures its rows promise, each with its feet on their line', async () => {
        for (const { url, pictures } of [ownerSheet, ...characters.map(characterSheet)]) {
            expect(pictures.length, url).toBe(url.includes('owner') ? 44 : 45);
            const { data, info } = await sharp(path.join(shared, url)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
            for (const { name, x, y, width, height, foot } of pictures) {
                const rows = Array.from({ length: height }, (_, line) => data.subarray(((y + line) * info.width + x) * 4, ((y + line) * info.width + x + width) * 4)).map((line) => line.some((value, i) => i % 4 === 3 && value > 0));
                expect(Math.abs(rows.lastIndexOf(true) + 1 - foot[1]), name).toBeLessThanOrEqual(4);
                expect(foot[1] - rows.indexOf(true), name).toBeGreaterThan(115);
            }
        }
    });

    it("shows a Character's four sides exactly as a grid Room does", async () => {
        // What cannot be seen has no colour.
        const seen = (raw: Buffer) => {
            for (let i = 0; i < raw.length; i += 4) if (raw[i + 3] === 0) raw.fill(0, i, i + 3);
            return raw;
        };
        for (const one of characters) {
            const { url, pictures } = characterSheet(one);
            for (const { name, x, y, width, height } of pictures.filter((picture) => !/_s(_|$)/.test(picture.name))) {
                const cut = await sharp(path.join(shared, url)).extract({ left: x, top: y, width, height }).ensureAlpha().raw().toBuffer();
                const alone = await sharp(path.join(shared, 'room/characters', one, `${name.slice(one.length + 1)}.png`)).ensureAlpha().raw().toBuffer();
                expect(seen(cut).equals(seen(alone)), name).toBe(true);
            }
        }
    });
});

describe('walking', () => {
    it('turns a point of the drawing into a spot and back', () => {
        const spot = { col: -6.5, row: 17 };
        const { x, y } = toPoint(spot);
        expect(toSpot(x, y)).toEqual(spot);
    });

    it('stands only where the API lets a spot be saved, off every footprint', () => {
        expect(ground.isGround(room.start)).toBe(true);
        expect(ground.isGround({ col: 20, row: 12 }), 'in the fountain').toBe(false);
        expect(ground.isGround({ col: 10, row: 39 }), 'in the river').toBe(false);
        expect(ground.isGround({ col: -500, row: 9 })).toBe(false);
        expect(everyHalfTile.filter((spot) => room.things.some((thing) => Math.abs(spot.col - thing.col) < thing.w / 2 && Math.abs(spot.row - thing.row) < thing.h / 2))).toEqual([]);
    });

    it('goes from the quay over a bridge to the Cathedral, never through anything', () => {
        const quay = ground.nearest({ col: 20, row: 48 })!;
        const cathedral = room.doors.find((door) => door.key === 'cathedral')!;
        const way = ground.route(quay, cathedral);
        expect(distance(way.at(-1)!, cathedral)).toBeLessThan(cathedral.reach);
        let at = quay;
        for (const next of way) {
            expect(ground.clear(at, next), `${JSON.stringify(at)} to ${JSON.stringify(next)}`).toBe(true);
            at = next;
        }
    });

    it('has a way to within reach of every door and every thing to use', () => {
        for (const one of [...room.doors, ...room.uses]) {
            const near = ground.nearest(one)!;
            expect(distance(near, one), one.key).toBeLessThan(one.reach);
            expect(ground.route(room.start, near).at(-1), one.key).toEqual(near);
        }
    });

    it('takes a spot nobody can stand on to the nearest that works', () => {
        const near = ground.nearest({ col: 20, row: 12 })!;
        expect(ground.isGround(near)).toBe(true);
        expect(distance(near, { col: 20, row: 12 })).toBeLessThan(4);
    });

    it('goes round whoever stands in the way, as far off as asked, and says so when there is no other', () => {
        const [from, to] = [{ col: 20, row: 26 }, { col: 20, row: 32 }];
        const inTheWay = { col: 20, row: 29 };
        const nearest = (way: Spot[]) => {
            let least = Infinity;
            let at: Spot = from;
            for (const next of way) {
                for (let part = 0; part <= 1; part += 0.02) least = Math.min(least, distance({ col: at.col + (next.col - at.col) * part, row: at.row + (next.row - at.row) * part }, inTheWay));
                at = next;
            }
            return least;
        };
        expect(nearest(ground.route(from, to))).toBeLessThan(0.1);
        expect(nearest(ground.routeAround(from, to, [inTheWay], 0.95)!)).toBeGreaterThan(0.9);
        expect(ground.routeAround(from, to, [inTheWay], 0.95)!.at(-1)).toEqual(to);
        const wall = everyHalfTile.filter((spot) => Math.abs(spot.row - 40) < 1);
        expect(ground.routeAround({ col: 20, row: 36 }, { col: 20, row: 45 }, wall, 0.95)).toBeNull();
    });

    it('leads whoever has time round its corners in a bend, on the ground, off the edges and clear of who stands there', () => {
        const at = (from: Spot, way: readonly Spot[]) => way.flatMap((to, i) => {
            const start = way[i - 1] ?? from;
            return Array.from({ length: 20 }, (_, k) => ({ col: start.col + ((to.col - start.col) * (k + 1)) / 20, row: start.row + ((to.row - start.row) * (k + 1)) / 20 }));
        });
        let [sharpest, corners] = [0, 0];
        const { stops } = room.townspeople;
        for (let i = 0; i < stops.length; i++) {
            const [from, to] = [stops[i], stops[(i + 5) % stops.length]];
            const way = ground.strollAround(from, to, [], 0.95)!;
            expect(way.at(-1)).toEqual({ col: to.col, row: to.row });
            expect(way.every((spot, k) => ground.clear(way[k - 1] ?? from, spot)), stops[i].key).toBe(true);
            [from, ...way].forEach((spot, k, all) => {
                if (k === 0 || k === all.length - 1 || distance(all[k - 1], spot) < 1e-6 || distance(spot, all[k + 1]) < 1e-6) return;
                const turn = Math.abs(Math.atan2(all[k + 1].row - spot.row, all[k + 1].col - spot.col) - Math.atan2(spot.row - all[k - 1].row, spot.col - all[k - 1].col));
                const degrees = (Math.min(turn, 2 * Math.PI - turn) * 180) / Math.PI;
                if (degrees > 35) corners++;
                sharpest = Math.max(sharpest, degrees);
            });
        }
        expect(corners, 'corners without a bend, of them all').toBeLessThanOrEqual(3);
        const [from, to] = [{ col: 20, row: 30 }, { col: 20, row: 22 }];
        const stands = { col: 20, row: 26 };
        const round = ground.strollAround(from, to, [stands], 0.95);
        expect(Math.min(...at(from, round!).map((spot) => distance(spot, stands)))).toBeGreaterThan(0.94);
    });

    it('knows a bottleneck: where one who stands lets nobody past', () => {
        expect(ground.isNarrow({ col: 54, row: 46 }), 'between the crane and the rail').toBe(true);
        expect(ground.isNarrow({ col: 20, row: 26 }), 'the open street').toBe(false);
        expect(ground.isNarrow({ col: 50, row: 17 }), 'the East road, half a tile on both sides').toBe(false);
    });

    it('has nothing in the street from the guild to the east bridge', () => {
        expect(room.things.filter((thing) => thing.col > 36 && thing.col < 41 && thing.row > 4 && thing.row < 35)).toEqual([]);
    });
});

describe('in front and behind', () => {
    const order = new DrawOrder(things);
    const first = things.length;

    /** What of the order breaks a rule: two people who meet, somebody and a thing. */
    function wrong(people: readonly Spot[]): string[] {
        const at: number[] = [];
        order.of(people).forEach((one, i) => (at[one] = i));
        const out: string[] = [];
        people.forEach((spot, k) => {
            const name = `${spot.col},${spot.row}`;
            things.forEach((thing, i) => {
                const side = meets(spot, thing) ? sideOf(spot, thing) : null;
                if (side && at[first + k] > at[i] !== (side === 'front')) out.push(`${name} is not ${side} ${thing.picture} ${thing.col},${thing.row}`);
            });
            people.slice(0, k).forEach((other, i) => {
                const lower = spot.col + spot.row - other.col - other.row;
                if (lower !== 0 && peopleMeet(spot, other) && at[first + k] > at[first + i] !== lower > 0) out.push(`${name} and ${other.col},${other.row}`);
            });
        });
        return out;
    }

    it('draws everything once', () => {
        const drawn = order.of([{ col: 20, row: 24 }, { col: 8, row: 12 }]);
        expect([...drawn].sort((a, b) => a - b)).toEqual(Array.from({ length: first + 2 }, (_, i) => i));
    });

    it('leaves out what is not seen, and keeps the rest in its order', () => {
        const people = [{ col: 20, row: 24 }, { col: 8, row: 12 }];
        const seen = new Uint8Array(first).map((_, i) => i % 3);
        const some = order.of(people, seen);
        expect(some).toHaveLength(first + 2 - Math.ceil(first / 3));
        for (const crowd of [people, everyHalfTile.filter((_, i) => i % 400 === 0)]) {
            const at = new Map(order.of(crowd, seen).map((one, i) => [one, i]));
            crowd.forEach((spot, k) => things.forEach((thing, i) => {
                const side = seen[i] && meets(spot, thing) ? sideOf(spot, thing) : null;
                if (side) expect(at.get(first + k)! > at.get(i)!, `${spot.col},${spot.row} ${side} ${thing.picture}`).toBe(side === 'front');
            }));
        }
    });

    it("has the three pairs of Nao's review the right way round", () => {
        for (const [owner, liora] of [[{ col: 16.5, row: 13.5 }, { col: 15.5, row: 12 }], [{ col: 17, row: 11.5 }, { col: 16, row: 10.5 }], [{ col: 42.5, row: 9 }, { col: 41, row: 7.5 }]]) {
            const drawn = order.of([owner, liora]);
            expect(drawn.indexOf(first)).toBeGreaterThan(drawn.indexOf(first + 1));
        }
    });

    it('is right for every two half tiles of the town where two people overlap, with each other and with every thing', { timeout: 120_000 }, () => {
        const faults: string[] = [];
        let pairs = 0;
        everyHalfTile.forEach((spot, k) => {
            for (const other of everyHalfTile.slice(k + 1)) {
                if (!peopleMeet(spot, other)) continue;
                pairs++;
                faults.push(...wrong([spot, other]));
            }
        });
        expect(pairs).toBeGreaterThan(30_000);
        expect(faults.slice(0, 10)).toEqual([]);
    });

    it('is right for a crowd: everybody the town has, in one corner of it', () => {
        let seed = 11;
        const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const faults: string[] = [];
        for (let i = 0; i < 400; i++) {
            const middle = everyHalfTile[Math.floor(random() * everyHalfTile.length)];
            const near = everyHalfTile.filter((spot) => distance(spot, middle) < 5);
            faults.push(...wrong(Array.from({ length: 26 }, () => near[Math.floor(random() * near.length)])));
        }
        expect(faults.slice(0, 10)).toEqual([]);
    });

    it('sees through a tree the owner is behind, and not through one they are in front of', () => {
        const oak = things.find((thing) => thing.picture === 'oak')!;
        expect(hides(oak, { col: oak.col - 2, row: oak.row - 2 })).toBe(true);
        expect(hides(oak, { col: oak.col + 2, row: oak.row + 2 })).toBe(false);
        const bench = things.find((thing) => thing.picture === 'bench')!;
        expect(hides(bench, { col: bench.col - 1, row: bench.row - 1 }), 'a low thing hides nobody').toBe(false);
    });
});

describe('light', () => {
    it('is day from morning to afternoon, night at night, and evening at dawn, in the evening and with none', () => {
        expect((['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night', null] as const).map(lightOf)).toEqual(['evening', 'day', 'day', 'day', 'evening', 'night', 'evening']);
    });
});

describe('camera', () => {
    it('starts as close as the brief says, and shows no edge from any corner', () => {
        expect(startZoom(390, 844, room.art)).toBeCloseTo(1.055, 3);
        expect(startZoom(1336, 900, room.art)).toBeCloseTo(1.125, 3);
        for (const [width, height] of [[390, 844], [844, 390], [1336, 900], [2560, 1440]]) {
            const zoom = startZoom(width, height, room.art);
            const [w, h] = [width / zoom, height / zoom];
            for (const [x, y] of [[-9999, -9999], [9999, -9999], [-9999, 9999], [9999, 9999]]) {
                const at = keepInside(x, y, w, h, room.art);
                expect(at.x - w / 2).toBeGreaterThanOrEqual(room.art.left);
                expect(at.x + w / 2).toBeLessThanOrEqual(room.art.left + room.art.width / room.art.scale);
                expect(at.y - h / 2).toBeGreaterThanOrEqual(room.art.top);
                expect(at.y + h / 2).toBeLessThanOrEqual(room.art.top + room.art.height / room.art.scale);
            }
        }
    });
});

describe('the label', () => {
    const one = (target: string, far: number, more: Partial<InReach<string>> = {}): InReach<string> => ({ target, far, person: false, walking: false, ...more });

    it('goes to the nearest, and stays until its thing is out of reach or another is clearly nearer', () => {
        expect(labelled(null, [one('fountain', 0.8), one('board', 0.6)])).toBe('board');
        expect(labelled('fountain', [one('fountain', 0.8), one('board', 0.75)])).toBe('fountain');
        expect(labelled('fountain', [one('fountain', 0.8), one('board', 0.6)])).toBe('board');
        expect(labelled('fountain', [one('board', 0.99)])).toBe('board');
        expect(labelled('fountain', [])).toBeNull();
    });

    it('is never taken from a thing by somebody walking past, but may be by somebody standing', () => {
        expect(labelled('fountain', [one('fountain', 0.9), one('Marta', 0.1, { person: true, walking: true })])).toBe('fountain');
        expect(labelled(null, [one('fountain', 0.9), one('Marta', 0.1, { person: true, walking: true })])).toBe('fountain');
        expect(labelled('fountain', [one('fountain', 0.9), one('Marta', 0.1, { person: true })])).toBe('Marta');
        expect(labelled(null, [one('Marta', 0.1, { person: true, walking: true })])).toBe('Marta');
    });
});

describe('a door this Chat has not been through', () => {
    it('says the approved line and then that, and for the Cathedral only that', () => {
        const words = (key: string) => closedDoorWords(room.doors.find((door) => door.key === key)!);
        expect(words('east-road')).toEqual({ name: 'Brambleford', line: 'The road runs east to Brambleford, and home. Not today.', more: "You haven't been there yet." });
        expect(words('cathedral')).toEqual({ name: 'The Cathedral of Saint Lumen', line: "You haven't been to The Cathedral of Saint Lumen yet.", more: null });
    });
});
