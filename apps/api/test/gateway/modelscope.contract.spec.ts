import { ImageProviderNotSetUpError, ImageRouteRefusedError } from '../../src/errors/image.errors.js';
import { ModelScopeQuotaUsedUpError, ProviderOutageError, UnparseableOutputError } from '../../src/errors/model-gateway.errors.js';
import { FAKE_PNG } from '../../src/service/model-gateway/fake-model-gateway.js';
import {
    MODELSCOPE_BASE_URL,
    MODELSCOPE_DEADLINE_MS,
    MODELSCOPE_POLL_MS,
    ModelScopeImageClient,
} from '../../src/service/model-gateway/real/modelscope-client.js';
import { gatewayUnderTest, TEST_KEYS } from '../harness/gateway-under-test.js';
import { recordedFetch, RecordedResponse } from '../harness/recorded-fetch.js';

// .scratch/task-model-routes/spec.md: ModelScope's asynchronous picture API and the real gateway's
// routes to it. Every response is synthetic; no call leaves the test.

const GENERATIONS = `${MODELSCOPE_BASE_URL}/images/generations`;
const TASK = `${MODELSCOPE_BASE_URL}/tasks/task-1`;
const PICTURE_URL = 'https://modelscope-test.oss.invalid/out/picture.png';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

const started: RecordedResponse = { json: { task_id: 'task-1', request_id: 'synthetic' } };
const running: RecordedResponse = { json: { task_status: 'RUNNING' } };
const succeeded: RecordedResponse = { json: { task_status: 'SUCCEED', output_images: [PICTURE_URL] } };
const picture: RecordedResponse = { bytes: PNG, contentType: 'image/png' };
const quotaUsedUp: RecordedResponse = { status: 429, json: { errors: { message: 'Insufficient balance: the free quota of today is used up.' } } };
/** Venice's `GET /models`, read once per client for `image` then `inpaint`. */
const veniceModels: RecordedResponse[] = [{ fixture: 'venice/models.json' }, { fixture: 'venice/models.json' }];
const veniceDraws: RecordedResponse[] = [...veniceModels, { bytes: JPEG, contentType: 'image/jpeg' }];

/** A client whose sleeps move its clock instead of waiting. */
function clientOn(fetchImpl: ReturnType<typeof recordedFetch>['fetch']) {
    const clock = { now: 0 };
    const sleeps: number[] = [];
    const client = new ModelScopeImageClient(TEST_KEYS.modelScope, fetchImpl, undefined, async (ms) => {
        sleeps.push(ms);
        clock.now += ms;
    }, () => clock.now);
    return { client, sleeps };
}

describe('ModelScope picture host contract', () => {
    it('starts the task asynchronously with the picture as a data URL, polls it every 5 s, then downloads the picture without the token', async () => {
        const net = recordedFetch([started, running, succeeded, picture]);
        const { client, sleeps } = clientOn(net.fetch);

        const image = await client.generate({ model: 'Qwen/Qwen-Image-2.1', prompt: 'Smiling softly.', referenceImages: [FAKE_PNG] });

        const [start, poll1, poll2, download] = net.requests;
        expect(start.url).toBe(GENERATIONS);
        expect(start.method).toBe('POST');
        expect(start.headers.Authorization).toBe(`Bearer ${TEST_KEYS.modelScope}`);
        expect(start.headers['X-ModelScope-Async-Mode']).toBe('true');
        expect(start.body).toEqual({
            model: 'Qwen/Qwen-Image-2.1',
            prompt: 'Smiling softly.',
            size: '832x1248',
            image_url: [`data:${FAKE_PNG.mimeType};base64,${FAKE_PNG.bytes.toString('base64')}`],
        });
        for (const poll of [poll1, poll2]) {
            expect(poll.url).toBe(TASK);
            expect(poll.method).toBe('GET');
            expect(poll.headers['X-ModelScope-Task-Type']).toBe('image_generation');
        }
        expect(sleeps).toEqual([MODELSCOPE_POLL_MS, MODELSCOPE_POLL_MS]);
        expect(download.url).toBe(PICTURE_URL);
        expect(download.headers.Authorization).toBeUndefined();
        expect(image).toEqual({ bytes: PNG, mimeType: 'image/png' });
    });

    it('sends no image_url when drawing from text alone, and cuts a long prompt', async () => {
        const net = recordedFetch([started, succeeded, picture]);
        await clientOn(net.fetch).client.generate({ model: 'Trapdaar/ClearAnime_ZiT2', prompt: 'x'.repeat(9_000) });

        expect(net.requests[0].body.image_url).toBeUndefined();
        expect(net.requests[0].body.prompt.length).toBe(4_000);
    });

    it('takes a FAILED task, a task that runs past 170 s, and no task id as failures', async () => {
        const failed = recordedFetch([started, { json: { task_status: 'FAILED', errors: { message: 'Content check failed' } } }]);
        const failure = (await clientOn(failed.fetch).client.generate({ model: 'm/x', prompt: 'p' }).catch((e: unknown) => e)) as Error;
        expect(failure).toBeInstanceOf(ProviderOutageError);
        expect(failure.message).toContain('Content check failed');

        const polls = Math.ceil(MODELSCOPE_DEADLINE_MS / MODELSCOPE_POLL_MS);
        const slow = recordedFetch([started, ...Array.from({ length: polls }, () => running)]);
        const timeout = (await clientOn(slow.fetch).client.generate({ model: 'm/x', prompt: 'p' }).catch((e: unknown) => e)) as Error;
        expect(timeout).toBeInstanceOf(ProviderOutageError);
        expect(timeout.message).toMatch(/longer than 170 s/);
        expect(slow.pending()).toBe(0);

        const noTask = recordedFetch([{ json: { request_id: 'synthetic' } }]);
        expect(await clientOn(noTask.fetch).client.generate({ model: 'm/x', prompt: 'p' }).catch((e: unknown) => e)).toBeInstanceOf(UnparseableOutputError);
    });

    it('retries a busy 429 with backoff, but never a 429 that says the free quota is used up', async () => {
        const busy = recordedFetch([{ status: 429, headers: { 'retry-after': '2' }, json: { errors: { message: 'Too many requests' } } }, started, succeeded, picture]);
        const { client, sleeps } = clientOn(busy.fetch);
        await client.generate({ model: 'm/x', prompt: 'p' });
        expect(busy.requests.filter((request) => request.url === GENERATIONS)).toHaveLength(2);
        expect(sleeps[0]).toBe(2_000);

        const used = recordedFetch([quotaUsedUp]);
        const error = (await clientOn(used.fetch).client.generate({ model: 'm/x', prompt: 'p' }).catch((e: unknown) => e)) as Error;
        expect(error).toBeInstanceOf(ModelScopeQuotaUsedUpError);
        expect(error.message).toBe("Today's free ModelScope quota is used up.");
        expect(used.requests).toHaveLength(1);
    });

    it('never puts the token in an error', async () => {
        const cases: RecordedResponse[] = [
            { status: 401, json: { errors: { message: `bad token ${TEST_KEYS.modelScope}` } } },
            { status: 400, json: { errors: { message: `model not found for ${TEST_KEYS.modelScope}` } } },
        ];
        for (const answer of cases) {
            const net = recordedFetch([answer]);
            const error = (await clientOn(net.fetch).client.generate({ model: 'm/x', prompt: 'p' }).catch((e: unknown) => e)) as Error;
            expect(error).toBeInstanceOf(ProviderOutageError);
            expect(error.message).not.toContain(TEST_KEYS.modelScope);
        }
    });

    it('runs at most 5 draws of one model at once; a sixth waits its turn', async () => {
        let inFlight = 0;
        let most = 0;
        const releases: Array<() => void> = [];
        const client = new ModelScopeImageClient(TEST_KEYS.modelScope, async (url) => {
            if (url === GENERATIONS) {
                inFlight++;
                most = Math.max(most, inFlight);
                await new Promise<void>((resolve) => releases.push(resolve));
                inFlight--;
                return new Response(JSON.stringify({ task_id: 'task-1' }), { status: 200 });
            }
            if (url === TASK) return new Response(JSON.stringify({ task_status: 'SUCCEED', output_images: [PICTURE_URL] }), { status: 200 });
            return new Response(new Uint8Array(PNG), { status: 200, headers: { 'content-type': 'image/png' } });
        }, undefined, async () => undefined);

        const draws = Array.from({ length: 6 }, () => client.generate({ model: 'm/x', prompt: 'p' }));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(inFlight).toBe(5);
        while (releases.length > 0 || inFlight > 0) {
            releases.shift()?.();
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        await Promise.all(draws);
        expect(most).toBe(5);
    });
});

describe('Image routes to ModelScope through the real gateway', () => {
    const expressionOnModelScope = { imageRoutes: { expression: { provider: 'modelscope' as const, model: 'Qwen/Qwen-Image-2.1' } } };

    it('draws an Expression routed to ModelScope there, recorded under modelscope at $0', async () => {
        const net = recordedFetch([started, succeeded, picture]);
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: expressionOnModelScope, modelScopeKey: TEST_KEYS.modelScope });

        const result = await gateway.generateImage({ kind: 'expression_image', prompt: 'Smiling.', referenceImages: [FAKE_PNG], servedFor: { storyId: 1 } });

        expect(net.requests[0].url).toBe(GENERATIONS);
        expect(result).toEqual({ image: { bytes: PNG, mimeType: 'image/png' }, model: 'Qwen/Qwen-Image-2.1', costUsd: 0 });
        expect(records.map((record) => [record.kind, record.model, record.host, record.costUsd])).toEqual([['expression_image', 'Qwen/Qwen-Image-2.1', 'modelscope', 0]]);
    });

    it('falls back once to the Venice default when ModelScope fails, recording Venice as the host', async () => {
        const net = recordedFetch([started, { json: { task_status: 'FAILED' } }, ...veniceDraws]);
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: expressionOnModelScope, modelScopeKey: TEST_KEYS.modelScope });

        const result = await gateway.generateImage({ kind: 'expression_image', prompt: 'Smiling.', referenceImages: [FAKE_PNG] });

        expect(result.model).toBe('seedream-v4-edit');
        expect(records.map((record) => [record.model, record.host])).toEqual([['seedream-v4-edit', 'venice']]);
    });

    it('stops at a used-up free quota: no retry, no Venice fallback, nothing recorded', async () => {
        const net = recordedFetch([quotaUsedUp]);
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: expressionOnModelScope, modelScopeKey: TEST_KEYS.modelScope });

        const error = await gateway.generateImage({ kind: 'expression_image', prompt: 'Smiling.', referenceImages: [FAKE_PNG] }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ModelScopeQuotaUsedUpError);
        expect(net.requests).toHaveLength(1);
        expect(records).toEqual([]);
    });

    it('gives a text-only ModelScope model a call with a picture to the Venice default, and draws without one there', async () => {
        const mossSft = { provider: 'modelscope' as const, model: 'Trapdaar/ClearAnime_MossSft' };
        const routes = { imageRoutes: { place: mossSft, snapshot: mossSft } };

        const withPicture = recordedFetch(veniceDraws);
        const picked = await gatewayUnderTest(withPicture.fetch, { settings: routes, modelScopeKey: TEST_KEYS.modelScope }).gateway.generateImage({ kind: 'snapshot_image', prompt: 'A hall.', referenceImages: [FAKE_PNG] });
        expect(picked.model).toBe('seedream-v4-edit');
        expect(withPicture.requests.some((request) => request.url.startsWith(MODELSCOPE_BASE_URL))).toBe(false);

        const textOnly = recordedFetch([started, succeeded, picture]);
        const drawn = await gatewayUnderTest(textOnly.fetch, { settings: routes, modelScopeKey: TEST_KEYS.modelScope }).gateway.generateImage({ kind: 'place_picture', prompt: 'A hall.' });
        expect(drawn.model).toBe('Trapdaar/ClearAnime_MossSft');
    });

    // .scratch/living-stage/spec.md, "Money": no paid host in a free one's place.
    it.each(['place_picture', 'outfit_sprite'] as const)('never draws a %s on Venice instead: a failure, a text-only model and a missing token are errors, with no paid call', async (kind) => {
        const slot = kind === 'place_picture' ? 'place' : 'outfit_sprite';
        const routed = (model: string) => ({ imageRoutes: { [slot]: { provider: 'modelscope' as const, model } } });
        const draw = async (net: ReturnType<typeof recordedFetch>, model: string, modelScopeKey?: string) => {
            const { gateway, records } = gatewayUnderTest(net.fetch, { settings: routed(model), modelScopeKey });
            const error = await gateway.generateImage({ kind, prompt: 'x', referenceImages: [FAKE_PNG] }).catch((e: unknown) => e);
            expect(net.requests.filter((request) => !request.url.startsWith(MODELSCOPE_BASE_URL))).toEqual([]);
            expect(records).toEqual([]);
            return error;
        };

        expect(await draw(recordedFetch([started, { json: { task_status: 'FAILED' } }]), 'Qwen/Qwen-Image-2.1', TEST_KEYS.modelScope)).toBeInstanceOf(ProviderOutageError);
        expect(await draw(recordedFetch([quotaUsedUp]), 'Qwen/Qwen-Image-2.1', TEST_KEYS.modelScope)).toBeInstanceOf(ModelScopeQuotaUsedUpError);
        expect(await draw(recordedFetch([]), 'Trapdaar/ClearAnime_MossSft', TEST_KEYS.modelScope)).toBeInstanceOf(ImageRouteRefusedError);
        expect(await draw(recordedFetch([]), 'Qwen/Qwen-Image-2.1')).toBeInstanceOf(ImageProviderNotSetUpError);
    });

    it('draws on the Venice default when no ModelScope token is set, except Wardrobe, which is refused before any call', async () => {
        const net = recordedFetch(veniceDraws);
        const result = await gatewayUnderTest(net.fetch, { settings: expressionOnModelScope }).gateway.generateImage({ kind: 'expression_image', prompt: 'Smiling.', referenceImages: [FAKE_PNG] });
        expect(result.model).toBe('seedream-v4-edit');

        const none = recordedFetch([]);
        const wardrobe = { imageRoutes: { wardrobe: { provider: 'modelscope' as const, model: 'Qwen/Qwen-Image-2.1' } } };
        const error = (await gatewayUnderTest(none.fetch, { settings: wardrobe }).gateway.generateImage({ kind: 'wardrobe_reference', prompt: 'A coat.', referenceImages: [FAKE_PNG] }).catch((e: unknown) => e)) as Error;
        expect(error.message).toBe('ModelScope (free daily quota) needs its key, and none is set on this server.');
        expect(none.requests).toHaveLength(0);
    });

    it('gives Wardrobe no Venice fallback: a ModelScope failure is the error', async () => {
        const net = recordedFetch([started, { json: { task_status: 'FAILED' } }]);
        const wardrobe = { imageRoutes: { wardrobe: { provider: 'modelscope' as const, model: 'Qwen/Qwen-Image-2.1' } } };
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: wardrobe, modelScopeKey: TEST_KEYS.modelScope });

        const error = await gateway.generateImage({ kind: 'wardrobe_reference', prompt: 'A coat.', referenceImages: [FAKE_PNG] }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ProviderOutageError);
        expect(net.pending()).toBe(0);
        expect(records).toEqual([]);

        const tooMany = await gatewayUnderTest(recordedFetch([]).fetch, { settings: wardrobe, modelScopeKey: TEST_KEYS.modelScope })
            .gateway.generateImage({ kind: 'wardrobe_reference', prompt: 'A coat.', referenceImages: [FAKE_PNG, FAKE_PNG] })
            .catch((e: unknown) => e);
        expect(tooMany).toBeInstanceOf(ImageRouteRefusedError);
    });

    it('quotes a Snapshot routed to ModelScope at $0, and one on Venice at its list price', async () => {
        const { gateway } = gatewayUnderTest(recordedFetch([]).fetch, { modelScopeKey: TEST_KEYS.modelScope });
        const onModelScope = await gateway.quoteImage('snapshot_image', 0, { imageModel: 'seedream-v4-edit', snapshotSize: '1K', imageRoutes: { snapshot: { provider: 'modelscope', model: 'Trapdaar/ClearAnime_ZiT2' } } });
        expect(onModelScope).toEqual({ provider: 'modelscope', model: 'Trapdaar/ClearAnime_ZiT2', priceUsd: 0 });
        const onVenice = await gateway.quoteImage('snapshot_image', 1, { imageModel: 'seedream-v4-edit', snapshotSize: '1K' });
        expect(onVenice.provider).toBe('venice');
        expect(onVenice.priceUsd).toBeGreaterThan(0);
    });
});
