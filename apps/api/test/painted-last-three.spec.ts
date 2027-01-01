import { readFileSync } from 'node:fs';

import { paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand, nearestGround } from '../src/model/stage/painted/painted-room.js';
import type { PaintedSpot } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Azure Order Chapter House, Croix Townhouse and Beneath Mirror Lake, and Valcrest with a door to each of its Places
// (.scratch/painted-rooms/spec.md, "valcrest-3" and "The last three"). What holds for every Room indoors is in painted-indoors.spec.ts.

const CITY = 'Valcrest';
const LAKE = 'Mirror Lake';
const UNDER = 'Beneath Mirror Lake';
/** Each new door of Valcrest, the Place behind it, and the door there that leads out again. */
const DOORS = [
    ['palace', 'The Opal Palace', 'opal-palace-3', 'valcrest'],
    ['exchange', 'The Aurum Exchange', 'aurum-exchange-1', 'valcrest'],
    ['townhouse', 'Croix Townhouse', 'croix-townhouse-1', 'valcrest'],
    ['chapter-house', 'Azure Order Chapter House', 'azure-order-1', 'valcrest'],
] as const;
const NO_OPS = '{"operations":[]}';
const judged = (place: string) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const city = paintedRoomOf('valcrest-3')!;
const before = paintedRoomOf('valcrest-2')!;
const under = paintedRoomOf('mirror-lake-deep-1')!;
const THREE = ['azure-order-1', 'croix-townhouse-1', 'mirror-lake-deep-1'].map((key) => paintedRoomOf(key)!);
const far = (a: PaintedSpot, b: PaintedSpot) => Math.hypot(a.col - b.col, a.row - b.row);
const groundOf = ({ ground }: typeof city) => ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));
const picturesOf = (key: string) => Object.keys((JSON.parse(readFileSync(new URL(`../../web/public/room/painted/${key}/things-4.json`, import.meta.url), 'utf8')) as { rects: object }).rects);

describe('Valcrest with its doors', () => {
    it('has a door for every Place inside it that has its front there, and none at the end of the north street', () => {
        expect(city.doors.map(({ key, place }) => [key, place])).toEqual([
            ['cathedral', 'The Cathedral of Saint Lumen'],
            ['guild', 'Valcrest Guild Headquarters'],
            ...DOORS.map(([key, place]) => [key, place]),
            ['east-road', 'Brambleford'],
        ]);
        for (const { key, closedLine } of city.doors.filter((one) => DOORS.some(([name]) => name === one.key))) expect(closedLine, key).toBeTruthy();
        // The townspeople still come and go along the street.
        expect(city.townspeople.doors.map((door) => door.key)).toContain('north-street');
    });

    it('has every step, stop and thing to use within reach of the ground, no thing in a doorway, and each door nearer to its own step than to another', () => {
        const ground = groundOf(city);
        expect([city.start, ...city.doors.map((door) => door.step), ...city.townspeople.stops, ...city.townspeople.doors].filter((spot) => !canStand(city, spot))).toEqual([]);
        for (const one of [...city.doors, ...city.uses]) expect(ground.some((spot) => far(spot, one) < one.reach), one.key).toBe(true);
        for (const { key, step } of city.doors) for (const other of city.doors) if (other.key !== key) expect(far(step, other), `${key} ${other.key}`).toBeGreaterThan(other.reach);
        for (const { step } of city.doors) expect(city.things.filter((thing) => Math.abs(thing.col - step.col) < thing.w / 2 + 0.5 && Math.abs(thing.row - step.row) < thing.h / 2 + 0.5)).toEqual([]);
    });

    it('speaks of no shop that has left, and of no door that is only in the list', () => {
        const texts = JSON.stringify([city.uses, city.doors, city.townspeople.people]);
        expect(texts).not.toMatch(/side lane|In this Place|lantern shop|Lantern maker/i);
        expect(city.uses.find((use) => use.key === 'signpost')!.line).toMatch(/golden gate, and the Opal Palace.*slim black house.*the Aurum Exchange, then the Azure Order/);
        expect([...city.uses.map((use) => use.key), ...city.townspeople.doors.map((door) => door.key)]).not.toContain('lantern-shop');
    });

    it('puts whoever stood anywhere in the square of before on free ground, less than two tiles away', () => {
        const moved = groundOf(before).filter((spot) => !canStand(city, spot));
        expect(moved.length).toBeGreaterThan(0);
        for (const spot of moved) {
            const to = nearestGround(city, spot);
            expect(canStand(city, to)).toBe(true);
            expect(far(spot, to), JSON.stringify(spot)).toBeLessThan(2);
        }
    });
});

describe('the last three', () => {
    it.each(THREE.map((room) => [room.key, room] as const))('%s: nobody walks or sits there; who it belongs to has the first spot, and three good ones follow', (_, room) => {
        expect([room.townspeople.people, room.townspeople.walkers, room.townspeople.tables ?? []]).toEqual([[], [], []]);
        const owner = { 'azure-order-1': 'Dame Isolde Blauvelt', 'croix-townhouse-1': 'Countess Vespera Croix', 'mirror-lake-deep-1': 'Mira' }[room.key];
        const spots = room.standing!;
        expect(spots.map((spot) => spot.for)).toEqual([owner, undefined, undefined, undefined]);
        expect(spots.filter((spot) => !canStand(room, spot))).toEqual([]);
        for (const [i, spot] of spots.entries()) for (const other of [room.start, ...room.doors.map((door) => door.step), ...spots.slice(0, i)]) expect(far(spot, other)).toBeGreaterThanOrEqual(1.5);
    });

    it('beneath the lake the light, the bubbles and the fish keep to the Room, and only things it has sway', () => {
        const { ripples, bubbles, shoals, weed } = under.underwater!;
        const { cols, rows } = under.indoors!.walls;
        const inside = ({ col, row }: PaintedSpot) => col >= 0 && row >= 0 && col <= cols && row <= rows;
        expect(ripples!.walls!.length).toBeLessThanOrEqual(4);
        for (const { fromCol, fromRow, toCol, toRow } of ripples!.walls!) {
            expect(inside({ col: fromCol, row: fromRow }) && inside({ col: toCol, row: toRow })).toBe(true);
            // They are the walls nobody walks through.
            expect(groundOf(under).some(({ col, row }) => col > fromCol && col < toCol && row > fromRow && row < toRow)).toBe(false);
        }
        for (const light of [ripples!.strength, bubbles!.alpha]) for (const look of ['day', 'evening', 'night'] as const) expect(light[look] > 0 && light[look] <= 1).toBe(true);
        expect(bubbles!.wells.filter((well) => !inside(well))).toEqual([]);
        for (const { col, row, cols: across, rows: down } of shoals!) expect(inside({ col: col - across, row: row - down }) && inside({ col: col + across, row: row + down })).toBe(true);
        expect(weed!.most).toBeLessThanOrEqual(7);
        expect(weed!.pictures.filter((picture) => !under.things.some((thing) => thing.picture === picture) || !picturesOf(under.key).includes(picture))).toEqual([]);
        for (const key of ['azure-order-1', 'croix-townhouse-1', 'mirror-lake-2']) expect(paintedRoomOf(key)).not.toHaveProperty('underwater');
    });
});

describe('The last three and the doors of Valcrest (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    /** Valcrest with the four behind its new doors, and Mirror Lake with what lies below it, hidden. */
    async function createStory(cityKey: string) {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: '@Nara: Mind the step.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Quiet.', voice: 'Low.' }).expect(201);
        const places = `/api/stories/${storyId}/places`;
        const ids: Record<string, number> = {};
        const keys: Record<string, string> = { [CITY]: cityKey, [LAKE]: 'mirror-lake-2', [UNDER]: under.key, ...Object.fromEntries(DOORS.map(([, place, key]) => [place, key])) };
        for (const [name, key] of Object.entries(keys)) {
            ids[name] = ((await t.http.post(places).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
            await t.http.put(`${places}/${ids[name]}/painted-room`).send({ key }).expect(200);
        }
        await t.http.patch(`${places}/${ids[UNDER]}`).send({ insideId: ids[LAKE], hiddenUntilVisited: true }).expect(200);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const room = (name: string) => `/api/stories/${storyId}/chats/${chatId}/rooms/${ids[name]}`;
        const play = async (place: string) => {
            t.gateway.scriptText('turn', { text: '@Nara: Mind the step.', model: 'glm-5.3' });
            t.gateway.scriptText('judge', judged(place));
            t.gateway.scriptText('memory_extraction', NO_OPS);
            await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
            for (let tries = 0; tries < 250; tries++) {
                if ((await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.at(-1).judge?.status !== 'pending') return;
                await new Promise((resolve) => setTimeout(resolve, 20));
            }
            throw new Error('The Judge never finished.');
        };
        return { chat: `/api/stories/${storyId}/chats/${chatId}`, places, ids, room, play, get: async (name: string) => (await t.http.get(room(name)).expect(200)).body };
    }

    it('joins Valcrest and the four both ways, each closed until the story has been behind it', async () => {
        const { ids, play, get, room } = await createStory('valcrest-3');
        const door = async (from: string, key: string) => (await get(from)).painted.doors.find((one: { key: string }) => one.key === key);
        await play(CITY);
        for (const [key, place, roomKey, back] of DOORS) {
            expect(await door(CITY, key)).toEqual({ key, toPlaceId: ids[place], open: false });
            expect((await t.http.get(room(place)).expect(403)).body.error.code).toBe('403.004.143');
            await play(place);
            expect(await door(CITY, key)).toEqual({ key, toPlaceId: ids[place], open: true });
            expect((await get(place)).painted.key).toBe(roomKey);
            expect(await door(place, back)).toEqual({ key: back, toPlaceId: ids[CITY], open: true });
        }
        expect(await door(CITY, 'north-street')).toBeUndefined();
        // The step of every door is a spot the API keeps.
        for (const { key, step } of city.doors) expect((await t.http.put(`${room(CITY)}/state`).send({ owner: { col: step.col, row: step.row } }).expect(200)).body.owner, key).toEqual({ col: step.col, row: step.row });
    });

    it('moves nobody when the square of before gets its doors: who stood where the palace is now is answered on free ground, and back again', async () => {
        const { ids, places, play, get, room } = await createStory('valcrest-2');
        await play(CITY);
        const save = (owner: PaintedSpot) => t.http.put(`${room(CITY)}/state`).send({ owner }).expect(200);
        const paint = (key: string) => t.http.put(`${places}/${ids[CITY]}/painted-room`).send({ key }).expect(200);
        await save({ col: 20, row: 24 });
        await paint('valcrest-3');
        expect((await get(CITY)).owner).toEqual({ col: 20, row: 24 });
        await paint('valcrest-2');
        const taken = { col: 46.5, row: 6.5 };
        await save(taken);
        await paint('valcrest-3');
        const { owner } = await get(CITY);
        expect(owner).not.toEqual(taken);
        expect(canStand(city, owner)).toBe(true);
        await paint('valcrest-2');
        expect((await get(CITY)).owner).toEqual(taken);
    });

    it('tells nothing of what lies beneath the lake before the story has been below; then both hidden doors are there, whole', async () => {
        const { chat, ids, play, get, room } = await createStory('valcrest-3');
        await play(LAKE);
        for (const url of [room(LAKE), `${chat}/rooms`, `${chat}/places`, '/api/painted-rooms/mirror-lake-2']) expect((await t.http.get(url).expect(200)).text, url).not.toMatch(/beneath|below|go down/i);
        await t.http.get(room(UNDER)).expect(404);
        await play(UNDER);
        expect((await get(LAKE)).painted.doors.at(-1)).toMatchObject({ key: 'lake-below', toPlaceId: ids[UNDER], open: true });
        const { hidden: _, ...door } = under.doors[0]!;
        expect((await get(UNDER)).painted).toEqual({ key: under.key, timeOfDay: null, doors: [{ key: 'mirror-lake', toPlaceId: ids[LAKE], open: true, door }] });
        const { body } = await t.http.get(`/api/painted-rooms/${under.key}`).expect(200);
        expect([body.doors, body.underwater]).toEqual([[], JSON.parse(JSON.stringify(under.underwater))]);
    });
});
