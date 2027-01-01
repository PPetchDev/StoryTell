import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Brambleford Guild Hall and where Characters stand in it (.scratch/painted-rooms/spec.md, "Where Characters stand"). What holds for
// every Room indoors, its texts kept out of prompts and tables too, is in painted-indoors.spec.ts.

const HALL = 'Brambleford Guild Hall';
const KEY = 'brambleford-guild-hall-6';
/** The first one, on live before it: served until no Place has it. */
const FIRST = 'brambleford-guild-hall-1';
const VILLAGE = 'Brambleford';
const JUNE = 'Juniper "June" Verdane';
const NO_OPS = '{"operations":[]}';
const judged = (place: string) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const hall = paintedRoomOf(KEY)!;
const standing = hall.standing!;
const far = (a: { col: number; row: number }, b: { col: number; row: number }) => Math.hypot(a.col - b.col, a.row - b.row);

describe('where Characters stand', () => {
    it('has June behind her closed counter in the Guild Hall, then four good spots for anyone', () => {
        expect(standing).toEqual([
            { col: 4, row: 2, face: 'sw', for: JUNE, rows: expect.any(Array) },
            { col: 6, row: 5.5, face: 'sw' },
            { col: 8, row: 10.5, face: 'nw' },
            { col: 2.5, row: 8.5, face: 'se' },
            { col: 5.5, row: 9, face: 'sw' },
        ]);
        expect(hall.start).toEqual({ col: 3, row: 11, face: 'ne' });
        // Behind it: the wall at her back, the counter before her.
        const counter = hall.things.find((thing) => thing.use === 'counter')!;
        expect(standing[0].row).toBeLessThan(counter.row - counter.h / 2);
    });

    it('is on the ground, clear of the start, the door, one another, and for June of every stop of the townspeople', () => {
        expect(standing.filter((spot) => !canStand(hall, spot, spot.for))).toEqual([]);
        for (const [i, spot] of standing.entries()) {
            for (const other of [hall.start, ...hall.doors.map((door) => door.step), ...standing.slice(0, i)]) expect(far(spot, other), JSON.stringify([spot, other])).toBeGreaterThanOrEqual(1.5);
        }
        expect(Math.min(...hall.townspeople.stops.map((stop) => far(standing[0], stop)))).toBeGreaterThanOrEqual(1.5);
    });

    it('still serves the first Hall as it is on live: June at the end of an open counter, on ground like any other', () => {
        const first = paintedRoomOf(FIRST)!;
        expect(first.standing![0]).toEqual({ col: 3, row: 1.5, face: 'sw', for: JUNE });
        expect(canStand(first, first.standing![0])).toBe(true);
        expect(first.name).toBe(hall.name);
    });
});

describe('who sits in the Mess hall', () => {
    const { tables = [], walkers, sit } = hall.townspeople;

    it('has the twelve on their seats, with the words of the two tables the owner accepted, and five who come, sit and go', () => {
        expect(tables.flatMap(({ key, seats }) => seats.flatMap(({ who }) => (who ? [`${key} ${who}`] : [])))).toEqual([
            ...['beard', 'cook', 'knight', 'hood'].map((who) => `feast ${who}`),
            ...['wizard', 'pirate', 'feather', 'archer'].map((who) => `cards ${who}`),
            ...['shield', 'ginger'].map((who) => `long ${who}`),
            ...['priest', 'blonde'].map((who) => `far ${who}`),
        ]);
        expect(hall.uses.filter(({ key }) => key === 'feast' || key === 'players').map(({ label, line }) => [label, line])).toEqual([
            ['Listen to the story', 'It was this big, says the one with the beard. The knight says nothing. The one in the hood holds up two fingers, quite close together.'],
            ['Watch the game', 'The wizard has a very good hand. You can tell, because he is trying so hard to look sad.'],
        ]);
        expect(sit).toEqual({ from: 30, to: 75 });
        const sitters = walkers.flatMap(({ person, rounds }) => (Object.values(rounds).flat().some((step) => 'stop' in step && step.sit) ? [person] : []));
        expect(sitters.sort()).toEqual(['hob', 'jory', 'mage', 'ranger', 'sword']);
    });

    it('has nobody who sits, and no word of them, under the key of before, whose pictures do not show them', () => {
        const before = paintedRoomOf('brambleford-guild-hall-4')!;
        expect(before.townspeople).not.toHaveProperty('tables');
        expect(before.townspeople).not.toHaveProperty('sit');
        expect(JSON.stringify([before.uses, before.things])).not.toMatch(/"feast"|"players"|The wizard|the beard/);
        expect(before.ground).toEqual(hall.ground);
    });
});

describe('Brambleford Guild Hall (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    async function play(storyId: number, chatId: number, place: string) {
        t.gateway.scriptText('turn', { text: `@${JUNE}: Tea first.`, model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            if ((await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    it('has every field of every painted Room in the API docs', () => {
        const { schemas } = SwaggerModule.createDocument(t.app, new DocumentBuilder().build()).components!;
        const fieldsOf = (name: string) => Object.keys((schemas![name] as { properties: object }).properties);
        const told = fieldsOf('PaintedRoomResponseBodyDTO');
        for (const key of PAINTED_ROOM_KEYS) expect(Object.keys(paintedRoomOf(key)!).filter((field) => !told.includes(field)), key).toEqual([]);
        for (const key of PAINTED_ROOM_KEYS) expect(Object.keys(paintedRoomOf(key)!.townspeople).filter((field) => !fieldsOf('PaintedTownspeopleDTO').includes(field)), key).toEqual([]);
        for (const [name, all] of [['PaintedTableDTO', hall.townspeople.tables!], ['PaintedSeatDTO', hall.townspeople.tables!.flatMap(({ seats }) => seats)]] as const) {
            expect(all.flatMap((one) => Object.keys(one)).filter((field) => !fieldsOf(name).includes(field)), name).toEqual([]);
        }
        expect(fieldsOf('PaintedAtStopDTO')).toEqual(['stop', 'sit', 'act']);
        expect(fieldsOf('PaintedStandingDTO').sort()).toEqual(['col', 'face', 'for', 'row', 'rows']);
    });

    it('takes the place of its grid once that is out, joins Brambleford both ways, and leaves a spot to the web until one is saved', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: `@${JUNE}: Tea first.` }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        for (const name of [JUNE, 'Nara']) await t.http.post(`/api/stories/${storyId}/characters`).send({ name, appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const places = `/api/stories/${storyId}/places`;
        const add = async (name: string) => ((await t.http.post(places).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        const [village, id] = [await add(VILLAGE), await add(HALL)];
        await t.http.put(`${places}/${village}/painted-room`).send({ key: 'brambleford-4' }).expect(200);
        // The grid with one door that it has on live.
        await t.http.put(`${places}/${id}/room`).send({ room: { pieces: [], doors: [{ col: 0, row: 5, w: 1, h: 2, toPlaceId: village }] } }).expect(200);
        expect((await t.http.put(`${places}/${id}/painted-room`).send({ key: KEY }).expect(409)).body.error.code).toBe('409.003.180');
        await t.http.put(`${places}/${id}/room`).send({ room: null }).expect(200);
        await t.http.put(`${places}/${id}/painted-room`).send({ key: KEY }).expect(200);

        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const room = (placeId: number) => `/api/stories/${storyId}/chats/${chatId}/rooms/${placeId}`;
        await play(storyId, chatId, VILLAGE);
        const lane = async () => (await t.http.get(room(village)).expect(200)).body.painted.doors.find((door: { key: string }) => door.key === 'guild-hall');
        expect(await lane()).toEqual({ key: 'guild-hall', toPlaceId: id, open: false });
        await play(storyId, chatId, HALL);
        expect(await lane()).toEqual({ key: 'guild-hall', toPlaceId: id, open: true });
        const { body } = await t.http.get(room(id)).expect(200);
        expect(body.painted).toEqual({ key: KEY, timeOfDay: null, doors: [{ key: 'village', toPlaceId: village, open: true }] });
        // The name the web looks for is the one the answer has.
        const june = body.characters.find((one: { name: string }) => one.name === standing[0].for);
        expect(june).toMatchObject({ col: null, row: null });

        const elsewhere = { characterId: june.characterId, col: 6, row: 5.5 };
        await t.http.put(`${room(id)}/state`).send({ characters: [elsewhere] }).expect(200);
        expect((await t.http.get(room(id)).expect(200)).body.characters.find((one: { name: string }) => one.name === JUNE)).toMatchObject(elsewhere);
    });
});
