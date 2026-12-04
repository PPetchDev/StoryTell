import { DataSource } from 'typeorm';

import { HideUnmet1764630000000 } from '../src/migration/1764630000000-HideUnmet.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/hide-characters-not-met/spec.md: which Characters a Chat has met, through HTTP with the fake gateway.

interface Chat {
    id: number;
    hideUnmet: boolean;
    metCharacterIds: number[];
    messages: Array<{ id: number; kind: 'user' | 'ai'; judge?: { status: string } | null; memory?: { status: string } | null }>;
}

const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';
const OPENING = 'The lamp went out an hour ago.\n\n@Mira Vance: Boots off, keeper.';

describe('Characters met in a Chat', () => {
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

    /** A Story of four: Mira is in the Opening; Kai, Bram and the Duke are not. */
    async function story(): Promise<{ storyId: number; mira: number; kai: number; bram: number; duke: number }> {
        const { body } = await t.http.post('/api/stories').send({ title: 'The Lighthouse', setting: 'A lighthouse.', opening: OPENING }).expect(201);
        const storyId = body.id as number;
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        const ids: number[] = [];
        for (const name of ['Mira Vance', 'Kai', 'Bram Holt', 'Duke Aldric']) {
            const added = await t.http.post(`/api/stories/${storyId}/characters`).send({ name, appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201);
            ids.push(added.body.characters.at(-1).id as number);
        }
        const [mira, kai, bram, duke] = ids;
        return { storyId, mira, kai, bram, duke };
    }

    async function newChat(storyId: number): Promise<Chat> {
        const { body } = await t.http.post(`/api/stories/${storyId}/chats`).expect(201);
        // Only the turn, the Judge and Memory per reply.
        return (await t.http.patch(`/api/stories/${storyId}/chats/${body.id}`).send({ characterThoughts: false, autoDiary: false, checkReplies: false }).expect(200)).body as Chat;
    }

    const chatPath = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}`;

    async function settled(storyId: number, chatId: number): Promise<Chat> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = (await t.http.get(chatPath(storyId, chatId)).expect(200)).body as Chat;
            const last = chat.messages.at(-1)!;
            if (last.judge?.status !== 'pending' && last.memory?.status !== 'pending') return chat;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    async function play(storyId: number, chatId: number, text: string, reply: string): Promise<Chat> {
        t.gateway.scriptText('turn', reply);
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text }).expect(201);
        return settled(storyId, chatId);
    }

    it('meets those in the Opening, those who speak and those a reply names, never those only the user names', async () => {
        const { storyId, mira, kai, bram } = await story();
        const chat = await newChat(storyId);
        expect(chat.hideUnmet).toBe(true);
        expect(chat.metCharacterIds).toEqual([mira]);

        // Kai speaks; the user's guess at the Duke meets nobody.
        let played = await play(storyId, chat.id, 'Is the Duke coming tonight?', '@Kai: Who wants to know?');
        expect(played.metCharacterIds).toEqual([mira, kai]);

        // Bram is only named.
        played = await play(storyId, chat.id, 'Who keeps the boat?', 'Mira glances at the harbour. Bram keeps it, when he is sober.');
        expect(played.metCharacterIds).toEqual([mira, kai, bram]);
    });

    it('un-meets a Character when the reply that alone brought them in is written again without them', async () => {
        const { storyId, mira, kai } = await story();
        const chat = await newChat(storyId);
        const played = await play(storyId, chat.id, 'Hello?', '@Kai: Who wants to know?');
        expect(played.metCharacterIds).toEqual([mira, kai]);

        t.gateway.scriptText('turn', '@Mira Vance: Nobody else is here.');
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`${chatPath(storyId, chat.id)}/messages/${played.messages.at(-1)!.id}/regenerate`).expect(200);

        expect((await settled(storyId, chat.id)).metCharacterIds).toEqual([mira]);
    });

    it('gives a Branch only those met up to its Branch point, and its source’s switch', async () => {
        const { storyId, mira, kai } = await story();
        const chat = await newChat(storyId);
        const first = await play(storyId, chat.id, 'Hello?', '@Mira Vance: Sit.');
        await play(storyId, chat.id, 'Anyone else?', '@Kai: Me.');
        await t.http.patch(chatPath(storyId, chat.id)).send({ hideUnmet: false }).expect(200);

        const { body } = await t.http.post(`${chatPath(storyId, chat.id)}/messages/${first.messages.at(-1)!.id}/branch`).expect(201);

        expect((body as Chat).metCharacterIds).toEqual([mira]);
        expect((body as Chat).hideUnmet).toBe(false);
        expect((await t.http.get(chatPath(storyId, chat.id)).expect(200)).body.metCharacterIds).toEqual([mira, kai]);
    });

    it('turns "Show the whole cast" on and off for one Chat', async () => {
        const { storyId } = await story();
        const chat = await newChat(storyId);
        const other = await newChat(storyId);

        expect((await t.http.patch(chatPath(storyId, chat.id)).send({ hideUnmet: false }).expect(200)).body.hideUnmet).toBe(false);
        expect((await t.http.get(chatPath(storyId, other.id)).expect(200)).body.hideUnmet).toBe(true);
        expect((await t.http.patch(chatPath(storyId, chat.id)).send({ hideUnmet: true }).expect(200)).body.hideUnmet).toBe(true);
    });

    it('leaves a Chat made before the setting showing the whole cast', async () => {
        const { storyId } = await story();
        const chat = await newChat(storyId);
        const runner = t.app.get(DataSource).createQueryRunner();
        const migration = new HideUnmet1764630000000();
        try {
            await migration.down(runner);
            await migration.up(runner);
        } finally {
            await runner.release();
        }

        expect((await t.http.get(chatPath(storyId, chat.id)).expect(200)).body.hideUnmet).toBe(false);
        expect((await newChat(storyId)).hideUnmet).toBe(true);
    });
});
