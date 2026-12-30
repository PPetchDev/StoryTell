import pg from 'pg';
import { DataSource } from 'typeorm';

import { SESSION_COOKIE, sessionKey, signSession } from '../src/api/auth/session.js';
import { AccountModelService } from '../src/model/account/account.service.js';
import { AccountRole } from '../src/model/account/entities/account.entity.js';
import { ChatRoomCharacterEntity, ChatRoomStateEntity, ChatVisitedPlaceEntity } from '../src/model/room/room.entities.js';
import { StoryPlaceEntity } from '../src/model/stage/stage.entities.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Map step 2b (brief section 11, Haru items 1 to 6): a Place's room, laid out by the author, and
// entered in a Chat only when the Place is open: the Chat's Place now, or one it has been at.

const NO_OPS = '{"operations":[]}';

interface Room {
    pieces: { piece: string; col: number; row: number; w: number; h: number }[];
    doors: { col: number; row: number; w: number; h: number; toPlaceId: number }[];
}

const judged = (place: string | null) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

describe('Rooms of Places (HTTP)', () => {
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
    const rooms = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}/rooms`;

    async function createStory(names: string[]): Promise<{ storyId: number; naraId: number; ids: number[] }> {
        const created = await t.http.post('/api/stories').send({ title: 'The Moonwood' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A silver forest where a fox spirit is reborn.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        const nara = await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall, dark hair.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        let ids: number[] = [];
        for (const name of names) ids = ((await t.http.post(places(storyId)).send({ name }).expect(201)).body.places as { id: number }[]).map((place) => place.id);
        return { storyId, naraId: (nara.body.characters as { id: number; name: string }[]).find((one) => one.name === 'Nara')!.id, ids };
    }

    async function settled(storyId: number, chatId: number) {
        for (let tries = 0; tries < 250; tries++) {
            const chat = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body;
            if (chat.messages.at(-1).judge?.status !== 'pending') return chat;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    /** One turn whose Judge sets the Chat's Place to `place` (null: no change). */
    async function play(storyId: number, chatId: number, place: string | null, reply = '@Nara: Come along.', said = 'We walk on.') {
        t.gateway.scriptText('turn', { text: reply, model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: said }).expect(201);
        return settled(storyId, chatId);
    }

    const open = async (storyId: number, chatId: number) => (await t.http.get(rooms(storyId, chatId)).expect(200)).body as { currentPlaceId: number | null; places: { id: number; open: boolean }[] };

    // A room with a door to `to`: a bench and a carpet, the door on the top edge.
    const roomTo = (to: number): Room => ({
        pieces: [
            { piece: 'bench', col: 3, row: 6, w: 2, h: 1 },
            { piece: 'carpet-runner', col: 7, row: 2, w: 1, h: 3 },
        ],
        doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: to }],
    });

    describe("a Place's room, laid out by the author", () => {
        it('starts empty, saves and answers the room as sent, and clears with null', async () => {
            const { storyId, ids: [gate, street] } = await createStory(["Lunareth's forest gate", 'Lunareth market street']);
            expect((await t.http.get(`${places(storyId)}/${gate}/room`).expect(200)).body).toEqual({ placeId: gate, room: null });

            const saved = await t.http.put(`${places(storyId)}/${gate}/room`).send({ room: roomTo(street) }).expect(200);
            expect(saved.body).toEqual({ placeId: gate, room: roomTo(street) });
            expect((await t.http.get(`${places(storyId)}/${gate}/room`).expect(200)).body).toEqual({ placeId: gate, room: roomTo(street) });
            // The Places list is as it was: the room is read on its own route.
            const listed = (await t.http.get(places(storyId)).expect(200)).body.places as Record<string, unknown>[];
            expect(listed.every((place) => !('room' in place))).toBe(true);

            await t.http.put(`${places(storyId)}/${gate}/room`).send({ room: null }).expect(200, { placeId: gate, room: null });
            expect((await t.http.get(`${places(storyId)}/${gate}/room`).expect(200)).body.room).toBeNull();
        });

        it.each([
            ['no room key', {}],
            ['a room that is not an object', { room: 'a hall' }],
            ['a piece not in the set', { room: { pieces: [{ piece: 'sofa', col: 3, row: 3, w: 2, h: 1 }], doors: [] } }],
            ['a column off the grid', { room: { pieces: [{ piece: 'chair', col: 15, row: 3, w: 1, h: 1 }], doors: [] } }],
            ['a fractional row', { room: { pieces: [{ piece: 'chair', col: 3, row: 2.5, w: 1, h: 1 }], doors: [] } }],
            ['31 pieces', { room: { pieces: Array.from({ length: 31 }, () => ({ piece: 'chair', col: 3, row: 3, w: 1, h: 1 })), doors: [] } }],
            ['a door of size 3', { room: { pieces: [], doors: [{ col: 6, row: 0, w: 3, h: 1, toPlaceId: 1 }] } }],
            ['no doors list', { room: { pieces: [] } }],
        ])('refuses %s with a 400 and keeps the room', async (_, body) => {
            const { storyId, ids: [gate, street] } = await createStory(['Gate', 'Street']);
            await t.http.put(`${places(storyId)}/${gate}/room`).send({ room: roomTo(street) }).expect(200);
            await t.http.put(`${places(storyId)}/${gate}/room`).send(body).expect(400);
            expect((await t.http.get(`${places(storyId)}/${gate}/room`).expect(200)).body.room).toEqual(roomTo(street));
        });

        it('refuses a broken layout rule, a door to its own Place and two doors to one Place with a 422, a Place outside the Story with a 404', async () => {
            const { storyId, ids: [gate, street, wood] } = await createStory(['Gate', 'Street', 'Wood']);
            const other = await createStory(['Elsewhere']);
            const put = (placeId: number, room: Room) => t.http.put(`${places(storyId)}/${placeId}/room`).send({ room });

            const corner = await put(gate, { pieces: [], doors: [{ col: 0, row: 0, w: 2, h: 1, toPlaceId: street }] }).expect(422);
            expect(corner.body.error.code).toBe('422.003.175');
            expect(corner.body.error.message).toContain('is in a corner');
            const onDoorstep = await put(gate, { pieces: [{ piece: 'chair', col: 6, row: 1, w: 1, h: 1 }], doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: street }] }).expect(422);
            expect(onDoorstep.body.error.message).toContain("doorstep");
            const self = await put(gate, roomTo(gate)).expect(422);
            expect(self.body.error.message).toContain('a door leads to its own Place');
            const twice = await put(gate, { pieces: [], doors: [{ col: 2, row: 0, w: 2, h: 1, toPlaceId: street }, { col: 6, row: 17, w: 2, h: 1, toPlaceId: street }] }).expect(422);
            expect(twice.body.error.message).toContain('two doors lead to the same Place');

            expect((await put(gate, roomTo(other.ids[0])).expect(404)).body.error.code).toBe('404.003.160');
            expect((await put(gate, roomTo(999_999)).expect(404)).body.error.code).toBe('404.003.160');
            expect((await t.http.put(`${places(storyId)}/${other.ids[0]}/room`).send({ room: roomTo(street) }).expect(404)).body.error.code).toBe('404.003.160');
            await t.http.get(`${places(storyId)}/${other.ids[0]}/room`).expect(404);
            await t.http.get(`${places(999_999)}/${gate}/room`).expect(404);
            // Nothing was saved by any of them.
            expect((await t.http.get(`${places(storyId)}/${gate}/room`).expect(200)).body.room).toBeNull();
            await put(gate, roomTo(wood)).expect(200);
        });

        it("deleting a Place takes the doors to it out of the other rooms, which stay valid", async () => {
            const { storyId, ids: [gate, street, wood] } = await createStory(['Gate', 'Street', 'Wood']);
            const both: Room = { pieces: roomTo(street).pieces, doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: street }, { col: 6, row: 17, w: 2, h: 1, toPlaceId: wood }] };
            await t.http.put(`${places(storyId)}/${gate}/room`).send({ room: both }).expect(200);
            await t.http.delete(`${places(storyId)}/${wood}`).expect(200);
            expect((await t.http.get(`${places(storyId)}/${gate}/room`).expect(200)).body.room).toEqual(roomTo(street));
        });
    });

    describe('which Places are open to a Chat', () => {
        it('opens the Place the Chat is at and every one it has been at; a name that matches no Place opens nothing', async () => {
            const { storyId, ids: [gate, street, wood] } = await createStory(["Lunareth's forest gate", 'Lunareth market street', 'The Moonwood']);
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            expect(await open(storyId, chatId)).toEqual({
                currentPlaceId: null,
                places: [
                    { id: gate, open: false },
                    { id: street, open: false },
                    { id: wood, open: false },
                ],
            });
            const closed = await t.http.get(`${rooms(storyId, chatId)}/${gate}`).expect(403);
            expect(closed.body.error.code).toBe('403.004.143');

            // The Judge's name in any case or spacing is the Place.
            await play(storyId, chatId, "lunareth's   FOREST gate");
            expect(await open(storyId, chatId)).toEqual({
                currentPlaceId: gate,
                places: [
                    { id: gate, open: true },
                    { id: street, open: false },
                    { id: wood, open: false },
                ],
            });

            await play(storyId, chatId, 'Lunareth market street');
            expect((await open(storyId, chatId)).places.filter((place) => place.open).map((place) => place.id)).toEqual([gate, street]);

            // Somewhere that is not a Place: nothing new opens, and the Chat is at no Place.
            await play(storyId, chatId, 'a dark alley');
            const after = await open(storyId, chatId);
            expect(after.currentPlaceId).toBeNull();
            expect(after.places.filter((place) => place.open).map((place) => place.id)).toEqual([gate, street]);
            await t.http.get(`${rooms(storyId, chatId)}/${wood}`).expect(403);
            await t.http.put(`${rooms(storyId, chatId)}/${wood}/state`).send({ owner: { col: 3, row: 3 } }).expect(403);
        });

        it('keeps a Place open when the Message that went there is taken back, and Reset Chat closes them all', async () => {
            const { storyId, ids: [gate, street] } = await createStory(['Gate', 'Street']);
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            await play(storyId, chatId, 'Gate');
            const there = await play(storyId, chatId, 'Street');
            expect((await open(storyId, chatId)).currentPlaceId).toBe(street);

            // Regenerate takes the reply back; this time the Judge moves nowhere.
            t.gateway.scriptText('turn', { text: '@Nara: Let us stay.', model: 'glm-5.3' });
            t.gateway.scriptText('judge', judged(null));
            t.gateway.scriptText('memory_extraction', NO_OPS);
            await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages/${there.messages.at(-1).id}/regenerate`).expect(200);
            const back = await settled(storyId, chatId);
            expect(back.place).toBe('Gate');
            expect(await open(storyId, chatId)).toEqual({ currentPlaceId: gate, places: [{ id: gate, open: true }, { id: street, open: true }] });
            await t.http.get(`${rooms(storyId, chatId)}/${street}`).expect(200);

            await t.http.post(`/api/stories/${storyId}/chats/${chatId}/reset`).expect(200);
            expect(await open(storyId, chatId)).toEqual({ currentPlaceId: null, places: [{ id: gate, open: false }, { id: street, open: false }] });
        });

        it('answers a 404 before a 403: another Story, a missing Chat or a missing Place', async () => {
            const { storyId, ids: [gate] } = await createStory(['Gate']);
            const other = await createStory(['Elsewhere']);
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            expect((await t.http.get(rooms(other.storyId, chatId)).expect(404)).body.error.code).toBe('404.004.001');
            expect((await t.http.get(`${rooms(other.storyId, chatId)}/${gate}`).expect(404)).body.error.code).toBe('404.004.001');
            expect((await t.http.get(`${rooms(storyId, 999_999)}/${gate}`).expect(404)).body.error.code).toBe('404.004.001');
            expect((await t.http.get(`${rooms(storyId, chatId)}/${other.ids[0]}`).expect(404)).body.error.code).toBe('404.003.160');
            expect((await t.http.put(`${rooms(storyId, chatId)}/${other.ids[0]}/state`).send({}).expect(404)).body.error.code).toBe('404.003.160');
            await t.http.get(rooms(999_999, chatId)).expect(404);
        });
    });

    describe('where people stand in a room', () => {
        it("saves and answers the owner's and Characters' spots, and changes nothing of the Chat", async () => {
            const { storyId, naraId, ids: [gate, street] } = await createStory(['Gate', 'Street']);
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            await t.http.put(`${places(storyId)}/${gate}/room`).send({ room: roomTo(street) }).expect(200);
            await play(storyId, chatId, 'Street');
            await play(storyId, chatId, 'Gate');

            const fresh = (await t.http.get(`${rooms(storyId, chatId)}/${gate}`).expect(200)).body;
            expect(fresh).toEqual({
                place: { id: gate, name: 'Gate', floor: null, x: null, y: null },
                room: roomTo(street),
                currentPlaceId: gate,
                owner: null,
                characters: [{ characterId: naraId, name: 'Nara', col: null, row: null }],
            });

            const before = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body;
            const saved = (await t.http.put(`${rooms(storyId, chatId)}/${gate}/state`).send({ owner: { col: 7, row: 1 }, characters: [{ characterId: naraId, col: 10, row: 9 }] }).expect(200)).body;
            expect(saved).toEqual({ ...fresh, owner: { col: 7, row: 1 }, characters: [{ characterId: naraId, name: 'Nara', col: 10, row: 9 }] });
            expect((await t.http.get(`${rooms(storyId, chatId)}/${gate}`).expect(200)).body).toEqual(saved);

            // Left out keeps; null clears the owner; an unlisted Character keeps their spot.
            await t.http.put(`${rooms(storyId, chatId)}/${gate}/state`).send({}).expect(200, saved);
            const cleared = (await t.http.put(`${rooms(storyId, chatId)}/${gate}/state`).send({ owner: null }).expect(200)).body;
            expect(cleared.owner).toBeNull();
            expect(cleared.characters).toEqual(saved.characters);

            // A Place the Chat has been at but is not at now: the owner's spot, and nobody here.
            await t.http.put(`${rooms(storyId, chatId)}/${street}/state`).send({ owner: { col: 2, row: 2 }, characters: [{ characterId: naraId, col: 3, row: 3 }] }).expect(200);
            const away = (await t.http.get(`${rooms(storyId, chatId)}/${street}`).expect(200)).body;
            expect(away).toMatchObject({ room: null, currentPlaceId: gate, owner: { col: 2, row: 2 }, characters: [] });

            // The Chat itself (its Place, Messages, Memories, everything it answers) is as it was.
            const after = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body;
            expect(after).toEqual(before);
            expect(t.gateway.textCalls('turn')).toHaveLength(2);
        });

        it('lists only the Characters who speak in or are named by the newest reply, never the rest of the cast', async () => {
            const { storyId, naraId, ids: [gate] } = await createStory(['Gate']);
            const add = async (name: string) =>
                (await t.http.post(`/api/stories/${storyId}/characters`).send({ name, appearance: 'Short.', personality: 'Quiet.', voice: 'Soft.' }).expect(201)).body.characters.find((one: { name: string }) => one.name === name).id as number;
            const kai = await add('Kai');
            await add('Mira');
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            await t.http.patch(`/api/stories/${storyId}/chats/${chatId}`).send({ hideUnmet: false }).expect(200);
            const here = async () => ((await t.http.get(`${rooms(storyId, chatId)}/${gate}`).expect(200)).body.characters as { characterId: number }[]).map((one) => one.characterId);

            // Nara speaks and Kai is named; Mira is neither, though the Chat shows the whole cast.
            await play(storyId, chatId, 'Gate', 'Kai waits by the lantern.\n\n@Nara: Come along.');
            expect(await here()).toEqual([naraId, kai]);
            // Only Kai in the newest reply: Nara has left the scene. A name in the user's own text puts no one there.
            await play(storyId, chatId, null, '@Kai: She went home.', 'Where did Nara and Mira go?');
            expect(await here()).toEqual([kai]);
            // Nobody of the cast in the newest reply: nobody is listed, not everybody.
            await play(storyId, chatId, null, 'The wind moves through the gate.');
            expect(await here()).toEqual([]);
        });

        it('leaves out an unmet Character not in the newest reply, whether the Chat hides the unmet or shows the whole cast', async () => {
            const { storyId, naraId, ids: [gate] } = await createStory(['Gate']);
            const kai = (await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Kai', appearance: 'Short.', personality: 'Quiet.', voice: 'Soft.' }).expect(201)).body.characters.find((one: { name: string }) => one.name === 'Kai').id as number;
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            await play(storyId, chatId, 'Gate');
            const here = async () => ((await t.http.get(`${rooms(storyId, chatId)}/${gate}`).expect(200)).body.characters as { characterId: number }[]).map((one) => one.characterId);
            // New Chats hide the unmet: Nara spoke; Kai has not been met and is not in the reply.
            expect(await here()).toEqual([naraId]);
            await t.http.patch(`/api/stories/${storyId}/chats/${chatId}`).send({ hideUnmet: false }).expect(200);
            expect(await here()).toEqual([naraId]);
            expect(kai).toBeGreaterThan(0);
        });

        it('refuses a spot off the grid or a Character twice with a 400, and a Character outside the Story with a 404; nothing is saved', async () => {
            const { storyId, naraId, ids: [gate] } = await createStory(['Gate']);
            const other = await createStory([]);
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            await play(storyId, chatId, 'Gate');
            const put = (body: object) => t.http.put(`${rooms(storyId, chatId)}/${gate}/state`).send(body);
            await put({ owner: { col: 15, row: 0 } }).expect(400);
            await put({ owner: { col: 0, row: 18 } }).expect(400);
            await put({ owner: { col: -1, row: 0 } }).expect(400);
            await put({ characters: [{ characterId: naraId, col: 1, row: 1 }, { characterId: naraId, col: 2, row: 2 }] }).expect(400);
            const outside = await put({ owner: { col: 1, row: 1 }, characters: [{ characterId: other.naraId, col: 1, row: 1 }] }).expect(404);
            expect(outside.body.error.code).toBe('404.003.002');
            const room = (await t.http.get(`${rooms(storyId, chatId)}/${gate}`).expect(200)).body;
            expect(room.owner).toBeNull();
            expect(room.characters).toEqual([{ characterId: naraId, name: 'Nara', col: null, row: null }]);
        });
    });

    describe('storage', () => {
        async function counts(chatId: number) {
            const client = new pg.Client({ connectionString: t.databaseUrl });
            await client.connect();
            try {
                const one = async (table: string) => Number((await client.query(`SELECT count(*) AS n FROM "${table}" WHERE "chat_id" = $1`, [chatId])).rows[0].n);
                return { visited: await one('chat_visited_place'), state: await one('chat_room_state'), characters: await one('chat_room_character') };
            } finally {
                await client.end();
            }
        }

        it("goes with the Place, the Character and the Chat", async () => {
            const { storyId, naraId, ids: [gate, street] } = await createStory(['Gate', 'Street']);
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            await play(storyId, chatId, 'Street');
            await play(storyId, chatId, 'Gate');
            await t.http.put(`${rooms(storyId, chatId)}/${street}/state`).send({ owner: { col: 1, row: 1 }, characters: [{ characterId: naraId, col: 2, row: 2 }] }).expect(200);
            await t.http.put(`${rooms(storyId, chatId)}/${gate}/state`).send({ owner: { col: 1, row: 1 }, characters: [{ characterId: naraId, col: 2, row: 2 }] }).expect(200);
            expect(await counts(chatId)).toEqual({ visited: 2, state: 2, characters: 2 });

            await t.http.delete(`${places(storyId)}/${street}`).expect(200);
            expect(await counts(chatId)).toEqual({ visited: 1, state: 1, characters: 1 });
            await t.http.delete(`/api/stories/${storyId}/characters/${naraId}`).expect((response) => expect(response.status).toBeLessThan(300));
            expect(await counts(chatId)).toEqual({ visited: 1, state: 1, characters: 0 });
            await t.http.delete(`/api/stories/${storyId}/chats/${chatId}`).expect((response) => expect(response.status).toBeLessThan(300));
            expect(await counts(chatId)).toEqual({ visited: 0, state: 0, characters: 0 });
        });

        it.each([ChatVisitedPlaceEntity, ChatRoomStateEntity, ChatRoomCharacterEntity, StoryPlaceEntity])('migrates every column %o declares, with its nullability', async (entity) => {
            const metadata = t.app.get(DataSource).getMetadata(entity);
            const client = new pg.Client({ connectionString: t.databaseUrl });
            await client.connect();
            const { rows } = await client.query<{ column_name: string; is_nullable: 'YES' | 'NO' }>(
                `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
                [metadata.tableName],
            );
            await client.end();
            const migrated = new Map(rows.map((row) => [row.column_name, row]));
            for (const column of metadata.columns) {
                expect(migrated.get(column.databaseName), column.databaseName).toBeDefined();
                expect(migrated.get(column.databaseName)!.is_nullable, column.databaseName).toBe(column.isNullable ? 'YES' : 'NO');
            }
        });

        // Last in the file: it takes the migration down and up again under the running app.
        it('migrates down and up again, opening the Places each Chat is or was at by its records', async () => {
            const { storyId, ids: [gate, street, wood] } = await createStory(['Gate', 'Street', 'Wood']);
            const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
            await play(storyId, chatId, 'Street');
            await play(storyId, chatId, 'the GATE  ');
            await play(storyId, chatId, 'a dark alley');

            const dataSource = createDataSource(t.databaseUrl);
            await dataSource.initialize();
            try {
                // PaintedRooms, Signature, IntroducedAs, Introductions, StageWeather, ExpressionFrames, MessageRevision, QuietMessage, StoryCompany, BondStretch, LooseEnds, PeopleMet and MapTerrain follow ChatRooms, so they come down first, in that order.
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                const terrain: unknown[] = await dataSource.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'story_map_terrain'`);
                expect(terrain).toEqual([]);
                await dataSource.undoLastMigration({ transaction: 'all' });
                const gone: { name: string }[] = await dataSource.query(`SELECT table_name AS name FROM information_schema.tables WHERE table_name IN ('chat_visited_place', 'chat_room_state', 'chat_room_character')`);
                expect(gone).toEqual([]);
                const column: unknown[] = await dataSource.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'story_place' AND column_name = 'room'`);
                expect(column).toEqual([]);
                expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual([
                    'ChatRooms1764720000000',
                    'MapTerrain1764730000000',
                    'PeopleMet1764740000000',
                    'LooseEnds1764750000000',
                    'BondStretch1764760000000',
                    'StoryCompany1764770000000',
                    'QuietMessage1764780000000',
                    'MessageRevision1764790000000',
                    'ExpressionFrames1764800000000',
                    'StageWeather1764810000000',
                    'Introductions1764820000000',
                    'IntroducedAs1764830000000',
                    'Signature1764840000000',
                    'PaintedRooms1764850000000',
                    'PlacesInside1764860000000',
                    'PaintedMap1764870000000',
                ]);
            } finally {
                await dataSource.destroy();
            }
            // "the GATE" is not the Place's name, so only the Street's record opens it.
            expect((await open(storyId, chatId)).places).toEqual([{ id: gate, open: false }, { id: street, open: true }, { id: wood, open: false }]);
        });
    });
});

describe('Rooms of Places: another Account', () => {
    const SECRET = 'x'.repeat(40);
    const DAY = 24 * 60 * 60 * 1000;
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp({ loginPassword: 'lantern-keeper-1890', sessionSecret: SECRET });
    });

    afterAll(async () => {
        await t.close();
    });

    it("answers a 404 for another Account's Story, Chat and Place", async () => {
        const accounts = t.app.get(AccountModelService);
        const member = await accounts.save({ email: 'rin@example.com', role: AccountRole.Member, monthlyCapUsd: 5 });
        const cookie = (id: number) => `${SESSION_COOKIE}=${signSession(sessionKey(SECRET), id, Date.now() + 60 * DAY)}`;
        const owner = cookie(accounts.owner.id);
        const rin = cookie(member.id);

        const storyId = (await t.http.post('/api/stories').set('Cookie', owner).send({ title: 'Owner Tale' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).set('Cookie', owner).send({ setting: 'A lighthouse.', opening: '@Mira: Boots off.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).set('Cookie', owner).send({ name: 'Ash', description: 'The keeper.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).set('Cookie', owner).send({ name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short.' }).expect(201);
        const placeId = (await t.http.post(`/api/stories/${storyId}/places`).set('Cookie', owner).send({ name: 'Lamp room' }).expect(201)).body.places[0].id as number;
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).set('Cookie', owner).expect(201)).body.id as number;
        await t.http.get(`/api/stories/${storyId}/places/${placeId}/room`).set('Cookie', owner).expect(200);
        await t.http.get(`/api/stories/${storyId}/chats/${chatId}/rooms`).set('Cookie', owner).expect(200);

        await t.http.get(`/api/stories/${storyId}/places/${placeId}/room`).set('Cookie', rin).expect(404);
        await t.http.put(`/api/stories/${storyId}/places/${placeId}/room`).set('Cookie', rin).send({ room: null }).expect(404);
        await t.http.get(`/api/stories/${storyId}/chats/${chatId}/rooms`).set('Cookie', rin).expect(404);
        await t.http.get(`/api/stories/${storyId}/chats/${chatId}/rooms/${placeId}`).set('Cookie', rin).expect(404);
        await t.http.put(`/api/stories/${storyId}/chats/${chatId}/rooms/${placeId}/state`).set('Cookie', rin).send({ owner: null }).expect(404);
    });
});
