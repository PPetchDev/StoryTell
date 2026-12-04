import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/archive-a-chat/spec.md: a Chat put away and brought back, through HTTP with the fake gateway.

interface ChatListItem {
    id: number;
    title: string;
    archivedAt: string | null;
}

interface ChatList {
    chats: ChatListItem[];
    archivedCount: number;
}

interface Chat {
    id: number;
    archivedAt: string | null;
    messages: Array<{ kind: 'user' | 'ai'; judge?: { status: string } | null; memory?: { status: string } | null }>;
}

const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';
const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';

describe('Archive a Chat', () => {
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

    async function playableStory(): Promise<number> {
        const { body } = await t.http.post('/api/stories').send({ title: 'The Lighthouse', setting: 'A lighthouse.', opening: OPENING }).expect(201);
        await t.http.patch(`/api/stories/${body.id}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        await t.http.post(`/api/stories/${body.id}/characters`).send({ name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201);
        return body.id as number;
    }

    async function newChat(storyId: number): Promise<number> {
        const { body } = await t.http.post(`/api/stories/${storyId}/chats`).expect(201);
        // Only the turn, the Judge and Memory per reply.
        await t.http.patch(`/api/stories/${storyId}/chats/${body.id}`).send({ characterThoughts: false, autoDiary: false, checkReplies: false }).expect(200);
        return body.id as number;
    }

    const chatPath = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}`;

    async function list(storyId: number): Promise<ChatList> {
        return (await t.http.get(`/api/stories/${storyId}/chats`).expect(200)).body as ChatList;
    }

    /** One turn whose background calls change nothing; the Chat once both settled. */
    async function play(storyId: number, chatId: number, text: string): Promise<Chat> {
        t.gateway.scriptText('turn', '@Mira: Fine.');
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text }).expect(201);
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = (await t.http.get(chatPath(storyId, chatId)).expect(200)).body as Chat;
            const last = chat.messages.at(-1)!;
            if (last.judge?.status !== 'pending' && last.memory?.status !== 'pending') return chat;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    /** Holds every text call until `finish` gives its reply, so a test can act while a turn is written. */
    function holdTextCalls(): { finish(text: string): void; restore(): void } {
        let finish: (text: string) => void = () => {};
        const slow = new Promise<string>((resolve) => (finish = resolve));
        const original = t.gateway.completeText;
        t.gateway.completeText = async (request) => {
            t.gateway.calls.push({ method: 'completeText', request });
            return { text: await slow, model: 'fake-text', usage: { promptTokens: 0, completionTokens: 0 }, costUsd: 0 };
        };
        return { finish: (text) => finish(text), restore: () => (t.gateway.completeText = original) };
    }

    async function listed(storyId: number): Promise<{ latestChat: { id: number } | null }> {
        const { body } = await t.http.get('/api/stories').expect(200);
        return (body.stories as Array<{ id: number; latestChat: { id: number } | null }>).find((story) => story.id === storyId)!;
    }

    async function archived(storyId: number): Promise<ChatListItem[]> {
        return (await t.http.get(`/api/stories/${storyId}/chats/archived`).expect(200)).body.chats as ChatListItem[];
    }

    it('takes an archived Chat out of the Chat list, counts it, and lists it with the archived ones', async () => {
        const storyId = await playableStory();
        const first = await newChat(storyId);
        const second = await newChat(storyId);

        const { body } = await t.http.post(`${chatPath(storyId, first)}/archive`).expect(200);

        expect((body as Chat).archivedAt).toEqual(expect.any(String));
        const after = await list(storyId);
        expect(after.chats.map((chat) => chat.id)).toEqual([second]);
        expect(after.archivedCount).toBe(1);
        expect(await archived(storyId)).toEqual([expect.objectContaining({ id: first, archivedAt: expect.any(String) })]);
        expect(((await t.http.get(chatPath(storyId, first)).expect(200)).body as Chat).archivedAt).toEqual(expect.any(String));
    });

    it('gives Continue the newest Chat that is not archived, and none once every Chat is archived', async () => {
        const storyId = await playableStory();
        const older = await newChat(storyId);
        const newer = await newChat(storyId);

        await t.http.post(`${chatPath(storyId, newer)}/archive`).expect(200);
        expect((await listed(storyId)).latestChat).toMatchObject({ id: older });

        await t.http.post(`${chatPath(storyId, older)}/archive`).expect(200);
        const story = await listed(storyId);
        expect(story.latestChat).toBeNull();
        const after = await list(storyId);
        expect(after.chats).toEqual([]);
        expect(after.archivedCount).toBe(2);
    });

    it('unarchives a Chat when the user sends in it', async () => {
        const storyId = await playableStory();
        const chatId = await newChat(storyId);
        await t.http.post(`${chatPath(storyId, chatId)}/archive`).expect(200);

        const chat = await play(storyId, chatId, 'I climb the stair.');

        expect(chat.archivedAt).toBeNull();
        expect((await list(storyId)).chats.map((item) => item.id)).toEqual([chatId]);
    });

    it('brings an unarchived Chat back in its last-played place', async () => {
        const storyId = await playableStory();
        const first = await newChat(storyId);
        const second = await newChat(storyId);
        await play(storyId, first, 'Hello.');
        await t.http.post(`${chatPath(storyId, first)}/archive`).expect(200);
        const third = await newChat(storyId);

        const { body } = await t.http.post(`${chatPath(storyId, first)}/unarchive`).expect(200);

        expect((body as Chat).archivedAt).toBeNull();
        const after = await list(storyId);
        expect(after.chats.map((item) => item.id)).toEqual([third, first, second]);
        expect(after.archivedCount).toBe(0);
        expect(await archived(storyId)).toEqual([]);
    });

    it('starts a Branch of an archived Chat unarchived', async () => {
        const storyId = await playableStory();
        const chatId = await newChat(storyId);
        const played = await play(storyId, chatId, 'Hello.');
        await t.http.post(`${chatPath(storyId, chatId)}/archive`).expect(200);

        const messageId = (played.messages.at(-1) as unknown as { id: number }).id;
        const { body } = await t.http.post(`${chatPath(storyId, chatId)}/messages/${messageId}/branch`).expect(201);

        expect((body as Chat).archivedAt).toBeNull();
        expect((await list(storyId)).chats.map((item) => item.id)).toEqual([body.id]);
    });

    it('refuses to archive while a reply is being written', async () => {
        const storyId = await playableStory();
        const chatId = await newChat(storyId);
        const held = holdTextCalls();
        try {
            const sending = t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text: 'Hello.' });
            const sent = sending.then((response) => response);
            const deadline = Date.now() + 5_000;
            while (t.gateway.textCalls('turn').length === 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));

            const refused = await t.http.post(`${chatPath(storyId, chatId)}/archive`).expect(409);

            expect(refused.body.error.code).toBe('409.004.004');
            held.finish('@Mira: Fine.');
            t.gateway.scriptText('judge', NO_CHANGE);
            t.gateway.scriptText('memory_extraction', NO_OPS);
            await sent;
        } finally {
            held.restore();
        }
        expect((await list(storyId)).chats.map((item) => item.id)).toEqual([chatId]);
    });

    it('stops a running Watch', async () => {
        const storyId = await playableStory();
        const chatId = await newChat(storyId);
        for (let n = 1; n <= 3; n++) {
            t.gateway.scriptText('turn', { text: `@Mira: Number ${n}.`, pieceSize: 2, pieceDelayMs: 40 });
            t.gateway.scriptText('judge', NO_CHANGE);
            t.gateway.scriptText('memory_extraction', NO_OPS);
        }
        await t.http.post(`${chatPath(storyId, chatId)}/watch`).send({ replies: 3 }).expect(201);
        const deadline = Date.now() + 5_000;
        while (t.gateway.textCalls('turn').length === 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));

        await t.http.post(`${chatPath(storyId, chatId)}/archive`).expect(200);

        expect((await t.http.get(`${chatPath(storyId, chatId)}/watch`).expect(200)).body).toMatchObject({ watch: null });
        expect((await archived(storyId)).map((item) => item.id)).toEqual([chatId]);
    });
});
