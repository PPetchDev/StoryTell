import { PAINTED_ROOM_KEYS } from '../src/model/stage/painted/index.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/world-map/spec.md: a Place may lie inside a bigger one, and may stay hidden until the Chat has been there.

const HIDDEN_DOOR = vi.hoisted(() => ({
    key: 'under-path',
    place: 'Beneath Mirror Lake',
    label: 'Go down beneath the lake',
    closedLine: null,
    col: 12,
    row: 12,
    reach: 2,
    tapHeight: 60,
    step: { col: 12, row: 12, face: 's' as const },
}));

// No painted Room has a hidden door yet (Mirror Lake will be the first): the Cottage gets one, for this file only.
vi.mock('../src/model/stage/painted/lakeside-cottage-2.js', async (original) => {
    const { LAKESIDE_COTTAGE_2 } = await original<typeof import('../src/model/stage/painted/lakeside-cottage-2.js')>();
    return { LAKESIDE_COTTAGE_2: { ...LAKESIDE_COTTAGE_2, doors: [...LAKESIDE_COTTAGE_2.doors, { ...HIDDEN_DOOR, hidden: true }] } };
});

const NO_OPS = '{"operations":[]}';
const judged = (place: string | null) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const LAKE = 'Mirror Lake';
const WOOD = 'The Hushwood';
const UNDER = 'Beneath Mirror Lake';
const DEEPER = 'The Sleeping Hall';

interface ChatPlace {
    id: number;
    name: string;
    insideId: number | null;
}

describe('Places inside Places, and hidden ones (HTTP)', () => {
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
    const inChat = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}`;
    const mark = (storyId: number, id: number, fields: object) => t.http.patch(`${places(storyId)}/${id}`).send(fields);

    async function createStory(names: string[]) {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const ids: Record<string, number> = {};
        for (const name of names) ids[name] = ((await t.http.post(places(storyId)).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        return { storyId, chatId, ids };
    }

    async function play(storyId: number, chatId: number, place: string | null) {
        t.gateway.scriptText('turn', { text: '@Nara: Come along.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`${inChat(storyId, chatId)}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            if ((await t.http.get(inChat(storyId, chatId)).expect(200)).body.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    const told = async (storyId: number, chatId: number) => (await t.http.get(`${inChat(storyId, chatId)}/places`).expect(200)).body as { places: ChatPlace[]; met: { key: string }[] };
    const rooms = async (storyId: number, chatId: number) => (await t.http.get(`${inChat(storyId, chatId)}/rooms`).expect(200)).body as { currentPlaceId: number | null; places: { id: number; open: boolean }[] };
    const openIds = async (storyId: number, chatId: number) => (await rooms(storyId, chatId)).places.filter((one) => one.open).map((one) => one.id);

    /** The lake on the grid with a door to what lies beneath, which is hidden, with one more Place inside the lake that hangs on nothing. */
    async function theLake() {
        const story = await createStory([LAKE, WOOD, UNDER, "Rin's Lakeside Cottage"]);
        const { storyId, ids } = story;
        await mark(storyId, ids[UNDER], { insideId: ids[LAKE], hiddenUntilVisited: true }).expect(200);
        const door = (row: number, toPlaceId: number) => ({ col: 6, row, w: 2, h: 1, toPlaceId });
        const layout = { pieces: [], doors: [door(0, ids[WOOD]), door(17, ids[UNDER])] };
        await t.http.put(`${places(storyId)}/${ids[LAKE]}/room`).send({ room: layout }).expect(200);
        await t.http.put(`${places(storyId)}/${ids["Rin's Lakeside Cottage"]}/painted-room`).send({ key: 'lakeside-cottage-2' }).expect(200);
        return { ...story, layout, cottage: ids["Rin's Lakeside Cottage"] };
    }

    it('gives a Chat that has not been there no trace of a hidden Place, in any answer', async () => {
        const { storyId, chatId, ids, cottage } = await theLake();
        await play(storyId, chatId, LAKE);
        await play(storyId, chatId, "Rin's Lakeside Cottage");
        const chat = inChat(storyId, chatId);
        const answers = [
            '/api/stories',
            `/api/stories/${storyId}`,
            `/api/stories/${storyId}/chats`,
            `/api/stories/${storyId}/map/terrain`,
            `/api/stories/${storyId}/opening`,
            `/api/stories/${storyId}/gallery`,
            chat,
            ...['stage', 'progress', 'bookmarks', 'transcript', 'documents', 'lore', 'dashboard', 'diary', 'book', 'costs', 'snapshots', 'search?q=lake'].map((one) => `${chat}/${one}`),
            `${chat}/places`,
            `${chat}/rooms`,
            `${chat}/rooms/${ids[LAKE]}`,
            `${chat}/rooms/${cottage}`,
            '/api/painted-rooms/lakeside-cottage-2',
        ];
        const seen = await Promise.all(answers.map(async (url) => ({ url, answer: await t.http.get(url) })));
        expect(seen.filter(({ answer }) => answer.status !== 200).map(({ url, answer }) => `${answer.status} ${url}`)).toEqual([]);
        for (const { url, answer } of seen) expect(answer.text, url).not.toMatch(/beneath|under-path/i);

        expect((await told(storyId, chatId)).places.map((one) => one.id)).toEqual([ids[LAKE], ids[WOOD], cottage]);
        expect((await rooms(storyId, chatId)).places.map((one) => one.id)).toEqual([ids[LAKE], ids[WOOD], cottage]);
        const lake = (await t.http.get(`${chat}/rooms/${ids[LAKE]}`).expect(200)).body;
        expect(lake.room.doors.map((one: { toPlaceId: number }) => one.toPlaceId)).toEqual([ids[WOOD]]);
        const saved = await t.http.put(`${chat}/rooms/${ids[LAKE]}/state`).send({ owner: { col: 3, row: 4 } }).expect(200);
        expect(saved.body.room).toEqual(lake.room);
        expect((await t.http.get(`${chat}/rooms/${cottage}`).expect(200)).body.painted.doors.map((one: { key: string }) => one.key)).toEqual(['hushwood-path', 'shore-path']);

        // Asked for by its id, it is not there: the same answer as for an id nobody has. A closed Place says that it is closed.
        const nowhere = await t.http.get(`${chat}/rooms/999999`).expect(404);
        const said = (body: { error: { code: string; message: string } }) => [body.error.code, body.error.message];
        expect(said((await t.http.get(`${chat}/rooms/${ids[UNDER]}`).expect(404)).body)).toEqual(said(nowhere.body));
        expect(said((await t.http.put(`${chat}/rooms/${ids[UNDER]}/state`).send({ owner: null }).expect(404)).body)).toEqual(said(nowhere.body));
        expect((await t.http.get(`${chat}/rooms/${ids[WOOD]}`).expect(403)).body.error.code).toBe('403.004.143');
        // Nor does a painted Room behind it change what a spot off the grid is told.
        await t.http.put(`${places(storyId)}/${ids[UNDER]}/painted-room`).send({ key: 'cathedral-1' }).expect(200);
        const far = { owner: { col: -3, row: 40 } };
        const refused = await t.http.put(`${chat}/rooms/${ids[UNDER]}/state`).send(far).expect(400);
        expect(refused.body.error).toMatchObject({ code: (await t.http.put(`${chat}/rooms/999999/state`).send(far).expect(400)).body.error.code });
    });

    it('is a Place like any other once the Chat has been there, for that Chat only', async () => {
        const { storyId, chatId, ids, layout, cottage } = await theLake();
        const other = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        await play(storyId, chatId, "Rin's Lakeside Cottage");
        await play(storyId, chatId, UNDER);
        const { places: now } = await told(storyId, chatId);
        expect(now.find((one) => one.id === ids[UNDER])).toMatchObject({ name: UNDER, insideId: ids[LAKE] });
        expect(now.every((one) => !('hiddenUntilVisited' in one))).toBe(true);
        expect(await rooms(storyId, chatId)).toMatchObject({ currentPlaceId: ids[UNDER] });
        const chat = inChat(storyId, chatId);
        await t.http.get(`${chat}/rooms/${ids[UNDER]}`).expect(200);
        expect((await t.http.get(`${chat}/rooms/${ids[LAKE]}`).expect(200)).body.room).toEqual(layout);
        // The hidden door comes whole, as the painted Room's own data still says nothing of it.
        expect((await t.http.get(`${chat}/rooms/${cottage}`).expect(200)).body.painted.doors.at(-1)).toEqual({ key: 'under-path', toPlaceId: ids[UNDER], open: true, door: HIDDEN_DOOR });
        expect((await t.http.get('/api/painted-rooms/lakeside-cottage-2').expect(200)).text).not.toMatch(/beneath/i);
        expect((await told(storyId, other)).places.map((one) => one.name)).toEqual([LAKE, WOOD, "Rin's Lakeside Cottage"]);
    });

    it('stays in the list of whoever makes the Story, who marks it and takes the mark off', async () => {
        const { storyId, chatId, ids } = await theLake();
        const authored = async () => (await t.http.get(places(storyId)).expect(200)).body.places as { id: number; insideId: number | null; hiddenUntilVisited: boolean }[];
        expect((await authored()).map(({ id, insideId, hiddenUntilVisited }) => [id, insideId, hiddenUntilVisited])).toEqual([
            [ids[LAKE], null, false],
            [ids[WOOD], null, false],
            [ids[UNDER], ids[LAKE], true],
            [ids["Rin's Lakeside Cottage"], null, false],
        ]);
        // A change of the name alone keeps both.
        await mark(storyId, ids[UNDER], { looks: 'Dark water overhead.' }).expect(200);
        expect((await authored())[2]).toMatchObject({ insideId: ids[LAKE], hiddenUntilVisited: true });
        await mark(storyId, ids[UNDER], { hiddenUntilVisited: null }).expect(400);
        await mark(storyId, ids[UNDER], { hiddenUntilVisited: false }).expect(200);
        expect((await told(storyId, chatId)).places).toHaveLength(4);
    });

    it('hides what lies inside a hidden Place with it, and shows both once the Chat has been inside', async () => {
        const { storyId, chatId, ids } = await createStory([LAKE, UNDER, DEEPER]);
        await mark(storyId, ids[UNDER], { hiddenUntilVisited: true }).expect(200);
        await mark(storyId, ids[DEEPER], { insideId: ids[UNDER] }).expect(200);
        expect((await told(storyId, chatId)).places.map((one) => one.name)).toEqual([LAKE]);
        await play(storyId, chatId, DEEPER);
        expect((await told(storyId, chatId)).places.map((one) => one.name)).toEqual([LAKE, UNDER, DEEPER]);
        expect(await openIds(storyId, chatId)).toEqual([ids[UNDER], ids[DEEPER]]);
    });

    it('opens the bigger Place to a Chat that has only been inside it, and not the other way round', async () => {
        const { storyId, chatId, ids } = await createStory(['Brambleford', 'Brambleford Green', "Thornbury's Store"]);
        for (const name of ['Brambleford Green', "Thornbury's Store"]) await mark(storyId, ids[name], { insideId: ids.Brambleford }).expect(200);
        const second = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        await play(storyId, chatId, 'Brambleford Green');
        expect(await openIds(storyId, chatId)).toEqual([ids.Brambleford, ids['Brambleford Green']]);
        expect((await rooms(storyId, chatId)).currentPlaceId).toBe(ids['Brambleford Green']);
        await t.http.get(`${inChat(storyId, chatId)}/rooms/${ids.Brambleford}`).expect(200);
        await play(storyId, second, 'Brambleford');
        expect(await openIds(storyId, second)).toEqual([ids.Brambleford]);
        // One inside and not visited is still told of.
        expect((await told(storyId, second)).places.map(({ id, insideId }) => [id, insideId])).toEqual([[ids.Brambleford, null], [ids['Brambleford Green'], ids.Brambleford], [ids["Thornbury's Store"], ids.Brambleford]]);
    });

    it('lets a Chat that has been to Brambleford Green and never to Brambleford out of its door into the painted village', async () => {
        const { storyId, chatId, ids } = await createStory(['Brambleford', 'Brambleford Green', 'The Hushwood']);
        await t.http.put(`${places(storyId)}/${ids.Brambleford}/painted-room`).send({ key: 'brambleford-3' }).expect(200);
        const door = { col: 0, row: 5, w: 1, h: 2, toPlaceId: ids.Brambleford };
        await t.http.put(`${places(storyId)}/${ids['Brambleford Green']}/room`).send({ room: { pieces: [], doors: [door] } }).expect(200);
        await play(storyId, chatId, 'Brambleford Green');
        const village = `${inChat(storyId, chatId)}/rooms/${ids.Brambleford}`;
        // As live is today: nobody said what lies inside what.
        expect(await openIds(storyId, chatId)).toEqual([ids['Brambleford Green']]);
        expect((await t.http.get(village).expect(403)).body.error.code).toBe('403.004.143');
        // The mark alone cures it, for a visit made before it was set.
        await mark(storyId, ids['Brambleford Green'], { insideId: ids.Brambleford }).expect(200);
        expect(await openIds(storyId, chatId)).toEqual([ids.Brambleford, ids['Brambleford Green']]);
        expect((await t.http.get(`${inChat(storyId, chatId)}/rooms/${ids['Brambleford Green']}`).expect(200)).body.room.doors).toEqual([door]);
        const { painted, currentPlaceId } = (await t.http.get(village).expect(200)).body;
        expect(currentPlaceId).toBe(ids['Brambleford Green']);
        const doors = Object.fromEntries((painted.doors as { key: string; toPlaceId: number | null; open: boolean }[]).map((one) => [one.key, [one.toPlaceId, one.open]]));
        expect(doors).toMatchObject({ 'green-lane': [ids['Brambleford Green'], true], 'hushwood-road': [ids['The Hushwood'], false] });
        const { step } = (await t.http.get('/api/painted-rooms/brambleford-3').expect(200)).body.doors.find((one: { key: string }) => one.key === 'green-lane');
        await t.http.put(`${village}/state`).send({ owner: { col: step.col, row: step.row } }).expect(200);
    });

    it('tells a Chat of a Place inside that no door leads to, open or not', async () => {
        const { storyId, chatId, ids } = await createStory(['Valcrest', 'The Opal Palace', 'The Royal Archives']);
        for (const name of ['The Opal Palace', 'The Royal Archives']) await mark(storyId, ids[name], { insideId: ids.Valcrest }).expect(200);
        await play(storyId, chatId, 'Valcrest');
        const archives = async () => [(await told(storyId, chatId)).places.find((one) => one.id === ids['The Royal Archives'])?.insideId, (await openIds(storyId, chatId)).includes(ids['The Royal Archives'])];
        expect(await archives()).toEqual([ids.Valcrest, false]);
        await play(storyId, chatId, 'The Royal Archives');
        expect(await archives()).toEqual([ids.Valcrest, true]);
        await t.http.get(`${inChat(storyId, chatId)}/rooms/${ids['The Royal Archives']}`).expect(200);
    });

    it('takes one step inside only, of the same Story, and leaves what lay inside a removed Place on its own', async () => {
        const { storyId, ids } = await createStory(['Valcrest', 'The Opal Palace', 'The Royal Archives']);
        const elsewhere = await createStory(['Far Town']);
        await mark(storyId, ids['The Opal Palace'], { insideId: ids.Valcrest }).expect(200);
        const refused = async (id: number, insideId: unknown, status: number, code?: string) => {
            const { body } = await mark(storyId, id, { insideId }).expect(status);
            if (code) expect(body.error.code).toBe(code);
        };
        await refused(ids['The Royal Archives'], ids['The Opal Palace'], 422, '422.003.161');
        await refused(ids.Valcrest, ids['The Royal Archives'], 422, '422.003.161');
        await refused(ids['The Royal Archives'], ids['The Royal Archives'], 422, '422.003.161');
        await refused(ids['The Royal Archives'], elsewhere.ids['Far Town'], 404, '404.003.160');
        await refused(ids['The Royal Archives'], 'Valcrest', 400);
        await mark(storyId, ids['The Royal Archives'], { insideId: ids.Valcrest }).expect(200);
        await mark(storyId, ids['The Royal Archives'], { insideId: null }).expect(200);
        const left = (await t.http.delete(`${places(storyId)}/${ids.Valcrest}`).expect(200)).body.places as ChatPlace[];
        expect(left.map(({ name, insideId }) => [name, insideId])).toEqual([['The Opal Palace', null], ['The Royal Archives', null]]);
    });

    it('answers a Story where nobody set anything as before, and tells the AI nothing of the marks', async () => {
        const { storyId, chatId, ids } = await createStory([LAKE, UNDER]);
        const { places: authored } = (await t.http.get(places(storyId)).expect(200)).body as { places: Record<string, unknown>[] };
        expect((await told(storyId, chatId)).places).toEqual(authored.map(({ hiddenUntilVisited: _, ...place }) => place));
        await play(storyId, chatId, null);
        const messages = (call: unknown) => JSON.stringify((call as { messages: unknown }).messages);
        const plain = messages(t.gateway.textCalls('judge').at(-1));
        await mark(storyId, ids[UNDER], { insideId: ids[LAKE], hiddenUntilVisited: true }).expect(200);
        const again = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        t.gateway.reset();
        await play(storyId, again, null);
        // The Judge still has every name to answer with, or the story could never get there.
        expect(messages(t.gateway.textCalls('judge').at(-1))).toBe(plain);
        expect(plain).toContain(UNDER);
        expect(JSON.stringify(t.gateway.textCalls('turn'))).not.toContain(UNDER);
    });

    it('lists of the places met in play only those this Chat has been at', async () => {
        const { storyId, chatId } = await createStory([LAKE]);
        const other = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        await play(storyId, chatId, 'the cave below');
        const dataSource = createDataSource(t.databaseUrl);
        await dataSource.initialize();
        try {
            await dataSource.query(`INSERT INTO "place_picture" ("story_id", "place_key", "light", "status", "image_path") VALUES ($1, 'the cave below', 'day', 'ready', 'x.jpg') ON CONFLICT DO NOTHING`, [storyId]);
        } finally {
            await dataSource.destroy();
        }
        expect((await told(storyId, chatId)).met.map((one) => one.key)).toEqual(['the cave below']);
        expect((await told(storyId, other)).met).toEqual([]);
        await t.http.get(`/api/stories/${storyId}/chats/999999/places`).expect(404);
    });

    it('migrates down and up again: the marks go, the Places stay', async () => {
        const { storyId, ids } = await theLake();
        const dataSource = createDataSource(t.databaseUrl);
        await dataSource.initialize();
        try {
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            expect(await dataSource.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'story_place' AND column_name IN ('inside_id', 'hidden_until_visited')`)).toEqual([]);
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual(['PlacesInside1764860000000', 'PaintedMap1764870000000']);
            await expect(dataSource.query(`UPDATE "story_place" SET "inside_id" = "id" WHERE "id" = $1`, [ids[LAKE]])).rejects.toThrow('chk_story_place_not_inside_itself');
        } finally {
            await dataSource.destroy();
        }
        const left = (await t.http.get(places(storyId)).expect(200)).body.places as { insideId: number | null; hiddenUntilVisited: boolean }[];
        expect(left.map((one) => [one.insideId, one.hiddenUntilVisited])).toEqual(Array(4).fill([null, false]));
    });

    it('has no hidden door in what any painted Room serves', async () => {
        for (const key of PAINTED_ROOM_KEYS) expect((await t.http.get(`/api/painted-rooms/${key}`).expect(200)).body.doors.every((door: object) => !('hidden' in door)), key).toBe(true);
    });
});
