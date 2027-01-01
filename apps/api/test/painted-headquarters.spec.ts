import { paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Valcrest Guild Headquarters and where Characters stand in it (.scratch/painted-rooms/spec.md, "Where Characters stand"). What holds
// for every Room indoors, its texts kept out of prompts and tables too, is in painted-indoors.spec.ts.

const HEADQUARTERS = 'Valcrest Guild Headquarters';
const KEY = 'valcrest-guild-hq-4';
const CITY = 'Valcrest';
const CECILE = 'Cecile Rosier';
const NO_OPS = '{"operations":[]}';
const judged = (place: string) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const hall = paintedRoomOf(KEY)!;
const standing = hall.standing!;
const far = (a: { col: number; row: number }, b: { col: number; row: number }) => Math.hypot(a.col - b.col, a.row - b.row);

describe('where Characters stand', () => {
    it('has Cecile behind her own table, on ground anybody can walk to, then three good spots for anyone', () => {
        // No `rows`: the start reaches her.
        expect(standing).toEqual([
            { col: 3, row: 17.5, face: 'se', for: CECILE },
            { col: 6, row: 9.5, face: 'nw' },
            { col: 8.5, row: 12, face: 'nw' },
            { col: 5, row: 6, face: 'se' },
        ]);
        expect(hall.start).toEqual({ col: 3.5, row: 13.5, face: 'ne' });
        const table = hall.things.find((thing) => thing.use === 'crystal')!;
        expect(standing[0].col).toBeLessThan(table.col - table.w / 2);
        expect(Math.abs(standing[0].row - table.row)).toBeLessThan(table.h / 2);
    });

    it('is on the ground, clear of the start, the door, one another, and for Cecile of every stop of the townspeople', () => {
        expect(standing.filter((spot) => !canStand(hall, spot))).toEqual([]);
        for (const [i, spot] of standing.entries()) {
            for (const other of [hall.start, ...hall.doors.map((door) => door.step), ...standing.slice(0, i)]) expect(far(spot, other), JSON.stringify([spot, other])).toBeGreaterThanOrEqual(1.5);
        }
        expect(Math.min(...hall.townspeople.stops.map((stop) => far(standing[0], stop)))).toBeGreaterThanOrEqual(1.5);
    });

    it('lets nobody behind the counter, which runs from wall to wall and is used from before it', () => {
        for (const [col, row] of [[1.5, 1.5], [5.5, 2], [9, 2], [12.5, 2]]) expect(canStand(hall, { col, row }, CECILE), `${col} ${row}`).toBe(false);
        const ground = hall.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));
        for (const key of ['counter', 'forms', 'pay']) {
            const use = hall.uses.find((one) => one.key === key)!;
            const reach = ground.filter((spot) => far(spot, use) < use.reach);
            expect(reach.length, key).toBeGreaterThan(0);
            expect(Math.min(...reach.map((spot) => spot.row)), key).toBeGreaterThan(use.row);
        }
    });
});

describe('Valcrest Guild Headquarters (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    async function play(storyId: number, chatId: number, place: string) {
        t.gateway.scriptText('turn', { text: `@${CECILE}: One more form.`, model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            if ((await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    it('takes the place of its grid once that is out, joins Valcrest both ways, and keeps only spots before the counter', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: `@${CECILE}: One more form.` }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: CECILE, appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const places = `/api/stories/${storyId}/places`;
        const add = async (name: string) => ((await t.http.post(places).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        const [city, id] = [await add(CITY), await add(HEADQUARTERS)];
        await t.http.put(`${places}/${city}/painted-room`).send({ key: 'valcrest-2' }).expect(200);
        // The grid with one door that it has on live.
        await t.http.put(`${places}/${id}/room`).send({ room: { pieces: [], doors: [{ col: 0, row: 5, w: 1, h: 2, toPlaceId: city }] } }).expect(200);
        expect((await t.http.put(`${places}/${id}/painted-room`).send({ key: KEY }).expect(409)).body.error.code).toBe('409.003.180');
        await t.http.put(`${places}/${id}/room`).send({ room: null }).expect(200);
        await t.http.put(`${places}/${id}/painted-room`).send({ key: KEY }).expect(200);

        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const room = (placeId: number) => `/api/stories/${storyId}/chats/${chatId}/rooms/${placeId}`;
        const get = async (placeId: number) => (await t.http.get(room(placeId)).expect(200)).body;
        const guild = async () => (await get(city)).painted.doors.find((door: { key: string }) => door.key === 'guild');
        await play(storyId, chatId, CITY);
        expect(await guild()).toEqual({ key: 'guild', toPlaceId: id, open: false });
        expect((await t.http.get(room(id)).expect(403)).body.error.code).toBe('403.004.143');
        await play(storyId, chatId, HEADQUARTERS);
        expect(await guild()).toEqual({ key: 'guild', toPlaceId: id, open: true });
        const body = await get(id);
        expect(body.painted).toEqual({ key: KEY, timeOfDay: null, doors: [{ key: 'valcrest', toPlaceId: city, open: true }] });
        // The name the web looks for is the one the answer has.
        expect(body.characters).toEqual([{ characterId: expect.any(Number), name: standing[0].for, col: null, row: null }]);

        const save = (owner: object) => t.http.put(`${room(id)}/state`).send({ owner });
        const { col, row } = hall.doors[0].step;
        expect((await save({ col, row }).expect(200)).body.owner).toEqual({ col, row });
        expect((await save({ col: 9, row: 2 }).expect(422)).body.error.code).toBe('422.004.149');
    });
});
