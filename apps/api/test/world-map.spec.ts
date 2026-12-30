import { PAINTED_MAP_KEYS, paintedMapOf } from '../src/model/stage/painted-map/index.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/world-map/spec.md, "A painted World Map": a Story may have one, tied to its Places by id. What lies inside what is in places-inside.spec.ts.

const KEY = 'silver-fox-1';
const LAKE = 'Mirror Lake';
const UNDER = 'Beneath Mirror Lake';
const COTTAGE = "Rin's Lakeside Cottage";
const BIG = ['Valcrest', 'Brambleford', 'The Hushwood', COTTAGE, LAKE];
const NO_OPS = '{"operations":[]}';
const judged = (place: string | null) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const map = paintedMapOf(KEY)!;

describe('the painted World Map of The Silver Fox', () => {
    it('is the one on the list, with the five big Places, each key once', () => {
        expect(PAINTED_MAP_KEYS).toEqual([KEY]);
        expect(map.spots.map((spot) => spot.place)).toEqual(BIG);
        expect(new Set(map.spots.map((spot) => spot.key)).size).toBe(5);
    });

    it('has every tap, name, mark and chimney on the painting, no two taps on each other, and mist over each Place', () => {
        const on = ({ x, y }: { x: number; y: number }) => x > 0 && x < map.width && y > 0 && y < map.height;
        expect(map.chimneys.every(on)).toBe(true);
        for (const { key, touch, nameAt, pin, ring, veil, mist, chimneys } of map.spots) {
            expect([nameAt, pin, ring, veil, ...mist, ...chimneys].every(on), key).toBe(true);
            expect(touch.left >= 0 && touch.top >= 0 && touch.right <= map.width && touch.bottom <= map.height && touch.left < touch.right && touch.top < touch.bottom, key).toBe(true);
            // The pin stands over its ring, and the ring clear of the name.
            expect(pin.x === ring.x && pin.y < ring.y && nameAt.y - ring.y > 60, key).toBe(true);
            expect(mist.length, key).toBeGreaterThan(0);
            expect(mist.every((cloud) => cloud.strength > 0 && cloud.strength <= 1 && ['long', 'puff', 'small', 'streak', 'tops', 'wreath'].includes(cloud.picture)), key).toBe(true);
        }
        for (const one of map.spots) for (const other of map.spots) if (one !== other) expect(one.touch.right <= other.touch.left || other.touch.right <= one.touch.left || one.touch.bottom <= other.touch.top || other.touch.bottom <= one.touch.top, `${one.key} ${other.key}`).toBe(true);
    });

    it('has the mark of Mirror Lake on the shore, not in the water', () => {
        expect(map.spots.find((spot) => spot.place === LAKE)).toMatchObject({ pin: { x: 690, y: 967 }, ring: { x: 690, y: 1045 } });
    });

    it('says nothing of what lies under the lake', () => {
        expect(JSON.stringify(map)).not.toMatch(/beneath|below|under/i);
    });
});

describe('A painted World Map (HTTP)', () => {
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
    const give = (storyId: number, body: object) => t.http.put(`${places(storyId)}/world-map`).send(body);
    const authored = async (storyId: number) => (await t.http.get(places(storyId)).expect(200)).body;
    const told = async (storyId: number, chatId: number) => (await t.http.get(`/api/stories/${storyId}/chats/${chatId}/places`).expect(200)).body;
    const spots = (body: { worldMap: { places: { placeId: number }[] } }) => body.worldMap.places.map((spot) => spot.placeId);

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

    async function play(storyId: number, chatId: number, place: string) {
        t.gateway.scriptText('turn', { text: '@Nara: Come along.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            if ((await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    it('comes with the Places, to the author and to a Chat, and a Story without one has no such field', async () => {
        const { storyId, chatId, ids } = await createStory([...BIG, 'Brambleford Green']);
        for (const body of [await authored(storyId), await told(storyId, chatId)]) expect(body).not.toHaveProperty('worldMap');
        const before = await authored(storyId);
        const { body } = await give(storyId, { key: KEY }).expect(200);
        const { spots: looks, ...rest } = map;
        const expected = { ...rest, places: looks.map(({ key: _, place, ...look }) => ({ placeId: ids[place], ...look })) };
        expect(body).toEqual({ ...before, worldMap: expected });
        expect((await told(storyId, chatId)).worldMap).toEqual(expected);
        expect((await give(storyId, { key: null }).expect(200)).body).toEqual(before);
        expect(await told(storyId, chatId)).not.toHaveProperty('worldMap');
    });

    it('stays with a Place through a new name, and loses the spot of one that is gone', async () => {
        const { storyId, chatId, ids } = await createStory(BIG);
        await give(storyId, { key: KEY }).expect(200);
        await t.http.patch(`${places(storyId)}/${ids.Valcrest}`).send({ name: 'Valcrest the White' }).expect(200);
        expect(spots(await told(storyId, chatId))).toEqual(BIG.map((name) => ids[name]));
        // Given again it keeps to the Place, not to the name.
        const other = ((await t.http.post(places(storyId)).send({ name: 'Valcrest' }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        expect(spots((await give(storyId, { key: KEY }).expect(200)).body)[0]).toBe(ids.Valcrest);
        await t.http.delete(`${places(storyId)}/${ids.Valcrest}`).expect(200);
        expect(spots(await told(storyId, chatId))).toEqual(BIG.slice(1).map((name) => ids[name]));
        expect(spots((await give(storyId, { key: KEY }).expect(200)).body)[0]).toBe(other);
    });

    it('has no spot for a Place hidden from the Chat, until the Chat has been there', async () => {
        const { storyId, chatId, ids } = await createStory([...BIG, UNDER]);
        await give(storyId, { key: KEY }).expect(200);
        await t.http.patch(`${places(storyId)}/${ids[UNDER]}`).send({ insideId: ids[LAKE], hiddenUntilVisited: true }).expect(200);
        const plain = await t.http.get(`/api/stories/${storyId}/chats/${chatId}/places`).expect(200);
        expect(plain.text).not.toMatch(/beneath/i);
        expect(spots(plain.body)).toHaveLength(5);
        await t.http.patch(`${places(storyId)}/${ids['The Hushwood']}`).send({ hiddenUntilVisited: true }).expect(200);
        expect(spots(await told(storyId, chatId))).not.toContain(ids['The Hushwood']);
        expect(spots(await authored(storyId))).toContain(ids['The Hushwood']);
        await play(storyId, chatId, 'The Hushwood');
        expect(spots(await told(storyId, chatId))).toContain(ids['The Hushwood']);
        expect(JSON.stringify(t.gateway.textCalls())).not.toMatch(/silver-fox-1|worldMap/);
    });

    it('refuses a key not on the list, a wrong type, a Story with none of its Places and one that is not there, and keeps what was', async () => {
        const { storyId } = await createStory([LAKE]);
        await give(storyId, { key: KEY }).expect(200);
        expect((await give(storyId, { key: 'atlantis' }).expect(404)).body.error.code).toBe('404.003.181');
        for (const body of [{}, { key: 7 }]) await give(storyId, body).expect(400);
        expect((await authored(storyId)).worldMap.places).toHaveLength(1);
        const { storyId: elsewhere } = await createStory(['Far Town']);
        expect((await give(elsewhere, { key: KEY }).expect(422)).body.error.code).toBe('422.003.161');
        expect(await authored(elsewhere)).not.toHaveProperty('worldMap');
        await give(999999, { key: KEY }).expect(404);
    });

    it('goes with its Story, and the migration comes down and up again', async () => {
        const { storyId } = await createStory(BIG);
        await give(storyId, { key: KEY }).expect(200);
        const dataSource = createDataSource(t.databaseUrl);
        await dataSource.initialize();
        try {
            const rows = async () => (await dataSource.query(`SELECT "key" FROM "story_painted_map" WHERE "story_id" = $1`, [storyId])) as unknown[];
            expect(await rows()).toEqual([{ key: KEY }]);
            await t.http.delete(`/api/stories/${storyId}`);
            expect(await rows()).toEqual([]);
            await dataSource.undoLastMigration({ transaction: 'all' });
            expect(await dataSource.query(`SELECT to_regclass('story_painted_map') AS found`)).toEqual([{ found: null }]);
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual(['PaintedMap1764870000000']);
        } finally {
            await dataSource.destroy();
        }
    });
});
