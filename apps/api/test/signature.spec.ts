import pg from 'pg';
import { DataSource } from 'typeorm';

import { ProviderOutageError } from '../src/errors/model-gateway.errors.js';
import { mapCard } from '../src/manager/character-card/card-mapping.js';
import { readCardJson } from '../src/manager/character-card/card-reader.js';
import { spokenExcerpt } from '../src/manager/excerpt.js';
import type { ChatDetail } from '../src/manager/chat/chat.service.js';
import type { LatestChat, StoryDetail } from '../src/manager/story/story.service.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { pngImage, v2Card } from './harness/card-files.js';
import { judgement, readChat, settledChat, stageChat, stageStory } from './harness/stage-chat.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/ink-look/issues/01-signature-and-last-line-api.md: a Character's Signature, and what Home shows of a Story's
// latest Chat. 03-signature-of-the-player-api.md: the player's own, on the Role and the Persona. That no prompt holds a
// Signature is in introductions.spec.ts.

describe('Signature and the last line (HTTP)', () => {
    let t: TestApp;
    let db: DataSource;

    beforeAll(async () => {
        t = await startTestApp();
        db = t.app.get(DataSource);
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    const latest = async (storyId: number) =>
        ((await t.http.get('/api/stories').expect(200)).body.stories as { id: number; latestChat: LatestChat | null }[]).find((story) => story.id === storyId)!.latestChat!;
    const said = async (storyId: number) => (await latest(storyId)).lastLine?.text ?? null;
    const change = (storyId: number, characterId: number, fields: object) => t.http.patch(`/api/stories/${storyId}/characters/${characterId}`).send(fields);
    const cutOut = (characterId: number, file: string) =>
        db.query(`INSERT INTO "reference_cutout" ("character_id", "image_path", "cut_from") SELECT "id", $2, "reference_image_path" FROM "character" WHERE "id" = $1`, [characterId, file]);
    const play = async (storyId: number, chatId: number, reply: string, judge = judgement()) => {
        t.gateway.scriptText('turn', reply);
        t.gateway.scriptText('judge', judge);
        t.gateway.scriptText('memory_extraction', '{"operations":[]}');
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: '"Kai," I say.' }).expect(201);
        return settledChat(t, storyId, chatId);
    };
    const quietChat = async (storyId: number, dressStage = false) => {
        const chatId = await stageChat(t, storyId, dressStage);
        await t.http.patch(`/api/stories/${storyId}/chats/${chatId}`).send({ characterThoughts: false, autoDiary: false, checkReplies: false, charactersLive: false }).expect(200);
        return chatId;
    };

    describe('Signature', () => {
        it('is null until written, left by other saves, half by half, and cleared by null', async () => {
            const { storyId, ids } = await stageStory(t);
            const nara = async () => {
                const { signatureColour, signaturePiece } = ((await t.http.get(`/api/stories/${storyId}`).expect(200)).body as StoryDetail).characters[0];
                return [signatureColour, signaturePiece];
            };
            expect(await nara()).toEqual([null, null]);
            await change(storyId, ids.Nara, { signatureColour: 8, signaturePiece: 'witch-hat' }).expect(200);
            await change(storyId, ids.Nara, { voice: 'Lower.' }).expect(200);
            expect(await nara()).toEqual([8, 'witch-hat']);
            for (const signatureColour of [0, 9, 1.5, '3', true]) await change(storyId, ids.Nara, { signatureColour }).expect(400);
            for (const signaturePiece of ['', 'Witch Hat', '../hat', '-hat', 'x'.repeat(41), 5]) await change(storyId, ids.Nara, { signaturePiece }).expect(400);
            expect(await nara()).toEqual([8, 'witch-hat']);
            await change(storyId, ids.Nara, { signaturePiece: null }).expect(200);
            expect(await nara()).toEqual([8, null]);
            await change(storyId, ids.Nara, { signatureColour: null, signaturePiece: 'a-piece-from-later' }).expect(200);
            expect(await nara()).toEqual([null, 'a-piece-from-later']);

            const { body } = await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Kai', signatureColour: 2, signaturePiece: 'quill' }).expect(201);
            expect((body as StoryDetail).characters[1]).toMatchObject({ signatureColour: 2, signaturePiece: 'quill' });
        });

        it('goes along with a Duplicate, and with a Character card out and in', async () => {
            const { storyId, ids } = await stageStory(t);
            await change(storyId, ids.Nara, { signatureColour: 5, signaturePiece: 'fox-tail' }).expect(200);
            const copy = (await t.http.post(`/api/stories/${storyId}/duplicate`).expect(201)).body as StoryDetail;
            expect(copy.characters[0]).toMatchObject({ signatureColour: 5, signaturePiece: 'fox-tail' });

            const card = await t.http
                .post(`/api/stories/${storyId}/characters/${ids.Nara}/card`)
                .attach('image', pngImage(), 'card.png')
                .buffer(true)
                .parse((res, done) => {
                    const parts: Buffer[] = [];
                    res.on('data', (part: Buffer) => parts.push(part));
                    res.on('end', () => done(null, Buffer.concat(parts)));
                })
                .expect(200);
            const imported = await t.http.post('/api/stories/from-card').attach('card', card.body as Buffer, 'nara.png').field('roleName', 'Bea').expect(201);
            expect((imported.body as StoryDetail).characters[0]).toMatchObject({ signatureColour: 5, signaturePiece: 'fox-tail' });
        });

        it('the migration only adds, takes what the code before it saves, and undoes cleanly', async () => {
            const { storyId, ids } = await stageStory(t);
            const signature = { signatureColour: 5, signaturePiece: 'fox-tail' };
            await change(storyId, ids.Nara, signature).expect(200);
            await t.http.patch(`/api/stories/${storyId}/role`).send(signature).expect(200);
            const persona = (await t.http.post('/api/personas').send({ name: 'Eda', ...signature }).expect(201)).body as { id: number };
            const client = new pg.Client({ connectionString: t.databaseUrl });
            const dataSource = createDataSource(t.databaseUrl);
            await client.connect();
            await dataSource.initialize();
            const rows = async () =>
                [
                    await client.query(`SELECT * FROM "character" WHERE "id" = $1`, [ids.Nara]),
                    await client.query(`SELECT * FROM "role" WHERE "story_id" = $1`, [storyId]),
                    await client.query(`SELECT * FROM "persona" WHERE "id" = $1`, [persona.id]),
                ].map((found) => found.rows[0]);
            try {
                const rest = (await rows()).map(({ signature_colour: colour, signature_piece: piece, ...others }) => {
                    expect([colour, piece]).toEqual([5, 'fox-tail']);
                    return others;
                });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                expect(await rows()).toEqual(rest);
                expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual(['Signature1764840000000', 'PaintedRooms1764850000000', 'PlacesInside1764860000000', 'PaintedMap1764870000000']);
                expect(await rows()).toEqual(rest.map((others) => ({ ...others, signature_colour: null, signature_piece: null })));
                await client.query(`INSERT INTO "character" ("story_id", "position", "name") VALUES ($1, 1, 'Kai')`, [storyId]);
                await client.query(`WITH "new_story" AS (INSERT INTO "story" ("title", "user_id") SELECT 'Older', "user_id" FROM "story" WHERE "id" = $1 RETURNING "id") INSERT INTO "role" ("story_id") SELECT "id" FROM "new_story"`, [storyId]);
                await client.query(`INSERT INTO "persona" ("name", "user_id") SELECT 'Older', "user_id" FROM "persona" WHERE "id" = $1`, [persona.id]);
                for (const table of ['character', 'role', 'persona']) await expect(client.query(`UPDATE "${table}" SET "signature_colour" = 9`)).rejects.toThrow(`ck_${table}_signature_colour`);
            } finally {
                await client.end();
                await dataSource.destroy();
            }
        });
    });

    describe("the player's Signature", () => {
        it.each(['Role', 'Persona'])('on the %s is null until written, left by other saves, half by half, refused when odd, and cleared by null', async (which) => {
            const { storyId } = await stageStory(t);
            const persona = (await t.http.post('/api/personas').send({ name: 'Eda' }).expect(201)).body as { id: number };
            const at = which === 'Role' ? `/api/stories/${storyId}/role` : `/api/personas/${persona.id}`;
            const write = (fields: object) => t.http.patch(at).send(fields);
            const read = async () => {
                const { signatureColour, signaturePiece } =
                    which === 'Role' ? ((await t.http.get(`/api/stories/${storyId}`).expect(200)).body as StoryDetail).role : (await t.http.get(at).expect(200)).body;
                return [signatureColour, signaturePiece];
            };
            expect(await read()).toEqual([null, null]);
            await write({ signatureColour: 6, signaturePiece: 'fox-tail' }).expect(200);
            await write({ description: 'A guest who stayed.' }).expect(200);
            expect(await read()).toEqual([6, 'fox-tail']);
            for (const signatureColour of [0, 9, 1.5, '3', true]) await write({ signatureColour }).expect(400);
            for (const signaturePiece of ['', 'Fox Tail', '../tail', '-tail', 'x'.repeat(41), 5]) await write({ signaturePiece }).expect(400);
            expect(await read()).toEqual([6, 'fox-tail']);
            await write({ signatureColour: null }).expect(200);
            expect(await read()).toEqual([null, 'fox-tail']);
            await write({ signatureColour: 1, signaturePiece: null }).expect(200);
            expect(await read()).toEqual([1, null]);
        });

        it('on the Role goes along with a Duplicate', async () => {
            const { storyId } = await stageStory(t);
            await t.http.patch(`/api/stories/${storyId}/role`).send({ signatureColour: 6, signaturePiece: 'fox-tail' }).expect(200);
            const copy = (await t.http.post(`/api/stories/${storyId}/duplicate`).expect(201)).body as StoryDetail;
            expect(copy.role).toMatchObject({ signatureColour: 6, signaturePiece: 'fox-tail' });
        });

        it('comes with the Chat: the Role’s always, a Persona’s while worn or written as, picture or not', async () => {
            const { storyId } = await stageStory(t);
            const chatId = await quietChat(storyId);
            const at = `/api/stories/${storyId}/chats/${chatId}`;
            const signatures = async () => {
                const { roleSignatureColour, roleSignaturePiece, personaSignatures } = (await t.http.get(at).expect(200)).body as ChatDetail;
                return [roleSignatureColour, roleSignaturePiece, personaSignatures];
            };
            const persona = async (fields: object) => ((await t.http.post('/api/personas').send(fields).expect(201)).body as { id: number }).id;
            const wear = (personaId: number | null) => t.http.put(`${at}/identity`).send({ personaId }).expect(200);
            const eda = await persona({ name: 'Eda', signatureColour: 2 });
            const vos = await persona({ name: 'Vos', signaturePiece: 'ribbon' });
            const plain = await persona({ name: 'Plain' });
            const ofEda = { personaId: eda, signatureColour: 2, signaturePiece: null };

            expect(await signatures()).toEqual([null, null, []]);
            await t.http.patch(`/api/stories/${storyId}/role`).send({ signatureColour: 6, signaturePiece: 'fox-tail' }).expect(200);
            expect(await signatures()).toEqual([6, 'fox-tail', []]);

            await wear(eda);
            expect(await signatures()).toEqual([6, 'fox-tail', [ofEda]]);
            await play(storyId, chatId, '@Nara: Welcome.');
            await wear(vos);
            expect(await signatures()).toEqual([6, 'fox-tail', [ofEda, { personaId: vos, signatureColour: null, signaturePiece: 'ribbon' }]]);
            // Vos wrote nothing, so goes when taken off; Eda's Message stays hers.
            await wear(plain);
            expect(await signatures()).toEqual([6, 'fox-tail', [ofEda]]);
            await wear(null);
            await t.http.patch(`/api/personas/${eda}`).send({ signatureColour: 3 }).expect(200);
            expect(await signatures()).toEqual([6, 'fox-tail', [{ ...ofEda, signatureColour: 3 }]]);
            await t.http.delete(`/api/personas/${eda}`).expect(204);
            expect(await signatures()).toEqual([6, 'fox-tail', []]);
        });
    });

    describe('the last line', () => {
        it('is the newest thing a Character said, never the player’s or the Narrator’s, through a last reply of narration alone', async () => {
            const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
            const chatId = await quietChat(storyId);
            // The Opening is Nara's.
            expect((await latest(storyId)).lastLine).toEqual({ characterId: ids.Nara, name: 'Nara', shortName: 'Nara', text: 'Stay a while.', colour: 1, piece: null });

            await play(storyId, chatId, 'The wind drops.\n\n@Nara: Sit.\n\n@Kai: *(pouring the tea)* It is *your* cup.\n\nNobody speaks.');
            expect((await latest(storyId)).lastLine).toEqual({ characterId: ids.Kai, name: 'Kai', shortName: 'Kai', text: 'It is your cup.', colour: 2, piece: null });

            await change(storyId, ids.Kai, { signatureColour: 7, signaturePiece: 'quill' }).expect(200);
            await play(storyId, chatId, 'Snow begins to fall on the camp.');
            expect((await latest(storyId)).lastLine).toMatchObject({ characterId: ids.Kai, text: 'It is your cup.', colour: 7, piece: 'quill' });
        });

        it('is null when no Character has spoken', async () => {
            const { storyId, ids } = await stageStory(t);
            await cutOut(ids.Nara, 'nara-cut.png');
            await t.http.patch(`/api/stories/${storyId}`).send({ opening: 'Snow falls on the camp.' }).expect(200);
            const chatId = await quietChat(storyId);
            expect(await latest(storyId)).toEqual({ id: chatId, sceneName: null, lastLine: null, figures: [], placePicturePath: null });
        });

        it('comes from the Reply version that shows', async () => {
            const { storyId } = await stageStory(t);
            const chatId = await quietChat(storyId);
            const first = await play(storyId, chatId, '@Nara: The first take.');
            const at = `/api/stories/${storyId}/chats/${chatId}/messages/${first.messages.at(-1)!.id}`;
            t.gateway.scriptText('turn', '@Nara: The second take.');
            t.gateway.scriptText('judge', judgement());
            t.gateway.scriptText('memory_extraction', '{"operations":[]}');
            await t.http.post(`${at}/regenerate`).expect(200);
            await settledChat(t, storyId, chatId);
            expect(await said(storyId)).toBe('The second take.');
            t.gateway.scriptText('judge', judgement());
            t.gateway.scriptText('memory_extraction', '{"operations":[]}');
            await t.http.put(`${at}/version`).send({ version: 1 }).expect(200);
            await settledChat(t, storyId, chatId);
            expect(await said(storyId)).toBe('The first take.');
        });

        it('goes back with a rollback', async () => {
            const { storyId } = await stageStory(t);
            const chatId = await quietChat(storyId);
            await play(storyId, chatId, '@Nara: Kept.');
            const taken = await play(storyId, chatId, '@Nara: Taken back.');
            expect(await said(storyId)).toBe('Taken back.');
            // The edit takes the reply back, and the turn after it fails, so nothing stands in its place.
            t.gateway.scriptText('turn', new ProviderOutageError());
            await t.http.patch(`/api/stories/${storyId}/chats/${chatId}/messages/${taken.messages.at(-2)!.id}`).send({ text: 'I say nothing.' }).expect(502);
            expect(await said(storyId)).toBe('Kept.');
        });

        it('names one Introduced under another name as that, and is shown through the Replace rules as in the Chat', async () => {
            const { storyId, ids } = await stageStory(t);
            const chatId = await quietChat(storyId);
            await change(storyId, ids.Nara, { introducedAs: 'The Ferrywoman' }).expect(200);
            await play(storyId, chatId, '@Nara: The river is colour enough.');
            await t.http.post(`/api/stories/${storyId}/replace-rules`).send({ find: 'colour', replace: 'grey', regex: false, ignoreCase: false, onAi: true, onMine: false }).expect(201);
            expect((await latest(storyId)).lastLine).toMatchObject({ name: 'The Ferrywoman', shortName: 'The Ferrywoman', text: 'The river is grey enough.' });
        });

        it('has the short name of the Chat, whole when two would be called the same, and Introduced as before it', async () => {
            const { storyId, ids } = await stageStory(t, ['Nara Vale', 'Lady Kai Reed', 'Kai Penn']);
            await t.http.patch(`/api/stories/${storyId}`).send({ opening: '@Nara Vale: Stay a while.' }).expect(200);
            const chatId = await quietChat(storyId);
            const names = async () => {
                const { name, shortName } = (await latest(storyId)).lastLine!;
                return [name, shortName];
            };
            expect(await names()).toEqual(['Nara Vale', 'Nara']);
            await play(storyId, chatId, '@Kai Penn: Me too.');
            expect(await names()).toEqual(['Kai Penn', 'Kai Penn']);
            await change(storyId, ids['Kai Penn'], { introducedAs: 'Oriole Finch' }).expect(200);
            expect(await names()).toEqual(['Oriole Finch', 'Oriole']);
            // One the cast already has by that name keeps it whole.
            await change(storyId, ids['Kai Penn'], { introducedAs: 'Nara Finch' }).expect(200);
            expect(await names()).toEqual(['Nara Finch', 'Nara Finch']);
            // A line from before a rename keeps the name it has, as in the Chat.
            await change(storyId, ids['Kai Penn'], { introducedAs: '', name: 'Bram Penn' }).expect(200);
            expect(await names()).toEqual(['Kai Penn', 'Kai Penn']);
        });
    });

    describe('who stands there, and where', () => {
        it('is the speaker first, then who spoke most recently, three at most, never one not met', async () => {
            const { storyId, ids } = await stageStory(t, ['Nara', 'Kai', 'Bram', 'Odo', 'Vesna']);
            for (const name of ['Nara', 'Kai', 'Bram', 'Odo', 'Vesna']) if (name !== 'Kai') await cutOut(ids[name], `${name}.png`);
            const chatId = await quietChat(storyId);
            const standing = async () => (await latest(storyId)).figures;
            expect(await standing()).toEqual([{ characterId: ids.Nara, cutoutPath: 'Nara.png' }]);

            await play(storyId, chatId, '@Bram: Late.\n\n@Kai: Later.\n\n@Odo: Now.');
            // Kai has no Cut-out; Vesna has one, and was never met.
            expect(await standing()).toEqual([
                { characterId: ids.Odo, cutoutPath: 'Odo.png' },
                { characterId: ids.Bram, cutoutPath: 'Bram.png' },
                { characterId: ids.Nara, cutoutPath: 'Nara.png' },
            ]);
            await play(storyId, chatId, '@Kai: Me again.');
            expect(await latest(storyId)).toMatchObject({ lastLine: { characterId: ids.Kai }, figures: [] });

            // The proud one stands in, as on the Story page.
            for (const emotion of ['joy', 'proud']) {
                await db.query(`INSERT INTO "character_expression" ("character_id", "emotion", "image_path", "cutout_path") VALUES ($1, $2, 'x.jpg', $3)`, [ids.Kai, emotion, `${emotion}.png`]);
            }
            expect((await standing()).map((figure) => figure.cutoutPath)).toEqual(['proud.png', 'Odo.png', 'Bram.png']);
        });

        it.each([false, true])('has the picture of the Place the Chat itself shows (dressed stage: %s)', async (dressed) => {
            const { storyId } = await stageStory(t);
            const chatId = await quietChat(storyId);
            const drawn = (light: string, weather: string, file: string) =>
                db.query(`INSERT INTO "place_picture" ("story_id", "place_key", "light", "weather", "status", "image_path") VALUES ($1, 'the camp', $2, $3, 'ready', $4)`, [storyId, light, weather, file]);
            const same = async (file: string | null) => {
                expect((await latest(storyId)).placePicturePath).toBe(file);
                expect((await readChat(t, storyId, chatId)).stage?.placePicturePath ?? null).toBe(file);
            };
            await play(storyId, chatId, '@Nara: Here.', judgement({ details: { place: 'The  Camp' } }));
            if (dressed) await db.query(`UPDATE "chat" SET "dress_stage" = true WHERE "id" = $1`, [chatId]);
            await same(null);
            await drawn('night', 'clear', 'night.jpg');
            await same('night.jpg');
            await drawn('day', 'clear', 'day.jpg');
            await same('day.jpg');
            await db.query(`INSERT INTO "detail_change" ("chat_id", "kind", "value") VALUES ($1, 'look', '{"weather":"rain","indoors":false}')`, [chatId]);
            await drawn('day', 'rain', 'rain.jpg');
            await same(dressed ? 'rain.jpg' : 'day.jpg');
        });

        it('takes no more queries for more Stories', async () => {
            const real = pg.Client.prototype.query as (...args: unknown[]) => unknown;
            const queries = async () => {
                let asked = 0;
                pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
                    asked++;
                    return real.apply(this, args);
                } as typeof pg.Client.prototype.query;
                try {
                    await t.http.get('/api/stories').expect(200);
                } finally {
                    pg.Client.prototype.query = real as typeof pg.Client.prototype.query;
                }
                return asked;
            };
            const { storyId } = await stageStory(t);
            const chatId = await quietChat(storyId);
            await play(storyId, chatId, '@Nara: Here.', judgement({ details: { place: 'The camp' } }));
            const before = await queries();
            for (let more = 0; more < 3; more++) await quietChat((await stageStory(t)).storyId);
            expect(before).toBeGreaterThan(0);
            expect(await queries()).toBe(before);
        });
    });
});

describe('Signature and the last line (pure)', () => {
    it("a card's Signature that Storytell cannot use is left out and listed; one it does not draw yet is kept", () => {
        const read = (character: object) => mapCard(readCardJson(JSON.stringify(v2Card({ name: 'Mira', extensions: { storytell: { version: 1, character } } }))).card, { roleName: 'Bea', greeting: 0 });
        expect(read({}).character).toMatchObject({ signatureColour: null, signaturePiece: null });
        expect(read({ signatureColour: 3, signaturePiece: 'moon' }).character).toMatchObject({ signatureColour: 3, signaturePiece: 'moon' });
        const odd = read({ signatureColour: 9, signaturePiece: 'A Hat' });
        expect(odd.character).toMatchObject({ signatureColour: null, signaturePiece: null });
        expect(odd.leftOut).toEqual(expect.arrayContaining(['The Signature colour "9" (not one Storytell can use).', 'The Signature piece "A Hat" (not one Storytell can use).']));
    });

    it.each([
        ['Boots off, keeper.', 'Boots off, keeper.'],
        // Said with weight: at the start, after a full stop or a dash, several words, the whole line.
        ['*I* shall, small friend.', 'I shall, small friend.'],
        ['You mend her *fence*, then?', 'You mend her fence, then?'],
        ['Sit. *Now.* Before it cools.', 'Sit. Now. Before it cools.'],
        ['It is — *mine* — for good.', 'It is — mine — for good.'],
        ['We call that *paying in full*. Always.', 'We call that paying in full. Always.'],
        ['*He owes me.* Every penny.', 'He owes me. Every penny.'],
        ['*Half a loaf.*', 'Half a loaf.'],
        ['*half a loaf!* Imagine.', 'half a loaf! Imagine.'],
        ['Well... *better than nothing at all* Yes.', 'Well... better than nothing at all Yes.'],
        ['*so much bread* and no butter.', 'so much bread and no butter.'],
        ['Hush. *never mind him*', 'Hush. never mind him'],
        // It cannot be told from words with weight, so it stays.
        ['*She turns.* Go home.', 'She turns. Go home.'],
        ['*เธอพยักหน้า* ไปกันเถอะ', 'เธอพยักหน้า ไปกันเถอะ'],
        ['One *star left open.', 'One star left open.'],
        // Surely a stage direction: in brackets anywhere, or a phrase from a small letter where a sentence would begin.
        ['*(a pause)* ...Fine. *(a beat)* ...Stay.', '...Fine. ...Stay.'],
        ['The goat *(calmly)* , they say, ate it.', 'The goat, they say, ate it.'],
        ['Go — *(she points)* — now.', 'Go — now.'],
        ['*(she nods)*.', ''],
        ['*quietly, to the door* Who is there?', 'Who is there?'],
        ['Good. *leaning on the gate, amused* You came.', 'Good. You came.'],
        ['*from the loft, half asleep* —So it is you.', 'So it is you.'],
        ['…', ''],
        [`${'x'.repeat(198)}🦊🦊`, `${'x'.repeat(198)}…`],
    ])('%j is said as %j', (line, words) => {
        expect(spokenExcerpt(line)).toBe(words);
    });
});
