import { ModelRefusalError, ProviderOutageError } from '../../src/errors/model-gateway.errors.js';
import { FAKE_PNG } from '../../src/service/model-gateway/fake-model-gateway.js';
import { ALIBABA_BASE_URL, AlibabaImageClient } from '../../src/service/model-gateway/real/alibaba-client.js';
import { gatewayUnderTest, TEST_KEYS } from '../harness/gateway-under-test.js';
import { recordedFetch, RecordedResponse } from '../harness/recorded-fetch.js';

// .scratch/alibaba-snapshots/spec.md, Testing Decisions 1 and 2: the Alibaba picture host's request
// and answers, and the real gateway's Alibaba-then-Venice Snapshot. Every response is synthetic.

const GENERATION = `${ALIBABA_BASE_URL}/api/v1/services/aigc/multimodal-generation/generation`;
const PICTURE_URL = 'https://dashscope-test.oss.invalid/out/picture.png?Expires=1';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

const drawn: RecordedResponse = {
    json: {
        request_id: 'synthetic',
        output: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: [{ type: 'image', image: PICTURE_URL }] } }], finished: true },
        usage: { image_count: 1, size: '1024*1536' },
    },
};
const picture: RecordedResponse = { bytes: PNG, contentType: 'image/png' };
const refused: RecordedResponse = {
    status: 400,
    json: { request_id: 'synthetic', code: 'DataInspectionFailed', message: 'Green net check rejected image (output)' },
};
/** Venice's `GET /models`, read once per client for `image` then `inpaint`. */
const veniceModels: RecordedResponse[] = [{ fixture: 'venice/models.json' }, { fixture: 'venice/models.json' }];
/** Venice's model lists, then its multi-edit answer. */
const veniceDraws: RecordedResponse[] = [...veniceModels, { bytes: JPEG, contentType: 'image/jpeg' }];

describe('Alibaba picture host contract', () => {
    it('sends the References before the text as data URIs, the 2:3 size and no watermark, then downloads the picture', async () => {
        const net = recordedFetch([drawn, picture]);
        const client = new AlibabaImageClient(TEST_KEYS.alibaba, net.fetch);

        const image = await client.generate({ model: 'qwen-image-3.0-pro', prompt: 'A synthetic test scene.', referenceImages: [FAKE_PNG, FAKE_PNG], size: '1K' });

        const [request, download] = net.requests;
        expect(request.url).toBe(GENERATION);
        expect(request.method).toBe('POST');
        expect(request.headers.Authorization).toBe(`Bearer ${TEST_KEYS.alibaba}`);
        const dataUri = `data:${FAKE_PNG.mimeType};base64,${FAKE_PNG.bytes.toString('base64')}`;
        expect(request.body).toEqual({
            model: 'qwen-image-3.0-pro',
            input: { messages: [{ role: 'user', content: [{ image: dataUri }, { image: dataUri }, { text: 'A synthetic test scene.' }] }] },
            parameters: { size: '1024*1536', watermark: false },
        });
        expect(download.url).toBe(PICTURE_URL);
        expect(download.headers.Authorization).toBeUndefined();
        expect(image).toEqual({ bytes: PNG, mimeType: 'image/png' });
    });

    it('draws from text alone when there is no Reference, and asks for 1344×2016 at 2K', async () => {
        const net = recordedFetch([drawn, picture]);
        await new AlibabaImageClient(TEST_KEYS.alibaba, net.fetch).generate({ model: 'qwen-image-3.0-pro', prompt: 'Only words.', size: '2K' });

        expect(net.requests[0].body.input.messages[0].content).toEqual([{ text: 'Only words.' }]);
        expect(net.requests[0].body.parameters).toEqual({ size: '1344*2016', watermark: false });
    });

    it.each(['wan2.7-image', 'wan2.7-image-pro'])('sends %s in the same body when that model is asked for', async (model) => {
        const net = recordedFetch([drawn, picture]);
        await new AlibabaImageClient(TEST_KEYS.alibaba, net.fetch).generate({ model, prompt: 'A scene.', referenceImages: [FAKE_PNG], size: '2K' });

        expect(net.requests[0].url).toBe(GENERATION);
        expect(net.requests[0].body.model).toBe(model);
        expect(net.requests[0].body.parameters).toEqual({ size: '1344*2016', watermark: false });
    });

    it('cuts a prompt longer than Alibaba takes', async () => {
        const net = recordedFetch([drawn, picture]);
        await new AlibabaImageClient(TEST_KEYS.alibaba, net.fetch).generate({ model: 'qwen-image-3.0-pro', prompt: 'x'.repeat(9_000), size: '1K' });

        expect(net.requests[0].body.input.messages[0].content[0].text.length).toBeLessThanOrEqual(5_000);
    });

    it('takes a refusal by its moderation as a refusal, and anything else as an outage, never retrying and never naming the key', async () => {
        const cases: Array<[RecordedResponse, new (...args: never[]) => Error]> = [
            [refused, ModelRefusalError],
            [{ status: 401, json: { code: 'InvalidApiKey', message: `Invalid key ${TEST_KEYS.alibaba}` } }, ProviderOutageError],
            [{ status: 429, json: { code: 'Throttling', message: 'Too many requests' } }, ProviderOutageError],
            [{ status: 500, json: { code: 'InternalError', message: 'oops' } }, ProviderOutageError],
            [{ json: { output: { choices: [] } } }, Error],
        ];
        for (const [answer, kind] of cases) {
            const net = recordedFetch([answer]);
            const error = (await new AlibabaImageClient(TEST_KEYS.alibaba, net.fetch).generate({ model: 'qwen-image-3.0-pro', prompt: 'p', size: '1K' }).catch((caught: unknown) => caught)) as Error;
            expect(error).toBeInstanceOf(kind);
            expect(error.message).not.toContain(TEST_KEYS.alibaba);
            expect(net.requests).toHaveLength(1);
        }

        const unreachable = await new AlibabaImageClient(TEST_KEYS.alibaba, async () => {
            throw new TypeError('fetch failed');
        })
            .generate({ model: 'qwen-image-3.0-pro', prompt: 'p', size: '1K' })
            .catch((caught: unknown) => caught);
        expect(unreachable).toBeInstanceOf(ProviderOutageError);
    });
});

describe('Snapshots drawn on Alibaba through the real gateway', () => {
    it('draws a Snapshot on Alibaba when the Alibaba model is chosen, and records it under its own host at $0', async () => {
        const net = recordedFetch([drawn, picture]);
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: { imageModel: 'qwen-image-3.0-pro', snapshotSize: '1K' }, alibabaKey: TEST_KEYS.alibaba });

        const result = await gateway.generateImage({ kind: 'snapshot_image', prompt: 'A scene.', referenceImages: [FAKE_PNG], servedFor: { storyId: 2, chatId: 5 } });

        expect(net.requests.map((request) => request.url)).toEqual([GENERATION, PICTURE_URL]);
        expect(result).toEqual({ image: { bytes: PNG, mimeType: 'image/png' }, model: 'qwen-image-3.0-pro', costUsd: 0 });
        expect(records).toEqual([
            {
                kind: 'snapshot_image',
                pool: 'image',
                model: 'qwen-image-3.0-pro',
                host: 'alibaba',
                promptTokens: null,
                completionTokens: null,
                images: 1,
                costUsd: 0,
                storyId: 2,
                chatId: 5,
                messageId: null,
            },
        ]);
    });

    it('draws a Snapshot and an Expression with the Wan model their routes name, each recorded under it at $0', async () => {
        const net = recordedFetch([drawn, picture, drawn, picture]);
        const { gateway, records } = gatewayUnderTest(net.fetch, {
            settings: {
                imageModel: 'seedream-v4-edit',
                snapshotSize: '2K',
                imageRoutes: { snapshot: { provider: 'alibaba', model: 'wan2.7-image-pro' }, expression: { provider: 'alibaba', model: 'wan2.7-image' } },
            },
            alibabaKey: TEST_KEYS.alibaba,
        });

        const snapshot = await gateway.generateImage({ kind: 'snapshot_image', prompt: 'A scene.', referenceImages: [FAKE_PNG, FAKE_PNG, FAKE_PNG] });
        const expression = await gateway.generateImage({ kind: 'expression_image', prompt: 'Smiling.', referenceImages: [FAKE_PNG] });

        expect(net.requests.filter((request) => request.url === GENERATION).map((request) => [request.body.model, request.body.parameters.size])).toEqual([
            ['wan2.7-image-pro', '1344*2016'],
            ['wan2.7-image', '1024*1536'],
        ]);
        expect([snapshot.model, expression.model]).toEqual(['wan2.7-image-pro', 'wan2.7-image']);
        expect(records.map((record) => [record.kind, record.model, record.host, record.costUsd])).toEqual([
            ['snapshot_image', 'wan2.7-image-pro', 'alibaba', 0],
            ['expression_image', 'wan2.7-image', 'alibaba', 0],
        ]);
    });

    it('redraws a Snapshot Alibaba refuses at once with qwen-edit-uncensored on Venice, at its price', async () => {
        const net = recordedFetch([refused, ...veniceDraws]);
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: { imageModel: 'qwen-image-3.0-pro' }, alibabaKey: TEST_KEYS.alibaba });

        const result = await gateway.generateImage({ kind: 'snapshot_image', prompt: 'A scene.', referenceImages: [FAKE_PNG] });

        expect(net.requests[3].url).toMatch(/\/image\/multi-edit$/);
        expect(net.requests[3].body.modelId).toBe('qwen-edit-uncensored');
        expect(result.model).toBe('qwen-edit-uncensored');
        expect(result.costUsd).toBe(0.04);
        expect(records.map((record) => [record.model, record.host, record.costUsd])).toEqual([['qwen-edit-uncensored', 'venice', 0.04]]);
    });

    it('falls back the same way when Alibaba is down, and from text alone with qwen-image-3', async () => {
        const net = recordedFetch([{ status: 503, json: { code: 'ServiceUnavailable', message: 'busy' } }, ...veniceModels, { fixture: 'venice/generate.json' }]);
        const { gateway } = gatewayUnderTest(net.fetch, { settings: { imageModel: 'qwen-image-3.0-pro' }, alibabaKey: TEST_KEYS.alibaba });

        const result = await gateway.generateImage({ kind: 'snapshot_image', prompt: 'A scene.' });

        expect(net.requests).toHaveLength(4);
        expect(net.requests[3].body.model).toBe('qwen-image-3');
        expect(result.model).toBe('qwen-image-3');
    });

    it('never sends an Expression to Alibaba: it is drawn with qwen-edit-uncensored while the Alibaba model is chosen', async () => {
        const net = recordedFetch(veniceDraws);
        const { gateway } = gatewayUnderTest(net.fetch, { settings: { imageModel: 'qwen-image-3.0-pro' }, alibabaKey: TEST_KEYS.alibaba });

        const result = await gateway.generateImage({ kind: 'expression_image', prompt: 'Smiling.', referenceImages: [FAKE_PNG] });

        expect(net.requests.some((request) => request.url.startsWith(ALIBABA_BASE_URL))).toBe(false);
        expect(result.model).toBe('qwen-edit-uncensored');
    });

    it('draws with qwen-edit-uncensored, and offers no Alibaba model, when no Alibaba key is set', async () => {
        const net = recordedFetch(veniceDraws);
        const { gateway } = gatewayUnderTest(net.fetch, { settings: { imageModel: 'qwen-image-3.0-pro' } });

        const result = await gateway.generateImage({ kind: 'snapshot_image', prompt: 'A scene.', referenceImages: [FAKE_PNG] });

        expect(result.model).toBe('qwen-edit-uncensored');
        expect(gateway.alibabaAvailable()).toBe(false);
        expect(gatewayUnderTest(net.fetch, { alibabaKey: TEST_KEYS.alibaba }).gateway.alibabaAvailable()).toBe(true);
    });
});
