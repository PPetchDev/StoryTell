import { Logger } from '@nestjs/common';

import { FakeTextReply } from '../src/service/model-gateway/fake-model-gateway.js';
import { JUDGE_RETRY_CAP_FACTOR } from '../src/manager/chat/judge/judge-prompt.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * A Judge answer cut off at its token cap, or one that does not parse, is asked once more
 * with a larger cap before the judge counts as failed; a good first answer is one call.
 * Through the HTTP API with the fake gateway.
 */

type Status = 'pending' | 'done' | 'failed';

interface Message {
    id: number;
    kind: 'user' | 'ai';
    judge?: { status: Status; error: string | null } | null;
    memory?: { status: Status; error: string | null } | null;
}

interface Chat {
    id: number;
    messages: Message[];
}

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';
/** An answer stopped mid-string, as a cap cuts it. */
const CUT = '{"bond_changes":[{"from":"Mira","to":"Ash","label":"War';

async function createStory(t: TestApp): Promise<number> {
    const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
    const storyId = created.body.id as number;
    await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING }).expect(200);
    await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
    await t.http
        .post(`/api/stories/${storyId}/characters`)
        .send({ name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' })
        .expect(201);
    return storyId;
}

async function getChat(t: TestApp, storyId: number, chatId: number): Promise<Chat> {
    return (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body as Chat;
}

function lastAi(chat: Chat): Message {
    const last = chat.messages[chat.messages.length - 1];
    expect(last.kind).toBe('ai');
    return last;
}

async function settled(t: TestApp, storyId: number, chatId: number): Promise<Chat> {
    const deadline = Date.now() + 5_000;
    for (;;) {
        const chat = await getChat(t, storyId, chatId);
        const last = [...chat.messages].reverse().find((message) => message.kind === 'ai' && message.judge);
        if (!last || (last.judge?.status !== 'pending' && last.memory?.status !== 'pending')) return chat;
        if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
}

describe('A Judge answer cut off at its cap', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp({ backgroundRetryMs: 0 });
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    async function send(text: string, judge: FakeTextReply[]): Promise<Chat> {
        const storyId = await createStory(t);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        t.gateway.scriptText('turn', `Mira hears: ${text}`);
        t.gateway.scriptText('judge', ...judge);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text }).expect(201);
        return settled(t, storyId, chatId);
    }

    it('a cut answer is asked once more with a larger cap, and the good second answer is stored', async () => {
        const warn = vi.spyOn(Logger.prototype, 'warn');
        const chat = await send('Hello?', [{ text: CUT, usage: { promptTokens: 900, completionTokens: 99_999 } }, NO_CHANGE]);

        // One line, so the retries on live can be counted.
        const lines = warn.mock.calls.map(([line]) => String(line)).filter((line) => line.includes("the judge's answer"));
        warn.mockRestore();
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(/the judge's answer was cut off at 99999 tokens \(cap \d+\); asked once more with a cap of \d+\.$/);

        expect(lastAi(chat).judge).toEqual({ status: 'done', error: null });
        const calls = t.gateway.textCalls('judge');
        expect(calls).toHaveLength(2);
        // The same question, with the larger cap.
        expect(calls[1].messages).toEqual(calls[0].messages);
        expect(calls[1].maxTokens).toBe((calls[0].maxTokens ?? 0) * JUDGE_RETRY_CAP_FACTOR);
        expect(calls[1].json).toBe(true);
    });

    it('an answer that does not parse is asked once more too', async () => {
        const chat = await send('Hello?', ['Sorry, here is the judgement: none.', NO_CHANGE]);

        expect(lastAi(chat).judge).toEqual({ status: 'done', error: null });
        const calls = t.gateway.textCalls('judge');
        expect(calls).toHaveLength(2);
        expect(calls[1].maxTokens).toBe((calls[0].maxTokens ?? 0) * JUDGE_RETRY_CAP_FACTOR);
    });

    it('two bad answers fail as before: the parse reason, then the background retry, then failed', async () => {
        // Each try of the background (the first and its one retry) asks twice.
        const chat = await send('Hello?', [CUT, CUT, CUT, CUT]);

        expect(lastAi(chat).judge?.status).toBe('failed');
        // A cut answer has no closing brace, so the reason is the one the parser always gave.
        expect(lastAi(chat).judge?.error).toBe('The judge wrote no JSON object.');
        const caps = t.gateway.textCalls('judge').map((call) => call.maxTokens ?? 0);
        const larger = caps[0] * JUDGE_RETRY_CAP_FACTOR;
        expect(caps).toEqual([caps[0], larger, caps[0], larger]);
    });

    it('a good first answer is one call, with the usual cap', async () => {
        const chat = await send('Hello?', [NO_CHANGE]);

        expect(lastAi(chat).judge).toEqual({ status: 'done', error: null });
        expect(t.gateway.textCalls('judge')).toHaveLength(1);    });
});
