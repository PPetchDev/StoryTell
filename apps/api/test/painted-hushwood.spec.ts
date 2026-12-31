import pg from 'pg';

import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import type { PaintedStand } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// The Hushwood (.scratch/painted-rooms/spec.md, "Fireflies"): a painted Room outdoors with nobody in it, between two painted Rooms
// and a grid Room. What holds for every painted Room is in painted-rooms.spec.ts.

const KEY = 'hushwood-2';
const WOOD = 'The Hushwood';
const VILLAGE = 'Brambleford';
const COTTAGE = "Rin's Lakeside Cottage";
const LAKE = 'Mirror Lake';
const DOORS = [['forest-road', VILLAGE], ['home-path', COTTAGE], ['lake-path', LAKE]];
const LOOKS = ['day', 'evening', 'night'] as const;
/** In the water above the footbridge. */
const IN_BROOK = { col: 39, row: 25 };
const NO_OPS = '{"operations":[]}';
const judged = (place: string | null) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const room = paintedRoomOf(KEY)!;

it('is on the list beside the five there were', () => {
    expect(PAINTED_ROOM_KEYS).toEqual(expect.arrayContaining(['valcrest-2', 'cathedral-1', 'brambleford-tea-house-1', 'brambleford-3', 'lakeside-cottage-2', KEY]));
});

describe('the data of The Hushwood', () => {
    const ground = room.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));
    const { art, things } = room;
    const onPicture = ({ x, y }: { x: number; y: number }) => x > art.left && x < art.left + art.width / art.scale && y > art.top && y < art.top + art.height / art.scale;

    it('has the start, the three steps and everything to use on or by the ground, over the bridge and to the ring', () => {
        expect(room.doors.map((door) => [door.key, door.place])).toEqual(DOORS);
        expect([room.start, ...room.doors.map((door) => door.step)].filter((spot) => !canStand(room, spot))).toEqual([]);
        for (const one of [...room.doors, ...room.uses]) expect(ground.some((spot) => Math.hypot(spot.col - one.col, spot.row - one.row) < one.reach), one.key).toBe(true);
        expect(room.uses).toHaveLength(9);
        const uses = room.uses.map((use) => use.key);
        expect(new Set(uses).size).toBe(uses.length);
        expect(things.flatMap((thing) => (thing.use ? [thing.use] : [])).filter((key) => !uses.includes(key))).toEqual([]);
        // On the footbridge, in the ring of toadstools, and in the brook.
        expect([{ col: 37.5, row: 30.5 }, { col: 35, row: 46 }, IN_BROOK].map((spot) => canStand(room, spot))).toEqual([true, true, false]);
    });

    it('puts whoever comes in by a door right at it, facing the wood, and not at the start', () => {
        const ahead: Partial<Record<PaintedStand['face'], [number, number]>> = { se: [1, 0], sw: [0, 1], nw: [-1, 0] };
        for (const { key, step, ...door } of room.doors) {
            expect(Math.hypot(step.col - door.col, step.row - door.row), key).toBeLessThanOrEqual(1);
            const [col, row] = ahead[step.face]!;
            expect(canStand(room, { col: step.col + col, row: step.row + row }), key).toBe(true);
            // The road from the village bends up from under a tree, so two tiles on it lies up to half a tile aside.
            expect(ground.some((spot) => Math.hypot(spot.col - step.col - 2 * col, spot.row - step.row - 2 * row) <= 0.5), key).toBe(true);
            expect(Math.hypot(step.col - room.start.col, step.row - room.start.row), key).toBeGreaterThan(4);
        }
    });

    it('has nobody in it, and a brook that runs from the lake to the village', () => {
        const { people, walkers, stops } = room.townspeople;
        expect([people, walkers, stops]).toEqual([[], [], []]);
        expect(room.flow).toBe('w');
        expect(room).not.toHaveProperty('indoors');
        expect(room.chimneys).toEqual([]);
    });

    it('has its lights: lamps burn from the evening on, sunbeams by day and moonbeams by night, under everybody', () => {
        const { lights, lanterns, mist } = room;
        expect([lights!.length, lanterns!.length, mist!.banks.length]).toEqual([147, 41, 7]);
        for (const one of [...lights!, ...lanterns!]) expect(LOOKS.every((look) => one.burns[look] >= 0 && one.burns[look] <= 1), JSON.stringify(one)).toBe(true);
        expect(lights!.every(({ burns }) => burns.day === 0 && burns.evening <= burns.night)).toBe(true);
        expect(lanterns!.every(onPicture)).toBe(true);
        const beams = (picture: string) => lanterns!.filter((one) => one.picture === picture);
        expect([beams('sunbeam').length, beams('moonbeam').length]).toEqual([4, 4]);
        expect(beams('sunbeam').every(({ burns, on }) => burns.day > burns.evening && burns.evening > 0 && burns.night === 0 && on === undefined)).toBe(true);
        expect(beams('moonbeam').every(({ burns, on }) => burns.day === 0 && burns.evening === 0 && burns.night > 0 && on === undefined)).toBe(true);
        expect(lanterns!.filter((one) => one.on !== undefined).map((one) => [one.picture, things[one.on!].picture])).toEqual([['jar', 'teastump']]);
        expect(mist!.alpha).toEqual({ day: 0, evening: 0.16, night: 0.24 });
    });

    it('has fireflies: none by day, few in the evening, all by night', () => {
        const { swarms, ...how } = room.fireflies!;
        expect(how).toEqual({ colour: [1, 0.9, 0.46], alpha: { day: 0, evening: 0.4, night: 1 }, size: 3, halo: 18 });
        expect(swarms.map((swarm) => swarm.count)).toEqual([28, ...Array(14).fill(16)]);
        expect(swarms.every((swarm) => onPicture(swarm) && swarm.across > 0 && swarm.down > 0)).toBe(true);
    });
});

describe('The Hushwood (HTTP)', () => {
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

    /** A Story with the wood and its three neighbours, two of them painted; Mirror Lake is laid out with one door back. */
    async function createStory() {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const ids: Record<string, number> = {};
        for (const name of [WOOD, VILLAGE, COTTAGE, LAKE]) ids[name] = ((await t.http.post(places(storyId)).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        const back = { pieces: [], doors: [{ col: 6, row: 17, w: 2, h: 1, toPlaceId: ids[WOOD] }] };
        for (const [name, key] of [[WOOD, KEY], [VILLAGE, 'brambleford-3'], [COTTAGE, 'lakeside-cottage-2']]) await t.http.put(`${places(storyId)}/${ids[name]}/painted-room`).send({ key }).expect(200);
        await t.http.put(`${places(storyId)}/${ids[LAKE]}/room`).send({ room: back }).expect(200);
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

    it('is served whole, its fireflies too; none of the five before it has any', async () => {
        const { body } = await t.http.get(`/api/painted-rooms/${KEY}`).expect(200);
        expect(body).toEqual(JSON.parse(JSON.stringify(room)));
        expect(body.fireflies.swarms).toHaveLength(15);
        for (const key of ['valcrest-2', 'cathedral-1', 'brambleford-tea-house-1', 'brambleford-3', 'lakeside-cottage-2']) expect((await t.http.get(`/api/painted-rooms/${key}`).expect(200)).body, key).not.toHaveProperty('fireflies');
    });

    it('joins Brambleford, the Cottage and Mirror Lake both ways, each door open once the Chat has been behind it', async () => {
        const { storyId, chatId, ids, back, url, get } = await createStory();
        const been = new Set<string>();
        const check = async () => expect((await get(WOOD)).painted.doors).toEqual(DOORS.map(([key, place]) => ({ key, toPlaceId: ids[place], open: been.has(place) })));
        expect((await t.http.get(url(WOOD)).expect(403)).body.error.code).toBe('403.004.143');
        await play(storyId, chatId, WOOD);
        await check();
        for (const [, name] of DOORS) {
            await play(storyId, chatId, name);
            been.add(name);
            await check();
        }
        for (const [name, key] of [[VILLAGE, 'hushwood-road'], [COTTAGE, 'hushwood-path']]) expect((await get(name)).painted.doors).toContainEqual({ key, toPlaceId: ids[WOOD], open: true });
        const lake = await get(LAKE);
        expect(Object.keys(lake)).toEqual(['place', 'room', 'currentPlaceId', 'owner', 'characters']);
        expect(lake.room).toEqual(back);
        const save = (owner: object) => t.http.put(`${url(WOOD)}/state`).send({ owner });
        for (const { step } of room.doors) expect((await save({ col: step.col, row: step.row }).expect(200)).body.owner).toEqual({ col: step.col, row: step.row });
        expect((await save(IN_BROOK).expect(422)).body.error.code).toBe('422.004.149');
    });

    it('never puts its texts in a prompt or in the database', async () => {
        const { storyId, chatId, get } = await createStory();
        await play(storyId, chatId, WOOD);
        await get(WOOD);
        await t.http.get(`/api/painted-rooms/${KEY}`).expect(200);
        await play(storyId, chatId, null);
        const prompts = JSON.stringify(t.gateway.textCalls());
        expect(t.gateway.textCalls('turn')).toHaveLength(2);
        const tables = await sql<{ name: string }>(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
        let stored = '';
        for (const { name } of tables) stored += (await sql<{ rows: string | null }>(`SELECT string_agg(to_jsonb(x.*)::text, ' ') AS rows FROM "${name}" x`))[0].rows ?? '';
        for (const whole of [prompts, stored]) expect(whole).toContain('A kingdom of white-stone towns.');
        expect(stored).toContain(KEY);
        const texts = [...room.uses.flatMap((use) => [use.label, use.line]), ...room.doors.flatMap((door) => [door.label, door.closedLine!])];
        expect(texts).toHaveLength(24);
        for (const whole of [prompts, stored]) expect(texts.filter((text) => whole.includes(JSON.stringify(text).slice(1, -1)))).toEqual([]);
        expect(prompts).not.toContain(KEY);
        expect(prompts + stored).not.toMatch(/charterstone|forest-road|"fireflies"/);
    });
});
