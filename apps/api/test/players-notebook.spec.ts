import { startTestApp, TestApp } from './harness/test-app.js';

// Player's notebook (.scratch/players-notebook/spec.md): private notes per Chat that no prompt ever reads,
// through HTTP with the fake gateway.

interface Chat {
    id: number;
    notebook: string;
    messages: Array<{ id: number; kind: 'user' | 'ai'; judge?: { status: string } | null; memory?: { status: string } | null }>;
}

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';
/** A word no prompt would hold unless the notebook leaked into it. */
const MARKER = 'Quixotrel';
const NOTEBOOK = `Theory: Mira knows about the ${MARKER}. Plan: ask her after supper.`;

describe("Player's notebook", () => {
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

    async function createChat(): Promise<{ storyId: number; chat: Chat }> {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse', setting: 'A lighthouse.', opening: OPENING }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201);
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;
        return { storyId, chat };
    }

    const chatPath = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}`;
    const getChat = async (storyId: number, chatId: number) => (await t.http.get(chatPath(storyId, chatId)).expect(200)).body as Chat;
    const setNotebook = (storyId: number, chatId: number, text: unknown) => t.http.put(`${chatPath(storyId, chatId)}/notebook`).send({ text });

    async function settled(storyId: number, chatId: number): Promise<Chat> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = await getChat(storyId, chatId);
            const last = chat.messages.at(-1)!;
            if (last.judge?.status !== 'pending' && last.memory?.status !== 'pending') return chat;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    function script(reply: string): void {
        t.gateway.scriptText('turn', reply);
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
    }

    it('saves the notebook trimmed and reads it back, up to 8,000 characters', async () => {
        const { storyId, chat } = await createChat();
        expect(chat.notebook).toBe('');

        expect((await setNotebook(storyId, chat.id, `  ${NOTEBOOK}\n`).expect(200)).body.notebook).toBe(NOTEBOOK);
        expect((await getChat(storyId, chat.id)).notebook).toBe(NOTEBOOK);
        expect((await setNotebook(storyId, chat.id, 'x'.repeat(8_000)).expect(200)).body.notebook).toHaveLength(8_000);

        const tooLong = await setNotebook(storyId, chat.id, 'x'.repeat(8_001)).expect(400);
        expect(tooLong.body.error.code).toBe('400.000.000');
        await setNotebook(storyId, chat.id, 42).expect(400);
        expect((await getChat(storyId, chat.id)).notebook).toHaveLength(8_000);
    });

    it('never reaches a model: a send, a Continue, their background calls, Suggested replies and Write for me carry none of it', async () => {
        const { storyId, chat } = await createChat();
        await t.http.patch(chatPath(storyId, chat.id)).send({ characterThoughts: false, autoDiary: false, checkReplies: false }).expect(200);
        await setNotebook(storyId, chat.id, NOTEBOOK).expect(200);

        script('@Mira: Sit.');
        await t.http.post(`${chatPath(storyId, chat.id)}/messages`).send({ text: 'I sit by the stove.' }).expect(201);
        await settled(storyId, chat.id);
        script('The rain keeps on.');
        await t.http.post(`${chatPath(storyId, chat.id)}/continue`).expect(200);
        await settled(storyId, chat.id);
        t.gateway.scriptText('suggested_replies', '{"action":"I wait.","speech":"\\"Well?\\"","move":"I take the lamp."}');
        await t.http.post(`${chatPath(storyId, chat.id)}/suggestions`).expect(200);
        t.gateway.scriptText('write_for_me', '"Well?"');
        await t.http.post(`${chatPath(storyId, chat.id)}/write-for-me`).send({ draft: 'ask her' }).expect(200);

        const kinds = t.gateway.calls.flatMap((call) => (call.method === 'completeText' ? [call.request.kind] : []));
        expect(kinds).toEqual(expect.arrayContaining(['turn', 'judge', 'memory_extraction', 'suggested_replies', 'write_for_me']));
        expect(JSON.stringify(t.gateway.calls)).not.toContain(MARKER);
    });

    it('gives a Branch a copy that is edited apart from the original', async () => {
        const { storyId, chat } = await createChat();
        await setNotebook(storyId, chat.id, NOTEBOOK).expect(200);

        const branch = (await t.http.post(`${chatPath(storyId, chat.id)}/messages/${chat.messages[0].id}/branch`).expect(201)).body as Chat;
        expect(branch.notebook).toBe(NOTEBOOK);

        await setNotebook(storyId, branch.id, 'Only on the Branch.').expect(200);
        expect((await getChat(storyId, chat.id)).notebook).toBe(NOTEBOOK);
        await setNotebook(storyId, chat.id, 'Only on the original.').expect(200);
        expect((await getChat(storyId, branch.id)).notebook).toBe('Only on the Branch.');
    });

    it('stays through Reset Chat and goes with the Chat when it is deleted', async () => {
        const { storyId, chat } = await createChat();
        await setNotebook(storyId, chat.id, NOTEBOOK).expect(200);

        expect((await t.http.post(`${chatPath(storyId, chat.id)}/reset`).expect(200)).body.notebook).toBe(NOTEBOOK);

        await t.http.delete(chatPath(storyId, chat.id)).expect(204);
        await setNotebook(storyId, chat.id, NOTEBOOK).expect(404);
    });
});
