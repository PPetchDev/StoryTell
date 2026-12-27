import { Logger } from '@nestjs/common';

import { FetchLike } from '../src/service/model-gateway/real/http.js';
import { CREDIT_ROOM_TOKENS, CREDIT_ROOM_USD, KNOWN_CREDIT_MS } from '../src/service/model-gateway/real/known-credit.js';
import { gatewayUnderTest } from './harness/gateway-under-test.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * The balance at Send (.scratch/speed/issues/06-the-balance-at-send.md): the last known one lets a turn in
 * where it leaves room, and the new one is read beside it. The guard is asked as the app asks it, on the
 * real gateway with a scripted fetch whose balance reads answer only when told to.
 */

const CACHE_MS = 30_000;
const JUDGE = { kind: 'judge', messages: [{ role: 'user', content: 'What changed?' }] } as const;

interface Reading {
    url: string;
    answer(json: unknown, status?: number): void;
}

const openRouter = (usd: number) => ({ data: { total_credits: 100, total_usage: 100 - usd } });
const nanoGpt = (remaining: number) => ({
    active: true,
    routing: { recommendedMode: 'subscription' },
    limits: { weeklyInputTokens: 60_000_000 },
    weeklyInputTokens: { used: 60_000_000 - remaining, remaining, resetAt: Date.UTC(2026, 11, 28) },
});

/** Balance reads wait in `readings`; a call is answered at once and bills `bill`. */
function host() {
    const readings: Reading[] = [];
    const calls: string[] = [];
    const bill = { cost: 0.002, prompt_tokens: 1000 };
    const fetchImpl: FetchLike = async (url) => {
        if (/\/(credits|balance|usage|rate_limits)$/.test(url)) {
            return new Promise((resolve) => {
                readings.push({ url, answer: (json, status = 200) => resolve(new Response(JSON.stringify(json), { status })) });
            });
        }
        calls.push(url);
        return new Response(JSON.stringify({ choices: [{ message: { content: 'Fine.' }, finish_reason: 'stop' }], usage: { ...bill, completion_tokens: 10 } }), { status: 200 });
    };
    return { fetchImpl, readings, calls, bill };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** What the gate says without any balance answering now; 'waits' when it needs one. */
async function atOnce(asked: Promise<boolean>): Promise<boolean | 'waits'> {
    let said: boolean | 'waits' = 'waits';
    void asked.then((out) => (said = out));
    for (let i = 0; i < 5; i++) await settle();
    return said;
}

describe('The balance at Send', () => {
    beforeEach(() => void vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
    afterEach(() => void vi.restoreAllMocks());

    /** One paid host whose balance was read once, as `usd`. */
    async function known(usd: number) {
        const h = host();
        const { gateway, clock } = gatewayUnderTest(h.fetchImpl, { textHosts: ['openrouter'], creditCacheMs: CACHE_MS });
        const first = gateway.textCreditOut();
        expect(await atOnce(first)).toBe('waits');
        h.readings[0].answer(openRouter(usd));
        expect(await first).toBe(usd <= 0);
        return { ...h, gateway, clock };
    }

    it('waits for a balance never read, and reads a fresh one no more', async () => {
        const { gateway, readings, clock } = await known(5);
        clock.now += CACHE_MS - 1;
        expect(await atOnce(gateway.textCreditOut())).toBe(false);
        expect(readings).toHaveLength(1);
    });

    it('lets a turn in by an older balance with room, and reads the new one beside it, once', async () => {
        const { gateway, readings, clock } = await known(5);
        clock.now += CACHE_MS;
        expect(await atOnce(gateway.textCreditOut())).toBe(false);
        expect(await atOnce(gateway.textCreditOut())).toBe(false);
        expect(readings).toHaveLength(2);
    });

    it('refuses the next Send once the balance read beside the last one is used up', async () => {
        const { gateway, readings, clock } = await known(5);
        clock.now += CACHE_MS;
        expect(await atOnce(gateway.textCreditOut())).toBe(false);
        readings[1].answer(openRouter(0));
        await settle();
        expect(await gateway.textCreditOut()).toBe(true);
        // And still when that one is old: read again, and waited for.
        clock.now += CACHE_MS;
        const again = gateway.textCreditOut();
        expect(await atOnce(again)).toBe('waits');
        readings[2].answer(openRouter(-0.2));
        expect(await again).toBe(true);
    });

    it.each([
        ['near zero', CREDIT_ROOM_USD, CACHE_MS],
        ['read long ago', 5, KNOWN_CREDIT_MS + 1],
    ])('waits for the new one when the known one is %s', async (_name, usd, later) => {
        const { gateway, readings, clock } = await known(usd);
        clock.now += later;
        const asked = gateway.textCreditOut();
        expect(await atOnce(asked)).toBe('waits');
        readings[1].answer(openRouter(0));
        expect(await asked).toBe(true);
    });

    it('counts what was spent since against the known one', async () => {
        const { gateway, readings, clock, bill } = await known(CREDIT_ROOM_USD + 1);
        bill.cost = 0.6;
        await gateway.completeText({ ...JUDGE, messages: [...JUDGE.messages] });
        clock.now += CACHE_MS;
        expect(await atOnce(gateway.textCreditOut())).toBe(false);
        // The reading beside it is still out when the next call is billed.
        await gateway.completeText({ ...JUDGE, messages: [...JUDGE.messages] });
        const asked = gateway.textCreditOut();
        expect(await atOnce(asked)).toBe('waits');
        readings[1].answer(openRouter(-0.1));
        expect(await asked).toBe(true);
    });

    it('waits after the host itself refused for credit, whatever it told before', async () => {
        const h = host();
        let refuse = false;
        const { gateway, clock } = gatewayUnderTest(
            async (url, init) => (refuse && url.endsWith('/completions') ? new Response('{"error":{"code":402,"message":"Insufficient credits"}}', { status: 402 }) : h.fetchImpl(url, init)),
            { textHosts: ['openrouter'], creditCacheMs: CACHE_MS },
        );
        const first = gateway.textCreditOut();
        await settle();
        h.readings[0].answer(openRouter(5));
        await first;
        refuse = true;
        await expect(gateway.completeText({ ...JUDGE, messages: [...JUDGE.messages] })).rejects.toThrow();
        clock.now += CACHE_MS;
        const asked = gateway.textCreditOut();
        expect(await atOnce(asked)).toBe('waits');
        h.readings[1].answer(openRouter(0));
        expect(await asked).toBe(true);
    });

    it('a host that hangs holds nobody while the known balance has room, and later as long as it did before', async () => {
        const { gateway, readings, clock } = await known(5);
        for (let i = 1; i <= 3; i++) {
            clock.now += CACHE_MS;
            expect(await atOnce(gateway.textCreditOut())).toBe(false);
            expect(readings).toHaveLength(1 + i);
        }
        clock.now += KNOWN_CREDIT_MS;
        expect(await atOnce(gateway.textCreditOut())).toBe('waits');
    });

    it('a reading that fails, or comes late, leaves the newer known balance as it was', async () => {
        const { gateway, readings, clock } = await known(5);
        clock.now += CACHE_MS;
        await atOnce(gateway.textCreditOut());
        clock.now += CACHE_MS;
        await atOnce(gateway.textCreditOut());
        readings[2].answer(openRouter(0));
        await settle();
        readings[1].answer(openRouter(5));
        await settle();
        clock.now += CACHE_MS;
        const asked = gateway.textCreditOut();
        expect(await atOnce(asked)).toBe('waits');
        // Unknown never refuses, as before; but it lets nobody in unread the next time.
        readings[3].answer({ error: { message: 'Internal error' } }, 500);
        expect(await asked).toBe(false);
        clock.now += CACHE_MS;
        expect(await atOnce(gateway.textCreditOut())).toBe('waits');
    });

    it('goes by the tokens left of a Weekly allowance, and waits near its end', async () => {
        const h = host();
        const { gateway, clock } = gatewayUnderTest(h.fetchImpl, { textHosts: ['nanogpt', 'openrouter'], creditCacheMs: CACHE_MS });
        const first = gateway.textCreditOut();
        await settle();
        h.readings[0].answer(nanoGpt(CREDIT_ROOM_TOKENS + 1500));
        expect(await first).toBe(false);
        clock.now += CACHE_MS;
        expect(await atOnce(gateway.textCreditOut())).toBe(false);
        h.readings[1].answer(nanoGpt(CREDIT_ROOM_TOKENS));
        await settle();
        clock.now += CACHE_MS;
        const near = gateway.textCreditOut();
        expect(await atOnce(near)).toBe('waits');
        // Used up: the next host's balance decides, as before.
        h.readings[2].answer(nanoGpt(0));
        for (let i = 0; i < 5; i++) await settle();
        expect(h.readings[3].url).toContain('openrouter.ai');
        h.readings[3].answer(openRouter(0));
        expect(await near).toBe(true);
    });

    it("the turn's calls go by the balance that let it in while the new one is out, then by the new one", async () => {
        const h = host();
        const { gateway, clock } = gatewayUnderTest(h.fetchImpl, { textHosts: ['openrouter', 'free'], creditCacheMs: CACHE_MS });
        const first = gateway.textCreditOut();
        await settle();
        h.readings[0].answer(openRouter(5));
        await first;
        clock.now += CACHE_MS;
        await gateway.textCreditOut();
        const { model } = await gateway.completeText({ ...JUDGE, messages: [...JUDGE.messages] });
        expect(model).toBeTruthy();
        expect(h.calls).toHaveLength(1);

        h.readings[1].answer(openRouter(-0.1));
        await settle();
        const warned = vi.mocked(Logger.prototype.warn).mock.calls.length;
        await gateway.completeText({ ...JUDGE, messages: [...JUDGE.messages] });
        expect(String(vi.mocked(Logger.prototype.warn).mock.calls[warned]?.[0])).toContain('passing openrouter over');
    });
});

describe('A Send while the balance is asked', () => {
    let t: TestApp;
    beforeAll(async () => void (t = await startTestApp()));
    afterAll(() => t.close());

    /** Measured through the app: the balance takes 500 ms to answer, as live's took 350 to 600. */
    it('is let in and stored before the host answers, and the line of the turn says so', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A lighthouse.', opening: 'The lamp went out.\n\n@Mira: Boots off.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201);
        const DELAY_MS = 500;
        const { gateway, clock } = gatewayUnderTest(
            async () => {
                await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
                return new Response(JSON.stringify(openRouter(5)), { status: 200 });
            },
            { textHosts: ['openrouter'], creditCacheMs: CACHE_MS },
        );
        await gateway.textCreditOut();
        const log = vi.spyOn(Logger.prototype, 'log');

        /** Load and gate of one Send's line: all that stands before its Message is stored. */
        async function send(ask: () => Promise<boolean>): Promise<{ load: number; gate: number }> {
            clock.now += CACHE_MS;
            const { body } = await t.http.post(`/api/stories/${storyId}/chats`).send({}).expect(201);
            vi.spyOn(t.gateway, 'textCreditOut').mockImplementation(ask);
            t.gateway.scriptText('turn', 'The wind drops.\n\n@Mira: Sit down.');
            log.mockClear();
            await t.http.post(`/api/stories/${storyId}/chats/${body.id}/messages`).send({ text: 'I sit.' }).expect(201);
            const line = log.mock.calls.map(([text]) => String(text)).find((text) => text.startsWith('turn='))!;
            return { load: Number(/ load=(\d+)/.exec(line)![1]), gate: Number(/ gate=(\d+)/.exec(line)![1]) };
        }

        const before = await send(async () => ((await gateway.remainingCredit()).text.remainingUsd ?? 1) <= 0);
        await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
        const after = await send(() => gateway.textCreditOut());
        process.stdout.write(`Send to stored, ms: before ${JSON.stringify(before)}, after ${JSON.stringify(after)}\n`);
        expect(before.gate).toBeGreaterThanOrEqual(DELAY_MS - 20);
        expect(after.gate).toBeLessThan(DELAY_MS / 2);
    });
});
