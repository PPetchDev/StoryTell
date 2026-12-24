import { NoPicturesLeftTodayError, ProviderOutageError, UnparseableOutputError } from '../../src/errors/model-gateway.errors.js';
import { FAKE_PNG } from '../../src/service/model-gateway/fake-model-gateway.js';
import { ImageCatalogue } from '../../src/service/model-gateway/real/image-catalogue.js';
import { NANOGPT_IMAGE_MODELS_URL, NANOGPT_IMAGE_URL, NanoGptImageClient } from '../../src/service/model-gateway/real/nanogpt-image-client.js';
import { gatewayUnderTest, TEST_KEYS } from '../harness/gateway-under-test.js';
import { recordedFetch, RecordedResponse } from '../harness/recorded-fetch.js';

// .scratch/task-model-routes/spec.md: NanoGPT's subscription pictures and the real gateway's routes
// to them. Every response is synthetic; no call leaves the test.

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const PICTURE_URL = 'https://nanogpt-test.invalid/out/picture.webp';
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

const asBase64: RecordedResponse = { json: { created: 1, data: [{ b64_json: PNG.toString('base64') }] } };
const asUrl: RecordedResponse = { json: { created: 1, data: [{ url: PICTURE_URL }] } };
const subscriptionList: RecordedResponse = {
    json: {
        object: 'list',
        data: [
            {
                id: 'qwen-image',
                name: 'Qwen Image',
                capabilities: { image_to_image: true },
                supported_parameters: { max_input_images: 3, max_prompt_characters: 2_000, resolutions: ['1024x1024', '1024x1536', 'auto'] },
            },
            { id: 'z-image-turbo', name: 'Z Image Turbo', capabilities: { image_to_image: false }, supported_parameters: { max_prompt_characters: 1_200, resolutions: ['832*1248'] } },
        ],
    },
};
/** Venice's `GET /models`, read once per client for `image` then `inpaint`. */
const veniceModels: RecordedResponse[] = [{ fixture: 'venice/models.json' }, { fixture: 'venice/models.json' }];
const veniceDraws: RecordedResponse[] = [...veniceModels, { bytes: JPEG, contentType: 'image/jpeg' }];

describe('NanoGPT picture host contract', () => {
    it('sends one picture as imageDataUrl, asks for base64 and reads the picture from the answer', async () => {
        const net = recordedFetch([asBase64]);
        const client = new NanoGptImageClient(TEST_KEYS.nanoGpt, net.fetch, undefined, async () => undefined);

        const image = await client.generate({ model: 'qwen-image', prompt: 'Smiling.', referenceImages: [FAKE_PNG], resolutions: ['1024x1536', 'auto'], promptLimit: 2_000 });

        const [request] = net.requests;
        expect(request.url).toBe(NANOGPT_IMAGE_URL);
        expect(request.method).toBe('POST');
        expect(request.headers.Authorization).toBe(`Bearer ${TEST_KEYS.nanoGpt}`);
        expect(request.body).toEqual({
            model: 'qwen-image',
            prompt: 'Smiling.',
            n: 1,
            response_format: 'b64_json',
            size: 'auto',
            imageDataUrl: `data:${FAKE_PNG.mimeType};base64,${FAKE_PNG.bytes.toString('base64')}`,
        });
        expect(image).toEqual({ bytes: PNG, mimeType: 'image/png' });
    });

    it('sends more pictures as imageDataUrls, a 2:3 size from text alone, and cuts the prompt to the limit', async () => {
        const two = recordedFetch([asBase64]);
        await new NanoGptImageClient(TEST_KEYS.nanoGpt, two.fetch).generate({ model: 'qwen-image', prompt: 'p', referenceImages: [FAKE_PNG, FAKE_PNG] });
        expect(two.requests[0].body.imageDataUrls).toHaveLength(2);
        expect(two.requests[0].body.imageDataUrl).toBeUndefined();

        const text = recordedFetch([asBase64]);
        await new NanoGptImageClient(TEST_KEYS.nanoGpt, text.fetch).generate({ model: 'z-image-turbo', prompt: 'x'.repeat(5_000), resolutions: ['1024x1024', '832*1248'] });
        expect(text.requests[0].body.size).toBe('832*1248');
        expect(text.requests[0].body.prompt.length).toBe(1_200);
        expect(text.requests[0].body.imageDataUrl).toBeUndefined();
    });

    it('downloads a picture answered as a URL, without the key', async () => {
        const net = recordedFetch([asUrl, { bytes: WEBP, contentType: 'image/webp' }]);
        const image = await new NanoGptImageClient(TEST_KEYS.nanoGpt, net.fetch).generate({ model: 'hidream', prompt: 'p' });

        expect(net.requests[1].url).toBe(PICTURE_URL);
        expect(net.requests[1].headers.Authorization).toBeUndefined();
        expect(image.mimeType).toBe('image/webp');
    });

    it('retries a 429, takes 402 as no subscription pictures left, and never puts the key in an error', async () => {
        const sleeps: number[] = [];
        const busy = recordedFetch([{ status: 429, json: { error: { message: 'slow down' } } }, asBase64]);
        await new NanoGptImageClient(TEST_KEYS.nanoGpt, busy.fetch, undefined, async (ms) => {
            sleeps.push(ms);
        }).generate({ model: 'qwen-image', prompt: 'p' });
        expect(busy.requests).toHaveLength(2);
        expect(sleeps).toHaveLength(1);

        const cases: Array<[RecordedResponse, RegExp]> = [
            [{ status: 402, json: { error: { message: 'Insufficient balance' } } }, /no subscription pictures are left today/],
            [{ status: 401, json: { error: { message: `bad key ${TEST_KEYS.nanoGpt}` } } }, /refused the key/],
            [{ status: 400, json: { error: { message: `unknown model for ${TEST_KEYS.nanoGpt}` } } }, /HTTP 400/],
        ];
        for (const [answer, words] of cases) {
            const net = recordedFetch([answer]);
            const error = (await new NanoGptImageClient(TEST_KEYS.nanoGpt, net.fetch).generate({ model: 'qwen-image', prompt: 'p' }).catch((e: unknown) => e)) as Error;
            expect(error).toBeInstanceOf(ProviderOutageError);
            expect(error.message).toMatch(words);
            expect(error.message).not.toContain(TEST_KEYS.nanoGpt);
            expect(net.requests).toHaveLength(1);
        }

        const empty = recordedFetch([{ json: { data: [] } }]);
        expect(await new NanoGptImageClient(TEST_KEYS.nanoGpt, empty.fetch).generate({ model: 'qwen-image', prompt: 'p' }).catch((e: unknown) => e)).toBeInstanceOf(UnparseableOutputError);
    });

    it("reads the subscription's image models without the key", async () => {
        const net = recordedFetch([subscriptionList]);
        const models = await new NanoGptImageClient(TEST_KEYS.nanoGpt, net.fetch).listModels();

        expect(net.requests[0].url).toBe(NANOGPT_IMAGE_MODELS_URL);
        expect(net.requests[0].headers.Authorization).toBeUndefined();
        expect(models).toEqual([
            { id: 'qwen-image', name: 'Qwen Image', imageToImage: true, maxInputImages: 3, maxPromptCharacters: 2_000, resolutions: ['1024x1024', '1024x1536', 'auto'] },
            { id: 'z-image-turbo', name: 'Z Image Turbo', imageToImage: false, maxInputImages: 0, maxPromptCharacters: 1_200, resolutions: ['832*1248'] },
        ]);
    });
});

describe('Image routes to NanoGPT through the real gateway', () => {
    const placeOnNanoGpt = { imageRoutes: { place: { provider: 'nanogpt' as const, model: 'qwen-image' } } };

    it("draws a Place picture routed to NanoGPT there, with the list's size and limit, recorded under nanogpt at $0", async () => {
        const net = recordedFetch([subscriptionList, asBase64]);
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: placeOnNanoGpt, nanoGptImages: true });

        const result = await gateway.generateImage({ kind: 'place_picture', prompt: 'A hall.', servedFor: { storyId: 3 } });

        expect(net.requests[1].body.size).toBe('1024x1536');
        expect(result).toEqual({ image: { bytes: PNG, mimeType: 'image/png' }, model: 'qwen-image', costUsd: 0 });
        expect(records.map((record) => [record.kind, record.model, record.host, record.costUsd])).toEqual([['place_picture', 'qwen-image', 'nanogpt', 0]]);
    });

    it('falls back once to the Venice default when NanoGPT has no pictures left today, recording Venice', async () => {
        const net = recordedFetch([subscriptionList, { status: 402, json: { error: { message: 'Insufficient balance' } } }, ...veniceDraws]);
        const expressionOnNanoGpt = { imageRoutes: { expression: placeOnNanoGpt.imageRoutes.place } };
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: expressionOnNanoGpt, nanoGptImages: true });

        const result = await gateway.generateImage({ kind: 'expression_image', prompt: 'Smiling.', referenceImages: [FAKE_PNG] });

        expect(result.model).toBe('seedream-v4-edit');
        expect(records.map((record) => [record.model, record.host])).toEqual([['seedream-v4-edit', 'venice']]);
    });

    it('never draws a Place picture on Venice instead: no pictures left today is the error (.scratch/living-stage/spec.md)', async () => {
        const net = recordedFetch([subscriptionList, { status: 402, json: { error: { message: 'Insufficient balance' } } }]);
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: placeOnNanoGpt, nanoGptImages: true });

        const error = await gateway.generateImage({ kind: 'place_picture', prompt: 'A hall.', referenceImages: [FAKE_PNG] }).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(NoPicturesLeftTodayError);
        expect(net.requests).toHaveLength(2);
        expect(records).toEqual([]);
    });

    it('offers the listed models, or the fixed list marked listFailed when the list cannot be read', async () => {
        const listed = new ImageCatalogue({ nanoGpt: new NanoGptImageClient(TEST_KEYS.nanoGpt, recordedFetch([subscriptionList]).fetch) });
        expect((await listed.offers('nanogpt')).map((offer) => [offer.id, offer.takesReference, offer.maxReferences])).toEqual([
            ['qwen-image', true, 3],
            ['z-image-turbo', false, 0],
        ]);

        const broken = new ImageCatalogue({ nanoGpt: new NanoGptImageClient(TEST_KEYS.nanoGpt, recordedFetch([{ status: 500, json: {} }]).fetch) });
        const providers = await broken.providers(() => true);
        const nanoGpt = providers.find((provider) => provider.id === 'nanogpt')!;
        expect(nanoGpt.status).toEqual({ listFetchedAt: null, listFailed: true });
        expect(nanoGpt.models.map((offer) => offer.id)).toEqual(['qwen-image', 'z-image-turbo', 'hidream', 'chroma']);
        expect(providers.map((provider) => provider.id)).toEqual(['venice', 'nanogpt', 'alibaba', 'modelscope']);
    });
});
