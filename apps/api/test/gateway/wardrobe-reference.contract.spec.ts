import { AlibabaNotSetUpError } from '../../src/errors/image.errors.js';
import { ModelRefusalError, ProviderOutageError } from '../../src/errors/model-gateway.errors.js';
import { FAKE_PNG } from '../../src/service/model-gateway/fake-model-gateway.js';
import { ALIBABA_BASE_URL } from '../../src/service/model-gateway/real/alibaba-client.js';
import { gatewayUnderTest, TEST_KEYS } from '../harness/gateway-under-test.js';
import { recordedFetch, RecordedResponse } from '../harness/recorded-fetch.js';

// .scratch/outfit-references/spec.md, "Drawing": a Wardrobe's picture is one Alibaba edit on the
// Alibaba Token Plan at 1024×1536, never retried and never sent to Venice, recorded in the cost view
// at $0 under its own call kind. Every response is synthetic: no real Alibaba call, no credit.

const GENERATION = `${ALIBABA_BASE_URL}/api/v1/services/aigc/multimodal-generation/generation`;
const PICTURE_URL = 'https://dashscope-test.oss.invalid/out/wardrobe.png?Expires=1';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const drawn: RecordedResponse = {
    json: { request_id: 'synthetic', output: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: [{ type: 'image', image: PICTURE_URL }] } }], finished: true } },
};
const picture: RecordedResponse = { bytes: PNG, contentType: 'image/png' };

describe('Wardrobe References through the real gateway', () => {
    it('draws on Alibaba at 1024×1536 with no watermark, whatever the Snapshot model and size, and records it at $0', async () => {
        const net = recordedFetch([drawn, picture]);
        const { gateway, records } = gatewayUnderTest(net.fetch, { settings: { imageModel: 'seedream-v5-pro-edit', snapshotSize: '2K' }, alibabaKey: TEST_KEYS.alibaba });

        const result = await gateway.generateImage({ kind: 'wardrobe_reference', prompt: 'Change only the clothing.', referenceImages: [FAKE_PNG], servedFor: { storyId: 4 } });

        expect(net.requests.map((request) => request.url)).toEqual([GENERATION, PICTURE_URL]);
        expect(net.requests[0].body.model).toBe('qwen-image-3.0-pro');
        expect(net.requests[0].body.parameters).toEqual({ size: '1024*1536', watermark: false });
        expect(net.requests[0].body.input.messages[0].content).toHaveLength(2);
        expect(result).toEqual({ image: { bytes: PNG, mimeType: 'image/png' }, model: 'qwen-image-3.0-pro', costUsd: 0 });
        expect(records).toEqual([
            {
                kind: 'wardrobe_reference',
                pool: 'image',
                model: 'qwen-image-3.0-pro',
                host: 'alibaba',
                promptTokens: null,
                completionTokens: null,
                images: 1,
                costUsd: 0,
                storyId: 4,
                chatId: null,
                messageId: null,
            },
        ]);
    });

    it('answers a refusal or an outage as the error, with one call, no Venice fallback, no record and never the key', async () => {
        const cases: Array<[RecordedResponse, new (...args: never[]) => Error]> = [
            [{ status: 400, json: { code: 'DataInspectionFailed', message: 'Green net check rejected image (output)' } }, ModelRefusalError],
            [{ status: 401, json: { code: 'InvalidApiKey', message: `Invalid key ${TEST_KEYS.alibaba}` } }, ProviderOutageError],
            [{ status: 503, json: { code: 'ServiceUnavailable', message: `busy ${TEST_KEYS.alibaba}` } }, ProviderOutageError],
        ];
        for (const [answer, kind] of cases) {
            const net = recordedFetch([answer]);
            const { gateway, records } = gatewayUnderTest(net.fetch, { settings: { imageModel: 'qwen-image-3.0-pro' }, alibabaKey: TEST_KEYS.alibaba });
            const error = (await gateway.generateImage({ kind: 'wardrobe_reference', prompt: 'p', referenceImages: [FAKE_PNG] }).catch((caught: unknown) => caught)) as Error;
            expect(error).toBeInstanceOf(kind);
            expect(error.message).not.toContain(TEST_KEYS.alibaba);
            expect(net.requests).toHaveLength(1);
            expect(records).toEqual([]);
        }
    });

    it('is refused before any call when no Alibaba key is set', async () => {
        const net = recordedFetch([]);
        const { gateway } = gatewayUnderTest(net.fetch, { settings: { imageModel: 'qwen-image-3.0-pro' } });

        await expect(gateway.generateImage({ kind: 'wardrobe_reference', prompt: 'p', referenceImages: [FAKE_PNG] })).rejects.toBeInstanceOf(AlibabaNotSetUpError);
        expect(net.requests).toEqual([]);
    });
});
