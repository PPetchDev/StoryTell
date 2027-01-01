import { createHash } from 'node:crypto';
import pg from 'pg';

import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import type { PaintedStand } from '../src/model/stage/painted/painted-room.js';
import { asMade } from './harness/painted-as-made.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Rin's Lakeside Cottage (.scratch/painted-rooms/spec.md, "What moves, and light outdoors"): a painted Room outdoors with nobody
// in it, its own lights, mist, steam, fire and a swing. Its two neighbours are grid Rooms here. What holds for every painted Room is in painted-rooms.spec.ts.

const KEY = 'lakeside-cottage-2';
const COTTAGE = "Rin's Lakeside Cottage";
const DOORS = [['hushwood-path', 'The Hushwood'], ['shore-path', 'Mirror Lake']];
const ON_GRID = DOORS.map(([, place]) => place);
const LOOKS = ['day', 'evening', 'night'] as const;
const NO_OPS = '{"operations":[]}';
const judged = (place: string | null) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const room = paintedRoomOf(KEY)!;

it('is on the list beside the others', () => {
    expect(PAINTED_ROOM_KEYS).toEqual(expect.arrayContaining(['valcrest-2', 'cathedral-1', 'brambleford-tea-house-1', 'brambleford-3', KEY]));
});

describe('the data of the Cottage', () => {
    const ground = room.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));
    const { art, things } = room;
    const onPicture = ({ x, y }: { x: number; y: number }) => x > art.left && x < art.left + art.width / art.scale && y > art.top && y < art.top + art.height / art.scale;

    it('has the start, both steps and everything to use on or by the ground, from her room to the swing and the jetty', () => {
        expect(room.doors.map((door) => [door.key, door.place])).toEqual(DOORS);
        expect([room.start, ...room.doors.map((door) => door.step)].filter((spot) => !canStand(room, spot))).toEqual([]);
        for (const one of [...room.doors, ...room.uses]) expect(ground.some((spot) => Math.hypot(spot.col - one.col, spot.row - one.row) < one.reach), one.key).toBe(true);
        expect(room.uses).toHaveLength(15);
        for (const list of [room.doors, room.uses]) expect(new Set(list.map((one) => one.key)).size).toBe(list.length);
        const uses = room.uses.map((use) => use.key);
        expect(things.flatMap((thing) => (thing.use ? [thing.use] : [])).filter((key) => !uses.includes(key))).toEqual([]);
        // In the lake.
        expect(canStand(room, { col: 24, row: 12 })).toBe(false);
    });

    it('puts whoever comes in by a door right before it, facing the Cottage, and not at the start', () => {
        const ahead: Partial<Record<PaintedStand['face'], [number, number]>> = { se: [1, 0], sw: [0, 1] };
        for (const { key, step, ...door } of room.doors) {
            expect(Math.hypot(step.col - door.col, step.row - door.row), key).toBeLessThanOrEqual(1);
            const [col, row] = ahead[step.face]!;
            for (const far of [1, 2]) expect(canStand(room, { col: step.col + far * col, row: step.row + far * row }), `${key} ${far}`).toBe(true);
            expect(Math.hypot(step.col - room.start.col, step.row - room.start.row), key).toBeGreaterThan(4);
        }
    });

    it('has nobody in it, and still water', () => {
        const { people, walkers, stops } = room.townspeople;
        expect([people, walkers, stops]).toEqual([[], [], []]);
        expect(room).not.toHaveProperty('flow');
        expect(room).not.toHaveProperty('indoors');
    });

    it('has its lights: each on the picture, none of them brighter by day than at night', () => {
        const { lights, lanterns, fire } = room;
        expect([lights!.length, lanterns!.length]).toEqual([76, 17]);
        // The moon's shine may reach past the edge, its middle does not.
        for (const one of [...lights!, ...lanterns!, fire!]) {
            expect(onPicture(one), JSON.stringify(one)).toBe(true);
            expect(LOOKS.every((look) => one.burns[look] >= 0 && one.burns[look] <= 1) && one.burns.day <= one.burns.evening && one.burns.evening <= one.burns.night).toBe(true);
        }
        for (const { across, down, colour } of lights!) expect(across > 0 && down > 0 && colour.length === 3).toBe(true);
        // The hearth burns by day too; the lanterns hang by night only.
        expect(fire!.burns.day).toBeGreaterThan(0);
        expect(lanterns!.every(({ burns }) => burns.day === 0 && burns.evening === 0 && burns.night === 1)).toBe(true);
        expect(new Set(lanterns!.map((one) => one.picture))).toEqual(new Set(['lantern-round', 'lantern-long', 'jar', 'float', 'moon']));
        const hung = lanterns!.filter((one) => one.on !== undefined).map((one) => things[one.on!].picture);
        expect(hung).toEqual(['swingoak', 'swingoak', 'swingoak', 'rosearch', 'drywall', 'drywall', 'bench', 'flowerbed', 'hottub', 'hottub']);
        expect(lanterns!.filter((one) => one.on === undefined).every((one) => ['jar', 'float', 'moon'].includes(one.picture))).toBe(true);
    });

    it('has what moves: mist, steam over the hot tub, smoke, and the swing that a push sends higher', () => {
        const { mist, steam, chimneys } = room;
        expect(mist!.banks).toHaveLength(11);
        expect(mist!.banks.every((one) => one.width > one.height && one.phase >= 0 && one.phase <= 1)).toBe(true);
        expect(mist).toMatchObject({ drift: 26, seconds: 40, breathes: 0.2, alpha: { day: 0.22, evening: 0.24, night: 0.2 } });
        const tub = things.find((thing) => thing.picture === 'hottub')!;
        // The second is the smoke of her chimney: a thin thread, no puffs.
        expect(steam).toHaveLength(2);
        expect(steam![0].x).toBeCloseTo((tub.col - tub.row) * 24, 1);
        expect(steam![0]).toMatchObject({ puffs: 7, seconds: 5, rise: 50, spread: 24, from: 28, to: 60 });
        expect(steam![1]).toMatchObject({ x: 76.7, y: -178.3, puffs: 14, seconds: 9, rise: 92, spread: 5, from: 8, to: 38 });
        expect(chimneys).toEqual([]);
        expect(things.filter((thing) => thing.sways)).toEqual([expect.objectContaining({ picture: 'swing', use: 'swing', sways: { most: 4, seconds: 3.4, pushed: 14, dies: 6 } })]);
    });
});

describe('The Cottage (HTTP)', () => {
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

    /** A Story with the Cottage and its two neighbours, each laid out with one door back. */
    async function createStory() {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const ids: Record<string, number> = {};
        for (const name of [COTTAGE, ...ON_GRID]) ids[name] = ((await t.http.post(places(storyId)).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        const back = { pieces: [], doors: [{ col: 6, row: 17, w: 2, h: 1, toPlaceId: ids[COTTAGE] }] };
        await t.http.put(`${places(storyId)}/${ids[COTTAGE]}/painted-room`).send({ key: KEY }).expect(200);
        for (const name of ON_GRID) await t.http.put(`${places(storyId)}/${ids[name]}/room`).send({ room: back }).expect(200);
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

    it('is served whole, and the four there were are answered to the byte as before it came, but for how fast they walk', async () => {
        const { body } = await t.http.get(`/api/painted-rooms/${KEY}`).expect(200);
        expect(body).toEqual(JSON.parse(JSON.stringify(room)));
        const before = {
            'valcrest-2': '806e065aff66223f472a13e26399923abf456937228b966ee945b242f7f4a440',
            'cathedral-1': '760bc92816099804dfcb047550e3d65b9132c2061504cf35b659f2bfb9259cb8',
            'brambleford-tea-house-1': '2979a31ce9506e1395b17c862ec15cb0fd8c6ffdd252ea6e9acf13777d47d435',
            'brambleford-2': '7111ee0f2b75b94eb53144665b2701f4d28fa0dd68176d908bc5e9ba5e56cf66',
        };
        for (const [key, hash] of Object.entries(before)) {
            const { text } = await t.http.get(`/api/painted-rooms/${key}`).expect(200);
            expect(createHash('sha256').update(asMade(text)).digest('hex'), key).toBe(hash);
        }
    });

    it('joins The Hushwood and Mirror Lake both ways, each door open once the Chat has been behind it', async () => {
        const { storyId, chatId, ids, back, url, get } = await createStory();
        const been = new Set<string>();
        const check = async () => expect((await get(COTTAGE)).painted.doors).toEqual(DOORS.map(([key, place]) => ({ key, toPlaceId: ids[place], open: been.has(place) })));
        expect((await t.http.get(url(COTTAGE)).expect(403)).body.error.code).toBe('403.004.143');
        await play(storyId, chatId, COTTAGE);
        await check();
        for (const name of ON_GRID) {
            await play(storyId, chatId, name);
            been.add(name);
            await check();
            const answer = await get(name);
            expect(Object.keys(answer)).toEqual(['place', 'room', 'currentPlaceId', 'owner', 'characters']);
            expect(answer.room).toEqual(back);
        }
        const save = (owner: object) => t.http.put(`${url(COTTAGE)}/state`).send({ owner });
        for (const { step } of room.doors) expect((await save({ col: step.col, row: step.row }).expect(200)).body.owner).toEqual({ col: step.col, row: step.row });
        expect((await save({ col: 24, row: 12 }).expect(422)).body.error.code).toBe('422.004.149');
    });

    it('never puts its texts in a prompt or in the database', async () => {
        const { storyId, chatId, get } = await createStory();
        await play(storyId, chatId, COTTAGE);
        await get(COTTAGE);
        await t.http.get(`/api/painted-rooms/${KEY}`).expect(200);
        await play(storyId, chatId, null);
        const prompts = JSON.stringify(t.gateway.textCalls());
        expect(t.gateway.textCalls('turn')).toHaveLength(2);
        const tables = await sql<{ name: string }>(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
        let stored = '';
        for (const { name } of tables) stored += (await sql<{ rows: string | null }>(`SELECT string_agg(to_jsonb(x.*)::text, ' ') AS rows FROM "${name}" x`))[0].rows ?? '';
        for (const whole of [prompts, stored]) expect(whole).toContain('A kingdom of white-stone towns.');
        expect(stored).toContain(KEY);
        const texts = [room.townspeople.roseLine, ...room.uses.flatMap((use) => [use.label, use.line]), ...room.doors.flatMap((door) => [door.label, door.closedLine!])];
        expect(texts).toHaveLength(35);
        for (const whole of [prompts, stored]) expect(texts.filter((text) => whole.includes(JSON.stringify(text).slice(1, -1)))).toEqual([]);
        expect(prompts).not.toContain(KEY);
        expect(prompts + stored).not.toMatch(/swingoak|hushwood-path|"sways"/);
    });
});
