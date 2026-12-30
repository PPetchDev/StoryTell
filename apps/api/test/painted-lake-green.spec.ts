import pg from 'pg';

import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import type { PaintedRoom, PaintedStand } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Mirror Lake, with the first hidden door, and Brambleford Green (.scratch/painted-rooms/spec.md). What holds for every painted
// Room is in painted-rooms.spec.ts, what a hidden Place is in places-inside.spec.ts.

const LAKE = 'Mirror Lake';
const GREEN = 'Brambleford Green';
const VILLAGE = 'Brambleford';
const WOOD = 'The Hushwood';
const COTTAGE = "Rin's Lakeside Cottage";
const UNDER = 'Beneath Mirror Lake';
const KEYS: Record<string, string> = { [LAKE]: 'mirror-lake-1', [GREEN]: 'brambleford-green-1', [VILLAGE]: 'brambleford-2', [WOOD]: 'hushwood-1', [COTTAGE]: 'lakeside-cottage-1' };
const LOOKS = ['day', 'evening', 'night'] as const;
const TIMES = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night', 'none'] as const;
const NO_OPS = '{"operations":[]}';
const judged = (place: string | null) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const lake = paintedRoomOf(KEYS[LAKE])!;
const green = paintedRoomOf(KEYS[GREEN])!;

it('are on the list beside the six there were', () => {
    expect(PAINTED_ROOM_KEYS).toEqual(expect.arrayContaining(['valcrest-2', 'cathedral-1', 'brambleford-tea-house-1', ...Object.values(KEYS)]));
});

describe.each([
    [LAKE, lake, [['cottage-path', COTTAGE], ['forest-path', WOOD], ['lake-below', UNDER]]],
    [GREEN, green, [['brambleford-lane', VILLAGE]]],
] as [string, PaintedRoom, string[][]][])('the data of %s', (_, room, doors) => {
    const ground = room.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));
    const { stops, doors: waysIn, walkers, people } = room.townspeople;

    it('has its doors, and the start, every step and every stop on the ground, with everything to use within reach of it', () => {
        expect(room.doors.map((door) => [door.key, door.place])).toEqual(doors);
        expect([room.start, ...room.doors.map((door) => door.step), ...stops].filter((spot) => !canStand(room, spot))).toEqual([]);
        for (const one of [...room.doors, ...room.uses]) expect(ground.some((spot) => Math.hypot(spot.col - one.col, spot.row - one.row) < one.reach), one.key).toBe(true);
        expect(room.uses).toHaveLength(9);
        const uses = room.uses.map((use) => use.key);
        expect(new Set(uses).size).toBe(9);
        expect(room.things.flatMap((thing) => (thing.use ? [thing.use] : [])).filter((key) => !uses.includes(key))).toEqual([]);
    });

    it('puts whoever comes in by a door at it, facing the Room', () => {
        const ahead: Partial<Record<PaintedStand['face'], [number, number]>> = { se: [1, 0], sw: [0, 1], ne: [0, -1], nw: [-1, 0] };
        for (const { key, step, ...door } of room.doors) {
            expect(Math.hypot(step.col - door.col, step.row - door.row), key).toBeLessThan(1.5);
            const [col, row] = ahead[step.face]!;
            expect(ground.some((spot) => Math.hypot(spot.col - step.col - 2 * col, spot.row - step.row - 2 * row) <= 1), key).toBe(true);
        }
    });

    it('has its lights within what can burn, none by day, and every lantern on a thing it has', () => {
        for (const one of [...room.lights!, ...room.lanterns!]) expect(LOOKS.every((look) => one.burns[look] >= 0 && one.burns[look] <= 1) && one.burns.day === 0, JSON.stringify(one)).toBe(true);
        expect(room.lanterns!.every((one) => one.on === undefined || room.things[one.on] !== undefined)).toBe(true);
        expect(room.fireflies).toMatchObject({ alpha: { day: 0, evening: 0.4, night: 1 }, size: 3, halo: 18 });
        expect(room).not.toHaveProperty('flow');
        expect(room).not.toHaveProperty('indoors');
    });

    it('gives whoever walks there a round at every Time of day, of what it has, two at most at one stop', () => {
        expect([...new Set(walkers.map((walker) => walker.person))].sort()).toEqual(people.map((person) => person.key).sort());
        for (const time of TIMES) {
            for (const { rounds } of walkers) {
                expect(rounds[time].length).toBeGreaterThan(0);
                for (const step of rounds[time]) expect('stop' in step ? stops.some((one) => one.key === step.stop) : waysIn.some((one) => one.key === step.door), JSON.stringify(step)).toBe(true);
            }
            for (const { key } of stops) expect(walkers.filter(({ rounds }) => rounds[time].some((step) => 'stop' in step && step.stop === key)).length, `${time} ${key}`).toBeLessThanOrEqual(2);
        }
    });
});

it('Mirror Lake: nobody walks there, one door is hidden and says nothing of being closed, and nothing else names what lies below', () => {
    expect([lake.townspeople.people, lake.townspeople.walkers, lake.townspeople.stops]).toEqual([[], [], []]);
    expect(lake.doors.filter((door) => door.hidden).map((door) => [door.key, door.closedLine])).toEqual([['lake-below', null]]);
    expect(lake.doors.at(-1)).toMatchObject({ col: 25, row: 18 });
    expect(lake.uses.find((use) => use.key === 'still-water')).toMatchObject({ col: 25, row: 18 });
    expect(JSON.stringify({ ...lake, doors: lake.doors.filter((door) => !door.hidden) })).not.toMatch(/beneath|below/i);
    expect(lake.mist!.banks).toHaveLength(9);
    expect(lake.fireflies!.swarms.reduce((sum, swarm) => sum + swarm.count, 0)).toBe(224);
});

it('Brambleford Green: Jory and Granny Elsie are out by night, Bess and Old Tobin at home; its lanterns hang on what does not sway', () => {
    const night = Object.fromEntries(green.townspeople.walkers.map(({ person, rounds }) => [person, rounds.night.some((step) => 'stop' in step)]));
    expect(night).toEqual({ bess: false, jory: true, elsie: true, tobin: false });
    const lit = green.lanterns!.filter((one) => one.picture.startsWith('lit-'));
    expect(lit.map((one) => `lit-${green.things[one.on!].picture}`)).toEqual(lit.map((one) => one.picture));
    expect(lit.some((one) => green.things[one.on!].sways)).toBe(false);
});

describe('Mirror Lake and Brambleford Green (HTTP)', () => {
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

    /** The two with all their neighbours, painted; what lies below the lake is on the grid, inside it and hidden. */
    async function createStory() {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const ids: Record<string, number> = {};
        for (const name of [...Object.keys(KEYS), UNDER]) ids[name] = ((await t.http.post(places(storyId)).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        for (const [name, key] of Object.entries(KEYS)) await t.http.put(`${places(storyId)}/${ids[name]}/painted-room`).send({ key }).expect(200);
        await t.http.patch(`${places(storyId)}/${ids[UNDER]}`).send({ insideId: ids[LAKE], hiddenUntilVisited: true }).expect(200);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const chat = `/api/stories/${storyId}/chats/${chatId}`;
        const get = async (name: string) => (await t.http.get(`${chat}/rooms/${ids[name]}`).expect(200)).body;
        return { storyId, chatId, ids, chat, get };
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

    it('are served whole, but for the hidden door', async () => {
        expect((await t.http.get(`/api/painted-rooms/${KEYS[GREEN]}`).expect(200)).body).toEqual(JSON.parse(JSON.stringify(green)));
        const { body, text } = await t.http.get(`/api/painted-rooms/${KEYS[LAKE]}`).expect(200);
        expect(body).toEqual(JSON.parse(JSON.stringify({ ...lake, doors: lake.doors.slice(0, 2) })));
        expect(text).not.toMatch(/beneath|below|"hidden"/i);
    });

    it('join their neighbours both ways, each door open once the Chat has been behind it', async () => {
        const { storyId, chatId, ids, get } = await createStory();
        const way = async (from: string, key: string) => (await get(from)).painted.doors.find((one: { key: string }) => one.key === key);
        await play(storyId, chatId, LAKE);
        expect((await get(LAKE)).painted.doors).toEqual([{ key: 'cottage-path', toPlaceId: ids[COTTAGE], open: false }, { key: 'forest-path', toPlaceId: ids[WOOD], open: false }]);
        for (const name of [COTTAGE, WOOD, VILLAGE, GREEN]) await play(storyId, chatId, name);
        const both: [string, string, string, string][] = [[LAKE, 'cottage-path', COTTAGE, 'shore-path'], [LAKE, 'forest-path', WOOD, 'lake-path'], [GREEN, 'brambleford-lane', VILLAGE, 'green-lane']];
        for (const [one, out, other, back] of both) {
            expect(await way(one, out)).toEqual({ key: out, toPlaceId: ids[other], open: true });
            expect(await way(other, back)).toEqual({ key: back, toPlaceId: ids[one], open: true });
        }
    });

    it('Mirror Lake shows no trace of the way down before the Chat has been below, and the whole door after', async () => {
        const { storyId, chatId, ids, chat, get } = await createStory();
        await play(storyId, chatId, LAKE);
        const urls = [`${chat}/rooms/${ids[LAKE]}`, `${chat}/rooms`, `${chat}/places`, `/api/painted-rooms/${KEYS[LAKE]}`];
        for (const url of urls) expect((await t.http.get(url).expect(200)).text, url).not.toMatch(/beneath|below|go down/i);
        // Standing where the door will be gives nothing away either.
        const { step } = lake.doors.at(-1)!;
        expect((await t.http.put(`${chat}/rooms/${ids[LAKE]}/state`).send({ owner: { col: step.col, row: step.row } }).expect(200)).text).not.toMatch(/beneath|below/i);
        expect((await t.http.get(`${chat}/rooms/${ids[UNDER]}`).expect(404)).body.error.code).toBe('404.003.160');

        await play(storyId, chatId, UNDER);
        const { hidden: _, ...door } = lake.doors.at(-1)!;
        expect((await get(LAKE)).painted.doors.at(-1)).toEqual({ key: 'lake-below', toPlaceId: ids[UNDER], open: true, door });
        expect((await t.http.get(`/api/painted-rooms/${KEYS[LAKE]}`).expect(200)).text).not.toMatch(/beneath|below/i);
    });

    it('never put their texts in a prompt or in the database', async () => {
        const { storyId, chatId, get } = await createStory();
        await play(storyId, chatId, LAKE);
        await get(LAKE);
        await play(storyId, chatId, GREEN);
        await get(GREEN);
        await play(storyId, chatId, null);
        const prompts = JSON.stringify(t.gateway.textCalls());
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        let stored = '';
        try {
            const { rows } = await client.query<{ name: string }>(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
            for (const { name } of rows) stored += (await client.query<{ rows: string | null }>(`SELECT string_agg(to_jsonb(x.*)::text, ' ') AS rows FROM "${name}" x`)).rows[0].rows ?? '';
        } finally {
            await client.end();
        }
        const texts = [lake, green].flatMap((room) => [
            ...room.uses.flatMap((use) => [use.label, use.line]),
            ...room.doors.flatMap((door) => [door.label, ...(door.closedLine ? [door.closedLine] : [])]),
            ...room.townspeople.people.map((person) => person.line),
        ]);
        expect(texts).toHaveLength(47);
        for (const whole of [prompts, stored]) {
            expect(whole).toContain('A kingdom of white-stone towns.');
            expect(texts.filter((text) => whole.includes(JSON.stringify(text).slice(1, -1)))).toEqual([]);
        }
        expect(prompts).not.toContain(KEYS[LAKE]);
    });
});
