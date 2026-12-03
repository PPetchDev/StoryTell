import { CONDITIONS_SHAPE } from '../src/manager/chat/details/conditions.js';
import { trailingOf } from './harness/prompt-layers.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Conditions and the kept state through the API (.scratch/scene-state/spec.md): the Judge records a
 * Condition, the Narrator, the Scene note and the Reply check read it with what else the Chat keeps,
 * a rewind takes the Judge's back, the user's own stays, a Branch carries them and Reset clears them.
 */

const NO_OPS = '{"operations":[]}';
const judged = (extra: Record<string, unknown> = {}) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, ...extra });

interface ChatBody {
    conditions: Array<{ characterId: number | null; condition: string; byUser: boolean }>;
    messages: Array<{ id: number; kind: string; judge?: { status: string }; memory?: { status: string } }>;
}

describe('Conditions through the API (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    async function createChat(settings: Record<string, unknown> = { characterThoughts: false, checkReplies: false }): Promise<{ storyId: number; chatId: number; miraId: number }> {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A lighthouse.', opening: '@Mira: Boots off, keeper.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        const mira = await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short.' }).expect(201);
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body;
        await t.http.patch(`/api/stories/${storyId}/chats/${chat.id}`).send(settings).expect(200);
        return { storyId, chatId: chat.id as number, miraId: mira.body.id as number };
    }

    async function settled(storyId: number, chatId: number): Promise<ChatBody> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body as ChatBody;
            const last = [...chat.messages].reverse().find((message) => message.kind === 'ai' && message.judge);
            if (!last || (last.judge?.status !== 'pending' && last.memory?.status !== 'pending')) return chat;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    async function play(storyId: number, chatId: number, reply: string, judgement: string, text = 'Well?'): Promise<ChatBody> {
        t.gateway.scriptText('turn', reply);
        t.gateway.scriptText('judge', judgement);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text }).expect(201);
        return settled(storyId, chatId);
    }

    async function regenerate(storyId: number, chatId: number, messageId: number, reply: string, judgement: string): Promise<ChatBody> {
        t.gateway.scriptText('turn', reply);
        t.gateway.scriptText('judge', judgement);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages/${messageId}/regenerate`).expect(200);
        return settled(storyId, chatId);
    }

    const setCondition = (storyId: number, chatId: number, body: Record<string, unknown>, status = 200) =>
        t.http.put(`/api/stories/${storyId}/chats/${chatId}/conditions`).send(body).expect(status);

    it("records the Judge's Conditions; the next turn and Judge read them; Regenerate takes them back", async () => {
        const { storyId, chatId, miraId } = await createChat();
        const first = await play(storyId, chatId, 'Mira slips on the wet stair and her ankle turns.', judged({ conditions: [{ who: 'Mira', condition: 'left ankle twisted, cannot run' }, { who: '{user}', condition: 'soaked' }] }));
        const firstJudge = t.gateway.textCalls('judge').at(-1)!;
        expect(firstJudge.messages[0].content).toContain(CONDITIONS_SHAPE);
        expect(firstJudge.messages.at(-1)!.content).toContain('# Conditions\nAsh (the user): none\nMira: none');
        expect(first.conditions).toEqual([
            { characterId: null, condition: 'soaked', byUser: false },
            { characterId: miraId, condition: 'left ankle twisted, cannot run', byUser: false },
        ]);

        const second = await play(storyId, chatId, '@Mira: Race you up!', judged({ conditions: [{ who: 'Ash', condition: '' }] }), 'I dry off by the stove.');
        expect(t.gateway.textCalls('judge').at(-1)!.messages.at(-1)!.content).toContain('Ash (the user): soaked\nMira: left ankle twisted, cannot run');
        expect(trailingOf(t.gateway.textCalls('turn').at(-1)!)).toContain('- Mira: left ankle twisted, cannot run');
        expect(second.conditions.map((entry) => entry.characterId)).toEqual([miraId]);

        const undone = await regenerate(storyId, chatId, second.messages.at(-1)!.id, '@Mira: Hm.', judged());
        expect(undone.conditions.map((entry) => entry.condition)).toEqual(['soaked', 'left ankle twisted, cannot run']);
    });

    it('lets the user set and clear one for themselves or a Character; theirs survives Regenerate; a Branch carries them and Reset clears them', async () => {
        const { storyId, chatId, miraId } = await createChat();
        const played = await play(storyId, chatId, '@Mira: Drink up.', judged({ conditions: [{ who: 'Mira', condition: 'drunk' }] }));
        expect((await setCondition(storyId, chatId, { characterId: null, text: '  hands   bound. ' })).body.conditions[0]).toEqual({ characterId: null, condition: 'hands bound', byUser: true });
        expect((await setCondition(storyId, chatId, { characterId: miraId, text: ' ' })).body.conditions).toEqual([{ characterId: null, condition: 'hands bound', byUser: true }]);

        const regenerated = await regenerate(storyId, chatId, played.messages.at(-1)!.id, '@Mira: Well.', judged());
        expect(regenerated.conditions).toEqual([{ characterId: null, condition: 'hands bound', byUser: true }]);

        await setCondition(storyId, chatId, { characterId: miraId, text: 'asleep' });
        const { body: branch } = await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages/${played.messages.at(-1)!.id}/branch`).expect(201);
        expect((branch as ChatBody).conditions.map((entry) => entry.condition)).toEqual(['hands bound', 'asleep']);
        expect(((await t.http.post(`/api/stories/${storyId}/chats/${chatId}/reset`).expect(200)).body as ChatBody).conditions).toEqual([]);

        await setCondition(storyId, chatId, { characterId: 9_999, text: 'asleep' }, 404);
        await setCondition(storyId, chatId, { characterId: null, text: 'x'.repeat(121) }, 400);
    });

    it('shows the Scene note and the Reply check what the Chat keeps, however long ago it was set', async () => {
        const { storyId, chatId } = await createChat({ characterThoughts: true, checkReplies: true });
        await setCondition(storyId, chatId, { characterId: null, text: 'left wrist sprained' });
        await t.http.put(`/api/stories/${storyId}/chats/${chatId}/items`).send({ name: 'the brass key', holder: 'Mira', how: 'given by Ash' }).expect(200);
        // A turn goes by first, so the key was set before the replies the next turn reads.
        t.gateway.scriptText('scene_note', '- Nothing new.');
        t.gateway.scriptText('reply_check', '{"faults":[]}');
        await play(storyId, chatId, '@Mira: The tide is in.', judged(), 'I look out.');

        t.gateway.scriptText('scene_note', '- Mira holds the key.');
        t.gateway.scriptText('reply_check', '{"faults":[]}');
        await play(storyId, chatId, '@Mira: Here is your key back.', judged(), 'I wait.');

        for (const kind of ['scene_note', 'reply_check'] as const) {
            const asked = t.gateway.textCalls(kind).at(-1)!.messages.map((message) => message.content).join('\n');
            expect(asked).toContain('Ash: left wrist sprained');
            expect(asked).toContain('the brass key: held by Mira');
        }
    });
});
