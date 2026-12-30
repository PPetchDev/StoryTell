import { createHash } from 'node:crypto';
import { access } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { DataSource } from 'typeorm';

import { applyLook, currentLook, judgeLookSection, LOOK_EXTRA_TOKENS, LOOK_SHAPE, lookValue, readJudgedLookFrom } from '../src/manager/chat/details/look.js';
import { StageManagerService, weatherPrompt } from '../src/manager/chat/stage/stage.service.js';
import { DetailKind } from '../src/model/ledger/entities/detail-change.entity.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { judgement, jpeg, picture, playTurn, readChat, settledChat, stageChat, stageStory } from './harness/stage-chat.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/living-stage/issues/03-weather.md: the place drawn in the weather the story has it in.

const look = (weather: string, indoors = false) => ({ weather, indoors });

describe('How the place looks (pure)', () => {
    const record = (value: string) => ({ kind: DetailKind.Look, value });

    it('reads the answer loosely: a word it does not know, or nothing, is no answer', () => {
        expect(readJudgedLookFrom('{"look":{"weather":" Rain ","indoors":true}}')).toEqual({ weather: 'rain', indoors: true });
        expect(readJudgedLookFrom('{"look":{"weather":"sky","indoors":"yes"}}')).toEqual({ weather: null, indoors: null });
        for (const reply of ['{}', 'no json', '{"look":"rain"}', '{"look":null}', '{"look":[]}']) expect(readJudgedLookFrom(reply)).toEqual({ weather: null, indoors: null });
    });

    it('keeps what was noted for what is missing, and notes only a change', () => {
        expect(applyLook(null, { weather: null, indoors: null })).toEqual([]);
        expect(applyLook(null, { weather: 'rain', indoors: null })).toEqual([{ kind: DetailKind.Look, characterId: null, value: lookValue({ weather: 'rain', indoors: false }) }]);
        expect(applyLook({ weather: 'rain', indoors: false }, { weather: null, indoors: true })[0].value).toBe(lookValue({ weather: 'rain', indoors: true }));
        expect(applyLook({ weather: 'rain', indoors: true }, { weather: 'clear', indoors: null })[0].value).toBe(lookValue({ weather: 'clear', indoors: true }));
        expect(applyLook({ weather: 'rain', indoors: true }, { weather: 'rain', indoors: true })).toEqual([]);
    });

    it('is the newest record, past one that cannot be read, and none before any', () => {
        expect(currentLook([])).toBeNull();
        expect(currentLook([record(lookValue({ weather: 'fog', indoors: false })), { kind: DetailKind.Weather, value: 'sunny' }, record('broken')])).toEqual({ weather: 'fog', indoors: false });
    });
});

describe('The place in its weather (HTTP)', () => {
    let t: TestApp;
    let stage: StageManagerService;

    beforeAll(async () => {
        t = await startTestApp();
        stage = t.app.get(StageManagerService);
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    const exists = (file: string) =>
        access(path.join(t.imageDir, file)).then(
            () => true,
            () => false,
        );
    const judged = () => t.gateway.textCalls('judge').map(({ messages, maxTokens }) => ({ messages, maxTokens }));
    const drawn = () => t.gateway.imageCalls('place_picture');
    const at = (place: string, answer: unknown) => judgement({ details: { place }, look: answer });

    it('asks the Judge nothing in a Chat that does not dress the stage: its prompt is byte for byte what it was', async () => {
        const { storyId } = await stageStory(t);
        await t.http.post(`/api/stories/${storyId}/places`).send({ name: 'The camp' }).expect(201);
        const prompts = async (dressStage: boolean) => {
            t.gateway.reset();
            const chatId = await stageChat(t, storyId, dressStage);
            if (dressStage) t.gateway.scriptImage('place_picture', picture('camp'), picture('camp-rain'));
            await playTurn(t, storyId, chatId, judgement({ details: { place: 'The camp', weather: 'heavy rain' }, look: look('rain') }));
            await playTurn(t, storyId, chatId, judgement());
            return { asked: judged(), chatId };
        };
        const plain = await prompts(false);
        expect(t.gateway.imageCalls()).toEqual([]);
        // A look answered unasked is not noted.
        const noted: unknown[] = await t.app.get(DataSource).query(`SELECT 1 FROM "detail_change" WHERE "chat_id" = $1 AND "kind" = 'look'`, [plain.chatId]);
        expect(noted).toEqual([]);
        const dressed = await prompts(true);

        // The two prompts as commit 7bfd0a5 builds them, taken before the look was added.
        expect(plain.asked.map((one) => createHash('sha256').update(JSON.stringify(one)).digest('hex'))).toEqual([
            'f96fc31bdb092a599d8b98830b983e8d1d2b1ed9c9cdc6b5000e576c61d68a85',
            '46a5357b494f8612b07e38d59d067b7d3fa0748eed2e6b66b5f09cf4a1a9b4e8',
        ]);
        // A dressed Chat's is that prompt with the field, the section and its room, and nothing else.
        const sections = [judgeLookSection(null), judgeLookSection({ weather: 'rain', indoors: false })];
        dressed.asked.forEach((one, index) => {
            expect(one.messages[0].content).toContain(`,\n ${LOOK_SHAPE}}\nEmpty arrays`);
            expect({
                messages: [
                    { ...one.messages[0], content: one.messages[0].content.replace(`,\n ${LOOK_SHAPE}`, '') },
                    { ...one.messages[1], content: one.messages[1].content.replace(`\n\n${sections[index]}`, '') },
                ],
                maxTokens: (one.maxTokens ?? 0) - LOOK_EXTRA_TOKENS,
            }).toEqual(plain.asked[index]);
        });
    });

    it('draws the clear place first and edits the rain from it; clear again shows the clear one, and an earlier line its own moment', async () => {
        const { storyId } = await stageStory(t);
        const chatId = await stageChat(t, storyId);
        t.gateway.scriptImage('place_picture', picture('camp'), picture('camp-rain'));

        const rain = await playTurn(t, storyId, chatId, at('the camp', look('rain')));

        expect(drawn().map((call) => call.referenceImages ?? [])).toEqual([[], [{ bytes: jpeg('camp'), mimeType: 'image/jpeg' }]]);
        expect(drawn()[1].prompt).toBe(weatherPrompt('rain', false));
        expect(rain.stage!.placePicturePath).toMatch(/\/place-rain-[0-9a-f]+\.jpg$/);
        expect(rain.stage!.places).toEqual([{ messageId: rain.messages.at(-1)!.id, imagePath: rain.stage!.placePicturePath }]);
        // The Info box does not show it.
        expect(rain).not.toHaveProperty('look');

        const clear = await playTurn(t, storyId, chatId, judgement({ look: look('clear') }));
        const still = await playTurn(t, storyId, chatId, judgement({ look: look('hail') }));

        expect(drawn()).toHaveLength(2);
        expect(still.stage!.placePicturePath).toMatch(/\/place-[0-9a-f]{12}\.jpg$/);
        expect(still.stage!.places).toEqual([
            { messageId: rain.messages.at(-1)!.id, imagePath: rain.stage!.placePicturePath },
            { messageId: clear.messages.at(-1)!.id, imagePath: still.stage!.placePicturePath },
        ]);

        // With the switch off, only clear pictures.
        const off = await t.http.patch(`/api/stories/${storyId}/chats/${chatId}`).send({ dressStage: false }).expect(200);
        expect(off.body.stage).toMatchObject({ placePicturePath: still.stage!.placePicturePath, places: [{ messageId: rain.messages.at(-1)!.id, imagePath: still.stage!.placePicturePath }] });
    });

    it('shows the clear picture until the weather one is ready, and when it fails', async () => {
        const { storyId } = await stageStory(t);
        const chatId = await stageChat(t, storyId);
        // Nothing scripted for the second draw: the call fails.
        t.gateway.scriptImage('place_picture', picture('camp'));
        const chat = await playTurn(t, storyId, chatId, at('the camp', look('storm')));
        expect(drawn()).toHaveLength(2);
        expect(chat.stage!.placePicturePath).toMatch(/\/place-[0-9a-f]{12}\.jpg$/);
        // Not asked for again within half an hour.
        await playTurn(t, storyId, chatId, judgement({ look: look('storm') }));
        expect(drawn()).toHaveLength(2);
    });

    it('walking indoors in the rain is another picture; going in under a clear sky is not', async () => {
        const { storyId } = await stageStory(t);
        const chatId = await stageChat(t, storyId);
        t.gateway.scriptImage('place_picture', picture('yard'), picture('yard-rain'), picture('hall'), picture('hall-rain-in'), picture('hall-rain-out'));
        await playTurn(t, storyId, chatId, at('the yard', look('rain')));
        const inside = await playTurn(t, storyId, chatId, at('the hall', look('rain', true)));

        expect(drawn()[3].referenceImages).toEqual([{ bytes: jpeg('hall'), mimeType: 'image/jpeg' }]);
        expect(drawn()[3].prompt).toBe(weatherPrompt('rain', true));
        // The place and its look changed in one Message: one entry.
        expect(inside.stage!.places).toHaveLength(2);
        expect(inside.stage!.places[1].imagePath).toBe(inside.stage!.placePicturePath);

        const out = await playTurn(t, storyId, chatId, judgement({ look: look('rain', false) }));
        expect(drawn()[4].prompt).toBe(weatherPrompt('rain', false));
        expect(out.stage!.placePicturePath).not.toBe(inside.stage!.placePicturePath);

        const cleared = await playTurn(t, storyId, chatId, judgement({ look: look('clear', false) }));
        const back = await playTurn(t, storyId, chatId, judgement({ look: look('clear', true) }));
        expect(drawn()).toHaveLength(5);
        expect(back.stage!.places).toEqual(cleared.stage!.places);
    });

    it('a rollback past the rain, a Regenerate and a Branch each carry the look as it stood', async () => {
        const { storyId } = await stageStory(t);
        const chatId = await stageChat(t, storyId);
        t.gateway.scriptImage('place_picture', picture('camp'), picture('camp-rain'));
        const dry = await playTurn(t, storyId, chatId, at('the camp', look('clear')));
        const clearPath = dry.stage!.placePicturePath;
        const wet = await playTurn(t, storyId, chatId, judgement({ look: look('rain') }));
        const rainPath = wet.stage!.placePicturePath;
        expect(rainPath).not.toBe(clearPath);
        const url = `/api/stories/${storyId}/chats/${chatId}/messages`;

        // Branches at the dry reply and at the wet one.
        const dryBranch = (await t.http.post(`${url}/${dry.messages.at(-1)!.id}/branch`).expect(201)).body.id as number;
        const wetBranch = (await t.http.post(`${url}/${wet.messages.at(-1)!.id}/branch`).expect(201)).body.id as number;
        expect((await readChat(t, storyId, dryBranch)).stage!.placePicturePath).toBe(clearPath);
        const branched = await readChat(t, storyId, wetBranch);
        expect(branched.stage!.placePicturePath).toBe(rainPath);
        expect(branched.stage!.places.map((entry) => entry.imagePath)).toEqual([clearPath, rainPath]);
        expect(branched.stage!.places[1].messageId).toBe(branched.messages.at(-1)!.id);

        // Regenerated: the reply that brought the rain is gone, and the Judge is told of the sky before it.
        t.gateway.scriptText('turn', { text: '@Nara: Sit.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judgement());
        t.gateway.scriptText('memory_extraction', '{"operations":[]}');
        await t.http.post(`${url}/${wet.messages.at(-1)!.id}/regenerate`).expect(200);
        const again = await settledChat(t, storyId, chatId);
        expect(again.stage!.placePicturePath).toBe(clearPath);
        expect(judged().at(-1)!.messages[1].content).toContain('Noted before: "weather": "clear", "indoors": false');

        // An edit further back takes the place away too.
        t.gateway.scriptText('turn', { text: '@Nara: Morning.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judgement());
        t.gateway.scriptText('memory_extraction', '{"operations":[]}');
        await t.http.patch(`${url}/${again.messages[1].id}`).send({ text: 'Good morning.' }).expect(200);
        expect((await settledChat(t, storyId, chatId)).stage!.places).toEqual([]);
    });

    it('a clear picture redrawn or uploaded drops the weather made from it, in its light alone; another light is never edited from a weather', async () => {
        const { storyId } = await stageStory(t);
        const place = (await t.http.post(`/api/stories/${storyId}/places`).send({ name: 'The camp' }).expect(201)).body.places[0] as { id: number };
        const placeUrl = `/api/stories/${storyId}/places/${place.id}`;
        const chatId = await stageChat(t, storyId);
        t.gateway.scriptImage('place_picture', picture('day'), picture('day-rain'), picture('evening'), picture('evening-rain'));
        const day = await playTurn(t, storyId, chatId, at('The camp', look('rain')));
        const evening = await playTurn(t, storyId, chatId, judgement({ time_of_day: 'evening', look: look('rain') }));
        // The evening is lit from the clear day, and its rain edited from the clear evening.
        expect(drawn().map((call) => call.referenceImages?.[0]?.bytes.subarray(4).toString() ?? null)).toEqual([null, 'day', 'day', 'evening']);

        // The Story editor and the Map know the clear ones only.
        const editor = (await t.http.get(`/api/stories/${storyId}/places`).expect(200)).body;
        for (const light of ['day', 'evening']) expect(editor.places[0].pictures[light].imagePath).toMatch(/\/place-[0-9a-f]{12}\.jpg$/);

        // A redraw that fails keeps everything.
        await t.http.post(`${placeUrl}/draw`).send({ light: 'evening' }).expect((response) => expect(response.status).toBeGreaterThanOrEqual(500));
        expect((await readChat(t, storyId, chatId)).stage!.placePicturePath).toBe(evening.stage!.placePicturePath);

        await t.http.put(`${placeUrl}/pictures/evening`).attach('image', jpeg('evening-2'), 'x.jpg').expect(200);
        expect(await exists(evening.stage!.placePicturePath!)).toBe(false);
        expect(await exists(day.stage!.placePicturePath!)).toBe(true);
        expect((await readChat(t, storyId, chatId)).stage!.placePicturePath).toMatch(/\/place-[0-9a-f]{12}\.jpg$/);

        // The next round edits the rain from the new one; a redraw drops that in turn.
        t.gateway.scriptImage('place_picture', picture('evening-2-rain'));
        const redone = await playTurn(t, storyId, chatId, judgement());
        expect(drawn().at(-1)!.referenceImages).toEqual([{ bytes: jpeg('evening-2'), mimeType: 'image/jpeg' }]);
        t.gateway.scriptImage('place_picture', picture('evening-3'));
        await t.http.post(`${placeUrl}/draw`).send({ light: 'evening' }).expect(201);
        expect(await exists(redone.stage!.placePicturePath!)).toBe(false);

        // Renamed, the Place takes its weather along; removed, everything goes.
        await t.http.patch(placeUrl).send({ name: 'The old camp' }).expect(200);
        const keys: { place_key: string }[] = await t.app.get(DataSource).query(`SELECT DISTINCT "place_key" FROM "place_picture" WHERE "story_id" = $1`, [storyId]);
        expect(keys).toEqual([{ place_key: 'the old camp' }]);
        await t.http.delete(placeUrl).expect(200);
        expect(await exists(day.stage!.placePicturePath!)).toBe(false);
    });

    it('a weather picture whose clear one is replaced while it is drawn is thrown away, and drawn again from the new one', async () => {
        const { storyId } = await stageStory(t);
        const place = (await t.http.post(`/api/stories/${storyId}/places`).send({ name: 'The camp' }).expect(201)).body.places[0] as { id: number };
        await t.http.put(`/api/stories/${storyId}/places/${place.id}/pictures/day`).attach('image', jpeg('day-1'), 'x.jpg').expect(200);
        const chatId = await stageChat(t, storyId);
        t.gateway.scriptImage('place_picture', picture('rain-1', 400), picture('rain-2'));
        t.gateway.scriptText('turn', { text: '@Nara: You came back.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', at('The camp', look('rain')));
        t.gateway.scriptText('memory_extraction', '{"operations":[]}');
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'Hello.' }).expect(201);
        await vi.waitFor(() => expect(drawn()).toHaveLength(1), { timeout: 5_000, interval: 10 });
        await t.http.put(`/api/stories/${storyId}/places/${place.id}/pictures/day`).attach('image', jpeg('day-2'), 'x.jpg').expect(200);
        await stage.idle(chatId);

        const rows = () => t.app.get(DataSource).query(`SELECT "weather", "status" FROM "place_picture" WHERE "story_id" = $1`, [storyId]);
        expect(await rows()).toEqual([{ weather: 'clear', status: 'ready' }]);
        await playTurn(t, storyId, chatId, judgement());
        expect(drawn()[1].referenceImages).toEqual([{ bytes: jpeg('day-2'), mimeType: 'image/jpeg' }]);
        expect(await rows()).toContainEqual({ weather: 'rain', status: 'ready' });
    });

    it('the migration keeps every picture there as a clear one, and undoes cleanly on a filled database', async () => {
        const { storyId } = await stageStory(t);
        const chatId = await stageChat(t, storyId);
        t.gateway.scriptImage('place_picture', picture('camp'), picture('camp-snow'));
        const chat = await playTurn(t, storyId, chatId, judgement({ details: { place: 'the camp', weather: 'snow' }, look: look('snow') }));
        expect(chat.stage!.placePicturePath).toContain('place-snow');

        const client = new pg.Client({ connectionString: t.databaseUrl });
        const dataSource = createDataSource(t.databaseUrl);
        await client.connect();
        await dataSource.initialize();
        try {
            // PaintedRooms, Signature, IntroducedAs and Introductions follow StageWeather, so they come down first.
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            const before = (await client.query(`SELECT * FROM "place_picture" WHERE "story_id" = $1`, [storyId])).rows;
            expect(before).toHaveLength(1);
            expect(before[0]).not.toHaveProperty('weather');
            expect((await client.query(`SELECT "kind" FROM "detail_change" WHERE "chat_id" = $1 ORDER BY "id"`, [chatId])).rows).toEqual([{ kind: 'place' }, { kind: 'weather' }]);
            await expect(client.query(`INSERT INTO "detail_change" ("chat_id", "kind", "value") VALUES ($1, 'look', '{}')`, [chatId])).rejects.toThrow();
            await expect(client.query(`INSERT INTO "place_picture" ("story_id", "place_key", "light", "status") VALUES ($1, 'the camp', 'day', 'ready')`, [storyId])).rejects.toThrow();

            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual(['StageWeather1764810000000', 'Introductions1764820000000', 'IntroducedAs1764830000000', 'Signature1764840000000', 'PaintedRooms1764850000000', 'PlacesInside1764860000000', 'PaintedMap1764870000000']);
            expect((await client.query(`SELECT * FROM "place_picture" WHERE "story_id" = $1`, [storyId])).rows).toEqual([{ ...before[0], weather: 'clear', indoors: false }]);
            await expect(client.query(`INSERT INTO "place_picture" ("story_id", "place_key", "light", "weather", "status") VALUES ($1, 'x', 'day', 'sky', 'ready')`, [storyId])).rejects.toThrow();
            await expect(client.query(`INSERT INTO "place_picture" ("story_id", "place_key", "light", "indoors", "status") VALUES ($1, 'x', 'day', true, 'ready')`, [storyId])).rejects.toThrow();
        } finally {
            await client.end();
            await dataSource.destroy();
        }
    });
});
