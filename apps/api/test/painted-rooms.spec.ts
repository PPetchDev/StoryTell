import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';

import { paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand, nearestGround, paintedRoom } from '../src/model/stage/painted/painted-room.js';
import type { PaintedRounds, PaintedSpot } from '../src/model/stage/painted/painted-room.js';
import { VALCREST_2 } from '../src/model/stage/painted/valcrest-2.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Painted Rooms (.scratch/painted-rooms/spec.md): a Place whose Room is one large picture, by a key
// from a known list, with Valcrest the first. A grid Room stays exactly as it was.

const KEY = 'valcrest-2';
/** Another layout of the same town, which only this file has: crates where the owner can stand in the real one. */
const OTHER = 'valcrest-test';
const UNDER_CRATES = { col: 22, row: 26 };
vi.mock('../src/model/stage/painted/index.js', async (importOriginal) => {
    const real = await importOriginal<typeof import('../src/model/stage/painted/index.js')>();
    // Made when first asked for: this runs before the imports above are there.
    let made: ReturnType<typeof paintedRoom> | undefined;
    const other = () => (made ??= paintedRoom({ ...VALCREST_2, key: OTHER, things: [...VALCREST_2.things, { picture: 'crates', ...UNDER_CRATES, w: 0.72, h: 0.64 }] }));
    return { ...real, paintedRoomOf: (key: string | null) => (key === 'valcrest-test' ? other() : real.paintedRoomOf(key)) };
});

const CATHEDRAL = 'The Cathedral of Saint Lumen';
const GUILD = 'Valcrest Guild Headquarters';
const NO_OPS = '{"operations":[]}';
const judged = (place: string | null, time?: string) =>
    JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, ...(time ? { time_of_day: time } : {}), details: { place, outfits: [] } });

/** Every line and name of the townspeople and things to use: what must stay out of the database and every prompt. */
const TEXTS = [
    VALCREST_2.townspeople.roseLine,
    ...VALCREST_2.townspeople.people.flatMap((person) => [person.name, person.line]),
    ...VALCREST_2.uses.flatMap((use) => [use.line, use.label, ...(use.againLine ? [use.againLine] : [])]),
    ...VALCREST_2.doors.flatMap((door) => [door.label, ...(door.closedLine ? [door.closedLine] : [])]),
];

describe('the data of Valcrest', () => {
    const room = paintedRoomOf(KEY)!;

    it('has its ground: open, blocked, hidden, closed off and below 0', () => {
        expect(room.ground.rows).toHaveLength(128);
        expect(room.ground.rows.every((row) => /^[01]{160}$/.test(row))).toBe(true);
        expect(room.ground.shade).toHaveLength(128);
        expect(room.ground.shade.every((row) => /^[01]{160}$/.test(row))).toBe(true);
        // The straightened town's own count, pockets taken out.
        expect(room.ground.rows.join('').replaceAll('0', '')).toHaveLength(6542);

        expect(canStand(room, { col: 20, row: 24 })).toBe(true);
        expect(canStand(room, { col: 20.5, row: 24 })).toBe(true);
        expect(canStand(room, { col: -7, row: -7 })).toBe(true);
        expect(canStand(room, { col: 20, row: 45 })).toBe(true);
        // In the fountain, in the river, off the picture's data, between half tiles.
        expect(canStand(room, { col: 20, row: 12 })).toBe(false);
        expect(canStand(room, { col: 30, row: 39 })).toBe(false);
        expect(canStand(room, { col: 90, row: 90 })).toBe(false);
        expect(canStand(room, { col: -50, row: 0 })).toBe(false);
        expect(canStand(room, { col: 20.25, row: 24 })).toBe(false);
    });

    it('takes a hidden half tile and a pocket nobody can walk to out of the ground', () => {
        const row = '0'.repeat(160);
        const area = (fromCol: number, fromRow: number, toCol: number, toRow: number) => ({ fromCol, fromRow, toCol, toRow });
        const small = {
            ...VALCREST_2,
            start: { col: 1, row: 1, face: 'se' as const },
            walkable: [area(0, 0, 3, 3), area(6, 0, 8, 3)],
            closed: [],
            things: [],
            hidden: Array.from({ length: 128 }, (_, j) => (j === 22 ? `${row.slice(0, 24)}1${row.slice(25)}` : row)),
        };
        const built = paintedRoom(small);
        expect(canStand(built, { col: 3, row: 3 })).toBe(true);
        expect(canStand(built, { col: 2, row: 1 }), 'hidden').toBe(false);
        expect(canStand(built, { col: 7, row: 1 }), 'cut off').toBe(false);
    });

    it('has 4 doors, 16 things to use, 13 people and 22 walkers, each key once and every key it names there', () => {
        const { doors, uses, things, townspeople } = room;
        expect([doors.length, uses.length, townspeople.people.length, townspeople.walkers.length]).toEqual([4, 16, 13, 22]);
        for (const keys of [doors, uses, townspeople.people].map((list) => list.map((one) => one.key))) expect(new Set(keys).size).toBe(keys.length);
        expect(townspeople.walkers.every((walker) => townspeople.people.some((person) => person.key === walker.person))).toBe(true);
        const used = things.flatMap((thing) => (thing.use ? [thing.use] : []));
        // A thing to use is one loose thing, or a shop door in the painted wall.
        expect([...used].sort()).toEqual(uses.filter((use) => use.tapHeight === undefined).map((use) => use.key).sort());
    });

    const { stops, doors, walkers } = room.townspeople;
    const TIMES: (keyof PaintedRounds)[] = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night', 'none'];
    const ground = room.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));
    const id = (spot: PaintedSpot) => `${spot.col},${spot.row}`;

    /** How many tiles from a spot to every half tile that can be walked to, as the web walks: eight ways, never between two corners that touch. */
    function walksFrom(from: PaintedSpot): Map<string, number> {
        const far = new Map([[id(from), 0]]);
        let edge = [from];
        while (edge.length > 0) {
            const next: PaintedSpot[] = [];
            for (const at of edge) {
                for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [a / 2, b / 2])) {
                    const to = { col: at.col + dc, row: at.row + dr };
                    if (!canStand(room, to) || !canStand(room, { col: to.col, row: at.row }) || !canStand(room, { col: at.col, row: to.row })) continue;
                    const now = far.get(id(at))! + Math.hypot(dc, dr);
                    if (now >= (far.get(id(to)) ?? Infinity) - 1e-9) continue;
                    far.set(id(to), now);
                    next.push(to);
                }
            }
            edge = next;
        }
        return far;
    }

    it('puts the start and the door steps on the ground, everything to use within reach of it, and each where it is drawn', () => {
        expect([room.start, ...room.doors.map((door) => door.step)].filter((spot) => !canStand(room, spot))).toEqual([]);
        for (const one of [...room.doors, ...room.uses]) expect(ground.some((spot) => Math.hypot(spot.col - one.col, spot.row - one.row) < one.reach), one.key).toBe(true);
        for (const use of room.uses.filter((one) => one.tapHeight === undefined)) {
            const drawn = room.things.filter((thing) => thing.use === use.key);
            expect(drawn.map(({ col, row }) => ({ col, row })), use.key).toEqual([{ col: use.col, row: use.row }]);
        }
        expect(room.chimneys).toHaveLength(13);
    });

    it('has nothing in the street from column 36 to 41, row 4 to 35, and all of it is ground up to half a tile from its kerbs', () => {
        const inStreet = room.things.filter((thing) => thing.col + thing.w / 2 > 36 && thing.col - thing.w / 2 < 41 && thing.row + thing.h / 2 > 4 && thing.row - thing.h / 2 < 35);
        expect(inStreet).toEqual([]);
        const street = Array.from({ length: 9 * 63 }, (_, k) => ({ col: 36.5 + (k % 9) / 2, row: 4 + Math.floor(k / 9) / 2 }));
        expect(street.filter((spot) => !canStand(room, spot))).toEqual([]);
    });

    it('gives each of the 22 a round at every Time of day, of stops and doors it has, and uses every one', () => {
        expect(walkers).toHaveLength(22);
        const named = new Set<string>();
        for (const walker of walkers) {
            expect(Object.keys(walker.rounds).sort()).toEqual([...TIMES].sort());
            for (const time of TIMES) {
                expect(walker.rounds[time].length).toBeGreaterThan(0);
                for (const step of walker.rounds[time]) named.add('stop' in step ? `stop ${step.stop}` : `door ${step.door}`);
            }
        }
        expect([...named].sort()).toEqual([...stops.map((one) => `stop ${one.key}`), ...doors.map((one) => `door ${one.key}`)].sort());
        // Never an empty town.
        for (const time of TIMES) expect(walkers.filter((one) => one.rounds[time].some((step) => 'stop' in step)).length, time).toBeGreaterThanOrEqual(11);
    });

    it('keeps everybody going: two places or more in every round, but for a night at home', () => {
        const homes = ['inn', 'inn', 'guild', 'tailor', 'inn', 'bakery', 'cathedral', 'east-road', 'north-street', 'inn', 'inn', 'east-road', 'north-street', 'inn', 'guild', 'east-road', 'bakery', 'north-street', 'lantern-shop', 'guild', 'inn', 'cathedral'];
        const still = walkers.flatMap(({ person, rounds }, k) =>
            TIMES.flatMap((time) => {
                const places = new Set(rounds[time].map((step) => JSON.stringify(step)));
                const atHome = time === 'night' && places.has(JSON.stringify({ door: homes[k] }));
                return places.size >= 2 || atHome ? [] : [`${k} ${person} ${time}: ${[...places].join()}`];
            }),
        );
        expect(still).toEqual([]);
    });

    it('never has more than two people whose rounds share a stop at one Time of day', () => {
        const crowded = TIMES.flatMap((time) =>
            stops.flatMap(({ key }) => {
                const count = walkers.filter((one) => one.rounds[time].some((step) => 'stop' in step && step.stop === key)).length;
                return count > 2 ? [`${time} ${key}: ${count}`] : [];
            }),
        );
        expect(crowded).toEqual([]);
    });

    it('never leaves the first thing the owner sees empty by day: somebody has their whole round in view of the start', () => {
        // On a phone, 390 x 844, in px of the drawing: up to 175 to either side of the owner's feet, under the title and over the pad.
        const inView = ({ col, row }: PaintedSpot) => {
            const [across, down] = [(col - row - room.start.col + room.start.row) * 24, (col + row - room.start.col - room.start.row) * 12];
            return Math.abs(across) < 175 && down > -260 && down < 280;
        };
        for (const time of TIMES.filter((one) => one !== 'night')) {
            const staying = walkers.filter((one) => one.rounds[time].every((step) => 'stop' in step && inView(stops.find((stop) => stop.key === step.stop)!)));
            expect(staying.length, time).toBeGreaterThan(0);
        }
    });

    it('has every stop and door step on the ground, and a way on it between each and the next, round and round', () => {
        const spots = new Map<string, PaintedSpot>([...stops.map((one) => [`stop ${one.key}`, one] as const), ...doors.map((one) => [`door ${one.key}`, one] as const)]);
        expect(spots.size).toBe(stops.length + doors.length);
        expect([...spots.values()].filter((spot) => !canStand(room, spot))).toEqual([]);
        const walks = new Map([...spots].map(([key, spot]) => [key, walksFrom(spot)]));
        const strange: string[] = [];
        for (const { rounds } of walkers) {
            for (const time of TIMES) {
                const keys = rounds[time].map((step) => ('stop' in step ? `stop ${step.stop}` : `door ${step.door}`));
                keys.forEach((from, k) => {
                    const to = keys[(k + 1) % keys.length];
                    const straight = Math.hypot(spots.get(from)!.col - spots.get(to)!.col, spots.get(from)!.row - spots.get(to)!.row);
                    // The longest way round is over a bridge, 26 tiles more than the straight line.
                    if (!((walks.get(from)!.get(id(spots.get(to)!)) ?? Infinity) <= straight + 30)) strange.push(`${time}: ${from} to ${to}`);
                });
            }
        }
        expect(strange).toEqual([]);
    });

    it('has whoever goes in at a painted door fade in front of it, from their step to 0.9 of a tile further in', () => {
        // How far the door is painted from left to right, in px of the drawing, measured in the background: the leaves of
        // the two at the top of steps, the doorstep of the others.
        const painted: Record<string, [number, number]> = { cathedral: [-347, -251], guild: [648, 707], bakery: [56, 99], 'lantern-shop': [379, 428], inn: [-722, -667], tailor: [868, 917] };
        const across = (spot: PaintedSpot) => (spot.col - spot.row) * 24;
        const beside = Object.entries(painted).flatMap(([key, [left, right]]) => {
            const door = doors.find((one) => one.key === key)!;
            const inside = { col: door.col - (door.face === 'nw' ? 0.9 : 0), row: door.row - (door.face === 'ne' ? 0.9 : 0) };
            return [door, inside].some((spot) => across(spot) < left || across(spot) > right) ? [`${key}: ${across(door)} to ${across(inside)}, painted ${left} to ${right}`] : [];
        });
        expect(beside).toEqual([]);
    });

    it('turns whoever stops at a thing towards it, by the way it lies on the ground', () => {
        const ways = ['se', 's', 'sw', 'w', 'nw', 'n', 'ne', 'e'];
        const way = (cols: number, rows: number) => ways[(Math.round(Math.atan2(rows, cols) / (Math.PI / 4)) + 8) % 8];
        const at: Record<string, string> = {
            greens: 'veg', cheese: 'cheese', flowers: 'florist', greens2: 'veg', cheese2: 'cheese', 'fountain-w': 'fountain', 'fountain-s': 'fountain', 'fountain-e': 'fountain',
            'flower-cart': 'flowers', 'square-lamps': 'lamp', 'square-lamps2': 'lamp', board: 'questbig', board2: 'questbig', statue: 'statue', well: 'well', oak: 'oak', cafe: 'parasol', cafe2: 'parasol', 'cathedral-lamps': 'lamp', 'cathedral-lamps2': 'lamp',
            crane: 'crane', cargo: 'cargo', fish: 'fishstall', stacks: 'cargo', 'quay-greens': 'veg', 'crane-e': 'crane', 'fish-e': 'fishstall', 'nets-e': 'nets', books: 'bookcart', 'greens-e': 'veg',
        };
        for (const [key, picture] of Object.entries(at)) {
            const stop = stops.find((one) => one.key === key)!;
            const far = (spot: PaintedSpot) => Math.hypot(spot.col - stop.col, spot.row - stop.row);
            const thing = room.things.filter((one) => one.picture === picture).sort((a, b) => far(a) - far(b))[0];
            const clamp = (value: number, middle: number, size: number) => Math.min(Math.max(value, middle - size / 2), middle + size / 2);
            // Its middle, or the side of it that is nearest.
            const middle = way(thing.col - stop.col, thing.row - stop.row);
            const side = way(clamp(stop.col, thing.col, thing.w) - stop.col, clamp(stop.row, thing.row, thing.h) - stop.row);
            expect([middle, side], key).toContain(stop.face);
        }
    });

    it('finds the nearest ground: the spot itself when it is ground', () => {
        expect(nearestGround(room, { col: 20.5, row: 24 })).toEqual({ col: 20.5, row: 24 });
        const beside = nearestGround(room, { col: 25.9, row: 4.7 });
        expect(canStand(room, beside)).toBe(true);
        expect(Math.hypot(beside.col - 25.9, beside.row - 4.7)).toBeLessThan(1);
        expect(canStand(room, nearestGround(room, { col: -50, row: 60 }))).toBe(true);
    });
});

describe('Painted Rooms (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    const places = (storyId: number) => `/api/stories/${storyId}/places`;
    const rooms = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}/rooms`;
    const paint = (storyId: number, placeId: number, key: unknown = KEY) => t.http.put(`${places(storyId)}/${placeId}/painted-room`).send({ key } as object);

    async function createStory(names: string[]): Promise<{ storyId: number; naraId: number; ids: number[] }> {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        const nara = await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        let ids: number[] = [];
        for (const name of names) ids = ((await t.http.post(places(storyId)).send({ name }).expect(201)).body.places as { id: number }[]).map((place) => place.id);
        return { storyId, naraId: nara.body.characters[0].id as number, ids };
    }

    const newChat = async (storyId: number) => (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;

    async function play(storyId: number, chatId: number, place: string | null, time?: string) {
        t.gateway.scriptText('turn', { text: '@Nara: Come along.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place, time));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            const chat = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body;
            if (chat.messages.at(-1).judge?.status !== 'pending') return chat;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    /** Valcrest, painted, with the Chat in it. */
    async function inValcrest(...others: string[]) {
        const made = await createStory(['Valcrest', ...others]);
        await paint(made.storyId, made.ids[0]).expect(200);
        const chatId = await newChat(made.storyId);
        await play(made.storyId, chatId, 'Valcrest');
        const url = `${rooms(made.storyId, chatId)}/${made.ids[0]}`;
        return { ...made, chatId, url, put: (body: object) => t.http.put(`${url}/state`).send(body), get: async () => (await t.http.get(url).expect(200)).body };
    }

    async function sql<T extends pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            return (await client.query<T>(text, values)).rows;
        } finally {
            await client.end();
        }
    }

    describe('the key of a Place', () => {
        it('is set, read and taken off; a grid Room never mentions it', async () => {
            const { storyId, ids: [square, street] } = await createStory(['Valcrest', 'Street']);
            expect((await paint(storyId, square).expect(200)).body).toEqual({ placeId: square, room: null, paintedRoom: KEY });
            expect((await t.http.get(`${places(storyId)}/${square}/room`).expect(200)).body).toEqual({ placeId: square, room: null, paintedRoom: KEY });
            expect((await t.http.get(`${places(storyId)}/${street}/room`).expect(200)).body).toEqual({ placeId: street, room: null });
            expect((await paint(storyId, square, null).expect(200)).body).toEqual({ placeId: square, room: null });
            expect((await t.http.get(`${places(storyId)}/${square}/room`).expect(200)).body).toEqual({ placeId: square, room: null });
        });

        it('refuses a key not on the list, a wrong type and a Place of another Story, and keeps what was there', async () => {
            const { storyId, ids: [square] } = await createStory(['Valcrest']);
            const other = await createStory(['Elsewhere']);
            await paint(storyId, square).expect(200);
            const unknown = await paint(storyId, square, 'valcrest-9').expect(404);
            expect(unknown.body.error).toEqual({ code: '404.003.179', message: 'There is no painted Room with that key.' });
            await paint(storyId, square, 7).expect(400);
            await t.http.put(`${places(storyId)}/${square}/painted-room`).send({}).expect(400);
            expect((await paint(storyId, other.ids[0]).expect(404)).body.error.code).toBe('404.003.160');
            expect((await t.http.get(`${places(storyId)}/${square}/room`).expect(200)).body.paintedRoom).toBe(KEY);
        });

        it('never stands beside a room laid out on the grid, either way round', async () => {
            const { storyId, ids: [square] } = await createStory(['Valcrest']);
            const bench = { pieces: [{ piece: 'bench', col: 3, row: 6, w: 2, h: 1 }], doors: [] };
            const layout = (room: unknown) => t.http.put(`${places(storyId)}/${square}/room`).send({ room } as object);
            await layout(bench).expect(200);
            expect((await paint(storyId, square).expect(409)).body.error.code).toBe('409.003.180');
            expect((await t.http.get(`${places(storyId)}/${square}/room`).expect(200)).body).toEqual({ placeId: square, room: bench });
            await layout(null).expect(200);
            await paint(storyId, square).expect(200);
            expect((await layout(bench).expect(409)).body.error.code).toBe('409.003.180');
            expect((await layout(null).expect(200)).body).toEqual({ placeId: square, room: null, paintedRoom: KEY });
        });

        it('stays through a new name, and goes with its Place; a copied Story has no Places, so no key', async () => {
            const { storyId, ids: [square] } = await createStory(['Valcrest', 'Street']);
            await paint(storyId, square).expect(200);
            await t.http.patch(`${places(storyId)}/${square}`).send({ name: 'Valcrest square' }).expect(200);
            expect((await t.http.get(`${places(storyId)}/${square}/room`).expect(200)).body.paintedRoom).toBe(KEY);

            const copy = (await t.http.post(`/api/stories/${storyId}/duplicate`).expect(201)).body.id as number;
            expect((await t.http.get(places(copy)).expect(200)).body.places).toEqual([]);

            await t.http.delete(`${places(storyId)}/${square}`).expect(200);
            expect(await sql('SELECT 1 FROM "story_place" WHERE "story_id" = ANY($1) AND "painted_room" IS NOT NULL', [[storyId, copy]])).toEqual([]);
        });

        it('clears where people stood when it changes, and keeps it when it is set to the same', async () => {
            const { storyId, naraId, ids: [square], put, get } = await inValcrest();
            await put({ owner: { col: -7, row: -7 }, characters: [{ characterId: naraId, col: 20.5, row: 24 }] }).expect(200);
            await paint(storyId, square).expect(200);
            expect((await get()).owner).toEqual({ col: -7, row: -7 });
            await paint(storyId, square, null).expect(200);
            const grid = await get();
            expect(grid.owner).toBeNull();
            expect(grid.characters).toEqual([{ characterId: naraId, name: 'Nara', col: null, row: null }]);
            expect('kind' in grid || 'painted' in grid).toBe(false);
        });
    });

    describe('its data', () => {
        it('is answered by its key, with the ground worked out and not what it is worked out from', async () => {
            const { body } = await t.http.get(`/api/painted-rooms/${KEY}`).expect(200);
            expect(body).toEqual(JSON.parse(JSON.stringify(paintedRoomOf(KEY))));
            expect(Object.keys(body).sort()).toEqual(['art', 'chimneys', 'doors', 'flow', 'ground', 'key', 'name', 'start', 'things', 'townspeople', 'uses']);
            for (const gone of ['valcrest-9', 'valcrest-1']) expect((await t.http.get(`/api/painted-rooms/${gone}`).expect(404)).body.error.code).toBe('404.003.179');
        });
    });

    describe('in a Chat', () => {
        it("answers its kind, key, the Chat's Time of day, and its doors tied to the Story's Places under the open rule", async () => {
            // No Opal Palace in this Story; the names match in any case.
            const { storyId, chatId, naraId, ids: [square, cathedral, guild, village], url, get } = await inValcrest('the cathedral of saint lumen', GUILD, 'Brambleford');
            expect(await get()).toEqual({
                place: { id: square, name: 'Valcrest', floor: null, x: null, y: null },
                room: null,
                currentPlaceId: square,
                owner: null,
                characters: [{ characterId: naraId, name: 'Nara', col: null, row: null }],
                kind: 'painted',
                painted: {
                    key: KEY,
                    timeOfDay: null,
                    doors: [
                        { key: 'cathedral', toPlaceId: cathedral, open: false },
                        { key: 'guild', toPlaceId: guild, open: false },
                        { key: 'north-street', toPlaceId: null, open: false },
                        { key: 'east-road', toPlaceId: village, open: false },
                    ],
                },
            });

            await play(storyId, chatId, GUILD, 'night');
            const later = await get();
            expect(later.painted.timeOfDay).toBe('night');
            expect(later.painted.doors.map((door: { open: boolean }) => door.open)).toEqual([false, true, false, false]);
            const listed = (await t.http.get(rooms(storyId, chatId)).expect(200)).body.places as { id: number; open: boolean }[];
            for (const door of later.painted.doors) if (door.toPlaceId !== null) expect(door.open).toBe(listed.find((place) => place.id === door.toPlaceId)!.open);
            // The guild itself is a grid Room.
            expect(Object.keys((await t.http.get(`${rooms(storyId, chatId)}/${guild}`).expect(200)).body)).toEqual(['place', 'room', 'currentPlaceId', 'owner', 'characters']);

            // A door to a Place that is gone leads nowhere.
            await t.http.delete(`${places(storyId)}/${guild}`).expect(200);
            expect((await t.http.get(url).expect(200)).body.painted.doors[1]).toEqual({ key: 'guild', toPlaceId: null, open: false });
        });

        it('stays closed to a Chat that has not been there', async () => {
            const { storyId, ids: [square] } = await createStory(['Valcrest']);
            await paint(storyId, square).expect(200);
            const chatId = await newChat(storyId);
            expect((await t.http.get(`${rooms(storyId, chatId)}/${square}`).expect(403)).body.error.code).toBe('403.004.143');
            expect((await t.http.put(`${rooms(storyId, chatId)}/${square}/state`).send({ owner: { col: -7, row: -7 } }).expect(403)).body.error.code).toBe('403.004.143');
        });

        it('leads through no door to itself', async () => {
            const { storyId, ids: [cathedral] } = await createStory([CATHEDRAL]);
            await paint(storyId, cathedral).expect(200);
            const chatId = await newChat(storyId);
            await play(storyId, chatId, CATHEDRAL);
            expect((await t.http.get(`${rooms(storyId, chatId)}/${cathedral}`).expect(200)).body.painted.doors[0]).toEqual({ key: 'cathedral', toPlaceId: null, open: false });
        });
    });

    describe('where people stand', () => {
        it('saves half tiles, below 0 and past the grid, for the owner and Characters', async () => {
            const { naraId, put, get } = await inValcrest();
            const saved = (await put({ owner: { col: -6.5, row: -7 }, characters: [{ characterId: naraId, col: 59.5, row: 17 }] }).expect(200)).body;
            expect(saved.owner).toEqual({ col: -6.5, row: -7 });
            expect(saved.characters).toEqual([{ characterId: naraId, name: 'Nara', col: 59.5, row: 17 }]);
            expect(await get()).toEqual(saved);
            await put({}).expect(200, saved);
            expect((await put({ owner: null }).expect(200)).body.owner).toBeNull();
        });

        it.each([
            ['in the fountain', { col: 20, row: 12 }],
            ['in the river', { col: 30, row: 39 }],
            ['off the picture', { col: -50, row: 60 }],
        ])('refuses a spot %s, for the owner or a Character, and saves nothing of the request', async (_, spot) => {
            const { naraId, put, get } = await inValcrest();
            await put({ owner: { col: 20, row: 24 } }).expect(200);
            const refused = await put({ owner: spot, characters: [{ characterId: naraId, col: 21, row: 24 }] }).expect(422);
            expect(refused.body.error).toEqual({ code: '422.004.149', message: 'Nobody can stand there.' });
            await put({ owner: { col: 21, row: 24 }, characters: [{ characterId: naraId, ...spot }] }).expect(422);
            const now = await get();
            expect(now.owner).toEqual({ col: 20, row: 24 });
            expect(now.characters[0]).toMatchObject({ col: null, row: null });
        });

        it.each([
            ['between half tiles', { col: 20.25, row: 24 }],
            ['further out than any Room', { col: 101, row: 0 }],
            ['not a number', { col: '20', row: 24 }],
        ])('refuses a spot %s with a 400', async (_, spot) => {
            const { put } = await inValcrest();
            await put({ owner: spot }).expect(400);
        });

        it('answers the nearest ground for a spot saved where something stands now, and still none for none', async () => {
            const { naraId, chatId, put, get } = await inValcrest();
            await put({ owner: { col: 20, row: 24 }, characters: [{ characterId: naraId, col: 21, row: 24 }] }).expect(200);
            await sql('UPDATE "chat_room_state" SET "owner_col" = 20, "owner_row" = 12 WHERE "chat_id" = $1', [chatId]);
            await sql('UPDATE "chat_room_character" SET "col" = 20, "row" = 12 WHERE "chat_id" = $1', [chatId]);
            const now = await get();
            const beside = nearestGround(paintedRoomOf(KEY)!, { col: 20, row: 12 });
            expect(now.owner).toEqual(beside);
            expect(now.characters[0]).toMatchObject(beside);
            await put({ owner: null }).expect(200);
            expect((await get()).owner).toBeNull();
        });

        it('keeps them through a new layout of the same town, each on ground there', async () => {
            const { storyId, naraId, ids: [square], put, get } = await inValcrest();
            expect([canStand(paintedRoomOf(KEY)!, UNDER_CRATES), canStand(paintedRoomOf(OTHER)!, UNDER_CRATES)]).toEqual([true, false]);
            await put({ owner: UNDER_CRATES, characters: [{ characterId: naraId, col: 21, row: 24 }] }).expect(200);
            await paint(storyId, square, OTHER).expect(200);
            const now = await get();
            expect(now.painted.key).toBe(OTHER);
            expect(now.owner).toEqual(nearestGround(paintedRoomOf(OTHER)!, UNDER_CRATES));
            expect(now.characters[0]).toMatchObject({ col: 21, row: 24 });
        });

        it('keeps a grid Room to its grid: the same answer as before, before anything else is looked at', async () => {
            const { storyId, naraId, ids: [gate, wood] } = await createStory(['Gate', 'Wood']);
            const chatId = await newChat(storyId);
            await play(storyId, chatId, 'Gate');
            const asBefore = { error: { code: '400.000.000', message: 'Bad Request Exception' } };
            const put = (placeId: number, body: object) => t.http.put(`${rooms(storyId, chatId)}/${placeId}/state`).send(body);
            for (const spot of [{ col: 2.5, row: 2 }, { col: -1, row: 0 }, { col: 15, row: 0 }, { col: 0, row: 18 }]) {
                await put(gate, { owner: spot }).expect(400, asBefore);
                await put(gate, { characters: [{ characterId: naraId, ...spot }] }).expect(400, asBefore);
                // A Place that is closed or not there: the spot is refused first, as it was.
                await put(wood, { owner: spot }).expect(400, asBefore);
                await put(999_999, { owner: spot }).expect(400, asBefore);
            }
            const saved = await put(gate, { owner: { col: 14, row: 17 }, characters: [{ characterId: naraId, col: 0, row: 0 }] }).expect(200);
            expect(saved.text).toBe(
                `{"place":{"id":${gate},"name":"Gate","floor":null,"x":null,"y":null},"room":null,"currentPlaceId":${gate},"owner":{"col":14,"row":17},"characters":[{"characterId":${naraId},"name":"Nara","col":0,"row":0}]}`,
            );
        });
    });

    it('never puts the townspeople or any text of the town in a prompt or in the database', async () => {
        const { storyId, chatId, naraId, put, get } = await inValcrest(CATHEDRAL, GUILD, 'The Opal Palace', 'Brambleford');
        await t.http.get(`/api/painted-rooms/${KEY}`).expect(200);
        await put({ owner: { col: 20, row: 24 }, characters: [{ characterId: naraId, col: 21, row: 24 }] }).expect(200);
        await get();
        // Two more turns in the town, with everything a turn calls after it.
        await play(storyId, chatId, null, 'evening');
        await play(storyId, chatId, 'Valcrest');

        const prompts = JSON.stringify(t.gateway.textCalls());
        expect(t.gateway.textCalls('turn')).toHaveLength(3);
        expect(t.gateway.textCalls('judge')).toHaveLength(3);
        // The check can see a prompt's words at all.
        expect(prompts).toContain('A kingdom of white-stone towns.');

        const tables = await sql<{ name: string }>(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
        let stored = '';
        for (const { name } of tables) stored += (await sql<{ rows: string | null }>(`SELECT string_agg(to_jsonb(x.*)::text, ' ') AS rows FROM "${name}" x`))[0].rows ?? '';
        expect(stored).toContain('A kingdom of white-stone towns.');
        expect(stored).toContain(KEY);

        // Whole words: "Bram" is not in "Brambleford".
        const inside = (whole: string) => (text: string) => new RegExp(`(?<!\\w)${JSON.stringify(text).slice(1, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`).test(whole);
        expect(inside('Ask Bram. He \\"knows\\".')('Bram')).toBe(true);
        expect(TEXTS.length).toBeGreaterThan(60);
        expect(TEXTS.filter(inside(prompts))).toEqual([]);
        expect(TEXTS.filter(inside(stored))).toEqual([]);
        expect(prompts).not.toMatch(/valcrest-\d/);
        // Nor anything of their day.
        expect(prompts + stored).not.toMatch(/quay-greens|cathedral-front|"rounds"/);
    });

    it('is set up on local data by the script, which refuses a database that is not a local dev one', async () => {
        await t.app.listen(0, '127.0.0.1');
        const api = `${await t.app.getUrl()}/api`;
        const script = path.resolve(import.meta.dirname, '../scripts/local-valcrest.mjs');
        const run = (...args: string[]) => promisify(execFile)(process.execPath, [script, '--api', api, ...args]);

        const { stdout } = await run('--database', t.databaseUrl, '--time', 'dawn', '--open', 'cathedral');
        const [, storyId, chatId] = /Story (\d+), Chat (\d+)/.exec(stdout)!.map(Number);
        const square = ((await t.http.get(places(storyId)).expect(200)).body.places as { id: number; name: string }[]).find((place) => place.name === 'Valcrest')!.id;
        const open = async () => (await t.http.get(`${rooms(storyId, chatId)}/${square}`).expect(200)).body;
        const room = await open();
        expect(room).toMatchObject({ kind: 'painted', currentPlaceId: square, painted: { key: 'valcrest-3', timeOfDay: 'dawn' } });
        expect(room.characters.map((one: { name: string }) => one.name)).toEqual(['Nara']);
        expect(room.painted.doors.map((door: { toPlaceId: number | null; open: boolean }) => [door.toPlaceId !== null, door.open])).toEqual([[true, true], ...Array.from({ length: 6 }, () => [true, false])]);

        // Again on the same Chat: another light, another door, and the spot kept.
        await t.http.put(`${rooms(storyId, chatId)}/${square}/state`).send({ owner: { col: 21, row: 24 } }).expect(200);
        await run('--database', t.databaseUrl, '--story', String(storyId), '--chat', String(chatId), '--key', OTHER, '--time', 'night');
        // Its layout stays when no other is asked for.
        await run('--database', t.databaseUrl, '--story', String(storyId), '--chat', String(chatId), '--time', 'none', '--open', 'guild');
        const again = await open();
        expect(again.painted.key).toBe(OTHER);
        expect(again.painted.timeOfDay).toBeNull();
        expect(again.painted.doors.map((door: { open: boolean }) => door.open)).toEqual([true, true, false, false]);
        expect(again.owner).toEqual({ col: 21, row: 24 });

        await expect(run('--database', t.databaseUrl.replace(/\/test_\w+$/, '/storytell'))).rejects.toMatchObject({ code: 2 });
    });

    // Last in the file: it takes the migration down and up again under the running app.
    it('migrates down and up again: grid spots stay, painted ones and the key go', async () => {
        const { storyId, naraId, ids: [square, gate], chatId, put } = await inValcrest('Gate');
        await play(storyId, chatId, 'Gate');
        const grid = { owner: { col: 14, row: 17 }, characters: [{ characterId: naraId, col: 3, row: 4 }] };
        await t.http.put(`${rooms(storyId, chatId)}/${gate}/state`).send(grid).expect(200);
        // On the grid by its numbers, but of a painted Room.
        await put({ owner: { col: 10, row: 12 }, characters: [{ characterId: naraId, col: -7, row: -7 }] }).expect(200);

        const dataSource = createDataSource(t.databaseUrl);
        await dataSource.initialize();
        try {
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            expect(await dataSource.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'story_place' AND column_name = 'painted_room'`)).toEqual([]);
            const types: { type: string }[] = await dataSource.query(
                `SELECT data_type AS type FROM information_schema.columns WHERE (table_name = 'chat_room_state' AND column_name IN ('owner_col', 'owner_row')) OR (table_name = 'chat_room_character' AND column_name IN ('col', 'row'))`,
            );
            expect(types.map((one) => one.type)).toEqual(['integer', 'integer', 'integer', 'integer']);
            expect(await dataSource.query(`SELECT "place_id", "owner_col", "owner_row" FROM "chat_room_state" WHERE "chat_id" = $1`, [chatId])).toEqual([{ place_id: gate, owner_col: 14, owner_row: 17 }]);
            expect(await dataSource.query(`SELECT "place_id", "col", "row" FROM "chat_room_character" WHERE "chat_id" = $1`, [chatId])).toEqual([{ place_id: gate, col: 3, row: 4 }]);
            await expect(dataSource.query(`UPDATE "chat_room_state" SET "owner_col" = 15 WHERE "chat_id" = $1`, [chatId])).rejects.toThrow('chk_chat_room_state_col');
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual(['PaintedRooms1764850000000', 'PlacesInside1764860000000', 'PaintedMap1764870000000']);
            await expect(dataSource.query(`UPDATE "chat_room_state" SET "owner_col" = 2.25 WHERE "chat_id" = $1`, [chatId])).rejects.toThrow('chk_chat_room_state_col');
            await expect(dataSource.query(`UPDATE "story_place" SET "painted_room" = 'x', "room" = '{}' WHERE "id" = $1`, [gate])).rejects.toThrow('chk_story_place_one_room');
        } finally {
            await dataSource.destroy();
        }
        expect((await t.http.get(`${rooms(storyId, chatId)}/${gate}`).expect(200)).body).toMatchObject({ owner: grid.owner, characters: [{ characterId: naraId, col: 3, row: 4 }] });
        expect((await t.http.get(`${rooms(storyId, chatId)}/${square}`).expect(200)).body).toMatchObject({ room: null, owner: null });
    });
});
