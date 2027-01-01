import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Thornbury's Store and where Characters stand in it (.scratch/painted-rooms/spec.md, "Where Characters stand"). What holds for
// every Room indoors, its texts kept out of prompts and tables too, is in painted-indoors.spec.ts.

const STORE = "Thornbury's Store";
const KEY = 'thornburys-store-2';
const VILLAGE = 'Brambleford';
const HAZEL = 'Hazel Thornbury';
const NO_OPS = '{"operations":[]}';
const judged = (place: string) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const store = paintedRoomOf(KEY)!;
const standing = store.standing!;
const far = (a: { col: number; row: number }, b: { col: number; row: number }) => Math.hypot(a.col - b.col, a.row - b.row);

describe('where Characters stand', () => {
    it('has Hazel behind her closed counter, then three good spots for anyone; besides the Store only the guild halls, the Exchange, the palace, its archives, the last three and the Cathedral say so', () => {
        expect(standing).toEqual([
            { col: 3.5, row: 1.5, face: 'sw', for: HAZEL, rows: expect.any(Array) },
            { col: 7, row: 4.5, face: 'sw' },
            { col: 2.5, row: 5.5, face: 'se' },
            { col: 3, row: 7.5, face: 'ne' },
        ]);
        expect(store.start).toEqual({ col: 4.5, row: 5, face: 'ne' });
        expect(PAINTED_ROOM_KEYS.filter((key) => paintedRoomOf(key)!.standing)).toEqual(['cathedral-1', 'brambleford-guild-hall-6', KEY, 'valcrest-guild-hq-4', 'aurum-exchange-2', 'opal-palace-3', 'royal-archives-2', 'azure-order-1', 'croix-townhouse-1', 'mirror-lake-deep-1', 'brambleford-guild-hall-1', 'brambleford-guild-hall-5', 'valcrest-guild-hq-3', 'aurum-exchange-1', 'brambleford-guild-hall-4']);
        const counter = store.things.find((thing) => thing.use === 'counter')!;
        expect(standing[0].row).toBeLessThan(counter.row - counter.h / 2);
        expect(Math.abs(standing[0].col - counter.col)).toBeLessThan(counter.w / 2);
    });

    it('is on the ground, clear of the start, the door, one another, and for Hazel of every stop of the townspeople', () => {
        expect(standing.filter((spot) => !canStand(store, spot, spot.for))).toEqual([]);
        for (const [i, spot] of standing.entries()) {
            for (const other of [store.start, ...store.doors.map((door) => door.step), ...standing.slice(0, i)]) expect(far(spot, other), JSON.stringify([spot, other])).toBeGreaterThanOrEqual(1.5);
        }
        expect(Math.min(...store.townspeople.stops.map((stop) => far(standing[0], stop)))).toBeGreaterThanOrEqual(1.5);
    });

    it('lets nobody but Hazel behind the counter, whose shelves, jars and oven are used from before it', () => {
        expect(canStand(store, standing[0])).toBe(false);
        const [ground, hers] = [store.ground.rows, standing[0].rows!].map((rows) => rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : []))));
        expect(hers).toHaveLength(33);
        expect(Math.min(...ground.map((spot) => far(spot, standing[0])))).toBe(2);
        for (const key of ['shelves', 'jars', 'oven']) {
            const use = store.uses.find((one) => one.key === key)!;
            expect(ground.some((spot) => far(spot, use) < use.reach), key).toBe(true);
        }
    });
});

describe("Thornbury's Store (HTTP)", () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    async function play(storyId: number, chatId: number, place: string) {
        t.gateway.scriptText('turn', { text: `@${HAZEL}: Bread first.`, model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            if ((await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    it('joins Brambleford both ways, each door open once the Chat has been behind it, and names Hazel as her spot does', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: `@${HAZEL}: Bread first.` }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: HAZEL, appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const places = `/api/stories/${storyId}/places`;
        const add = async (name: string, key: string) => {
            const id = ((await t.http.post(places).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
            await t.http.put(`${places}/${id}/painted-room`).send({ key }).expect(200);
            return id;
        };
        const [village, id] = [await add(VILLAGE, 'brambleford-4'), await add(STORE, KEY)];
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const get = async (placeId: number) => (await t.http.get(`/api/stories/${storyId}/chats/${chatId}/rooms/${placeId}`).expect(200)).body;

        await play(storyId, chatId, STORE);
        expect((await get(id)).painted).toEqual({ key: KEY, timeOfDay: null, doors: [{ key: 'village', toPlaceId: village, open: false }] });
        expect((await get(id)).characters).toEqual([{ characterId: expect.any(Number), name: standing[0].for, col: null, row: null }]);
        await play(storyId, chatId, VILLAGE);
        expect((await get(id)).painted.doors).toEqual([{ key: 'village', toPlaceId: village, open: true }]);
        expect((await get(village)).painted.doors).toContainEqual({ key: 'store', toPlaceId: id, open: true });
    });
});
