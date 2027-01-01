import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';

import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import type { PaintedStand } from '../src/model/stage/painted/painted-room.js';
import { asMade } from './harness/painted-as-made.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// The village Brambleford (.scratch/painted-rooms/spec.md, "The village"): a painted Room outdoors, joined to Valcrest, the Tea
// House and four grid Rooms. What holds for every painted Room is in painted-rooms.spec.ts, the Rooms indoors in painted-indoors.spec.ts.

const KEY = 'brambleford-4';
const VILLAGE = 'Brambleford';
const TEA_HOUSE = 'Brambleford Tea House';
const COTTAGE = "Rin's Lakeside Cottage";
const CATHEDRAL = 'The Cathedral of Saint Lumen';
const PAINTED: Record<string, string> = { Valcrest: 'valcrest-2', [CATHEDRAL]: 'cathedral-1', [TEA_HOUSE]: 'brambleford-tea-house-1', [VILLAGE]: KEY };
const ON_GRID = ['Brambleford Guild Hall', "Thornbury's Store", 'The Hushwood', 'Brambleford Green'];
/** The doors in the order of the data, with the Place behind each: the six the Map joins the village to. */
const DOORS = [['tea-house', TEA_HOUSE], ['guild-hall', ON_GRID[0]], ['store', ON_GRID[1]], ['valcrest-road', 'Valcrest'], ['hushwood-road', ON_GRID[2]], ['green-lane', ON_GRID[3]]];
const TIMES = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night', 'none'] as const;
const NO_OPS = '{"operations":[]}';
const judged = (place: string | null) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const room = paintedRoomOf(KEY)!;

it('is on the list beside the other three', () => {
    expect(PAINTED_ROOM_KEYS).toEqual(expect.arrayContaining(['valcrest-2', 'cathedral-1', 'brambleford-tea-house-1', KEY]));
});

describe('the data of Brambleford', () => {
    const { stops, doors, walkers, people } = room.townspeople;
    const ground = room.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));

    it('is outdoors, with its ground, its chimneys and the six doors of the Map', () => {
        expect(room).not.toHaveProperty('indoors');
        expect(room.ground.rows).toHaveLength(128);
        expect([...room.ground.rows, ...room.ground.shade].every((row) => /^[01]{160}$/.test(row))).toBe(true);
        expect(room.chimneys.length).toBeGreaterThan(0);
        expect(room.doors.map((door) => [door.key, door.place])).toEqual(DOORS);
        // On the bridge, and in the stream beside it.
        expect(canStand(room, { col: 19.5, row: 22 })).toBe(true);
        expect(canStand(room, { col: 26, row: 22 })).toBe(false);
    });

    // Ground is only what can be walked to from the start: paintedRoom() takes every other pocket out.
    it('has the start, every step and every stop on the ground, and everything to use within reach of it', () => {
        expect([room.start, ...room.doors.map((door) => door.step), ...stops, ...doors].filter((spot) => !canStand(room, spot))).toEqual([]);
        for (const one of [...room.doors, ...room.uses]) expect(ground.some((spot) => Math.hypot(spot.col - one.col, spot.row - one.row) < one.reach), one.key).toBe(true);
    });

    it('puts whoever comes in by a door right before it, facing the village, and not at the start', () => {
        const ahead: Partial<Record<PaintedStand['face'], [number, number]>> = { se: [1, 0], sw: [0, 1], ne: [0, -1], nw: [-1, 0] };
        for (const { key, step, ...door } of room.doors) {
            expect(Math.hypot(step.col - door.col, step.row - door.row), key).toBeLessThanOrEqual(1);
            const [col, row] = ahead[step.face]!;
            for (const far of [1, 2]) expect(canStand(room, { col: step.col + far * col, row: step.row + far * row }), `${key} ${far}`).toBe(true);
            expect(Math.hypot(step.col - room.start.col, step.row - room.start.row), key).toBeGreaterThan(4);
        }
    });

    it('names only what it has, each key once, and never three people at one stop', () => {
        for (const keys of [room.doors, room.uses, people, stops, doors].map((list) => list.map((one) => one.key))) expect(new Set(keys).size).toBe(keys.length);
        const uses = room.uses.map((use) => use.key);
        expect(room.things.flatMap((thing) => (thing.use ? [thing.use] : [])).filter((key) => !uses.includes(key))).toEqual([]);
        expect([...new Set(walkers.map((walker) => walker.person))].sort()).toEqual(people.map((person) => person.key).sort());
        for (const time of TIMES) {
            for (const { rounds } of walkers) {
                expect(rounds[time].length).toBeGreaterThan(0);
                for (const step of rounds[time]) expect('stop' in step ? stops.some((one) => one.key === step.stop) : doors.some((one) => one.key === step.door), JSON.stringify(step)).toBe(true);
            }
            for (const { key } of stops) expect(walkers.filter(({ rounds }) => rounds[time].some((step) => 'stop' in step && step.stop === key)).length, `${time} ${key}`).toBeLessThanOrEqual(2);
        }
    });
});

describe('The village (HTTP)', () => {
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

    /** A Story with these Places: the painted ones with their key, the others laid out with one door to the village. */
    async function createStory(names: string[]) {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const ids: Record<string, number> = {};
        for (const name of names) ids[name] = ((await t.http.post(places(storyId)).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        const back = { pieces: [], doors: [{ col: 6, row: 17, w: 2, h: 1, toPlaceId: ids[VILLAGE] }] };
        for (const name of names) {
            if (PAINTED[name]) await t.http.put(`${places(storyId)}/${ids[name]}/painted-room`).send({ key: PAINTED[name] }).expect(200);
            else await t.http.put(`${places(storyId)}/${ids[name]}/room`).send({ room: back }).expect(200);
        }
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const url = (name: string) => `/api/stories/${storyId}/chats/${chatId}/rooms/${ids[name]}`;
        return { storyId, chatId, ids, back, url, get: async (name: string) => (await t.http.get(url(name)).expect(200)).body };
    }

    async function play(storyId: number, chatId: number, place: string | null) {
        t.gateway.scriptText('turn', { text: '@Nara: Come along.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            const chat = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body;
            if (chat.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    async function sql<T extends pg.QueryResultRow>(text: string): Promise<T[]> {
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            return (await client.query<T>(text)).rows;
        } finally {
            await client.end();
        }
    }

    it('is served whole, and the other three are answered to the byte as they were made, but for the way Valcrest\'s river runs and how fast they walk', async () => {
        const { body } = await t.http.get(`/api/painted-rooms/${KEY}`).expect(200);
        expect(body).toEqual(JSON.parse(JSON.stringify(room)));
        // Out of Mirror Lake, which lies to the right of the picture; Valcrest's river down the columns, as it was drawn before.
        expect(body.flow).toBe('w');
        expect((await t.http.get('/api/painted-rooms/valcrest-2').expect(200)).body.flow).toBe('se');
        const before = {
            'valcrest-2': 'fcee4c6bd9647bef61176d60995998a27e5a8fef39f6fc7165849c49b628172e',
            'cathedral-1': '760bc92816099804dfcb047550e3d65b9132c2061504cf35b659f2bfb9259cb8',
            'brambleford-tea-house-1': '2979a31ce9506e1395b17c862ec15cb0fd8c6ffdd252ea6e9acf13777d47d435',
        };
        for (const [key, hash] of Object.entries(before)) {
            const { text } = await t.http.get(`/api/painted-rooms/${key}`).expect(200);
            expect(createHash('sha256').update(asMade(text).replace('"flow":"se",', '')).digest('hex'), key).toBe(hash);
        }
    });

    it('joins Valcrest, the Tea House and four grid Rooms both ways, each door open once the Chat has been behind it', async () => {
        const { storyId, chatId, ids, back, url, get } = await createStory([VILLAGE, 'Valcrest', TEA_HOUSE, ...ON_GRID]);
        const been = new Set<string>();
        const check = async () => expect((await get(VILLAGE)).painted.doors).toEqual(DOORS.map(([key, place]) => ({ key, toPlaceId: ids[place], open: been.has(place) })));
        await play(storyId, chatId, VILLAGE);
        await check();
        expect((await t.http.get(url(TEA_HOUSE)).expect(403)).body.error.code).toBe('403.004.143');
        for (const name of ['Valcrest', TEA_HOUSE, ...ON_GRID]) {
            await play(storyId, chatId, name);
            been.add(name);
            await check();
        }
        expect((await get('Valcrest')).painted.doors.at(-1)).toEqual({ key: 'east-road', toPlaceId: ids[VILLAGE], open: true });
        expect((await get(TEA_HOUSE)).painted.doors).toEqual([{ key: 'village', toPlaceId: ids[VILLAGE], open: true }]);
        for (const name of ON_GRID) {
            const answer = await get(name);
            expect(Object.keys(answer)).toEqual(['place', 'room', 'currentPlaceId', 'owner', 'characters']);
            expect(answer.room).toEqual(back);
        }

        // Every step is a spot the API keeps; the stream is not.
        const save = (owner: object) => t.http.put(`${url(VILLAGE)}/state`).send({ owner });
        for (const { step } of room.doors) expect((await save({ col: step.col, row: step.row }).expect(200)).body.owner).toEqual({ col: step.col, row: step.row });
        expect((await save({ col: 26, row: 22 }).expect(422)).body.error.code).toBe('422.004.149');
    });

    it.each([
        ['valcrest-3', 'valcrest-4'],
        ['brambleford-3', KEY],
        ['brambleford-guild-hall-5', 'brambleford-guild-hall-6'],
        ['valcrest-guild-hq-3', 'valcrest-guild-hq-4'],
        ['aurum-exchange-1', 'aurum-exchange-2'],
    ])('serves %s until its Place has %s, the same but for its pictures', async (former, key) => {
        const read = async (one: string) => (await t.http.get(`/api/painted-rooms/${one}`).expect(200)).body;
        expect(await read(former)).toEqual({ ...(await read(key)), key: former });
    });

    it.each([
        ['brambleford-2', KEY],
        ['brambleford-guild-hall-4', 'brambleford-guild-hall-6'],
        ['lakeside-cottage-1', 'lakeside-cottage-2'],
        ['hushwood-1', 'hushwood-2'],
        ['mirror-lake-1', 'mirror-lake-2'],
    ])('serves %s until its Place has %s, the same but for its pictures: whoever stands there stays there, going and coming back', async (former, key) => {
        const { name } = paintedRoomOf(key)!;
        const now = (await t.http.get(`/api/painted-rooms/${key}`).expect(200)).body;
        // Its pictures have nobody who sits (painted-guild-hall.spec.ts): without the seats, and what is said of who sits there.
        const { tables, sit, ...townspeople } = now.townspeople;
        const said = (use?: string) => tables && ['feast', 'players'].includes(use!);
        const expected = tables ? { ...now, townspeople, uses: now.uses.filter((one: { key: string }) => !said(one.key)), things: now.things.map(({ use, ...thing }: { use?: string }) => (said(use) || !use ? thing : { ...thing, use })) } : now;
        expect(tables === undefined).toBe(sit === undefined);
        expect((await t.http.get(`/api/painted-rooms/${former}`).expect(200)).body).toEqual({ ...expected, key: former });
        const { storyId, chatId, ids, url, get } = await createStory([...new Set([name, VILLAGE])]);
        const paint = (to: string | null) => t.http.put(`${places(storyId)}/${ids[name]}/painted-room`).send({ key: to }).expect(200);
        if (!PAINTED[name]) await t.http.put(`${places(storyId)}/${ids[name]}/room`).send({ room: null }).expect(200);
        await paint(former);
        await play(storyId, chatId, name);
        const nara = (await get(name)).characters[0].characterId as number;
        const [owner, hers] = [paintedRoomOf(key)!.doors[0].step, paintedRoomOf(key)!.start].map(({ col, row }) => ({ col, row }));
        await t.http.put(`${url(name)}/state`).send({ owner, characters: [{ characterId: nara, ...hers }] }).expect(200);
        const spots = () => sql(`SELECT owner_col, owner_row, updated_at::text, c.col, c."row" FROM chat_room_state s JOIN chat_room_character c USING (chat_id, place_id) WHERE chat_id = ${chatId}`);
        const stood = await spots();
        expect(stood).toHaveLength(1);
        for (const to of [key, former]) {
            await paint(to);
            expect(await get(name)).toMatchObject({ painted: { key: to }, owner, characters: [{ characterId: nara, ...hers }] });
            expect(await spots()).toEqual(stood);
        }
    });

    it('never puts its villagers or texts in a prompt or in the database', async () => {
        const { storyId, chatId, get } = await createStory([VILLAGE, 'Valcrest']);
        await play(storyId, chatId, VILLAGE);
        await get(VILLAGE);
        await t.http.get(`/api/painted-rooms/${KEY}`).expect(200);
        await play(storyId, chatId, null);
        await play(storyId, chatId, 'Valcrest');
        const prompts = JSON.stringify(t.gateway.textCalls());
        expect(t.gateway.textCalls('turn')).toHaveLength(3);
        const tables = await sql<{ name: string }>(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
        let stored = '';
        for (const { name } of tables) stored += (await sql<{ rows: string | null }>(`SELECT string_agg(to_jsonb(x.*)::text, ' ') AS rows FROM "${name}" x`))[0].rows ?? '';
        for (const whole of [prompts, stored]) expect(whole).toContain('A kingdom of white-stone towns.');
        expect(stored).toContain(KEY);

        const { townspeople, uses, doors } = room;
        const texts = [
            townspeople.roseLine,
            ...townspeople.people.flatMap((person) => [person.name, person.line]),
            ...uses.flatMap((use) => [use.name, use.line, use.label, ...(use.againLine ? [use.againLine] : [])]),
            ...doors.flatMap((door) => [door.label, ...(door.closedLine ? [door.closedLine] : [])]),
        ];
        expect(texts.length).toBeGreaterThan(50);
        const inside = (whole: string) => (text: string) => new RegExp(`(?<!\\w)${JSON.stringify(text).slice(1, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`).test(whole);
        expect(texts.filter(inside(prompts))).toEqual([]);
        expect(texts.filter(inside(stored))).toEqual([]);
        expect(prompts).not.toContain(KEY);
        expect(prompts + stored).not.toMatch(/stall-end|garden-low|"rounds"/);
    });

    it('is set up on local data by the script with --indoors, in place of the grid it once gave the village; a layout of your own stays', async () => {
        await t.app.listen(0, '127.0.0.1');
        const api = `${await t.app.getUrl()}/api`;
        const script = path.resolve(import.meta.dirname, '../scripts/local-valcrest.mjs');
        const run = (...args: string[]) => promisify(execFile)(process.execPath, [script, '--api', api, '--database', t.databaseUrl, '--indoors', ...args]);
        const { stdout } = await run('--open', 'none');
        const [, storyId, chatId] = /Story (\d+), Chat (\d+)/.exec(stdout)!.map(Number);
        const pages = Object.fromEntries([...stdout.matchAll(/^(.+): \S+\/room\/(\d+)$/gm)].map(([, name, id]) => [name, Number(id)]));
        expect(Object.keys(pages).slice(1)).toEqual([CATHEDRAL, TEA_HOUSE, VILLAGE, COTTAGE, ON_GRID[2], 'Mirror Lake', ON_GRID[3], ON_GRID[0], ON_GRID[1], 'Valcrest Guild Headquarters', 'The Aurum Exchange', 'The Opal Palace', 'The Royal Archives', 'Azure Order Chapter House', 'Croix Townhouse']);
        const get = async (id: number) => (await t.http.get(`/api/stories/${storyId}/chats/${chatId}/rooms/${id}`).expect(200)).body;
        const [square, cathedral, tea, village, cottage, wood, lake, green, hall, store, headquarters, exchange, palace, archives, chapterHouse, townhouse] = Object.values(pages);
        const doorsOf = async (id: number) => (await get(id)).painted.doors.map((door: { toPlaceId: number; open: boolean }) => [door.toPlaceId, door.open]);
        expect(await doorsOf(square)).toEqual([[cathedral, true], [headquarters, true], [palace, true], [exchange, true], [townhouse, true], [chapterHouse, true], [village, true]]);
        expect(await doorsOf(cathedral)).toEqual([[square, true]]);
        expect(await doorsOf(tea)).toEqual([[village, true]]);
        expect(await doorsOf(village)).toEqual([[tea, true], [hall, true], [store, true], [square, true], [wood, true], [green, true]]);
        expect(await doorsOf(cottage)).toEqual([[wood, true], [lake, true]]);
        expect(await doorsOf(wood)).toEqual([[village, true], [cottage, true], [lake, true]]);
        expect(await doorsOf(lake)).toEqual([[cottage, true], [wood, true]]);
        expect(await doorsOf(green)).toEqual([[village, true]]);
        for (const id of [hall, store]) expect(await doorsOf(id)).toEqual([[village, true]]);
        for (const id of [headquarters, exchange, chapterHouse, townhouse]) expect(await doorsOf(id)).toEqual([[square, true]]);
        expect(await doorsOf(palace)).toEqual([[square, true], [archives, true]]);
        expect(await doorsOf(archives)).toEqual([[palace, true]]);
        const front = (toPlaceId: number) => ({ col: 6, row: 17, w: 2, h: 1, toPlaceId });
        const { places: all } = (await t.http.get(places(storyId)).expect(200)).body as { places: { id: number; name: string; insideId: number | null; hiddenUntilVisited: boolean }[] };
        expect(all.filter((place) => place.insideId === null).map((place) => place.name).sort()).toEqual([VILLAGE, 'Mirror Lake', COTTAGE, 'The Hushwood', 'Valcrest']);
        expect([square, village, lake].map((id) => all.filter((place) => place.insideId === id).length)).toEqual([7, 4, 1]);
        const { worldMap } = (await t.http.get(places(storyId)).expect(200)).body;
        expect([worldMap.key, worldMap.places.map((spot: { placeId: number }) => spot.placeId)]).toEqual(['silver-fox-1', [square, village, wood, cottage, lake]]);
        expect(all.filter((place) => place.hiddenUntilVisited).map((place) => place.name)).toEqual(['Beneath Mirror Lake']);
        const below = all.find((place) => place.hiddenUntilVisited)!.id;
        expect((await t.http.get(`${places(storyId)}/${below}/room`).expect(200)).body).toEqual({ placeId: below, room: null, paintedRoom: 'mirror-lake-deep-1' });
        // As this script left them while they were on the grid.
        const asGrid = async (id: number, layout: object) => {
            await t.http.put(`${places(storyId)}/${id}/painted-room`).send({ key: null }).expect(200);
            await t.http.put(`${places(storyId)}/${id}/room`).send({ room: layout }).expect(200);
        };
        await asGrid(wood, { pieces: [], doors: [front(village), { ...front(cottage), row: 0 }] });
        await asGrid(lake, { pieces: [], doors: [front(cottage), { ...front(wood), row: 0 }] });
        await asGrid(green, { pieces: [], doors: [front(village)] });
        for (const id of [hall, store]) await asGrid(id, { pieces: [], doors: [front(village)] });

        const lay = async (layout: object) => {
            await asGrid(village, layout);
            await run('--story', String(storyId), '--chat', String(chatId), '--time', 'night');
            return get(village);
        };
        const once = { pieces: [], doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: tea }, { col: 6, row: 17, w: 2, h: 1, toPlaceId: square }] };
        expect((await lay(once)).painted).toMatchObject({ key: KEY, timeOfDay: 'night' });
        expect((await get(wood)).painted.key).toBe('hushwood-2');
        expect((await get(lake)).painted.key).toBe('mirror-lake-2');
        expect((await get(green)).painted.key).toBe('brambleford-green-1');
        expect((await get(hall)).painted.key).toBe('brambleford-guild-hall-6');
        expect((await get(store)).painted.key).toBe('thornburys-store-2');
        const mine = { pieces: [{ piece: 'well', col: 6, row: 8, w: 2, h: 2 }], doors: [] };
        await asGrid(wood, mine);
        await asGrid(green, mine);
        expect((await lay(mine)).room).toEqual(mine);
        expect((await get(wood)).room).toEqual(mine);
        expect((await get(green)).room).toEqual(mine);
    });
});
