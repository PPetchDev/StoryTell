import { BRAMBLEFORD_GUILD_HALL_6 } from '../src/model/stage/painted/brambleford-guild-hall-6.js';
import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand, nearestGround, paintedRoom } from '../src/model/stage/painted/painted-room.js';
import type { PaintedSpot } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// A Character behind a closed counter (.scratch/painted-rooms/spec.md, "Behind a closed counter"), on the Guild Hall.

const HALL = 'Brambleford Guild Hall';
const KEY = 'brambleford-guild-hall-6';
const JUNE = 'Juniper "June" Verdane';
const NO_OPS = '{"operations":[]}';
const judged = (place: string) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const hall = paintedRoomOf(KEY)!;
const HERS = { col: 4, row: 2 };
const BESIDE = { col: 5.5, row: 2 };
const BEFORE = { col: 4, row: 4.5 };
const IN_COUNTER = { col: 4, row: 3.5 };
const spotsOf = (rows: string[]) => rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));

describe('the ground behind a closed counter', () => {
    const own = hall.standing![0];

    it('comes with the spot of whose it is, on the same half tiles, and none of it is ground', () => {
        expect(own).toMatchObject({ ...HERS, face: 'sw', for: JUNE });
        expect(own.rows).toHaveLength(128);
        expect(own.rows!.every((row) => /^[01]{160}$/.test(row))).toBe(true);
        const behind = spotsOf(own.rows!);
        expect(behind).toEqual(expect.arrayContaining([HERS, BESIDE]));
        expect(behind.filter(({ col, row }) => col > 11 || row >= 3)).toEqual([]);
        expect(behind.filter((spot) => canStand(hall, spot))).toEqual([]);
        expect(hall.standing!.slice(1).some((spot) => 'rows' in spot)).toBe(false);
    });

    it('is for that Character only, whatever the case and spacing of the name', () => {
        const may = (spot: PaintedSpot, name?: string) => canStand(hall, spot, name);
        expect([may(HERS, JUNE), may(BESIDE, ' juniper  "June" verdane')]).toEqual([true, true]);
        expect([may(HERS), may(HERS, 'Nara'), may(IN_COUNTER, JUNE)]).toEqual([false, false, false]);
        expect([may(BEFORE), may(BEFORE, 'Nara'), may(BEFORE, JUNE)]).toEqual([true, true, true]);
        expect(nearestGround(hall, HERS, JUNE)).toEqual(HERS);
        for (const name of [undefined, 'Nara']) expect(may(nearestGround(hall, HERS, name)), String(name)).toBe(true);
    });

    it('is given to nobody by a spot in a wall or a thing, nor by one without a name', () => {
        const [june, ...others] = BRAMBLEFORD_GUILD_HALL_6.standing!;
        const { for: _, ...unnamed } = june;
        for (const wrong of [{ ...june, ...IN_COUNTER }, { ...june, col: 0, row: 0 }, unnamed]) expect(paintedRoom({ ...BRAMBLEFORD_GUILD_HALL_6, standing: [wrong, ...others] }).standing![0]).toEqual(wrong);
    });

    it('is in every Room served that has it, and there every own spot can be stood on', () => {
        for (const key of PAINTED_ROOM_KEYS) {
            const room = paintedRoomOf(key)!;
            for (const one of room.standing ?? []) {
                expect(canStand(room, one, one.for), `${key} ${one.col} ${one.row}`).toBe(true);
                expect('rows' in one, `${key} ${one.for}`).toBe(!canStand(room, one));
            }
        }
    });
});

describe('a closed counter (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    it('serves it, keeps June behind it, and refuses the owner and everybody else there', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom.', opening: `@${JUNE}: Tea first.\n@Nara: Yes.` }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        for (const name of [JUNE, 'Nara']) await t.http.post(`/api/stories/${storyId}/characters`).send({ name, appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const placeId = (await t.http.post(`/api/stories/${storyId}/places`).send({ name: HALL }).expect(201)).body.places[0].id as number;
        await t.http.put(`/api/stories/${storyId}/places/${placeId}/painted-room`).send({ key: KEY }).expect(200);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        t.gateway.scriptText('turn', { text: `@${JUNE}: Tea first.\n@Nara: Yes.`, model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(HALL));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk in.' }).expect(201);
        const url = `/api/stories/${storyId}/chats/${chatId}/rooms/${placeId}`;
        await vi.waitFor(async () => expect((await t.http.get(url)).body.characters).toHaveLength(2), { timeout: 5000, interval: 20 });

        expect((await t.http.get(`/api/painted-rooms/${KEY}`).expect(200)).body.standing[0]).toEqual(hall.standing![0]);
        const read = async () => (await t.http.get(url).expect(200)).body as { owner: PaintedSpot | null; characters: ({ characterId: number; name: string } & PaintedSpot)[] };
        const idOf = Object.fromEntries((await read()).characters.map((one) => [one.name, one.characterId]));
        const [june, nara] = [idOf[JUNE], idOf.Nara];
        const put = (body: object) => t.http.put(`${url}/state`).send(body);

        await put({ owner: BEFORE, characters: [{ characterId: june, ...BESIDE }, { characterId: nara, col: 6, row: 5.5 }] }).expect(200);
        const refused = [{ owner: HERS }, { characters: [{ characterId: nara, ...HERS }] }, { characters: [{ characterId: june, ...IN_COUNTER }] }, { owner: HERS, characters: [{ characterId: june, ...HERS }] }];
        for (const body of refused) expect((await put(body).expect(422)).body.error.code, JSON.stringify(body)).toBe('422.004.149');
        const now = await read();
        expect(now.owner).toEqual(BEFORE);
        expect(now.characters.find((one) => one.characterId === june)).toMatchObject(BESIDE);
        expect(now.characters.find((one) => one.characterId === nara)).toMatchObject({ col: 6, row: 5.5 });

        // Under another name the counter is no longer theirs: the nearest ground, before it.
        await t.http.patch(`/api/stories/${storyId}/characters/${june}`).send({ name: 'Juniper' }).expect(200);
        const moved = (await read()).characters.find((one) => one.characterId === june)!;
        expect(canStand(hall, moved)).toBe(true);
    });
});
