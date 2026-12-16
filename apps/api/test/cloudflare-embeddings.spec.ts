import { Logger } from '@nestjs/common';

import { ConfigError, loadConfig } from '../src/config/app-config.js';
import { FetchLike } from '../src/service/model-gateway/real/http.js';
import {
    CLOUDFLARE_EMBEDDING_HOST,
    CLOUDFLARE_EMBEDDING_MODEL,
    CloudflareEmbedder,
} from '../src/service/model-gateway/real/cloudflare-embedding.js';
import { gatewayUnderTest } from './harness/gateway-under-test.js';

/**
 * Embeddings on Cloudflare Workers AI (`@cf/baai/bge-m3`), tried first when CLOUDFLARE_ACCOUNT_ID and
 * CLOUDFLARE_API_TOKEN are set: the same model as DeepInfra's and the VM's, so stored vectors still
 * match, in about half a second where the VM takes 10-15 s. Any failure goes on to the chain as before.
 */

const ACCOUNT = 'acct-test';
const TOKEN = 'cf-test-not-a-real-token';
const CLOUDFLARE_URL = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/@cf/baai/bge-m3`;
const OPENROUTER_EMBED = 'https://openrouter.ai/api/v1/embeddings';
const isBalanceRead = (url: string): boolean => /\/(credits|key|billing\/balance|api_keys\/rate_limits|subscription\/v1\/usage)$/.test(url);

type Answer = { status: number; json: unknown } | 'network-down';
type Sent = { url: string; init: RequestInit };

function scripted(answers: Answer[]): { fetchImpl: FetchLike; sent: Sent[] } {
    const sent: Sent[] = [];
    const left = [...answers];
    const fetchImpl: FetchLike = async (url, init) => {
        if (isBalanceRead(String(url))) return Response.json({ data: { total_credits: 30, total_usage: 20 } });
        sent.push({ url: String(url), init });
        const answer = left.shift();
        if (!answer) throw new Error(`No scripted answer for ${url}`);
        if (answer === 'network-down') throw new TypeError('fetch failed');
        return new Response(JSON.stringify(answer.json), { status: answer.status, headers: { 'content-type': 'application/json' } });
    };
    return { fetchImpl, sent };
}

/** Workers AI's answer, as read from a live call on 2026-12-16. */
function cloudflareVectors(count: number, tokens = 26, fill = 0.03): Answer {
    return {
        status: 200,
        json: {
            result: {
                meta: { cost_metric_name_1: 'input_tokens', cost_metric_value_1: tokens, neurons: 0.028 },
                data: Array.from({ length: count }, () => new Array(1024).fill(fill)),
                response: null,
                shape: [count, 1024],
                pooling: 'cls',
            },
            success: true,
            errors: [],
            messages: [],
        },
    };
}

const CLOUDFLARE_DOWN: Answer = { status: 500, json: { success: false, errors: [{ code: 3043, message: 'Internal server error' }], result: {} } };
const DAILY_LIMIT: Answer = { status: 429, json: { success: false, errors: [{ code: 4006, message: 'you have used up your daily free allocation' }] } };
const NO_CREDIT: Answer = { status: 402, json: { error: { code: 402, message: 'Insufficient credits' } } };
const DEEPINFRA_VECTORS: Answer = { status: 200, json: { data: [{ index: 0, embedding: new Array(1024).fill(0.01) }], usage: { prompt_tokens: 5, cost: 0.000001 } } };

function fakeOwn() {
    const asked: string[][] = [];
    return {
        asked,
        own: {
            available: () => true,
            embed: async (inputs: string[]) => {
                asked.push(inputs);
                return { vectors: inputs.map(() => new Array(1024).fill(0.02)), promptTokens: 7 * inputs.length };
            },
        },
    };
}

const SEARCH = { kind: 'context_search' as const, inputs: ['Who keeps the lighthouse?'], servedFor: { storyId: 1, chatId: 4, messageId: 9 } };

function quiet(): () => string[] {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    return () => warn.mock.calls.map(([message]) => String(message));
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('Embeddings on Cloudflare Workers AI (contract)', () => {
    it('answers on Cloudflare first, recorded as host cloudflare at the list price', async () => {
        const { fetchImpl, sent } = scripted([cloudflareVectors(1)]);
        const { own, asked } = fakeOwn();
        const { gateway, records } = gatewayUnderTest(fetchImpl, { ownEmbedder: own, cloudflare: { accountId: ACCOUNT, apiToken: TOKEN } });

        const result = await gateway.embedTexts(SEARCH);

        expect(sent.map((call) => call.url)).toEqual([CLOUDFLARE_URL]);
        expect(JSON.parse(String(sent[0].init.body))).toEqual({ text: SEARCH.inputs, truncate_inputs: true });
        expect((sent[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
        expect(asked).toEqual([]);
        expect(result.model).toBe('bge-m3');
        expect(result.vectors).toHaveLength(1);
        expect(result.vectors[0][0]).toBe(0.03);
        expect(result.usage.promptTokens).toBe(26);
        // $0.0118 per million input tokens, in whole billionths of a dollar.
        expect(result.costUsd).toBe(0.000000307);
        expect(records).toEqual([
            {
                kind: 'context_search',
                pool: 'text',
                model: 'bge-m3',
                host: CLOUDFLARE_EMBEDDING_HOST,
                promptTokens: 26,
                completionTokens: 0,
                images: null,
                costUsd: result.costUsd,
                storyId: 1,
                chatId: 4,
                messageId: 9,
            },
        ]);
    });

    it('goes on to OpenRouter when Cloudflare is down, without retrying it', async () => {
        const warned = quiet();
        const { fetchImpl, sent } = scripted([CLOUDFLARE_DOWN, DEEPINFRA_VECTORS]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { cloudflare: { accountId: ACCOUNT, apiToken: TOKEN } });

        const result = await gateway.embedTexts(SEARCH);

        expect(sent.map((call) => call.url)).toEqual([CLOUDFLARE_URL, OPENROUTER_EMBED]);
        expect(result.vectors[0][0]).toBe(0.01);
        expect(records).toEqual([expect.objectContaining({ host: 'deepinfra' })]);
        expect(warned().some((line) => line.includes('Cloudflare') && line.includes('Internal server error'))).toBe(true);
    });

    it('goes on to the VM when Cloudflare used its daily allowance and OpenRouter has no credit', async () => {
        quiet();
        const { fetchImpl, sent } = scripted([DAILY_LIMIT, NO_CREDIT]);
        const { own, asked } = fakeOwn();
        const { gateway, records } = gatewayUnderTest(fetchImpl, { ownEmbedder: own, cloudflare: { accountId: ACCOUNT, apiToken: TOKEN } });

        await gateway.embedTexts(SEARCH);

        expect(sent.map((call) => call.url)).toEqual([CLOUDFLARE_URL, OPENROUTER_EMBED]);
        expect(asked).toEqual([SEARCH.inputs]);
        expect(records).toEqual([expect.objectContaining({ host: 'local', costUsd: 0 })]);
    });

    it('goes on when Cloudflare cannot be reached', async () => {
        quiet();
        const { fetchImpl } = scripted(['network-down', DEEPINFRA_VECTORS]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { cloudflare: { accountId: ACCOUNT, apiToken: TOKEN } });

        await gateway.embedTexts(SEARCH);

        expect(records).toEqual([expect.objectContaining({ host: 'deepinfra' })]);
    });

    it('goes on when Cloudflare answers the wrong number of vectors', async () => {
        quiet();
        const { fetchImpl } = scripted([cloudflareVectors(2), DEEPINFRA_VECTORS]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { cloudflare: { accountId: ACCOUNT, apiToken: TOKEN } });

        await gateway.embedTexts(SEARCH);

        expect(records).toEqual([expect.objectContaining({ host: 'deepinfra' })]);
    });

    it('answers on Cloudflare even when no host in the chain embeds', async () => {
        const { fetchImpl, sent } = scripted([cloudflareVectors(1)]);
        const { own, asked } = fakeOwn();
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'free'], ownEmbedder: own, cloudflare: { accountId: ACCOUNT, apiToken: TOKEN } });

        await gateway.embedTexts(SEARCH);

        expect(sent.map((call) => call.url)).toEqual([CLOUDFLARE_URL]);
        expect(asked).toEqual([]);
        expect(records).toEqual([expect.objectContaining({ host: CLOUDFLARE_EMBEDDING_HOST })]);
    });

    it('leaves Cloudflare out when it is not set up', async () => {
        const { fetchImpl, sent } = scripted([DEEPINFRA_VECTORS]);
        const { gateway } = gatewayUnderTest(fetchImpl);

        await gateway.embedTexts(SEARCH);

        expect(sent.map((call) => call.url)).toEqual([OPENROUTER_EMBED]);
    });
});

describe('CloudflareEmbedder', () => {
    it('names the bge-m3 model on Workers AI', () => {
        expect(CLOUDFLARE_EMBEDDING_MODEL).toBe('@cf/baai/bge-m3');
    });

    it('sends at most 100 texts a call and keeps their order', async () => {
        const inputs = Array.from({ length: 130 }, (_, at) => `text ${at}`);
        const { fetchImpl, sent } = scripted([cloudflareVectors(100, 400, 0.1), cloudflareVectors(30, 120, 0.2)]);
        const embedder = new CloudflareEmbedder(ACCOUNT, TOKEN, fetchImpl);

        const result = await embedder.embed(inputs);

        expect(sent.map((call) => JSON.parse(String(call.init.body)).text.length)).toEqual([100, 30]);
        expect(result.vectors).toHaveLength(130);
        expect(result.vectors[99][0]).toBe(0.1);
        expect(result.vectors[100][0]).toBe(0.2);
        expect(result.promptTokens).toBe(520);
    });

    it('refuses a vector of the wrong width', async () => {
        const { fetchImpl } = scripted([{ status: 200, json: { success: true, result: { data: [[0.1, 0.2]], meta: {} } } }]);
        const embedder = new CloudflareEmbedder(ACCOUNT, TOKEN, fetchImpl);

        await expect(embedder.embed(['one'])).rejects.toThrow(/vector/);
    });

    it('gives up on a call that takes too long', async () => {
        const fetchImpl: FetchLike = (_url, init) =>
            new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'TimeoutError'))));
        const embedder = new CloudflareEmbedder(ACCOUNT, TOKEN, fetchImpl, 20);

        await expect(embedder.embed(['one'])).rejects.toThrow(/Cloudflare/);
    });
});

describe('Config: Cloudflare embeddings', () => {
    const base = { PORT: '4001', DATABASE_URL: 'postgres://localhost/test', IMAGE_DIR: '/data/storytell/images' };

    it('is off without the keys, and reads both when set', () => {
        expect(loadConfig(base).providerKeys.cloudflare).toBeUndefined();
        expect(loadConfig({ ...base, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: TOKEN }).providerKeys.cloudflare).toEqual({ accountId: ACCOUNT, apiToken: TOKEN });
    });

    it('refuses half the pair', () => {
        expect(() => loadConfig({ ...base, CLOUDFLARE_ACCOUNT_ID: ACCOUNT })).toThrow(ConfigError);
        expect(() => loadConfig({ ...base, CLOUDFLARE_API_TOKEN: TOKEN })).toThrow(/CLOUDFLARE_ACCOUNT_ID/);
    });
});
