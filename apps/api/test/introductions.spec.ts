import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { maxLength } from 'class-validator';
import pg from 'pg';

import { mapCard } from '../src/manager/character-card/card-mapping.js';
import { readCardJson } from '../src/manager/character-card/card-reader.js';
import { writeCard } from '../src/manager/character-card/card-writer.js';
import { CHARACTER_SET_FIELDS } from '../src/manager/story-assistant/change-set-schema.js';
import type { StoryDetail } from '../src/manager/story/story.service.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { cardFixtureJson, pngImage, v2Card } from './harness/card-files.js';
import { judgement, picture, playTurn, stageChat, stageStory } from './harness/stage-chat.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/app-rework/issues/01-introductions.md: words for the player on a Story and a Character, which no prompt ever holds.
// 06-introduced-as.md: a Character's name on the Story page, which no prompt ever holds either.

const OF_STORY = 'Zephyrine words for the player about the steppe.';
const OF_NARA = 'Quillon words for the player about Nara.';
const AS_NARA = 'Vesperline';
// Her Signature (.scratch/ink-look/issues/01-signature-and-last-line-api.md), held to the same rule.
const PIECE_OF_NARA = 'zorblax-hat';
// The player's own, on the Role and the Persona (03-signature-of-the-player-api.md).
const PIECE_OF_ROLE = 'zorblax-tail';
const PIECE_OF_PERSONA = 'zorblax-ribbon';

/**
 * Every file under src/ that may name an Introduction, Introduced as or a Signature: where it is stored, saved, answered and put on a
 * card. A prompt builder is never one of them. A file that has to be added here must not build a prompt.
 */
const MAY_NAME_IT = [
    'api/chat/dto/chat.response.dto.ts',
    'api/persona/dto/persona.response.dto.ts',
    'api/story/dto/story.request.dto.ts',
    'api/story/dto/story.response.dto.ts',
    'manager/character-card/card-mapping.ts',
    'manager/character-card/card-writer.ts',
    'manager/chat/player-signature.ts',
    'manager/persona/persona.service.ts',
    'manager/story/latest-chat.ts',
    'manager/story/story.service.ts',
    'migration/1764820000000-Introductions.ts',
    'migration/1764830000000-IntroducedAs.ts',
    'migration/1764840000000-Signature.ts',
    'migration/index.ts',
    'model/persona/entities/persona.entity.ts',
    'model/story/entities/character.entity.ts',
    'model/story/entities/role.entity.ts',
    'model/story/entities/story.entity.ts',
    'model/story/story.service.ts',
];

describe('Introductions: the code', () => {
    it('is named only where it is stored, saved, answered and put on a card, never where a prompt is built', async () => {
        const src = path.resolve(import.meta.dirname, '../src');
        const files = (await readdir(src, { recursive: true })).filter((file) => file.endsWith('.ts'));
        const naming = await Promise.all(files.map(async (file) => (/introduction|introduced_?as|signature_?(colour|piece)/i.test(await readFile(path.join(src, file), 'utf8')) ? [file.split(path.sep).join('/')] : [])));
        expect(naming.flat().sort()).toEqual(MAY_NAME_IT);
    });
});

describe('Introductions (HTTP)', () => {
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

    const read = async (storyId: number) => (await t.http.get(`/api/stories/${storyId}`).expect(200)).body as StoryDetail;
    const listed = async (storyId: number) =>
        ((await t.http.get('/api/stories').expect(200)).body.stories as { id: number; introduction: string }[]).find((story) => story.id === storyId)!;
    const introduce = async (storyId: number, characterId: number) => {
        await t.http.patch(`/api/stories/${storyId}`).send({ introduction: OF_STORY }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/characters/${characterId}`).send({ introduction: OF_NARA, introducedAs: AS_NARA, signatureColour: 7, signaturePiece: PIECE_OF_NARA }).expect(200);
        await signRole(storyId);
    };
    const signRole = (storyId: number) => t.http.patch(`/api/stories/${storyId}/role`).send({ signatureColour: 6, signaturePiece: PIECE_OF_ROLE }).expect(200);
    /** Nara's Character card as the app exports it. */
    const exported = async (storyId: number, characterId: number) =>
        (
            await t.http
                .post(`/api/stories/${storyId}/characters/${characterId}/card`)
                .attach('image', pngImage(), 'card.png')
                .buffer(true)
                .parse((res, done) => {
                    const parts: Buffer[] = [];
                    res.on('data', (part: Buffer) => parts.push(part));
                    res.on('end', () => done(null, Buffer.concat(parts)));
                })
                .expect(200)
        ).body as Buffer;
    const importCard = async (card: Buffer) => (await t.http.post('/api/stories/from-card').attach('card', card, 'nara.png').field('roleName', 'Bea').expect(201)).body as StoryDetail;

    it('are empty until written, then answered with the whole Story and in the Home list; other saves leave them, and an empty one clears them', async () => {
        const { storyId, ids } = await stageStory(t);
        const before = await read(storyId);
        expect([before.introduction, before.characters[0].introduction, (await listed(storyId)).introduction]).toEqual(['', '', '']);

        await introduce(storyId, ids.Nara);
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A wider camp.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/characters/${ids.Nara}`).send({ voice: 'Lower.' }).expect(200);
        const written = await read(storyId);
        expect([written.introduction, written.characters[0].introduction, (await listed(storyId)).introduction]).toEqual([OF_STORY, OF_NARA, OF_STORY]);
        // Being without one never made a Story unplayable.
        expect([before.playable, before.missing]).toEqual([written.playable, written.missing]);

        await t.http.patch(`/api/stories/${storyId}`).send({ introduction: '' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/characters/${ids.Nara}`).send({ introduction: '' }).expect(200);
        const cleared = await read(storyId);
        expect([cleared.introduction, cleared.characters[0].introduction]).toEqual(['', '']);
    });

    it('can be sent with a new Story and a new Character', async () => {
        const created = (await t.http.post('/api/stories').send({ title: 'New', introduction: OF_STORY }).expect(201)).body as StoryDetail;
        expect(created.introduction).toBe(OF_STORY);
        const { body } = await t.http.post(`/api/stories/${created.id}/characters`).send({ name: 'Nara', introduction: OF_NARA }).expect(201);
        expect((body as StoryDetail).characters[0].introduction).toBe(OF_NARA);
    });

    it('hold 600 and 140 characters, and refuse one more, null, or anything but text', async () => {
        const { storyId, ids } = await stageStory(t);
        for (const [at, max] of [[`/api/stories/${storyId}`, 600], [`/api/stories/${storyId}/characters/${ids.Nara}`, 140]] as const) {
            await t.http.patch(at).send({ introduction: 'ก'.repeat(max) }).expect(200);
            for (const introduction of ['ก'.repeat(max + 1), null, 5]) await t.http.patch(at).send({ introduction }).expect(400);
        }
        const story = await read(storyId);
        expect([story.introduction.length, story.characters[0].introduction.length]).toEqual([600, 140]);
    });

    it('Introduced as is empty until written, trimmed, left by other saves and cleared by an empty one; the name stays as it was', async () => {
        const { storyId, ids } = await stageStory(t);
        const at = `/api/stories/${storyId}/characters/${ids.Nara}`;
        const nara = async () => {
            const { name, introducedAs } = (await read(storyId)).characters[0];
            return [name, introducedAs];
        };
        expect(await nara()).toEqual(['Nara', '']);
        await t.http.patch(at).send({ introducedAs: `  ${AS_NARA}\n` }).expect(200);
        await t.http.patch(at).send({ voice: 'Lower.' }).expect(200);
        expect(await nara()).toEqual(['Nara', AS_NARA]);
        // The limit counts what is kept, and a refused one changes nothing.
        await t.http.patch(at).send({ introducedAs: ` ${'ก'.repeat(80)} ` }).expect(200);
        for (const introducedAs of ['ก'.repeat(81), null, 5, ['x']]) await t.http.patch(at).send({ introducedAs }).expect(400);
        expect(await nara()).toEqual(['Nara', 'ก'.repeat(80)]);
        await t.http.patch(at).send({ introducedAs: '   ' }).expect(200);
        expect(await nara()).toEqual(['Nara', '']);

        const { body } = await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Kai', introducedAs: ' Oriole ' }).expect(201);
        expect((body as StoryDetail).characters[1].introducedAs).toBe('Oriole');
    });

    it('the rewrite of a field and the Assistant cannot reach Introduced as', async () => {
        const { storyId, ids } = await stageStory(t);
        await introduce(storyId, ids.Nara);
        await t.http.post(`/api/stories/${storyId}/rewrite`).send({ target: 'character', id: ids.Nara, field: 'introducedAs' }).expect(422);
        expect(t.gateway.calls).toEqual([]);
        expect(CHARACTER_SET_FIELDS).not.toContain('introducedAs');
    });

    it('go along with Duplicate', async () => {
        const { storyId, ids } = await stageStory(t);
        await introduce(storyId, ids.Nara);
        const copy = (await t.http.post(`/api/stories/${storyId}/duplicate`).expect(201)).body as StoryDetail;
        expect([copy.introduction, copy.characters[0].introduction, copy.characters[0].introducedAs]).toEqual([OF_STORY, OF_NARA, AS_NARA]);
    });

    it("a card keeps the Character's through export and import, and never the Story's", async () => {
        const { storyId, ids } = await stageStory(t);
        await introduce(storyId, ids.Nara);
        const imported = await importCard(await exported(storyId, ids.Nara));
        const [nara] = imported.characters;
        expect([imported.introduction, nara.introduction, nara.name, nara.introducedAs]).toEqual(['', OF_NARA, 'Nara', AS_NARA]);
    });

    it.each(['written in the editor', 'come along with Duplicate', 'come in on a Character card'])('%s: no call to any model holds one, and with and without them every call is byte for byte the same', async (way) => {
        /** Presses everything that asks a model something; what is not scripted fails after its call was recorded. */
        const everyCall = async (introduced: boolean) => {
            t.gateway.reset();
            const staged = await stageStory(t, ['Nara', 'Kai']);
            if (introduced) await introduce(staged.storyId, staged.ids.Nara);
            let played = await read(staged.storyId);
            if (way === 'come along with Duplicate') played = (await t.http.post(`/api/stories/${staged.storyId}/duplicate`).expect(201)).body as StoryDetail;
            if (way === 'come in on a Character card') played = await importCard(await exported(staged.storyId, staged.ids.Nara));
            const storyId = played.id;
            const ids = { Nara: played.characters.find((character) => character.name === 'Nara')!.id };
            // The player writes as the Role first, then as a Persona, each with a picture to draw a face from.
            const persona = (await t.http.post('/api/personas').send({ name: 'Eda', description: 'A trader.', ...(introduced && { signatureColour: 5, signaturePiece: PIECE_OF_PERSONA }) }).expect(201)).body as { id: number };
            // A Character card carries no Signature of the Role: it is the Character's card.
            if (way === 'come in on a Character card' && introduced) await signRole(storyId);
            await t.http.put(`/api/stories/${storyId}/role/image`).attach('image', pngImage(), 'ash.png').expect(200);
            await t.http.put(`/api/personas/${persona.id}/image`).attach('image', pngImage(), 'eda.png').expect(200);
            // They are there to leak, or the check says nothing.
            const { introduction, introducedAs, signatureColour, signaturePiece } = played.characters[0];
            expect([introduction, introducedAs, signatureColour, signaturePiece]).toEqual(introduced ? [OF_NARA, AS_NARA, 7, PIECE_OF_NARA] : ['', '', null, null]);
            const story = `/api/stories/${storyId}`;
            const nara = `${story}/characters/${ids.Nara}`;
            const placed = await t.http.post(`${story}/places`).send({ name: 'The camp' }).expect(201);
            const wardrobe = (await t.http.post(`${nara}/wardrobes`).send({ name: 'Travel', words: 'A grey cloak.' })).body as StoryDetail;
            const chatId = await stageChat(t, storyId, true);
            await playTurn(t, storyId, chatId, judgement({ details: { place: 'The camp' } }));
            const chatAt = `${story}/chats/${chatId}`;
            const worn = await t.http.put(`${chatAt}/identity`).send({ personaId: persona.id }).expect(200);
            expect(worn.body).toMatchObject(
                introduced
                    ? { roleSignatureColour: 6, roleSignaturePiece: PIECE_OF_ROLE, personaSignatures: [{ personaId: persona.id, signatureColour: 5, signaturePiece: PIECE_OF_PERSONA }] }
                    : { roleSignatureColour: null, roleSignaturePiece: null, personaSignatures: [] },
            );
            const chat = await playTurn(t, storyId, chatId, judgement());
            t.gateway.scriptImage('place_picture', picture('camp'));
            for (const [at, body] of [
                [`${chatAt}/suggestions`, {}],
                [`${chatAt}/write-for-me`, { draft: 'I wave.' }],
                [`${chatAt}/lore-suggestions`, {}],
                [`${chatAt}/snapshot-prompts`, {}],
                [`${chatAt}/characters/${ids.Nara}/diary`, {}],
                [`${chatAt}/messages/${chat.messages.at(-1)!.id}/thai-reading`, {}],
                [`${chatAt}/book/write`, {}],
                [`${chatAt}/epilogue`, {}],
                [`${story}/assistant`, { instruction: 'Make Nara drier.' }],
                [`${story}/rewrite`, { target: 'story', field: 'setting' }],
                [`${story}/rewrite`, { target: 'character', id: ids.Nara, field: 'voice' }],
                [`${story}/places/${(placed.body.places as { id: number }[])[0].id}/draw`, { light: 'day' }],
                [`${nara}/reference-image/candidates`, {}],
                [`${nara}/expressions/joy/draw`, {}],
                [`${story}/role/expressions/joy/draw`, {}],
                [`/api/personas/${persona.id}/expressions/joy/draw`, {}],
                [`${nara}/wardrobes/${wardrobe.characters?.[0].wardrobes[0]?.id}/draw`, {}],
            ] as const) {
                await t.http.post(at).send(body);
            }
            // Which Story a call is served for is bookkeeping, not part of what a model reads.
            return t.gateway.calls
                .flatMap((call) => ('request' in call ? [{ ...call.request, servedFor: undefined }] : []))
                .map((request) => ({ kind: request.kind as string, sent: JSON.stringify(request) }))
                .sort((a, b) => (a.kind + a.sent < b.kind + b.sent ? -1 : 1));
        };
        const without = await everyCall(false);
        const withThem = await everyCall(true);

        expect([...new Set(withThem.map((call) => call.kind))]).toEqual(
            expect.arrayContaining(['turn', 'judge', 'memory_extraction', 'suggested_replies', 'write_for_me', 'lore_suggestions', 'snapshot_prompt', 'diary_entry', 'story_assistant', 'field_rewrite', 'place_picture', 'reference_image', 'expression_image', 'wardrobe_reference']),
        );
        // Nara's face, the Role's and the Persona's.
        expect(withThem.filter((call) => call.kind === 'expression_image')).toHaveLength(3);
        for (const { sent } of withThem) expect(sent).not.toMatch(/zephyrine|quillon|vesperline|zorblax|introduction|introduced_?as|signature_?(colour|piece)/i);
        expect(withThem).toEqual(without);
    });

    it('the migrations add their columns empty to filled Stories, and undoes cleanly', async () => {
        const { storyId, ids } = await stageStory(t);
        await introduce(storyId, ids.Nara);
        const client = new pg.Client({ connectionString: t.databaseUrl });
        const dataSource = createDataSource(t.databaseUrl);
        await client.connect();
        await dataSource.initialize();
        const rows = async () => [
            (await client.query(`SELECT * FROM "story" WHERE "id" = $1`, [storyId])).rows[0],
            (await client.query(`SELECT * FROM "character" WHERE "id" = $1`, [ids.Nara])).rows[0],
        ];
        try {
            // PaintedRooms and the Signature follow them, so they come down first (their own tests: painted-rooms.spec.ts, signature.spec.ts).
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            const filled = await rows();
            // Introduced as comes down alone first, and only its column goes.
            await dataSource.undoLastMigration({ transaction: 'all' });
            const { introduced_as: introducedAs, ...naraWithout } = filled[1];
            expect(introducedAs).toBe(AS_NARA);
            expect(await rows()).toEqual([filled[0], naraWithout]);
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual(['IntroducedAs1764830000000', 'Signature1764840000000', 'PaintedRooms1764850000000', 'PlacesInside1764860000000', 'PaintedMap1764870000000']);
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            expect(await rows()).toEqual([filled[0], { ...filled[1], introduced_as: '' }]);
            // Code from before it saves a Character without naming the column.
            const { rows: added } = await client.query(`INSERT INTO "character" ("story_id", "position", "name") VALUES ($1, 1, 'Kai') RETURNING "introduced_as"`, [storyId]);
            expect(added).toEqual([{ introduced_as: '' }]);

            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            const without = await rows();
            for (const [index, row] of without.entries()) {
                const { introduction, introduced_as: _name, ...rest } = filled[index];
                expect(introduction).not.toBe('');
                expect(row).toEqual(rest);
            }
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual(['Introductions1764820000000', 'IntroducedAs1764830000000', 'Signature1764840000000', 'PaintedRooms1764850000000', 'PlacesInside1764860000000', 'PaintedMap1764870000000']);
            expect(await rows()).toEqual([{ ...without[0], introduction: '' }, { ...without[1], introduction: '', introduced_as: '', signature_colour: null, signature_piece: null }]);
        } finally {
            await client.end();
            await dataSource.destroy();
        }
    });
});

describe('Introductions: Character cards (pure)', () => {
    const plan = (card: unknown) => mapCard(readCardJson(JSON.stringify(card)).card, { roleName: 'Bea', greeting: 0 });
    const block = (introduction?: unknown) => v2Card({ name: 'Mira', extensions: { storytell: { version: 1, character: { introduction } } } });

    it('a card from another app leaves it empty, as does one of ours from before', () => {
        expect(plan(cardFixtureJson('v2-lighthouse.json')).character.introduction).toBe('');
        expect(plan(block()).character.introduction).toBe('');
        expect(plan(block(5)).character.introduction).toBe('');
    });

    it("reads it with the Role's name in, cut to 140 characters and listed", () => {
        expect(plan(block('Waits for {{user}}.')).character.introduction).toBe('Waits for Bea.');
        const long = plan(block('x'.repeat(141)));
        expect(long.character.introduction).toBe('x'.repeat(140));
        expect(long.leftOut).toContain('Introduction was cut to 140 characters.');
    });

    it("reads Introduced as as written, cut to 80 characters and listed; a card without one, or another app's, leaves it empty", () => {
        const named = (introducedAs?: unknown) => plan(v2Card({ name: 'Mira', extensions: { storytell: { version: 1, character: { introducedAs } } } }));
        expect(plan(cardFixtureJson('v2-lighthouse.json')).character.introducedAs).toBe('');
        for (const none of [undefined, 5, null, '  ']) expect(named(none).character.introducedAs).toBe('');
        expect(named(' Lady Ash ').character).toMatchObject({ name: 'Mira', introducedAs: 'Lady Ash' });
        const long = named(`${'x'.repeat(79)} y`);
        expect(long.character.introducedAs).toBe('x'.repeat(79));
        expect(long.leftOut).toContain('Introduced as was cut to 80 characters.');
        expect(named('x'.repeat(79) + '🦊🦊').character.introducedAs).toBe('x'.repeat(79) + '🦊');
    });

    it('counts as saving does, and never cuts inside a character', () => {
        const cutLine = 'Introduction was cut to 140 characters.';
        // What saving takes at the limit comes back whole: an emoji is one, and its presentation mark none.
        for (const whole of ['x'.repeat(139) + '🦊', '🦊'.repeat(140), 'x'.repeat(139) + '❤️']) {
            expect(maxLength(whole, 140)).toBe(true);
            expect(plan(block(whole)).character.introduction).toBe(whole);
            expect(plan(block(whole)).leftOut).not.toContain(cutLine);
        }
        // Past it, the last character goes whole: an emoji, a joined emoji, a Thai letter with its marks.
        for (const [start, last] of [['x'.repeat(140), '🦊'], ['x'.repeat(138), '👩‍🚀'], ['x'.repeat(138), 'ที่']] as const) {
            expect(maxLength(start + last, 140)).toBe(false);
            const long = plan(block(start + last));
            expect(long.character.introduction).toBe(start);
            expect(long.leftOut).toContain(cutLine);
        }
    });

    it("is written only in Storytell's own block, and leaves a card without one as it was", () => {
        const character = { id: 1, name: 'Mira', introduction: '', introducedAs: '', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.', exampleLines: [], background: '', secrets: '', arcDirections: '', speakingVoice: null };
        const story = {
            title: 'T', introduction: OF_STORY, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', setting: 'S', opening: 'O',
            style: { imageStyle: '' }, role: { name: 'Ash', description: '' }, lore: [], narrationVoice: null, backdrop: 'none',
        };
        const write = (introduction: string, introducedAs = '') => JSON.stringify(writeCard(story as never, { ...character, introduction, introducedAs } as never));
        expect(write('')).not.toMatch(/introduction|introducedAs|zephyrine/i);
        const written = write('Waits for Ash.');
        expect(written).not.toMatch(/zephyrine/i);
        // Once in the V2 card and once in the V3, and nothing else changed.
        expect(written.split('"introduction":"Waits for {{user}}.",')).toHaveLength(3);
        expect(written.replaceAll('"introduction":"Waits for {{user}}.",', '')).toBe(write(''));
        // Introduced as the same way, with the Role's name in it left as written.
        const named = write('', 'Lady Ash');
        expect(named.split('"introducedAs":"Lady Ash",')).toHaveLength(3);
        expect(named.replaceAll('"introducedAs":"Lady Ash",', '')).toBe(write(''));
    });
});
