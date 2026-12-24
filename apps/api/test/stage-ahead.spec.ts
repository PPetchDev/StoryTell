import { DataSource } from 'typeorm';

import { ModelScopeQuotaUsedUpError, ProviderOutageError } from '../src/errors/model-gateway.errors.js';
import { STAGE_DAILY_PICTURES, StageManagerService } from '../src/manager/chat/stage/stage.service.js';
import { MODELSCOPE_BASE_URL } from '../src/service/model-gateway/real/modelscope-client.js';
import { FREE_ROUTE, jpeg, picture, readChat, stageChat, stageStory } from './harness/stage-chat.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/living-stage/issues/04-outfits-ahead.md: the order of a round, what is drawn ahead, and what is never paid for.

describe('Outfits drawn ahead', () => {
    let t: TestApp;
    let stage: StageManagerService;
    let db: DataSource;

    beforeAll(async () => {
        t = await startTestApp();
        stage = t.app.get(StageManagerService);
        db = t.app.get(DataSource);
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        t.gateway.reset();
        await t.http.patch('/api/settings').send({ imageRoutes: { place: null, outfit_sprite: null } }).expect(200);
    });

    afterAll(async () => {
        await t.close();
    });

    const free = () => t.http.patch('/api/settings').send({ imageRoutes: { place: FREE_ROUTE, outfit_sprite: FREE_ROUTE } }).expect(200);

    /** Notes details on the Chat's Opening, oldest first, as judgements would have. */
    async function note(storyId: number, chatId: number, ...records: [kind: string, characterId: number | null, value: string][]): Promise<void> {
        const messageId = (await readChat(t, storyId, chatId)).messages[0].id;
        for (const [kind, characterId, value] of records) {
            await db.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, $2, $3, $4, $5)`, [chatId, kind, characterId, value, messageId]);
        }
    }

    async function dress(storyId: number, chatId: number): Promise<void> {
        stage.dress(storyId, chatId);
        await stage.idle(chatId);
    }

    const script = (count: number) => t.gateway.scriptImage('outfit_sprite', ...Array.from({ length: count }, (_, n) => picture(`sprite-${n}`)));

    /** What was drawn, in order: a place, or an outfit by its words or, for a feeling, `feeling`; cut-outs left out. */
    const drawn = () =>
        t.gateway
            .imageCalls()
            .filter((call) => call.kind !== 'image_cutout')
            .map((call) => {
                if (call.kind === 'place_picture') return /weather and sky/.test(call.prompt) ? 'weather' : 'place';
                const who = call.referenceImages![0].bytes.subarray(4).toString();
                const what = /with this outfit only: (.+?)\. Do not keep/.exec(call.prompt)?.[1] ?? /worn (over them: .+?)\. It hangs/.exec(call.prompt)?.[1];
                return what ? `${who}: ${what}` : 'feeling';
            });

    /** Records `count` pictures of the Chat's stage as drawn, `hoursAgo`. */
    async function drewBefore(storyId: number, chatId: number, count: number, kind = 'outfit_sprite', hoursAgo = 1): Promise<void> {
        await db.query(
            `INSERT INTO "usage_record" ("kind", "pool", "model", "host", "images", "cost_usd", "story_id", "chat_id", "user_id", "created_at")
             SELECT $3, 'image', 'Qwen/Qwen-Image-2.1', 'modelscope', 1, 0, $1, $2, "user_id", now() - make_interval(hours => $5) FROM "story", generate_series(1, $4::int) WHERE "id" = $1`,
            [storyId, chatId, kind, count, hoursAgo],
        );
    }

    /** The fake records no usage; this makes each picture count, as the real gateway does. */
    function recordDraws(storyId: number, chatId: number): void {
        const generate = t.gateway.generateImage.bind(t.gateway);
        vi.spyOn(t.gateway, 'generateImage').mockImplementation(async (request) => {
            const result = await generate(request);
            await drewBefore(storyId, chatId, 1, request.kind, 0);
            return result;
        });
    }

    it('draws in order: the place, its weather, the speaker and her feelings, the others now, then earlier outfits, newest first', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai', 'Vell']);
        const chatId = await stageChat(t, storyId);
        await note(
            storyId, chatId,
            ['outfit', ids.Kai, 'a leather tunic'],
            ['outfit', ids.Nara, 'a wool gown'],
            ['place', null, 'the camp'],
            ['look', null, '{"weather":"rain","indoors":false}'],
            ['outfit', ids.Vell, 'an oilskin coat'],
            ['outfit', ids.Kai, 'a grey uniform'],
            ['outfit', ids.Nara, 'a silk robe'],
        );
        await db.query(`UPDATE "message_part" SET "emotion" = 'joy' WHERE "character_id" = $1`, [ids.Nara]);
        t.gateway.scriptImage('place_picture', picture('camp'), picture('camp-rain'));
        script(6);

        await dress(storyId, chatId);

        expect(drawn()).toEqual(['place', 'weather', 'Nara: a silk robe', 'feeling', 'Kai: a grey uniform', 'Vell: over them: an oilskin coat', 'Nara: a wool gown', 'Kai: a leather tunic']);
        // Plain drawings alone, each once: nothing is left to draw.
        await dress(storyId, chatId);
        expect(drawn()).toHaveLength(8);
    });

    it('skips no Reference image, nothing worn, the usual clothes, and an outfit drawn, or tried, in other words', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai', 'Vell', 'Orrin']);
        await db.query(`UPDATE "character" SET "reference_image_path" = NULL WHERE "id" = $1`, [ids.Orrin]);
        const chatId = await stageChat(t, storyId);
        await note(
            storyId, chatId,
            ['outfit', ids.Kai, 'a grey wool uniform, brass buttons, boots'],
            ['outfit', ids.Kai, 'a wand in hand'],
            ['outfit', ids.Kai, 'grey wool uniform, brass buttons, muddy boots'],
            ['outfit', ids.Vell, 'a linen shift'],
            ['outfit', ids.Orrin, 'a silk robe'],
        );
        // The first wording fails, and the older one of the same clothes is not asked for in its place.
        t.gateway.scriptImage('outfit_sprite', new ProviderOutageError('down'));
        await dress(storyId, chatId);
        expect(drawn()).toEqual(['Kai: grey wool uniform, brass buttons, boots']);
        await dress(storyId, chatId);
        // Failed lately, it waits for its half hour; the older wording is its own drawing meanwhile only once that has passed.
        await db.query(`UPDATE "outfit_sprite" SET "created_at" = now() - interval '31 minutes' WHERE "chat_id" = $1`, [chatId]);
        t.gateway.reset();
        script(1);
        await dress(storyId, chatId);
        expect(drawn()).toEqual(['Kai: grey wool uniform, brass buttons, boots']);
        await dress(storyId, chatId);
        expect(drawn()).toHaveLength(1);
    });

    it('gives way to a newer round after the picture in hand, which draws its own needs first', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
        const chatId = await stageChat(t, storyId);
        await note(storyId, chatId, ...['a silk robe', 'a wool gown', 'a grey uniform'].map((outfit): [string, number, string] => ['outfit', ids.Kai, outfit]));
        t.gateway.scriptImage('outfit_sprite', picture('one', 300), picture('two'), picture('three'), picture('four'));
        stage.dress(storyId, chatId);
        await vi.waitFor(() => expect(drawn()).toHaveLength(1), { timeout: 5_000, interval: 10 });
        await note(storyId, chatId, ['outfit', ids.Nara, 'a velvet dress']);
        await dress(storyId, chatId);

        expect(drawn()).toEqual(['Kai: a grey uniform', 'Nara: a velvet dress', 'Kai: a wool gown', 'Kai: a silk robe']);
        // The one in hand was finished, its cut-out too.
        expect((await readChat(t, storyId, chatId)).stage!.outfits.find((outfit) => outfit.characterId === ids.Kai)!.sprites[0].cutOut).toBe(true);
    });

    it('draws the twentieth picture of the day and not the twenty-first; cut-outs, refusals and yesterday do not count', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
        const chatId = await stageChat(t, storyId);
        await note(storyId, chatId, ['outfit', ids.Kai, 'a silk robe'], ['outfit', ids.Kai, 'a wool gown'], ['outfit', ids.Kai, 'a grey uniform']);
        expect(STAGE_DAILY_PICTURES).toBe(20);
        await drewBefore(storyId, chatId, 9, 'place_picture');
        await drewBefore(storyId, chatId, 9);
        await drewBefore(storyId, chatId, 30, 'image_cutout');
        await drewBefore(storyId, chatId, 30, 'outfit_sprite', 25);
        recordDraws(storyId, chatId);
        // A failure draws nothing: the 19th and the 20th are still to come.
        t.gateway.scriptImage('outfit_sprite', new ProviderOutageError('down'), picture('19'), picture('20'), picture('21'));
        await dress(storyId, chatId);
        expect(drawn()).toHaveLength(3);
        await note(storyId, chatId, ['outfit', ids.Kai, 'a leather tunic']);
        await dress(storyId, chatId);
        expect(drawn()).toHaveLength(3);
        expect(await stage['stage'].drawnToday(chatId)).toBe(20);
    });

    it('on a free host asks nothing of Venice: a used-up pool and a spent dollar stop only what Venice draws', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
        const chatId = await stageChat(t, storyId);
        await note(storyId, chatId, ['outfit', ids.Kai, 'a silk robe'], ['outfit', ids.Kai, 'a wool gown']);
        await db.query(
            `INSERT INTO "usage_record" ("kind", "pool", "model", "host", "images", "cost_usd", "story_id", "chat_id", "user_id") SELECT 'outfit_sprite', 'image', 'x', 'venice', 1, 1.05, $1, $2, "user_id" FROM "story" WHERE "id" = $1`,
            [storyId, chatId],
        );
        t.gateway.setRemainingCredit({ image: { remainingUsd: 0, limitUsd: 8 } });
        script(2);
        await dress(storyId, chatId);
        expect(drawn()).toEqual([]);
        await free();
        await dress(storyId, chatId);
        expect(drawn()).toHaveLength(2);
        // Only a remover that costs nothing, asked for by name.
        expect(t.gateway.imageCalls('image_cutout').map((call) => call.cutoutBy)).toEqual(['own', 'own']);
    });

    it('cuts out with the soft remover where there is no other free one, and keeps the drawing uncut when that cannot', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
        const chatId = await stageChat(t, storyId);
        await free();
        vi.spyOn(t.gateway, 'ownCutoutAvailable').mockReturnValue(false);
        await note(storyId, chatId, ['outfit', ids.Kai, 'a silk robe'], ['outfit', ids.Kai, 'a wool gown']);
        script(2);
        t.gateway.scriptImage('image_cutout', { image: { bytes: Buffer.from('soft'), mimeType: 'image/webp' } }, new ProviderOutageError('unsuitable'));
        await dress(storyId, chatId);
        expect(t.gateway.imageCalls('image_cutout').map((call) => call.cutoutBy)).toEqual(['soft', 'soft']);
        const rows: { cut_out: boolean; image_path: string; source_path: string }[] = await db.query(`SELECT "cut_out", "image_path", "source_path" FROM "outfit_sprite" WHERE "chat_id" = $1 ORDER BY "id"`, [chatId]);
        expect(rows[0]).toMatchObject({ cut_out: true, image_path: expect.stringMatching(/-cutout-[0-9a-f]+\.webp$/) });
        expect(rows[1].cut_out).toBe(false);
        expect(rows[1].image_path).toBe(rows[1].source_path);
    });

    it('a used-up free quota ends the round with one call; the picture is tried again half an hour on and nothing is lost', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
        const chatId = await stageChat(t, storyId);
        await free();
        await note(storyId, chatId, ['place', null, 'the camp'], ['outfit', ids.Kai, 'a silk robe'], ['outfit', ids.Kai, 'a wool gown']);
        t.gateway.scriptImage('place_picture', picture('camp'));
        t.gateway.scriptImage('outfit_sprite', new ModelScopeQuotaUsedUpError());
        await dress(storyId, chatId);
        expect(drawn()).toEqual(['place', 'Kai: a wool gown']);

        await db.query(`UPDATE "outfit_sprite" SET "created_at" = now() - interval '31 minutes' WHERE "chat_id" = $1`, [chatId]);
        script(2);
        await dress(storyId, chatId);
        expect(drawn()).toEqual(['place', 'Kai: a wool gown', 'Kai: a wool gown', 'Kai: a silk robe']);
    });

    it('with the switch off draws nothing', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
        const chatId = await stageChat(t, storyId, false);
        await note(storyId, chatId, ['place', null, 'the camp'], ['look', null, '{"weather":"rain","indoors":false}'], ['outfit', ids.Kai, 'a silk robe']);
        await dress(storyId, chatId);
        expect(t.gateway.imageCalls()).toEqual([]);
    });

    it('drawing a Place by hand on a free host answers a plain error, with Venice used up too, and keeps the old picture', async () => {
        const { storyId } = await stageStory(t);
        await free();
        t.gateway.setRemainingCredit({ image: { remainingUsd: 0, limitUsd: 8 } });
        const place = (await t.http.post(`/api/stories/${storyId}/places`).send({ name: 'The camp' }).expect(201)).body.places[0] as { id: number };
        const draw = () => t.http.post(`/api/stories/${storyId}/places/${place.id}/draw`).send({ light: 'day' });
        t.gateway.scriptImage('place_picture', picture('camp'), new ModelScopeQuotaUsedUpError(), new ProviderOutageError('ModelScope: the task failed'));
        const first = (await draw().expect(201)).body.places[0].pictures.day;
        expect((await draw().expect(429)).body.error).toMatchObject({ code: '429.001.007', message: "Today's free ModelScope quota is used up." });
        expect((await draw().expect(502)).body.error.message).toBe('ModelScope: the task failed');
        expect((await t.http.get(`/api/stories/${storyId}/places`).expect(200)).body.places[0].pictures.day).toEqual(first);
    });
});

describe('A free host failing, through the real gateway', () => {
    it('makes no paid call at all: every request of the round goes to that host, the cut-out to none', async () => {
        const asked: string[] = [];
        let fail = true;
        const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
        const t = await startTestApp({
            modelGateway: 'real',
            providerKeys: { openRouter: 'sk-or-test', venice: 'venice-test', modelScope: 'ms-test' },
            fetch: async (url) => {
                asked.push(url);
                if (url.endsWith('/images/generations')) return fail ? new Response('{}', { status: 400 }) : json({ task_id: 'task-1' });
                if (url.includes('/tasks/')) return json({ task_status: 'SUCCEED', output_images: [`${MODELSCOPE_BASE_URL}/out.png`] });
                if (url.endsWith('/out.png')) return new Response(new Uint8Array(jpeg('drawn')), { status: 200, headers: { 'content-type': 'image/jpeg' } });
                throw new Error(`no answer for ${url}`);
            },
        });
        try {
            const stage = t.app.get(StageManagerService);
            const db = t.app.get(DataSource);
            await t.http.patch('/api/settings').send({ imageRoutes: { place: FREE_ROUTE, outfit_sprite: FREE_ROUTE } }).expect(200);
            const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
            const chatId = await stageChat(t, storyId);
            const notes: [string, number | null, string][] = [['place', null, 'the camp'], ['look', null, '{"weather":"rain","indoors":false}'], ['outfit', ids.Kai, 'a wool gown']];
            for (const [kind, characterId, value] of notes) await db.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value") VALUES ($1, $2, $3, $4)`, [chatId, kind, characterId, value]);
            const round = async () => {
                asked.length = 0;
                stage.dress(storyId, chatId);
                await stage.idle(chatId);
                expect(asked.filter((url) => !url.startsWith(MODELSCOPE_BASE_URL))).toEqual([]);
                return asked.filter((url) => url.endsWith('/images/generations')).length;
            };
            // The place, then the outfit; the weather waits for a clear picture.
            expect(await round()).toBe(2);
            // The host is back (one picture: each waits a real 5 s for its task): drawn, and kept uncut, as neither free remover can cut it here.
            fail = false;
            await db.query(`UPDATE "outfit_sprite" SET "created_at" = now() - interval '31 minutes'`);
            expect(await round()).toBe(1);
            const sprites: { status: string; cut_out: boolean }[] = await db.query(`SELECT "status", "cut_out" FROM "outfit_sprite"`);
            expect(sprites).toEqual([{ status: 'ready', cut_out: false }]);
            const spent: { host: string; usd: string }[] = await db.query(`SELECT DISTINCT "host", "cost_usd"::text AS "usd" FROM "usage_record"`);
            expect(spent.map((row) => [row.host, Number(row.usd)])).toEqual([['modelscope', 0]]);
        } finally {
            await t.close();
        }
    });
});
