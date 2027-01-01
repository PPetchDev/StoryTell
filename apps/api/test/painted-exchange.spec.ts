import { paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// The Aurum Exchange and where Characters stand in it (.scratch/painted-rooms/spec.md, "Where Characters stand"). What holds
// for every Room indoors, its texts kept out of prompts and tables too, is in painted-indoors.spec.ts.

const EXCHANGE = 'The Aurum Exchange';
const KEY = 'aurum-exchange-2';
const CITY = 'Valcrest';
const COUNTESS = 'Countess Vespera Croix';
const NO_OPS = '{"operations":[]}';
const judged = (place: string) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const hall = paintedRoomOf(KEY)!;
const standing = hall.standing!;
const far = (a: { col: number; row: number }, b: { col: number; row: number }) => Math.hypot(a.col - b.col, a.row - b.row);

describe('where Characters stand', () => {
    it('has the Countess behind her own desk, on ground anybody can walk to, then three good spots for anyone', () => {
        // No `rows`: the start reaches her.
        expect(standing).toEqual([
            { col: 27.5, row: 4, face: 'sw', for: COUNTESS },
            { col: 3.5, row: 9.5, face: 'nw' },
            { col: 13.5, row: 13.5, face: 'nw' },
            { col: 26.5, row: 10.5, face: 'sw' },
        ]);
        expect(hall.start).toEqual({ col: 2.5, row: 13.5, face: 'ne' });
        const desk = hall.things.find((thing) => thing.use === 'desk')!;
        expect(standing[0].row).toBeLessThan(desk.row - desk.h / 2);
        expect(Math.abs(standing[0].col - desk.col)).toBeLessThan(desk.w / 2);
    });

    it('is on the ground, clear of the start, the door, one another, and for the Countess of every stop of the townspeople', () => {
        expect(standing.filter((spot) => !canStand(hall, spot))).toEqual([]);
        for (const [i, spot] of standing.entries()) {
            for (const other of [hall.start, ...hall.doors.map((door) => door.step), ...standing.slice(0, i)]) expect(far(spot, other), JSON.stringify([spot, other])).toBeGreaterThanOrEqual(1.5);
        }
        expect(Math.min(...hall.townspeople.stops.map((stop) => far(standing[0], stop)))).toBeGreaterThanOrEqual(1.5);
    });

    it('lets nobody behind the counter, which runs from wall to wall and is used from before it', () => {
        for (const [col, row] of [[1.5, 1.5], [6, 2], [11, 2], [16, 2]]) expect(canStand(hall, { col, row }, COUNTESS), `${col} ${row}`).toBe(false);
        const ground = hall.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));
        for (const key of ['buy', 'test', 'pay']) {
            const use = hall.uses.find((one) => one.key === key)!;
            const reach = ground.filter((spot) => far(spot, use) < use.reach);
            expect(reach.length, key).toBeGreaterThan(0);
            expect(Math.min(...reach.map((spot) => spot.row)), key).toBeGreaterThan(use.row);
        }
    });
});

describe('The Aurum Exchange (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    async function play(storyId: number, chatId: number, place: string) {
        t.gateway.scriptText('turn', { text: `@${COUNTESS}: Not yet.`, model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            if ((await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    it('lies in Valcrest without a door there: open once the Chat has been in, with its own door out, and nobody saved behind the counter', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: `@${COUNTESS}: Not yet.` }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: COUNTESS, appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const places = `/api/stories/${storyId}/places`;
        const add = async (name: string, key: string) => {
            const id = ((await t.http.post(places).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
            await t.http.put(`${places}/${id}/painted-room`).send({ key }).expect(200);
            return id;
        };
        const [city, id] = [await add(CITY, 'valcrest-2'), await add(EXCHANGE, KEY)];
        await t.http.patch(`${places}/${id}`).send({ insideId: city }).expect(200);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const rooms = `/api/stories/${storyId}/chats/${chatId}/rooms`;
        const get = async (placeId: number) => (await t.http.get(`${rooms}/${placeId}`).expect(200)).body;
        const isOpen = async () => (await t.http.get(rooms).expect(200)).body.places.find((one: { id: number }) => one.id === id).open;

        await play(storyId, chatId, CITY);
        expect(await isOpen()).toBe(false);
        expect((await t.http.get(`${rooms}/${id}`).expect(403)).body.error.code).toBe('403.004.143');
        await play(storyId, chatId, EXCHANGE);
        expect(await isOpen()).toBe(true);
        expect((await get(city)).painted.doors.some((door: { toPlaceId: number | null }) => door.toPlaceId === id)).toBe(false);
        const body = await get(id);
        expect(body.painted).toEqual({ key: KEY, timeOfDay: null, doors: [{ key: 'valcrest', toPlaceId: city, open: true }] });
        // The name the web looks for is the one the answer has.
        expect(body.characters).toEqual([{ characterId: expect.any(Number), name: standing[0].for, col: null, row: null }]);

        const save = (owner: object) => t.http.put(`${rooms}/${id}/state`).send({ owner });
        const { col, row } = hall.doors[0].step;
        expect((await save({ col, row }).expect(200)).body.owner).toEqual({ col, row });
        expect((await save({ col: 11, row: 2 }).expect(422)).body.error.code).toBe('422.004.149');
    });
});
