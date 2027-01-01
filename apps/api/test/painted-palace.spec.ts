import { readFileSync } from 'node:fs';

import { paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// The Opal Palace, and The Royal Archives behind its side door (.scratch/painted-rooms/spec.md, "opal-palace-3" and "royal-archives-2").
// What holds for every Room indoors, its texts kept out of prompts and tables too, is in painted-indoors.spec.ts.

const PALACE = 'The Opal Palace';
const KEY = 'opal-palace-3';
const CITY = 'Valcrest';
const ARCHIVES = 'The Royal Archives';
const AURELIE = 'Lady Aurelie Vellacourt';
const NO_OPS = '{"operations":[]}';
const judged = (place: string) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const palace = paintedRoomOf(KEY)!;
const standing = palace.standing!;
const archives = paintedRoomOf('royal-archives-2')!;
const BOTH = [palace, archives] as const;
const far = (a: { col: number; row: number }, b: { col: number; row: number }) => Math.hypot(a.col - b.col, a.row - b.row);
const picturesOf = (key: string) => Object.keys((JSON.parse(readFileSync(new URL(`../../web/public/room/painted/${key}/things-4.json`, import.meta.url), 'utf8')) as { rects: object }).rects);

it('is the palace and the archives the owner accepted, not those before them', () => {
    for (const refused of ['opal-palace-1', 'opal-palace-2', 'royal-archives-1']) expect(paintedRoomOf(refused)).toBeNull();
    expect(palace.start).toEqual({ col: 8, row: 10, face: 'ne' });
});

describe('where Characters stand', () => {
    it('has Aurelie by the door down to her archives, then three good spots for anyone', () => {
        expect(standing).toEqual([
            { col: 3.5, row: 8, face: 'se', for: AURELIE },
            { col: 13.5, row: 10, face: 'nw' },
            { col: 19.5, row: 15, face: 'ne' },
            { col: 27, row: 9, face: 'sw' },
        ]);
    });

    it('has her beside her chair in the archives, then three good spots, none in the strongroom', () => {
        expect(archives.standing).toEqual([
            { col: 14.5, row: 3, face: 'sw', for: AURELIE },
            { col: 9.5, row: 6.5, face: 'se' },
            { col: 14, row: 17, face: 'nw' },
            { col: 29.5, row: 12.5, face: 'sw' },
        ]);
        for (const [col, row] of [[25, 2], [30, 6], [30, 10.5], [35, 10]]) expect(canStand(archives, { col, row }, AURELIE), `${col} ${row}`).toBe(false);
    });

    it.each(BOTH.map((room) => [room.key, room] as const))('is on the ground, clear of the start, the doors, one another, and for Aurelie of every stop of the townspeople: %s', (_, room) => {
        const spots = room.standing!;
        expect(spots.filter((spot) => !canStand(room, spot))).toEqual([]);
        for (const [i, spot] of spots.entries()) {
            for (const other of [room.start, ...room.doors.map((door) => door.step), ...spots.slice(0, i)]) expect(far(spot, other), JSON.stringify([spot, other])).toBeGreaterThanOrEqual(1.5);
        }
        expect(Math.min(...room.townspeople.stops.map((stop) => far(spots[0], stop)))).toBeGreaterThanOrEqual(1.5);
    });
});

describe('who walks there', () => {
    it('is only who has pictures to walk with, the older ones or those of eight ways', () => {
        expect(BOTH.map((room) => room.townspeople.walkers.length)).toEqual([8, 5]);
        for (const { key, townspeople } of BOTH) for (const { person, look = person } of townspeople.walkers) expect((townspeople.sheets ?? {})[look] !== undefined || picturesOf(key).some((name) => name === `${look}_0` || name === `${look}_stand_se`), look).toBe(true);
    });

    it('does at a stop only what there are pictures of that way, or mirrored; the courtier bows before the throne', () => {
        const asked = palace.townspeople.walkers.flatMap(({ person, look, rounds }) => Object.values(rounds).flat().flatMap((step) => ('stop' in step && step.act ? [{ who: look ?? person, stop: step.stop, act: step.act }] : [])));
        expect(asked).toContainEqual({ who: 'courtier', stop: 'bow', act: 'bow' });
        const mirror: Record<string, string> = { se: 'sw', sw: 'se', ne: 'nw', nw: 'ne' };
        for (const { who, stop, act } of asked) {
            if (palace.townspeople.sheets?.[who]) continue; // The kit's checker looks into a picture of their own.
            const { face } = palace.townspeople.stops.find((one) => one.key === stop)!;
            expect(picturesOf(KEY).some((name) => [face, mirror[face]].some((way) => name === `${who}_${act}_${way}_0`)), `${who} ${act} ${face}`).toBe(true);
        }
    });
});

describe('The Opal Palace (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    async function play(storyId: number, chatId: number, place: string) {
        t.gateway.scriptText('turn', { text: `@${AURELIE}: Mind the step.`, model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            if ((await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    it('joins Valcrest and the Archives both ways; the side door is closed until the story has been down there', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: `@${AURELIE}: Mind the step.` }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: AURELIE, appearance: 'Tall.', personality: 'Quiet.', voice: 'Low.' }).expect(201);
        const places = `/api/stories/${storyId}/places`;
        const add = async (name: string) => ((await t.http.post(places).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        const [city, id, below] = [await add(CITY), await add(PALACE), await add(ARCHIVES)];
        await t.http.put(`${places}/${city}/painted-room`).send({ key: 'valcrest-2' }).expect(200);
        // The grid with one door that it has on live.
        const oneDoor = (toPlaceId: number) => ({ pieces: [], doors: [{ col: 6, row: 17, w: 2, h: 1, toPlaceId }] });
        await t.http.put(`${places}/${id}/room`).send({ room: oneDoor(city) }).expect(200);
        await t.http.put(`${places}/${id}/room`).send({ room: null }).expect(200);
        await t.http.put(`${places}/${id}/painted-room`).send({ key: KEY }).expect(200);
        await t.http.put(`${places}/${below}/painted-room`).send({ key: 'royal-archives-2' }).expect(200);

        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const room = (placeId: number) => `/api/stories/${storyId}/chats/${chatId}/rooms/${placeId}`;
        const get = async (placeId: number) => (await t.http.get(room(placeId)).expect(200)).body;
        const street = async () => (await get(city)).painted.doors.find((door: { key: string }) => door.key === 'north-street');
        await play(storyId, chatId, CITY);
        expect(await street()).toEqual({ key: 'north-street', toPlaceId: id, open: false });
        await play(storyId, chatId, PALACE);
        expect(await street()).toEqual({ key: 'north-street', toPlaceId: id, open: true });
        const body = await get(id);
        const doors = (open: boolean) => [{ key: 'valcrest', toPlaceId: city, open: true }, { key: 'archives', toPlaceId: below, open }];
        expect(body.painted).toEqual({ key: KEY, timeOfDay: null, doors: doors(false) });
        expect(body.characters).toEqual([{ characterId: expect.any(Number), name: standing[0].for, col: null, row: null }]);
        expect(palace.doors.find((door) => door.key === 'archives')!.closedLine).toMatch(/The door is locked, politely\.$/);
        expect((await t.http.get(room(below)).expect(403)).body.error.code).toBe('403.004.143');

        await play(storyId, chatId, ARCHIVES);
        expect((await get(id)).painted.doors).toEqual(doors(true));
        const under = await get(below);
        expect(under.painted).toEqual({ key: 'royal-archives-2', timeOfDay: null, doors: [{ key: 'palace', toPlaceId: id, open: true }] });
        expect(under.characters).toEqual([{ characterId: expect.any(Number), name: AURELIE, col: null, row: null }]);

        const save = (owner: object) => t.http.put(`${room(id)}/state`).send({ owner });
        for (const { step } of palace.doors) expect((await save({ col: step.col, row: step.row }).expect(200)).body.owner).toEqual({ col: step.col, row: step.row });
        // Nobody of the public sits on the throne.
        expect((await save({ col: 8.5, row: 3 }).expect(422)).body.error.code).toBe('422.004.149');
    });
});
