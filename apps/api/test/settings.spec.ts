import { DataSource } from 'typeorm';

import { QwenImageOnAlibaba1764680000000 } from '../src/migration/1764680000000-QwenImageOnAlibaba.js';
import { ImageRoutes1764690000000 } from '../src/migration/1764690000000-ImageRoutes.js';
import { FAKE_NANOGPT_PLAY_MODELS } from '../src/service/model-gateway/fake-model-gateway.js';
import { CANDIDATE_MODELS } from '../src/service/model-gateway/real/model-table.js';
import { startTestApp, TestApp } from './harness/test-app.js';

describe('Settings', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    it('starts with the spec defaults and lists the models that can be chosen', async () => {
        const { body } = await t.http.get('/api/settings').expect(200);

        expect(body.settings).toMatchObject({
            playModel: 'glm-5.3',
            imageModel: 'seedream-v4-edit',
            textLowCreditPercent: 20,
            imageLowCreditPercent: 20,
            textCreditCapUsd: 22,
            imageCreditCapUsd: 8,
            snapshotSize: '1K',
        });
        expect(body.playModels.map((m: { id: string }) => m.id)).toEqual(['glm-5.3', 'deepseek-v4-pro', 'glm-5.3-flash-uncensored', 'muse-spark-1.3-contributor']);
        // .scratch/glm-flash-uncensored/spec.md: served by NanoGPT alone, which the price line says.
        // Muse Spark has no ZDR route, so Meta may train on Chat text: `zdr: false` brings Settings' warning.
        expect(body.playModels.map((m: { id: string; onlyOn: string | null; zdr: boolean }) => [m.id, m.onlyOn, m.zdr])).toEqual([
            ['glm-5.3', null, true],
            ['deepseek-v4-pro', null, true],
            ['glm-5.3-flash-uncensored', 'nanogpt', true],
            ['muse-spark-1.3-contributor', 'nanogpt', false],
        ]);
        expect(body.playModels[3].samplers.map((s: { param: string }) => s.param)).toEqual(['temperature', 'topP']);
        // List prices per million tokens from OpenRouter's endpoints API on DeepInfra, and a long
        // turn: the 32k prompt budget uncached plus the Long reply's 1,400 output tokens, to the cent.
        // GLM-5.3: 32,000 × $0.5625/M + 1,400 × $2.50/M = $0.0215 → $0.02.
        // DeepSeek V4 Pro: 32,000 × $1.30/M + 1,400 × $2.60/M = $0.0452 → $0.05.
        expect(
            body.playModels.map((m: Record<string, unknown>) => [m.id, m.label, m.priceUsdPerMillion, m.longTurnUsd]),
        ).toEqual([
            ['glm-5.3', 'GLM-5.3', { input: 0.5625, output: 2.5, cachedInput: 0.125 }, 0.02],
            ['deepseek-v4-pro', 'DeepSeek V4 Pro', { input: 1.3, output: 2.6, cachedInput: 0.1 }, 0.05],
            // NanoGPT's list price: 32,000 × $0.20/M + 1,400 × $0.80/M = $0.0075, shown as the $0.01 floor.
            ['glm-5.3-flash-uncensored', 'GLM-5.3 Flash Uncensored', { input: 0.2, output: 0.8, cachedInput: 0.07 }, 0.01],
            // NanoGPT's list price, no cached price listed: 32,000 × $0.10/M + 1,400 × $0.20/M = $0.0035, the $0.01 floor.
            ['muse-spark-1.3-contributor', 'Muse Spark 1.3 Contributor', { input: 0.1, output: 0.2, cachedInput: 0.1 }, 0.01],
        ]);
        expect(body.imageModels.map((m: { id: string }) => m.id)).toEqual([
            'seedream-v4-edit',
            'seedream-v5-pro-edit',
            'qwen-edit-uncensored',
            // The fake says an Alibaba key is set (.scratch/alibaba-snapshots/spec.md).
            'qwen-image-3.0-pro',
        ]);
        expect(body.imageModels[1].label).toBe('Seedream V5 Pro edit (Venice, $0.06)');
        // .scratch/own-cutout/spec.md: the fake has both makers, as the live app does. A cut-out is free by default, and Venice's has its price.
        expect(body).toMatchObject({ cutoutPriceUsd: 0, freeCutout: true, softCutoutEnlarges: false, veniceCutoutPriceUsd: 0.03 });
        // Each Snapshot model with the sizes it is offered at and what one Snapshot costs at each.
        expect(body.imageModels.map((m: { id: string; sizes: unknown }) => [m.id, m.sizes])).toEqual([
            ['seedream-v4-edit', [{ size: '1K', priceUsd: 0.05 }]],
            [
                'seedream-v5-pro-edit',
                [
                    { size: '1K', priceUsd: 0.06 },
                    { size: '2K', priceUsd: 0.11 },
                ],
            ],
            ['qwen-edit-uncensored', [{ size: '1K', priceUsd: 0.04 }]],
            ['qwen-image-3.0-pro', [{ size: '1K', priceUsd: 0 }, { size: '2K', priceUsd: 0 }]],
        ]);
    });

    describe('Snapshot size', () => {
        afterEach(async () => {
            await t.http.put('/api/settings').send({ imageModel: 'seedream-v4-edit', snapshotSize: '1K' }).expect(200);
        });

        it('takes 2K for a model offered at 2K', async () => {
            await t.http.put('/api/settings').send({ imageModel: 'seedream-v5-pro-edit', snapshotSize: '2K' }).expect(200);

            const { body } = await t.http.get('/api/settings').expect(200);
            expect(body.settings).toMatchObject({ imageModel: 'seedream-v5-pro-edit', snapshotSize: '2K' });
        });

        it('refuses 2K for a model not offered at 2K', async () => {
            const { body } = await t.http
                .put('/api/settings')
                .send({ imageModel: 'seedream-v4-edit', snapshotSize: '2K' })
                .expect(422);

            expect(body.error.code).toBe('422.002.011');
            const after = await t.http.get('/api/settings').expect(200);
            expect(after.body.settings.snapshotSize).toBe('1K');
        });

        it('goes back to 1K when the model changes to one without 2K', async () => {
            await t.http.put('/api/settings').send({ imageModel: 'seedream-v5-pro-edit', snapshotSize: '2K' }).expect(200);

            const { body } = await t.http.put('/api/settings').send({ imageModel: 'qwen-edit-uncensored' }).expect(200);

            expect(body.settings).toMatchObject({ imageModel: 'qwen-edit-uncensored', snapshotSize: '1K' });
        });
    });

    it('persists what is sent and keeps the rest', async () => {
        await t.http
            .put('/api/settings')
            .send({ playModel: 'deepseek-v4-pro', imageLowCreditPercent: 35, textCreditCapUsd: 25.5 })
            .expect(200);

        const { body } = await t.http.get('/api/settings').expect(200);

        expect(body.settings).toMatchObject({
            playModel: 'deepseek-v4-pro',
            imageModel: 'seedream-v4-edit',
            textLowCreditPercent: 20,
            imageLowCreditPercent: 35,
            textCreditCapUsd: 25.5,
            imageCreditCapUsd: 8,
        });
    });

    it('takes Muse Spark 1.3 Contributor as the play model, with its own Sampling', async () => {
        await t.http.put('/api/settings').send({ playModel: 'muse-spark-1.3-contributor' }).expect(200);
        await t.http.put('/api/settings/samplers/muse-spark-1.3-contributor').send({ temperature: 0.8, topP: 0.95 }).expect(200);

        const { body } = await t.http.get('/api/settings').expect(200);
        expect(body.settings.playModel).toBe('muse-spark-1.3-contributor');

        await t.http.put('/api/settings').send({ playModel: 'deepseek-v4-pro' }).expect(200);
    });

    it('never offers or takes a candidate play model before it has passed the smoke run', async () => {
        const candidates = Object.keys(CANDIDATE_MODELS);
        expect(candidates).toEqual(['kimi-k3.1-pro', 'kimi-k2.6', 'qwen3.5-397b']);

        const { body } = await t.http.get('/api/settings').expect(200);
        expect(body.playModels.map((m: { id: string }) => m.id).filter((id: string) => candidates.includes(id))).toEqual([]);
        for (const candidate of candidates) {
            const refused = await t.http.put('/api/settings').send({ playModel: candidate }).expect(400);
            expect(refused.body.error.code).toBe('400.000.000');
            await t.http.put(`/api/settings/samplers/${candidate}`).send({ temperature: 0.7 }).expect(400);
        }
        expect((await t.http.get('/api/settings').expect(200)).body.settings.playModel).toBe(body.settings.playModel);
    });

    it.each([
        { playModel: 'gpt-5' },
        { imageModel: 'flux' },
        { textLowCreditPercent: 120 },
        { imageCreditCapUsd: -1 },
        { snapshotSize: '4K' },
    ])('refuses %o', async (patch) => {
        const { body } = await t.http.put('/api/settings').send(patch).expect(400);

        expect(body.error.code).toBe('400.000.000');
    });

    it('moves a saved Wan 2.7 choice to Qwen Image 3 Pro, which replaced it on Alibaba', async () => {
        const dataSource = t.app.get(DataSource);
        const before = (await t.http.get('/api/settings').expect(200)).body.settings.imageModel;
        await dataSource.query(`UPDATE "settings" SET "image_model" = 'wan2.7-image'`);
        const runner = dataSource.createQueryRunner();
        try {
            await new QwenImageOnAlibaba1764680000000().up(runner);
        } finally {
            await runner.release();
        }

        expect((await t.http.get('/api/settings').expect(200)).body.settings.imageModel).toBe('qwen-image-3.0-pro');
        await t.http.put('/api/settings').send({ imageModel: before }).expect(200);
    });

    // .scratch/task-model-routes/spec.md, Part 2: the play model from the built-in list or the NanoGPT subscription.
    describe('Play provider', () => {
        afterEach(async () => {
            t.gateway.nanoGpt = true;
            t.gateway.nanoGptPlayList = { models: FAKE_NANOGPT_PLAY_MODELS, status: { listFetchedAt: '2026-12-08T00:00:00.000Z', listFailed: false } };
            await t.http.patch('/api/settings').send({ playProvider: 'builtin', nanoGptPlayModel: null }).expect(200);
        });

        it('starts on the built-in list and offers NanoGPT where it is set up', async () => {
            const { body } = await t.http.get('/api/settings').expect(200);

            expect(body.settings).toMatchObject({ playProvider: 'builtin', nanoGptPlayModel: null });
            expect(body.playProviders).toEqual([
                { id: 'builtin', label: 'Built-in list', available: true },
                { id: 'nanogpt', label: 'NanoGPT subscription', available: true },
            ]);
        });

        it("lists NanoGPT's models with Temperature and Top-p, and the context a model needs", async () => {
            const { body } = await t.http.get('/api/settings/nanogpt-play-models').expect(200);

            expect(body.models.map((m: { id: string }) => m.id)).toEqual(FAKE_NANOGPT_PLAY_MODELS.map((m) => m.id));
            expect(body.models[0]).toEqual(FAKE_NANOGPT_PLAY_MODELS[0]);
            expect(body.samplers.map((s: { param: string; suggested: number | null }) => [s.param, s.suggested])).toEqual([
                ['temperature', null],
                ['topP', null],
            ]);
            expect(body).toMatchObject({ minContextTokens: 40_000, status: { listFetchedAt: '2026-12-08T00:00:00.000Z', listFailed: false } });
        });

        it('takes a listed model with the provider, keeps it when going back to the built-in list, and takes its Sampling by id', async () => {
            const chosen = await t.http.patch('/api/settings').send({ playProvider: 'nanogpt', nanoGptPlayModel: 'sao10k/l3.3-euryale-70b' }).expect(200);
            expect(chosen.body.settings).toMatchObject({ playProvider: 'nanogpt', nanoGptPlayModel: 'sao10k/l3.3-euryale-70b' });

            const sampled = await t.http.put(`/api/settings/samplers/${encodeURIComponent('sao10k/l3.3-euryale-70b')}`).send({ temperature: 1.1, topP: 0.9 }).expect(200);
            expect(sampled.body.settings.samplers['sao10k/l3.3-euryale-70b']).toEqual({ temperature: 1.1, topP: 0.9 });
            const refused = await t.http.put(`/api/settings/samplers/${encodeURIComponent('sao10k/l3.3-euryale-70b')}`).send({ minP: 0.05 }).expect(422);
            expect(refused.body.error.code).toMatch(/^422\./);
            await t.http.put(`/api/settings/samplers/${encodeURIComponent('sao10k/l3.3-euryale-70b')}`).send({ minP: null, repetitionPenalty: null }).expect(200);

            const back = await t.http.patch('/api/settings').send({ playProvider: 'builtin' }).expect(200);
            expect(back.body.settings).toMatchObject({ playProvider: 'builtin', nanoGptPlayModel: 'sao10k/l3.3-euryale-70b' });
            // Saved, the model is taken again even while NanoGPT cannot be read.
            t.gateway.nanoGptPlayList = { models: [], status: { listFetchedAt: null, listFailed: true } };
            await t.http.patch('/api/settings').send({ playProvider: 'nanogpt', nanoGptPlayModel: 'sao10k/l3.3-euryale-70b' }).expect(200);
        });

        it('refuses NanoGPT where it is not set up, with 409', async () => {
            t.gateway.nanoGpt = false;

            const { body } = await t.http.get('/api/settings').expect(200);
            expect(body.playProviders[1]).toMatchObject({ id: 'nanogpt', available: false });
            const refused = await t.http.patch('/api/settings').send({ playProvider: 'nanogpt', nanoGptPlayModel: 'z-ai/glm-5.3' }).expect(409);
            expect(refused.body.error.code).toBe('409.001.008');
        });

        it.each([
            ['a model the subscription does not list', { playProvider: 'nanogpt', nanoGptPlayModel: 'openai/gpt-9' }, /does not list openai\/gpt-9/],
            ['a model too small for a turn', { playProvider: 'nanogpt', nanoGptPlayModel: 'gryphe/mythomax-l2-13b' }, /4,096 tokens at most.*40,000/],
            ['NanoGPT with no model', { playProvider: 'nanogpt' }, /Choose a model/],
            ['NanoGPT with its model cleared', { playProvider: 'nanogpt', nanoGptPlayModel: null }, /Choose a model/],
        ])('refuses %s with 422', async (_, patch, message) => {
            const { body } = await t.http.patch('/api/settings').send(patch).expect(422);

            expect(body.error.code).toBe('422.001.009');
            expect(body.error.message).toMatch(message);
            expect((await t.http.get('/api/settings').expect(200)).body.settings.playProvider).toBe('builtin');
        });

        it('says when the list could not be read, so the choice can be tried again', async () => {
            t.gateway.nanoGptPlayList = { models: [], status: { listFetchedAt: null, listFailed: true } };

            const { body } = await t.http.patch('/api/settings').send({ playProvider: 'nanogpt', nanoGptPlayModel: 'z-ai/glm-5.3' }).expect(422);
            expect(body.error.message).toMatch(/could not be read/);
        });

        it('refuses Sampling for a NanoGPT model that is not the one chosen', async () => {
            const { body } = await t.http.put(`/api/settings/samplers/${encodeURIComponent('z-ai/glm-5.3')}`).send({ temperature: 0.8 }).expect(400);
            expect(body.error.code).toBe('400.000.000');
        });

        it.each([{ playProvider: 'openai' }, { nanoGptPlayModel: '' }, { nanoGptPlayModel: 'x'.repeat(201) }, { nanoGptPlayModel: 5 }])('refuses %o with 400', async (patch) => {
            const { body } = await t.http.patch('/api/settings').send(patch).expect(400);
            expect(body.error.code).toBe('400.000.000');
        });
    });

    // .scratch/task-model-routes/spec.md, Part 1: which provider and model draws each image task.
    describe('Image routes', () => {
        const BEFORE = {
            snapshot: { provider: 'venice', model: 'seedream-v4-edit' },
            expression: null,
            place: null,
            outfit_sprite: null,
            wardrobe: { provider: 'alibaba', model: 'qwen-image-3.0-pro' },
        };

        afterEach(async () => {
            t.gateway.alibaba = true;
            t.gateway.nanoGpt = true;
            t.gateway.modelScope = true;
            await t.http.patch('/api/settings').send({ imageModel: 'seedream-v4-edit', snapshotSize: '1K', imageRoutes: BEFORE }).expect(200);
        });

        it('lists every slot, Snapshot as imageModel says and Wardrobe on Alibaba, with every provider and its models', async () => {
            const { body } = await t.http.get('/api/settings').expect(200);

            expect(body.settings.imageRoutes).toEqual(BEFORE);
            expect(body.imageProviders.map((p: Record<string, unknown>) => [p.id, p.label, p.available, p.anyModelId])).toEqual([
                ['venice', 'Venice', true, false],
                ['nanogpt', 'NanoGPT subscription', true, false],
                ['alibaba', 'Alibaba plan', true, false],
                ['modelscope', 'ModelScope (free daily quota)', true, true],
            ]);
            const modelScope = body.imageProviders[3];
            expect(modelScope.status).toEqual({ listFetchedAt: null, listFailed: false });
            expect(modelScope.models[0]).toEqual({
                id: 'Qwen/Qwen-Image-2.1',
                label: 'Qwen Image 2.1 (edit, one picture)',
                takesReference: true,
                maxReferences: 1,
                priceNote: 'Free daily ModelScope quota',
                free: true,
                onlyOn: null,
            });
            expect(modelScope.models.find((m: { id: string }) => m.id === 'Trapdaar/ClearAnime_ZiT2').onlyOn).toEqual(['snapshot']);
            expect(body.imageProviders[0].models.map((m: { id: string; priceNote: string }) => [m.id, m.priceNote])).toEqual([
                ['seedream-v4-edit', '$0.05 a picture'],
                ['seedream-v5-pro-edit', '$0.06 a picture'],
                ['qwen-edit-uncensored', '$0.04 a picture'],
            ]);
            expect(body.imageProviders[2].models.map((m: { id: string; label: string; takesReference: boolean }) => [m.id, m.label, m.takesReference])).toEqual([
                ['qwen-image-3.0-pro', 'Qwen Image 3 Pro', true],
                ['wan2.7-image', 'Wan 2.7 Image', true],
                ['wan2.7-image-pro', 'Wan 2.7 Image Pro', true],
            ]);
        });

        it('takes either Wan 2.7 model on Alibaba for any slot, Snapshot keeping imageModel as it was', async () => {
            const snapshot = { provider: 'alibaba', model: 'wan2.7-image-pro' };
            const expression = { provider: 'alibaba', model: 'wan2.7-image' };
            const { body } = await t.http.patch('/api/settings').send({ imageRoutes: { snapshot, expression } }).expect(200);
            expect(body.settings.imageRoutes).toEqual({ ...BEFORE, snapshot, expression });
            expect(body.settings.imageModel).toBe('seedream-v4-edit');
        });

        it('changes only the slots sent, by PATCH or PUT, and null makes a slot "Same as Snapshot" again', async () => {
            const expression = { provider: 'modelscope', model: 'Qwen/Qwen-Image-2.1' };
            const { body } = await t.http.patch('/api/settings').send({ imageRoutes: { expression } }).expect(200);
            expect(body.settings.imageRoutes).toEqual({ ...BEFORE, expression });

            const place = { provider: 'nanogpt', model: 'z-image-turbo' };
            await t.http.put('/api/settings').send({ imageRoutes: { place } }).expect(200);
            expect((await t.http.get('/api/settings').expect(200)).body.settings.imageRoutes).toEqual({ ...BEFORE, expression, place });

            const reset = await t.http.patch('/api/settings').send({ imageRoutes: { expression: null } }).expect(200);
            expect(reset.body.settings.imageRoutes).toEqual({ ...BEFORE, place });
        });

        it('takes any owner/name model on ModelScope, as a LoRA id, drawing from text alone', async () => {
            const place = { provider: 'modelscope', model: 'Someone/Some_LoRA-v2' };
            const { body } = await t.http.patch('/api/settings').send({ imageRoutes: { place } }).expect(200);
            expect(body.settings.imageRoutes.place).toEqual(place);

            const refused = await t.http.patch('/api/settings').send({ imageRoutes: { expression: place } }).expect(422);
            expect(refused.body.error.code).toBe('422.002.019');
        });

        it('keeps Snapshot and imageModel together both ways', async () => {
            const { body } = await t.http.patch('/api/settings').send({ imageRoutes: { snapshot: { provider: 'venice', model: 'seedream-v5-pro-edit' } } }).expect(200);
            expect(body.settings).toMatchObject({ imageModel: 'seedream-v5-pro-edit', imageRoutes: { snapshot: { provider: 'venice', model: 'seedream-v5-pro-edit' } } });

            const back = await t.http.put('/api/settings').send({ imageModel: 'qwen-image-3.0-pro' }).expect(200);
            expect(back.body.settings.imageRoutes.snapshot).toEqual({ provider: 'alibaba', model: 'qwen-image-3.0-pro' });

            // A Snapshot model that is not one of before leaves imageModel, which the Venice default still reads.
            const free = await t.http.patch('/api/settings').send({ imageRoutes: { snapshot: { provider: 'modelscope', model: 'Trapdaar/ClearAnime_ZiT2' } } }).expect(200);
            expect(free.body.settings).toMatchObject({ imageModel: 'qwen-image-3.0-pro', imageRoutes: { snapshot: { provider: 'modelscope', model: 'Trapdaar/ClearAnime_ZiT2' } } });
            // The answer carries every field, not only those sent.
            expect(free.body.settings).toEqual((await t.http.get('/api/settings').expect(200)).body.settings);
        });

        it.each([
            ['a text-only model on a slot that edits a picture', { expression: { provider: 'nanogpt', model: 'hidream' } }],
            ['a Snapshots-only model elsewhere', { place: { provider: 'modelscope', model: 'Trapdaar/ClearAnime_ZiT2' } }],
            ['a model the provider does not offer', { place: { provider: 'venice', model: 'flux-dev-edit' } }],
            ['the Alibaba model under another provider', { wardrobe: { provider: 'venice', model: 'qwen-image-3.0-pro' } }],
        ])('refuses %s with 422', async (_, imageRoutes) => {
            const before = (await t.http.get('/api/settings').expect(200)).body.settings.imageRoutes;
            const { body } = await t.http.patch('/api/settings').send({ imageRoutes }).expect(422);

            expect(body.error.code).toBe('422.002.019');
            expect((await t.http.get('/api/settings').expect(200)).body.settings.imageRoutes).toEqual(before);
        });

        it.each([
            { imageRoutes: { snapshot: null } },
            { imageRoutes: { expression: { provider: 'openai', model: 'dall-e-3' } } },
            { imageRoutes: { expression: { provider: 'modelscope' } } },
            { imageRoutes: { expression: { provider: 'modelscope', model: 'x'.repeat(201) } } },
            { imageRoutes: 'modelscope' },
        ])('refuses %o with 400', async (patch) => {
            const { body } = await t.http.patch('/api/settings').send(patch).expect(400);
            expect(body.error.code).toBe('400.000.000');
        });

        it('refuses a provider without its key here, but keeps a route already saved there', async () => {
            const expression = { provider: 'modelscope', model: 'Qwen/Qwen-Image-2.1' };
            await t.http.patch('/api/settings').send({ imageRoutes: { expression } }).expect(200);
            t.gateway.modelScope = false;
            t.gateway.alibaba = false;

            const refused = await t.http.patch('/api/settings').send({ imageRoutes: { place: expression } }).expect(409);
            expect(refused.body.error).toMatchObject({ code: '409.002.018', message: 'ModelScope (free daily quota) needs its key, and none is set on this server.' });
            await t.http.patch('/api/settings').send({ imageRoutes: { snapshot: { provider: 'alibaba', model: 'qwen-image-3.0-pro' } } }).expect(409);

            const kept = await t.http.patch('/api/settings').send({ imageRoutes: { expression, wardrobe: BEFORE.wardrobe } }).expect(200);
            expect(kept.body.settings.imageRoutes.expression).toEqual(expression);
            expect(kept.body.imageProviders.find((p: { id: string }) => p.id === 'modelscope').available).toBe(false);
        });

        it('moves the saved Snapshot model into the routes when the column is added', async () => {
            const dataSource = t.app.get(DataSource);
            const runner = dataSource.createQueryRunner();
            try {
                await new ImageRoutes1764690000000().down(runner);
                await dataSource.query(`UPDATE "settings" SET "image_model" = 'qwen-image-3.0-pro'`);
                await new ImageRoutes1764690000000().up(runner);
            } finally {
                await runner.release();
            }

            const [row] = await dataSource.query(`SELECT "image_routes" FROM "settings"`);
            expect(row.image_routes).toEqual({ ...BEFORE, snapshot: { provider: 'alibaba', model: 'qwen-image-3.0-pro' } });
        });
    });
});
