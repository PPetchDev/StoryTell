import { estimateTokens } from '../src/manager/chat/turn/prompt-tokens.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * A play model that reads less than the turn budget gets a smaller prompt (.scratch/kyrune-provider/spec.md,
 * "Context"): Kyrune Mini reads 28,672 tokens and refuses a longer Chat, so its turn, Suggested replies and
 * Write for me prompts keep to 22,000 estimated tokens.
 */

const OPENING = `The lamp went out an hour ago. Rain hammers the gallery windows.

@Mira: You're late. Boots off, keeper.`;

const MIRA = { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' };
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';

/** About 4.75k estimated tokens. */
const long = (n: number) => `Turn ${n}. ${'The storm goes on and on. '.repeat(770)}`.slice(0, 19_000);

describe('Play model prompt budget', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(async () => {
        t.gateway.reset();
        await t.http.put('/api/settings').send({ playModel: 'glm-5.3' }).expect(200);
    });

    afterAll(async () => {
        await t.close();
    });

    async function playedChat(): Promise<{ storyId: number; chatId: number }> {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A lighthouse on a storm-cut island.', opening: OPENING }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send(MIRA).expect(201);
        const chat = await t.http.post(`/api/stories/${storyId}/chats`).expect(201);
        const chatId = chat.body.id as number;
        for (let n = 1; n <= 7; n++) {
            t.gateway.scriptText('turn', `Reply ${n}.`);
            t.gateway.scriptText('judge', NO_CHANGE);
            t.gateway.scriptText('memory_extraction', NO_OPS);
            await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: long(n) }).expect(201);
            await settle(storyId, chatId);
        }
        return { storyId, chatId };
    }

    async function settle(storyId: number, chatId: number): Promise<void> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const { body } = await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200);
            const last = [...body.messages].reverse().find((message: any) => message.kind === 'ai' && message.judge);
            if (!last || (last.judge?.status !== 'pending' && last.memory?.status !== 'pending')) return;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    const estimated = (messages: Array<{ content: string }>) => messages.reduce((sum, message) => sum + estimateTokens(message.content), 0);
    const longTurnsKept = (messages: Array<{ content: string }>) => messages.filter((message) => message.content.startsWith('Turn ')).length;

    it('keeps the turn prompt to 22,000 estimated tokens on Kyrune Mini, where GLM-5.3 gets 32,000', async () => {
        const { storyId, chatId } = await playedChat();
        const glm = t.gateway.textCalls('turn').at(-1)!.messages;

        await t.http.put('/api/settings').send({ playModel: 'kyrune-mini-1.0-free' }).expect(200);
        t.gateway.scriptText('turn', 'Reply 8.');
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: long(8) }).expect(201);
        await settle(storyId, chatId);
        const mini = t.gateway.textCalls('turn').at(-1)!.messages;

        expect(estimated(glm)).toBeGreaterThan(28_000);
        expect(estimated(mini)).toBeLessThanOrEqual(22_000);
        expect(estimated(mini)).toBeGreaterThan(17_000);
        expect(longTurnsKept(mini)).toBeLessThan(longTurnsKept(glm));
    });

    it('keeps Suggested replies and Write for me to the same budget on Kyrune Mini', async () => {
        const { storyId, chatId } = await playedChat();
        await t.http.put('/api/settings').send({ playModel: 'kyrune-mini-1.0-free' }).expect(200);

        t.gateway.scriptText(
            'suggested_replies',
            JSON.stringify({
                suggestions: [
                    { kind: 'move', text: 'I take the logbook from her and read the last entry aloud.' },
                    { kind: 'action', text: 'I pull my boots off and set them by the stove.' },
                    { kind: 'speech', text: '"The ferry was late. So was the storm."' },
                ],
            }),
        );
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/suggestions`).expect(200);
        t.gateway.scriptText('write_for_me', 'I wait by the lamp.');
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/write-for-me`).send({ draft: '' }).expect(200);

        expect(estimated(t.gateway.textCalls('suggested_replies').at(-1)!.messages)).toBeLessThanOrEqual(22_000);
        expect(estimated(t.gateway.textCalls('write_for_me').at(-1)!.messages)).toBeLessThanOrEqual(22_000);
    });
});
