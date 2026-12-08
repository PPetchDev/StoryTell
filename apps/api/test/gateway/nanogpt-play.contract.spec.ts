import { Logger } from '@nestjs/common';

import { FetchLike } from '../../src/service/model-gateway/real/http.js';
import { TextCompletionRequest } from '../../src/service/model-gateway/model-gateway.js';
import { GatewayModelSettings } from '../../src/service/model-gateway/real/real-model-gateway.js';
import { gatewayUnderTest } from '../harness/gateway-under-test.js';

/**
 * A play model from NanoGPT's subscription list (.scratch/task-model-routes/spec.md, "Text"): the list
 * is read free, a chosen model plays with the safe defaults (no ZDR route, Temperature and Top-p only,
 * its least reasoning effort), a play job that needs JSON goes to GLM-5.3 on a model that does not keep
 * to it, and a model gone from the list plays as the default model. Driven through the real gateway
 * with a scripted fetch; every answer below is synthetic.
 */

const NANOGPT_MODELS = 'https://nano-gpt.com/api/subscription/v1/models?detailed=true';
const NANOGPT_CHAT = 'https://nano-gpt.com/api/v1/chat/completions';
const NANOGPT_ALLOWANCE = 'https://nano-gpt.com/api/subscription/v1/usage';
const NANOGPT_BALANCE = 'https://nano-gpt.com/api/check-balance';
const OPENROUTER_CHAT = 'https://openrouter.ai/api/v1/chat/completions';

const EURYALE = 'sao10k/l3.3-euryale-70b';
const GLM = 'z-ai/glm-5.3';

/** A synthetic list in the shape NanoGPT's `?detailed=true` answers (2026-12-08). */
const LIST = {
    object: 'list',
    data: [
        {
            id: GLM,
            name: 'GLM 5.3',
            context_length: 1_048_576,
            pricing: { prompt: 0.6, completion: 2.2, unit: 'per_million_tokens' },
            capabilities: { reasoning: true, structured_output: true },
            reasoning_efforts: ['high', 'low', 'max'],
        },
        {
            id: EURYALE,
            name: 'Euryale 70B',
            context_length: 131_072,
            pricing: { prompt: 0.7, completion: 0.8 },
            capabilities: { reasoning: false, structured_output: false },
        },
        { id: 'gryphe/mythomax-l2-13b', name: 'MythoMax 13B', context_length: 4_096, pricing: { prompt: 0.1, completion: 0.1 }, capabilities: {} },
        { id: 'acme/thinker', context_length: 64_000, capabilities: { reasoning: true } },
        { id: '', name: 'No id' },
    ],
};

interface Answer {
    status?: number;
    json?: unknown;
}

const reply = (text: string, model = EURYALE): Answer => ({
    json: { model, choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1200, completion_tokens: 300 } },
});
const openRouterReply = (text: string): Answer => ({
    json: { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100, cost: 0.002 } },
});
const BUSY: Answer = { status: 429, json: { error: { message: 'Too many requests' } } };
const GONE: Answer = { status: 400, json: { error: { message: 'Model not available on subscription' } } };

/**
 * Chat calls answer from `answers` in order; the model list, the Weekly allowance and the balances
 * answer on their own (the allowance active with tokens left unless `allowance` says otherwise).
 */
function scripted(answers: Answer[], options: { list?: Answer; allowance?: unknown } = {}): { fetchImpl: FetchLike; sent: Array<{ url: string; body: any }>; listReads: () => number } {
    const sent: Array<{ url: string; body: any }> = [];
    const left = [...answers];
    let listReads = 0;
    const respond = (answer: Answer) => new Response(JSON.stringify(answer.json ?? {}), { status: answer.status ?? 200, headers: { 'content-type': 'application/json' } });
    const fetchImpl: FetchLike = async (url, init) => {
        const at = String(url);
        if (at === NANOGPT_MODELS) {
            listReads++;
            expect(init?.headers ?? {}).not.toHaveProperty('Authorization');
            return respond(options.list ?? { json: LIST });
        }
        if (at === NANOGPT_ALLOWANCE) {
            return respond({
                json: options.allowance ?? {
                    active: true,
                    state: 'active',
                    limits: { weeklyInputTokens: 60_000_000 },
                    weeklyInputTokens: { used: 1_000_000, remaining: 59_000_000, percentUsed: 1.67, resetAt: Date.UTC(2026, 11, 14) },
                    routing: { recommendedMode: 'subscription' },
                },
            });
        }
        if (at === NANOGPT_BALANCE) return respond({ json: { usd_balance: '0.80000000', usd_spendable_balance: 0.8 } });
        if (/\/(credits|key)$/.test(at)) return respond({ json: { data: { total_credits: 30, total_usage: 20 } } });
        sent.push({ url: at, body: init?.body ? JSON.parse(String(init.body)) : {} });
        const next = left.shift();
        if (!next) throw new Error(`No scripted answer for ${at}`);
        return respond(next);
    };
    return { fetchImpl, sent, listReads: () => listReads };
}

const SAMPLERS: GatewayModelSettings['samplers'] = {
    [EURYALE]: { temperature: 0.9, minP: 0.05, topP: 0.95, repetitionPenalty: 1.05 },
    'glm-5.3': { temperature: 0.7 },
};
const onNanoGpt = (model: string): Partial<GatewayModelSettings> => ({ playModel: 'glm-5.3', playProvider: 'nanogpt', nanoGptPlayModel: model, samplers: SAMPLERS });

const TURN: TextCompletionRequest = { kind: 'turn', messages: [{ role: 'user', content: 'I wait.' }], maxTokens: 900, stop: ['\nAsh:'], servedFor: { storyId: 1, chatId: 2 } };
const job = (kind: TextCompletionRequest['kind'], json: boolean): TextCompletionRequest => ({
    kind,
    messages: [{ role: 'user', content: `${kind} please.` }],
    maxTokens: 600,
    ...(json ? { json: true } : {}),
    servedFor: { storyId: 1 },
});

function warnings(): () => string[] {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    return () => warn.mock.calls.map(([message]) => String(message));
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('NanoGPT subscription play models (contract)', () => {
    it("reads the list free, by name, with each model's context, price, least effort and whether it can be chosen, once an hour", async () => {
        const { fetchImpl, listReads } = scripted([]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'] });

        const list = await gateway.nanoGptPlayModels();
        await gateway.nanoGptPlayModels();

        expect(listReads()).toBe(1);
        expect(list.status).toEqual({ listFetchedAt: expect.any(String), listFailed: false });
        expect(list.models).toEqual([
            {
                id: 'acme/thinker',
                name: 'acme/thinker',
                contextLength: 64_000,
                priceUsdPerMillion: { input: 0, output: 0 },
                reasoning: true,
                reasoningEffort: 'low',
                structuredOutput: false,
                zdr: false,
                fitsTurns: true,
            },
            {
                id: EURYALE,
                name: 'Euryale 70B',
                contextLength: 131_072,
                priceUsdPerMillion: { input: 0.7, output: 0.8 },
                reasoning: false,
                reasoningEffort: 'none',
                structuredOutput: false,
                zdr: false,
                fitsTurns: true,
            },
            {
                id: GLM,
                name: 'GLM 5.3',
                contextLength: 1_048_576,
                priceUsdPerMillion: { input: 0.6, output: 2.2 },
                reasoning: true,
                reasoningEffort: 'low',
                structuredOutput: true,
                zdr: true,
                fitsTurns: true,
            },
            expect.objectContaining({ id: 'gryphe/mythomax-l2-13b', contextLength: 4_096, fitsTurns: false }),
        ]);
    });

    it('says the list failed and keeps none when NanoGPT cannot be read', async () => {
        warnings();
        const { fetchImpl } = scripted([], { list: { status: 503, json: {} } });
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'] });

        expect(await gateway.nanoGptPlayModels()).toEqual({ models: [], status: { listFetchedAt: null, listFailed: true } });
    });

    it('offers NanoGPT as a play provider only where the chain has NanoGPT with its key', () => {
        const { fetchImpl } = scripted([]);
        expect(gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'] }).gateway.playProviderAvailable('nanogpt')).toBe(true);
        expect(gatewayUnderTest(fetchImpl, { textHosts: ['openrouter'] }).gateway.playProviderAvailable('nanogpt')).toBe(false);
        expect(gatewayUnderTest(fetchImpl, { textHosts: ['openrouter'] }).gateway.playProviderAvailable('builtin')).toBe(true);
    });

    it('plays a turn on the chosen model as listed: no ZDR route, Temperature and Top-p only, its least effort, recorded as nanogpt at $0', async () => {
        const { fetchImpl, sent } = scripted([reply('@Mira: Fine.')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(EURYALE) });

        const result = await gateway.completeText(TURN);

        expect(result).toMatchObject({ text: '@Mira: Fine.', model: EURYALE, costUsd: 0 });
        expect(sent.map((request) => request.url)).toEqual([NANOGPT_CHAT]);
        expect(sent[0].body).toEqual({
            model: EURYALE,
            messages: TURN.messages,
            reasoning_effort: 'none',
            max_tokens: 900,
            stop: ['\nAsh:'],
            temperature: 0.9,
            top_p: 0.95,
        });
        expect(records).toEqual([expect.objectContaining({ kind: 'turn', model: EURYALE, host: 'nanogpt', costUsd: 0, storyId: 1, chatId: 2 })]);
    });

    it('gives a thinking model its least listed effort and room to think', async () => {
        const { fetchImpl, sent } = scripted([reply('@Mira: Fine.', GLM)]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(GLM) });

        await gateway.completeText(TURN);

        expect(sent[0].body).toMatchObject({ model: GLM, reasoning_effort: 'low', max_tokens: 900 + 4_000 });
    });

    describe('play jobs on a model that does not keep to JSON', () => {
        it.each([
            ['story_draft', true, GLM, 'glm-5.3'],
            ['reply_check', true, GLM, 'glm-5.3'],
            ['field_rewrite', false, EURYALE, EURYALE],
            ['scene_note', false, EURYALE, EURYALE],
        ] as const)('%s (JSON %s) goes to NanoGPT as %s', async (kind, json, sentModel, recorded) => {
            const { fetchImpl, sent } = scripted([reply(json ? '{"ok":true}' : 'A rewrite.', sentModel)]);
            const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(EURYALE) });

            const result = await gateway.completeText(job(kind, json));

            expect(result.model).toBe(recorded);
            expect(sent.map((request) => request.url)).toEqual([NANOGPT_CHAT]);
            expect(sent[0].body.model).toBe(sentModel);
            // Not a sampled kind: no Sampling either way.
            expect(sent[0].body).not.toHaveProperty('temperature');
            if (json) {
                // GLM-5.3 as the app's own model: ZDR and JSON, at minimal effort.
                expect(sent[0].body).toMatchObject({ response_format: { type: 'json_object' }, provider: { zdr: true }, reasoning_effort: 'minimal' });
            } else {
                expect(sent[0].body).not.toHaveProperty('response_format');
                expect(sent[0].body).not.toHaveProperty('provider');
            }
            expect(records).toEqual([expect.objectContaining({ kind, model: recorded, host: 'nanogpt' })]);
        });
    });

    it('sends a JSON play job to a model that keeps to JSON as it is, with JSON asked for', async () => {
        const { fetchImpl, sent } = scripted([reply('{"ok":true}', GLM)]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(GLM) });

        await gateway.completeText(job('story_draft', true));

        expect(sent[0].body).toMatchObject({ model: GLM, response_format: { type: 'json_object' }, reasoning_effort: 'low', max_tokens: 600 + 4_000 });
        expect(records).toEqual([expect.objectContaining({ kind: 'story_draft', model: GLM, host: 'nanogpt' })]);
    });

    it('plays the default model when the chosen one has left the list, and says so once', async () => {
        const logged = warnings();
        const { fetchImpl, sent } = scripted([reply('@Mira: Fine.', GLM), reply('@Mira: Again.', GLM)]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt('old/gone-model') });

        const result = await gateway.completeText(TURN);
        await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent[0].body).toMatchObject({ model: GLM, reasoning_effort: 'minimal', provider: { zdr: true }, temperature: 0.7 });
        expect(records[0]).toMatchObject({ model: 'glm-5.3', host: 'nanogpt' });
        expect(logged().filter((line) => line.includes('old/gone-model'))).toHaveLength(1);
    });

    it('plays a saved model as a thinking one while no list can be read, and sends its JSON jobs to GLM-5.3', async () => {
        warnings();
        const { fetchImpl, sent } = scripted([reply('@Mira: Fine.'), reply('{"ok":true}', GLM)], { list: { status: 503, json: {} } });
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(EURYALE) });

        await gateway.completeText(TURN);
        await gateway.completeText(job('reply_check', true));

        expect(sent[0].body).toMatchObject({ model: EURYALE, reasoning_effort: 'low', max_tokens: 900 + 4_000 });
        expect(sent[1].body).toMatchObject({ model: GLM, response_format: { type: 'json_object' } });
    });

    it('plays the default model on a chain without NanoGPT', async () => {
        const { fetchImpl, sent } = scripted([openRouterReply('@Mira: Fine.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['openrouter'], settings: onNanoGpt(EURYALE) });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent.map((request) => request.url)).toEqual([OPENROUTER_CHAT]);
        expect(sent[0].body).toMatchObject({ model: 'z-ai/glm-5.3', temperature: 0.7 });
    });

    it('moves a turn a busy NanoGPT cannot take to OpenRouter as GLM-5.3, with its Sampling', async () => {
        warnings();
        const { fetchImpl, sent } = scripted([BUSY, BUSY, BUSY, BUSY, openRouterReply('@Mira: Fine.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(EURYALE) });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent.at(-1)!.url).toBe(OPENROUTER_CHAT);
        expect(sent.at(-1)!.body).toMatchObject({ model: 'z-ai/glm-5.3', temperature: 0.7, max_tokens: 900 });
        expect(sent.at(-1)!.body).not.toHaveProperty('top_p');
    });

    it('moves a turn NanoGPT refuses for the chosen model on to GLM-5.3', async () => {
        const logged = warnings();
        const { fetchImpl, sent } = scripted([GONE, openRouterReply('@Mira: Fine.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(EURYALE) });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent.map((request) => request.url)).toEqual([NANOGPT_CHAT, OPENROUTER_CHAT]);
        expect(logged()).toContainEqual(expect.stringMatching(/^turn: skipped nanogpt, failed/));
    });

    it('never sends a chosen model where NanoGPT would pay from the balance: GLM-5.3 plays there instead', async () => {
        const { fetchImpl, sent } = scripted([reply('@Mira: Fine.', GLM)], {
            allowance: {
                active: true,
                state: 'active',
                limits: { weeklyInputTokens: 60_000_000 },
                weeklyInputTokens: { used: 60_000_000, remaining: 0, percentUsed: 100, resetAt: Date.UTC(2026, 11, 14) },
                routing: { recommendedMode: 'paygo' },
            },
        });
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(EURYALE) });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent.map((request) => request.url)).toEqual([NANOGPT_CHAT]);
        expect(sent[0].body).toMatchObject({ model: GLM, billing_mode: 'paygo', provider: { zdr: true } });
    });

    it('passes Kyrune over for a chosen model without asking it what it serves', async () => {
        const { fetchImpl, sent } = scripted([reply('@Mira: Fine.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['kyrune', 'nanogpt', 'openrouter'], settings: onNanoGpt(EURYALE) });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe(EURYALE);
        expect(sent.map((request) => request.url)).toEqual([NANOGPT_CHAT]);
    });

    it('keeps background calls on their own model', async () => {
        const { fetchImpl, sent } = scripted([reply('{"bond_changes":[]}', 'deepseek/deepseek-v4-flash')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'openrouter'], settings: onNanoGpt(EURYALE) });

        await gateway.completeText({ kind: 'judge', messages: [{ role: 'user', content: 'Judge.' }], json: true });

        expect(sent[0].body).toMatchObject({ model: 'deepseek/deepseek-v4-flash', provider: { zdr: true } });
    });
});
