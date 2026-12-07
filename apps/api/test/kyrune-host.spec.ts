import { Logger } from '@nestjs/common';

import { ConfigError, loadConfig } from '../src/config/app-config.js';
import { promptBudgetFor } from '../src/manager/chat/turn/prompt-budget.js';
import { REPLY_LENGTH_WORDS, TURN_PROMPT_TOKEN_BUDGET } from '../src/manager/chat/turn/prompt.js';
import { playModelOptions } from '../src/manager/settings/play-model-options.js';
import { ReplyLength } from '../src/model/story/entities/story.entity.js';
import { FetchLike } from '../src/service/model-gateway/real/http.js';
import { kyruneBaseUrl, KyruneTextClient } from '../src/service/model-gateway/real/kyrune-text-client.js';
import { TEXT_MODELS } from '../src/service/model-gateway/real/model-table.js';
import { gatewayUnderTest } from './harness/gateway-under-test.js';

/**
 * Kyrune as a text host (.scratch/kyrune-provider/spec.md): an OpenAI-compatible proxy for roleplay
 * apps. It serves only the play models it has under its own ids (GLM-5.3 and GLM-5.3 Flash
 * Uncensored), with no Zero Data Retention, so background calls never go to it; it writes one reply
 * at a time. Driven through the real gateway with a scripted fetch, as the NanoGPT contract is.
 */

interface Sent {
    url: string;
    body: Record<string, any>;
}

interface Answer {
    match?: (url: string) => boolean;
    status?: number;
    json?: unknown;
    sse?: string[];
}

const KYRUNE_CHAT = 'https://kyrune.red/api/v1/chat/completions';
const NANOGPT_CHAT = 'https://nano-gpt.com/api/v1/chat/completions';
const OPENROUTER_CHAT = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_EMBED = 'https://openrouter.ai/api/v1/embeddings';
const NANOGPT_ALLOWANCE = 'https://nano-gpt.com/api/subscription/v1/usage';

const isBalanceRead = (url: string): boolean => /\/(credits|key|billing\/balance|api_keys\/rate_limits|subscription\/v1\/usage|check-balance)$/.test(url);

function plentyLeft(url: string): Answer {
    if (url === NANOGPT_ALLOWANCE) {
        return {
            json: {
                active: true,
                limits: { weeklyInputTokens: 60_000_000 },
                weeklyInputTokens: { used: 1_000_000, remaining: 59_000_000, resetAt: Date.UTC(2026, 11, 14) },
                routing: { recommendedMode: 'subscription' },
            },
        };
    }
    return { json: { data: { total_credits: 30, total_usage: 20 } } };
}

function scripted(answers: Answer[]): { fetchImpl: FetchLike; sent: Sent[] } {
    const sent: Sent[] = [];
    const left = [...answers];
    const fetchImpl: FetchLike = async (url, init) => {
        const balance = isBalanceRead(String(url));
        if (!balance) sent.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : {} });
        const at = left.findIndex((answer) => (answer.match ? answer.match(String(url)) : !balance));
        if (at < 0 && !balance) throw new Error(`No scripted answer for ${url}`);
        const [answer] = at < 0 ? [plentyLeft(String(url))] : left.splice(at, 1);
        if (answer.sse) {
            return new Response(answer.sse.map((data) => `data: ${data}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
        }
        return new Response(JSON.stringify(answer.json ?? {}), { status: answer.status ?? 200, headers: { 'content-type': 'application/json' } });
    };
    return { fetchImpl, sent };
}

/** Kyrune's answer, in the shape it gave on 2026-12-07. */
const kyruneReply = (text: string, model = 'glm-5.3'): Answer => ({
    json: {
        id: 'chatcmpl_test',
        object: 'chat.completion',
        model,
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 36, completion_tokens: 45, total_tokens: 81, reasoning_tokens: 0, completion_tokens_details: { reasoning_tokens: 0 }, prompt_tokens_details: { cached_tokens: 0 } },
    },
});
const openRouterReply = (text: string): Answer => ({
    json: { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100, cost: 0.002 } },
});
const nanoReply = (text: string): Answer => ({
    json: { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100 } },
});
/** Kyrune's refusal while a reply on the key is still being written. */
const WRITING: Answer = {
    status: 429,
    json: { error: { message: 'Your last reply is still being written. Wait for it to finish.', type: 'rate_limit_error', code: 'KYRUNE_BUSY_WRITING' } },
};
const DAILY_LIMIT: Answer = {
    status: 403,
    json: { error: { message: 'Daily limit reached (100 requests on Starter). Resets at 00:00 UTC.', type: 'rate_limit_error', code: 'KYRUNE_DAILY_LIMIT' } },
};

const TURN = { kind: 'turn' as const, messages: [{ role: 'user' as const, content: 'I wait.' }], maxTokens: 900, stop: ['\nAsh:'], servedFor: { storyId: 1, chatId: 2 } };
const JUDGE = { kind: 'judge' as const, messages: [{ role: 'user' as const, content: 'Judge.' }], json: true };
const CHAIN = ['kyrune' as const, 'openrouter' as const];

function warnings(): () => string[] {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    return () => warn.mock.calls.map(([message]) => String(message));
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('Kyrune host (contract)', () => {
    it('plays a turn on Kyrune: GLM-5.3 by its Kyrune id at minimal effort, no ZDR, samplers and stop, recorded as kyrune at $0', async () => {
        const { fetchImpl, sent } = scripted([kyruneReply('@Mira: Fine.')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, {
            textHosts: CHAIN,
            settings: { playModel: 'glm-5.3', samplers: { 'glm-5.3': { temperature: 0.9, minP: 0.05, topP: 0.95, repetitionPenalty: 1.05 } } },
        });

        const result = await gateway.completeText(TURN);

        expect(result).toMatchObject({ text: '@Mira: Fine.', model: 'glm-5.3', costUsd: 0 });
        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT]);
        expect(sent[0].body).toEqual({
            model: 'glm-5.3',
            messages: TURN.messages,
            reasoning_effort: 'minimal',
            max_tokens: 900,
            stop: ['\nAsh:'],
            temperature: 0.9,
            min_p: 0.05,
            top_p: 0.95,
            repetition_penalty: 1.05,
        });
        expect(records).toEqual([expect.objectContaining({ kind: 'turn', model: 'glm-5.3', host: 'kyrune', costUsd: 0, promptTokens: 36, completionTokens: 45 })]);
    });

    it('plays GLM-5.3 Flash Uncensored on Kyrune under its own id, not as its stand-in', async () => {
        const { fetchImpl, sent } = scripted([kyruneReply('@Mira: Fine.', 'glm-5.3-flash-uncensored')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, {
            textHosts: CHAIN,
            settings: { playModel: 'glm-5.3-flash-uncensored', samplers: { 'glm-5.3-flash-uncensored': { temperature: 1.1 }, 'glm-5.3': { temperature: 0.7 } } },
        });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3-flash-uncensored');
        expect(sent[0]).toMatchObject({ url: KYRUNE_CHAT, body: { model: 'glm-5.3-flash-uncensored', reasoning_effort: 'minimal', temperature: 1.1 } });
        expect(records).toEqual([expect.objectContaining({ model: 'glm-5.3-flash-uncensored', host: 'kyrune' })]);
    });

    it('sends Muse Spark, which Kyrune does not have, as its stand-in GLM-5.3 with that model’s Sampling', async () => {
        const { fetchImpl, sent } = scripted([kyruneReply('@Mira: Fine.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, {
            textHosts: CHAIN,
            settings: { playModel: 'muse-spark-1.3-contributor', samplers: { 'muse-spark-1.3-contributor': { temperature: 0.8 }, 'glm-5.3': { temperature: 0.7 } } },
        });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent[0]).toMatchObject({ url: KYRUNE_CHAT, body: { model: 'glm-5.3', temperature: 0.7, max_tokens: 900 } });
    });

    it('passes Kyrune over for DeepSeek V4 Pro, which it does not have', async () => {
        const { fetchImpl, sent } = scripted([openRouterReply('@Mira: Fine.')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: { playModel: 'deepseek-v4-pro' } });

        await gateway.completeText(TURN);

        expect(sent.map((request) => request.url)).toEqual([OPENROUTER_CHAT]);
        expect(records).toEqual([expect.objectContaining({ model: 'deepseek-v4-pro', host: 'deepinfra' })]);
    });

    it('never sends a background call to Kyrune: it has no Zero Data Retention', async () => {
        const { fetchImpl, sent } = scripted([nanoReply('{"bond_changes":[]}')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['kyrune', 'nanogpt', 'openrouter'] });

        await gateway.completeText(JUDGE);

        expect(sent.map((request) => request.url)).toEqual([NANOGPT_CHAT]);
        expect(sent[0].body).toMatchObject({ model: 'deepseek/deepseek-v4-flash', provider: { zdr: true } });
    });

    it('never sends embeddings to Kyrune', async () => {
        const { fetchImpl, sent } = scripted([{ json: { data: [{ index: 0, embedding: new Array(1024).fill(0.01) }], usage: { prompt_tokens: 5, cost: 0.000001 } } }]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN });

        await gateway.embedTexts({ kind: 'context_search', inputs: ['the pipe'] });

        expect(sent.map((request) => request.url)).toEqual([OPENROUTER_EMBED]);
    });

    it('waits and asks again while a reply is still being written, then moves the call on, and says why', async () => {
        const logged = warnings();
        const { fetchImpl, sent } = scripted([WRITING, WRITING, WRITING, WRITING, openRouterReply('@Mira: Fine.')]);
        const { gateway, records, sleeps } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN });

        const result = await gateway.completeText(TURN);

        expect(result.text).toBe('@Mira: Fine.');
        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, KYRUNE_CHAT, KYRUNE_CHAT, KYRUNE_CHAT, OPENROUTER_CHAT]);
        expect(sleeps.length).toBeGreaterThanOrEqual(3);
        expect(records).toEqual([expect.objectContaining({ host: 'deepinfra' })]);
        expect(logged()).toContainEqual(expect.stringMatching(/^turn: skipped kyrune, busy \(Kyrune: Your last reply is still being written\./));
    });

    it('answers once the reply in progress is done', async () => {
        const { fetchImpl, sent } = scripted([WRITING, kyruneReply('@Mira: Fine.')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN });
        warnings();

        await gateway.completeText(TURN);

        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, KYRUNE_CHAT]);
        expect(records).toEqual([expect.objectContaining({ host: 'kyrune' })]);
    });

    it('reads a daily limit as out of credit: moves on, and passes Kyrune over for the next call', async () => {
        const logged = warnings();
        const { fetchImpl, sent } = scripted([DAILY_LIMIT, openRouterReply('@Mira: One.'), openRouterReply('@Mira: Two.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN });

        await gateway.completeText(TURN);
        await gateway.completeText(TURN);

        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, OPENROUTER_CHAT, OPENROUTER_CHAT]);
        expect(logged()).toContainEqual(expect.stringContaining('skipped kyrune, out of credit (Kyrune: Daily limit reached'));
    });

    it('moves an empty reply on, as busy', async () => {
        warnings();
        const empty: Answer = { json: { error: { message: 'This model sent an empty reply. Try again.', type: 'server_error', code: 'KYRUNE_EMPTY_REPLY' } } };
        const { fetchImpl, sent } = scripted([empty, openRouterReply('@Mira: Fine.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN });

        const result = await gateway.completeText(TURN);

        expect(result.text).toBe('@Mira: Fine.');
        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, OPENROUTER_CHAT]);
    });

    it('streams a turn with usage in the last chunk, its thinking kept out of the text', async () => {
        const { fetchImpl, sent } = scripted([
            {
                sse: [
                    JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] }),
                    JSON.stringify({ choices: [{ index: 0, delta: { reasoning_content: 'Mira is tired.' }, finish_reason: null }] }),
                    JSON.stringify({ choices: [{ index: 0, delta: { content: '@Mira: Fine.' }, finish_reason: null }] }),
                    JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 36, completion_tokens: 34, prompt_tokens_details: { cached_tokens: 0 } } }),
                    '[DONE]',
                ],
            },
        ]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN });
        const pieces: string[] = [];

        const result = await gateway.streamText(TURN, { onText: (piece) => pieces.push(piece), signal: new AbortController().signal });

        expect(pieces.join('')).toBe('@Mira: Fine.');
        expect(result.text).toBe('@Mira: Fine.');
        expect(sent[0]).toMatchObject({ url: KYRUNE_CHAT, body: { model: 'glm-5.3', stream: true, stream_options: { include_usage: true } } });
        expect(records).toEqual([expect.objectContaining({ host: 'kyrune', costUsd: 0, promptTokens: 36 })]);
    });

    it('fails a stream that Kyrune stops mid-reply, without moving it on', async () => {
        const { fetchImpl, sent } = scripted([
            {
                sse: [
                    JSON.stringify({ choices: [{ index: 0, delta: { content: '@Mira: Fi' }, finish_reason: null }] }),
                    JSON.stringify({
                        choices: [{ index: 0, delta: { content: 'This model stopped mid-reply. Try again.' }, finish_reason: 'error' }],
                        error: { message: 'This model stopped mid-reply. Try again.', type: 'server_error', code: 'KYRUNE_REPLY_STOPPED' },
                    }),
                    '[DONE]',
                ],
            },
        ]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN });

        await expect(gateway.streamText(TURN, { onText: () => {}, signal: new AbortController().signal })).rejects.toThrow(/stopped mid-reply/);
        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT]);
    });

    it('reads the text pool as Kyrune with no balance to show', async () => {
        const { fetchImpl } = scripted([]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN });

        const credit = await gateway.remainingCredit();

        expect(credit.text).toMatchObject({ remainingUsd: null, host: 'kyrune' });
    });
});

// The user's choice (2026-12-07): two play models on Kyrune alone, with GLM-5.3 standing in elsewhere.
describe('Kyrune Mini and Euryale, on Kyrune only', () => {
    const MINI = {
        playModel: 'kyrune-mini-1.0-free' as const,
        samplers: { 'glm-5.3': { temperature: 0.7 } },
    };

    it('plays a turn on Kyrune by its Kyrune id, with no thinking and no Sampling, recorded under its own name at $0', async () => {
        const { fetchImpl, sent } = scripted([kyruneReply('@Mira: Fine.', 'kyrune-mini-1.0-free')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: MINI });

        const result = await gateway.completeText(TURN);

        expect(result).toMatchObject({ model: 'kyrune-mini-1.0-free', costUsd: 0 });
        expect(sent).toEqual([
            {
                url: KYRUNE_CHAT,
                body: { model: 'kyrune-mini-1.0-free', messages: TURN.messages, reasoning_effort: 'none', max_tokens: 900, stop: ['\nAsh:'] },
            },
        ]);
        expect(records).toEqual([expect.objectContaining({ kind: 'turn', model: 'kyrune-mini-1.0-free', host: 'kyrune', costUsd: 0 })]);
    });

    it('plays Euryale on Kyrune by its Kyrune id', async () => {
        const { fetchImpl, sent } = scripted([kyruneReply('@Mira: Fine.', 'euryale-70b-v2.3')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: { playModel: 'euryale-70b-v2.3' } });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('euryale-70b-v2.3');
        expect(sent[0]).toMatchObject({ url: KYRUNE_CHAT, body: { model: 'euryale-70b-v2.3', reasoning_effort: 'none' } });
        expect(records).toEqual([expect.objectContaining({ model: 'euryale-70b-v2.3', host: 'kyrune' })]);
    });

    it('goes to Kyrune first even where the chain names another host before it', async () => {
        const { fetchImpl, sent } = scripted([kyruneReply('@Mira: Fine.', 'kyrune-mini-1.0-free')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'kyrune', 'openrouter'], settings: MINI });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('kyrune-mini-1.0-free');
        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT]);
    });

    it('goes on as GLM-5.3, with its Sampling, when Kyrune is still writing another reply', async () => {
        warnings();
        const { fetchImpl, sent } = scripted([WRITING, WRITING, WRITING, WRITING, nanoReply('@Mira: Fine.')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'kyrune', 'openrouter'], settings: MINI });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent.at(-1)).toMatchObject({ url: NANOGPT_CHAT, body: { model: 'z-ai/glm-5.3', temperature: 0.7 } });
        expect(records).toEqual([expect.objectContaining({ model: 'glm-5.3', host: 'nanogpt' })]);
    });

    it('goes on as GLM-5.3 when Kyrune has used up its day', async () => {
        warnings();
        const { fetchImpl, sent } = scripted([DAILY_LIMIT, openRouterReply('@Mira: Fine.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: { playModel: 'euryale-70b-v2.3' } });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, OPENROUTER_CHAT]);
    });

    it.each([
        ['KYRUNE_PLAN_CHAT_LIMIT', 'This chat is too long for the Free plan (8,000 tokens, you sent 12,000). Use Kyrune Mini.', 'euryale-70b-v2.3' as const],
        ['KYRUNE_CHAT_FULL', 'This chat is too long for this model.', 'kyrune-mini-1.0-free' as const],
    ])('goes on as GLM-5.3, after one try, when Kyrune finds the Chat too long (%s)', async (code, message, playModel) => {
        const log = warnings();
        const tooLong: Answer = { status: 413, json: { error: { message, type: 'invalid_request_error', code } } };
        const { fetchImpl, sent } = scripted([tooLong, openRouterReply('@Mira: Fine.')]);
        const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: { playModel } });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, OPENROUTER_CHAT]);
        expect(records).toEqual([expect.objectContaining({ model: 'glm-5.3', host: 'deepinfra' })]);
        expect(log().join('\n')).toContain(code);
    });

    it('still plays on Kyrune after a Chat too long for it, as the next Chat may be shorter', async () => {
        warnings();
        const tooLong: Answer = { status: 413, json: { error: { message: 'Too long.', type: 'invalid_request_error', code: 'KYRUNE_PLAN_CHAT_LIMIT' } } };
        const { fetchImpl, sent } = scripted([tooLong, openRouterReply('@Mira: Fine.'), kyruneReply('@Mira: Again.', 'euryale-70b-v2.3')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: { playModel: 'euryale-70b-v2.3' } });

        await gateway.completeText(TURN);
        const second = await gateway.completeText(TURN);

        expect(second.model).toBe('euryale-70b-v2.3');
        expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, OPENROUTER_CHAT, KYRUNE_CHAT]);
    });

    it('goes as GLM-5.3 on a chain without Kyrune', async () => {
        const { fetchImpl, sent } = scripted([openRouterReply('@Mira: Fine.')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['openrouter'], settings: MINI });

        const result = await gateway.completeText(TURN);

        expect(result.model).toBe('glm-5.3');
        expect(sent[0].body).toMatchObject({ model: 'z-ai/glm-5.3', temperature: 0.7 });
    });

    it('keeps background calls off Kyrune whatever the play model', async () => {
        const { fetchImpl, sent } = scripted([nanoReply('{"bond_changes":[]}')]);
        const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['kyrune', 'nanogpt', 'openrouter'], settings: MINI });

        await gateway.completeText(JUDGE);

        expect(sent).toEqual([expect.objectContaining({ url: NANOGPT_CHAT, body: expect.objectContaining({ model: 'deepseek/deepseek-v4-flash' }) })]);
    });

    describe('their prompt budget', () => {
        it('keeps Kyrune Mini under the 28,672 tokens it reads, with a Long reply and room for its tokenizer counting more', () => {
            const budget = promptBudgetFor('kyrune-mini-1.0-free');
            expect(budget).toBe(22_000);
            // The app estimates a token as four characters; Thai and names can count a fifth more.
            expect(budget * 1.2 + REPLY_LENGTH_WORDS[ReplyLength.Long].maxTokens).toBeLessThanOrEqual(28_672);
        });

        it('gives Euryale 28,000 and every other play model the turn budget', () => {
            expect(promptBudgetFor('euryale-70b-v2.3')).toBe(28_000);
            for (const model of ['glm-5.3', 'deepseek-v4-pro', 'glm-5.3-flash-uncensored', 'muse-spark-1.3-contributor', 'an-old-model']) {
                expect(promptBudgetFor(model)).toBe(TURN_PROMPT_TOKEN_BUDGET);
            }
        });
    });

    // Live, 2026-12-07 12:10 UTC: every Mini turn failed with "The stream from Kyrune ended before
    // kyrune-mini-1.0-free finished.", and the Thoughts and Scene note sent with it met 429s in pairs.
    describe('a streamed Mini turn', () => {
        const SIGNAL = () => ({ onText: () => {}, signal: new AbortController().signal });
        const miniStream = (...pieces: string[]): Answer => ({
            sse: [
                ...pieces.map((content) => JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })),
                // Mini ends its stream with a finish reason and no usage chunk, though asked for one.
                JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }),
                '[DONE]',
            ],
        });

        it('takes a finished Mini stream that carries no usage, recorded at $0 with no token counts', async () => {
            const { fetchImpl } = scripted([miniStream('@Mira: ', 'Fine.')]);
            const { gateway, records } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: MINI });

            const result = await gateway.streamText(TURN, SIGNAL());

            expect(result).toMatchObject({ text: '@Mira: Fine.', model: 'kyrune-mini-1.0-free', costUsd: 0 });
            expect(records).toEqual([expect.objectContaining({ kind: 'turn', host: 'kyrune', model: 'kyrune-mini-1.0-free', promptTokens: 0, completionTokens: 0, costUsd: 0 })]);
        });

        it('still fails a stream cut off after text, with no finish reason, without moving it on', async () => {
            const cut: Answer = { sse: [JSON.stringify({ choices: [{ index: 0, delta: { content: '@Mira: Fi' }, finish_reason: null }] }), '[DONE]'] };
            const { fetchImpl, sent } = scripted([cut]);
            const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: MINI });

            await expect(gateway.streamText(TURN, SIGNAL())).rejects.toThrow(/ended before kyrune-mini-1.0-free finished/);
            expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT]);
        });

        it.each([
            ['a stream that ends before any text', { sse: ['[DONE]'] } as Answer],
            ['a server error', { status: 500, json: { error: { message: 'Kyrune Mini is down.', type: 'server_error', code: 'KYRUNE_MODEL_DOWN' } } } as Answer],
        ])('moves on as GLM-5.3 after %s from Kyrune, before anything reached the user', async (_what, failure) => {
            warnings();
            const { fetchImpl, sent } = scripted([failure, { sse: [JSON.stringify({ choices: [{ delta: { content: '@Mira: Fine.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 3 } }), '[DONE]'] }]);
            const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: CHAIN, settings: MINI });

            const result = await gateway.streamText(TURN, SIGNAL());

            expect(result).toMatchObject({ text: '@Mira: Fine.', model: 'glm-5.3' });
            expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, OPENROUTER_CHAT]);
        });
    });

    describe('one call at a time on the key', () => {
        /** A fetch whose Kyrune answers wait until the test lets each one go. */
        function heldKyrune() {
            const sent: Sent[] = [];
            const held: Array<() => void> = [];
            const fetchImpl: FetchLike = async (url, init) => {
                if (isBalanceRead(String(url))) return new Response(JSON.stringify(plentyLeft(String(url)).json), { status: 200 });
                const body = init?.body ? JSON.parse(String(init.body)) : {};
                sent.push({ url: String(url), body });
                if (String(url) === KYRUNE_CHAT) await new Promise<void>((resolve) => held.push(resolve));
                if (body.stream) {
                    // Kyrune Mini sends no usage chunk; the other hosts do.
                    const usage = String(url) === KYRUNE_CHAT ? {} : { usage: { prompt_tokens: 10, completion_tokens: 3 } };
                    const sse = [JSON.stringify({ choices: [{ delta: { content: '@Mira: Fine.' }, finish_reason: 'stop' }], ...usage }), '[DONE]'];
                    return new Response(sse.map((data) => `data: ${data}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
                }
                return new Response(JSON.stringify(nanoReply('Noted.').json), { status: 200, headers: { 'content-type': 'application/json' } });
            };
            return { fetchImpl, sent, held };
        }
        const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
        const SCENE_NOTE = { ...TURN, kind: 'scene_note' as const, maxTokens: 200 };

        it('sends a call made while a Mini turn is being written to the next host as GLM-5.3, never a second call to Kyrune', async () => {
            warnings();
            const { fetchImpl, sent, held } = heldKyrune();
            const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'kyrune', 'openrouter'], settings: MINI });

            const turn = gateway.streamText(TURN, { onText: () => {}, signal: new AbortController().signal });
            await settle();
            const note = await gateway.completeText(SCENE_NOTE);
            held.forEach((release) => release());
            const played = await turn;

            expect(note.model).toBe('glm-5.3');
            expect(played.model).toBe('kyrune-mini-1.0-free');
            expect(sent.filter((request) => request.url === KYRUNE_CHAT)).toHaveLength(1);
            expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, NANOGPT_CHAT]);
        });

        it('sends the second of two calls made at once to the next host, so Kyrune never answers them 429 in pairs', async () => {
            warnings();
            const { fetchImpl, sent, held } = heldKyrune();
            const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'kyrune', 'openrouter'], settings: MINI });

            const first = gateway.completeText({ ...SCENE_NOTE, kind: 'character_thought' });
            await settle();
            const second = await gateway.completeText({ ...SCENE_NOTE, kind: 'character_thought' });
            held.forEach((release) => release());

            expect((await first).model).toBe('kyrune-mini-1.0-free');
            expect(second.model).toBe('glm-5.3');
            expect(sent.filter((request) => request.url === KYRUNE_CHAT)).toHaveLength(1);
        });

        it('lets a turn wait for the call before it, then write on Kyrune', async () => {
            const { fetchImpl, sent, held } = heldKyrune();
            const neverTimesOut = () => new Promise<void>(() => {});
            const client = new KyruneTextClient('test-key', fetchImpl, neverTimesOut);
            const model = TEXT_MODELS['kyrune-mini-1.0-free'];

            const note = client.chat({ model, messages: TURN.messages, maxTokens: 200 });
            await settle();
            const turn = client.chatStream({ model, messages: TURN.messages, maxTokens: 900 }, { onText: () => {}, signal: new AbortController().signal });
            await settle();
            expect(sent).toHaveLength(1);

            held.shift()!();
            await note;
            await settle();
            expect(sent).toHaveLength(2);
            held.shift()!();
            expect((await turn).text).toBe('@Mira: Fine.');
        });

        it('moves a turn on when the call before it holds Kyrune too long', async () => {
            warnings();
            const { fetchImpl, sent, held } = heldKyrune();
            const { gateway } = gatewayUnderTest(fetchImpl, { textHosts: ['nanogpt', 'kyrune', 'openrouter'], settings: MINI });

            const note = gateway.completeText(SCENE_NOTE);
            await settle();
            // The harness's sleep returns at once, so the turn's wait for Kyrune runs out at once.
            const turn = await gateway.streamText(TURN, { onText: () => {}, signal: new AbortController().signal });
            held.forEach((release) => release());
            await note;

            expect(turn.model).toBe('glm-5.3');
            expect(sent.map((request) => request.url)).toEqual([KYRUNE_CHAT, NANOGPT_CHAT]);
        });
    });
});

describe('Kyrune: the base URL', () => {
    it('takes KYRUNE_PROXY_URL with or without /api/v1 and a trailing slash', () => {
        expect(kyruneBaseUrl('https://kyrune.red/api/v1')).toBe('https://kyrune.red/api/v1');
        expect(kyruneBaseUrl('https://kyrune.red/api/v1/')).toBe('https://kyrune.red/api/v1');
        expect(kyruneBaseUrl('https://kyrune.red/')).toBe('https://kyrune.red/api/v1');
        expect(kyruneBaseUrl('https://kyrune.red')).toBe('https://kyrune.red/api/v1');
        expect(kyruneBaseUrl('https://kyrune.red/api')).toBe('https://kyrune.red/api/v1');
    });
});

describe('Kyrune: Settings', () => {
    it('marks the play models Kyrune can serve as not private only while TEXT_HOSTS names it', () => {
        const zdr = (hosts: Parameters<typeof playModelOptions>[0]) => Object.fromEntries(playModelOptions(hosts).map((option) => [option.id, option.zdr]));

        expect(zdr(['nanogpt', 'openrouter', 'free'])).toEqual({ 'glm-5.3': true, 'deepseek-v4-pro': true, 'glm-5.3-flash-uncensored': true, 'muse-spark-1.3-contributor': false });
        expect(zdr(['nanogpt', 'kyrune', 'openrouter'])).toEqual({
            'glm-5.3': false,
            'deepseek-v4-pro': true,
            'glm-5.3-flash-uncensored': false,
            'muse-spark-1.3-contributor': false,
            'kyrune-mini-1.0-free': false,
            'euryale-70b-v2.3': false,
        });
        expect(zdr(undefined)).toEqual(zdr(['openrouter']));
    });

    it('offers Kyrune Mini and Euryale only while TEXT_HOSTS names Kyrune, on its plan at no price per token, and Mini no Sampling', () => {
        expect(playModelOptions(['nanogpt', 'openrouter', 'free']).map((option) => option.id)).not.toContain('kyrune-mini-1.0-free');
        const options = playModelOptions(['nanogpt', 'kyrune', 'openrouter']);
        const kyruneOnly = options.filter((option) => option.onlyOn === 'kyrune');
        expect(kyruneOnly.map(({ id, label, priceUsdPerMillion, longTurnUsd, zdr }) => ({ id, label, priceUsdPerMillion, longTurnUsd, zdr }))).toEqual([
            { id: 'kyrune-mini-1.0-free', label: 'Kyrune Mini 1.0', priceUsdPerMillion: { input: 0, output: 0, cachedInput: 0 }, longTurnUsd: 0, zdr: false },
            { id: 'euryale-70b-v2.3', label: 'Euryale 70B v2.3', priceUsdPerMillion: { input: 0, output: 0, cachedInput: 0 }, longTurnUsd: 0, zdr: false },
        ]);
        expect(options.find((option) => option.id === 'glm-5.3-flash-uncensored')!.onlyOn).toBe('nanogpt');
        // Kyrune ran Mini on its own values whatever the request said (2026-12-07).
        expect(kyruneOnly[0].samplers).toEqual([]);
    });
});

describe('Kyrune: config', () => {
    const base = { PORT: '4001', DATABASE_URL: 'postgres://localhost/test', IMAGE_DIR: '/data/storytell/images' };

    it('takes kyrune in TEXT_HOSTS with KYRUNE_PROXY_URL and KYRUNE_API_KEY', () => {
        const config = loadConfig({ ...base, TEXT_HOSTS: 'nanogpt,kyrune,openrouter', NANOGPT_API_KEY: 'sk-nano', KYRUNE_PROXY_URL: 'https://kyrune.red/api/v1', KYRUNE_API_KEY: 'kammii-test' });
        expect(config.textHosts).toEqual(['nanogpt', 'kyrune', 'openrouter']);
        expect(config.providerKeys).toMatchObject({ kyrune: 'kammii-test', kyruneUrl: 'https://kyrune.red/api/v1' });
    });

    it('refuses kyrune without either variable, or with a URL that is not one', () => {
        expect(() => loadConfig({ ...base, TEXT_HOSTS: 'kyrune,openrouter', KYRUNE_PROXY_URL: 'https://kyrune.red/api/v1' })).toThrow(/KYRUNE_API_KEY/);
        expect(() => loadConfig({ ...base, TEXT_HOSTS: 'kyrune,openrouter', KYRUNE_API_KEY: 'kammii-test' })).toThrow(/KYRUNE_PROXY_URL/);
        expect(() => loadConfig({ ...base, TEXT_HOSTS: 'kyrune,openrouter', KYRUNE_PROXY_URL: 'kyrune.red', KYRUNE_API_KEY: 'kammii-test' })).toThrow(ConfigError);
    });

    it('refuses kyrune alone: background calls need a host with Zero Data Retention', () => {
        expect(() => loadConfig({ ...base, TEXT_HOSTS: 'kyrune', KYRUNE_PROXY_URL: 'https://kyrune.red/api/v1', KYRUNE_API_KEY: 'kammii-test' })).toThrow(/another host/);
    });

    it('needs neither variable while TEXT_HOSTS does not name kyrune', () => {
        expect(loadConfig({ ...base, TEXT_HOSTS: 'openrouter' }).providerKeys.kyrune).toBeUndefined();
    });
});
