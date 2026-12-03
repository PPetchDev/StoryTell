import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * The Scene note and the Reply check through the send-a-Message path, with the fake gateway
 * scripted (.scratch/characters-think-first/spec.md). The prompts themselves are tested in
 * scene-note.spec.ts and reply-check.spec.ts.
 */

interface Part {
    kind: 'narration' | 'speech';
    speakerName?: string;
    text: string;
}

interface Chat {
    id: number;
    characterThoughts: boolean;
    checkReplies: boolean;
    messages: Array<{ id: number; kind: 'user' | 'ai'; parts?: Part[]; judge?: { status: string } | null; memory?: { status: string } | null }>;
}

const NO_OPS = '{"operations":[]}';
const NO_CHANGE = JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' } });
const DRAFT = 'Mira takes the oil can off the shelf.\n\n@Mira: Up you go.';
const REWRITTEN = 'Mira nods at the oil can already in your hands.\n\n@Mira: Up you go.';
const FAULTED = JSON.stringify({ faults: [{ kind: 'contradiction', who: 'Mira', quote: 'takes the oil can off the shelf', why: 'Ash already carries the oil can.' }] });

describe('Scene note and Reply check: the turn (HTTP)', () => {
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

    async function createChat(): Promise<{ storyId: number; chatId: number; chat: Chat }> {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A lighthouse.', opening: '@Mira: Boots off, keeper.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short.' }).expect(201);
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;
        return { storyId, chatId: chat.id, chat };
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

    async function send(storyId: number, chatId: number, text: string): Promise<Chat> {
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text }).expect(201);
        return settled(storyId, chatId);
    }

    const replyText = (chat: Chat) => chat.messages.at(-1)!.parts!.map((part) => part.text).join('\n');

    it('notes where things stand before the reply, and the Narrator reads the note; a failed note is left out', async () => {
        const { storyId, chatId, chat } = await createChat();
        expect(chat.checkReplies).toBe(true);
        t.gateway.scriptText('scene_note', '- Ash holds the oil can.\n- Mira has not been told about the letter.');
        t.gateway.scriptText('turn', DRAFT);
        await send(storyId, chatId, 'I climb the stair with the oil can.');

        const asked = t.gateway.textCalls('scene_note');
        expect(asked).toHaveLength(1);
        expect(asked[0].messages.map((message) => message.content).join('\n')).toContain('Ash: I climb the stair with the oil can.');
        const trailing = t.gateway.textCalls('turn').at(-1)!.messages.at(-1)!.content;
        expect(trailing).toContain('As the story has set things up, this still holds right now; keep to it:\n- Ash holds the oil can.\n- Mira has not been told about the letter.');

        // None scripted: the call fails, and the reply is written without a note.
        t.gateway.scriptText('turn', '@Mira: Again.');
        const again = await send(storyId, chatId, 'And again.');
        expect(replyText(again)).toBe('Again.');
        expect(t.gateway.textCalls('turn').at(-1)!.messages.at(-1)!.content).not.toContain('As the story has set things up');
    });

    it('checks the reply before it is shown and writes it once more with the faults named', async () => {
        const { storyId, chatId } = await createChat();
        t.gateway.scriptText('turn', DRAFT);
        t.gateway.scriptText('reply_check', FAULTED);
        t.gateway.scriptText('reply_rewrite', REWRITTEN);
        const played = await send(storyId, chatId, 'I climb the stair with the oil can.');

        const check = t.gateway.textCalls('reply_check');
        expect(check).toHaveLength(1);
        const checked = check[0].messages.map((message) => message.content).join('\n');
        expect(checked).toContain(DRAFT);
        expect(checked).toContain('Ash: I climb the stair with the oil can.');
        expect(check[0].json).toBe(true);

        // The rewrite is the turn's own prompt, the draft, and the faults named.
        const turn = t.gateway.textCalls('turn').at(-1)!;
        const rewrite = t.gateway.textCalls('reply_rewrite');
        expect(rewrite).toHaveLength(1);
        expect(rewrite[0].messages.slice(0, turn.messages.length)).toEqual(turn.messages);
        expect(rewrite[0].messages[turn.messages.length]).toEqual({ role: 'assistant', content: DRAFT });
        expect(rewrite[0].messages.at(-1)!.content).toContain('"takes the oil can off the shelf": Ash already carries the oil can.');

        // The rewrite is what is stored and shown.
        expect(replyText(played)).toBe('Mira nods at the oil can already in your hands.\nUp you go.');
    });

    it('keeps the reply as written when the check finds nothing, cannot be read or fails, or the rewrite fails', async () => {
        const { storyId, chatId } = await createChat();

        t.gateway.scriptText('turn', '@Mira: One.');
        t.gateway.scriptText('reply_check', '{"faults":[]}');
        expect(replyText(await send(storyId, chatId, 'First.'))).toBe('One.');

        t.gateway.scriptText('turn', '@Mira: Two.');
        t.gateway.scriptText('reply_check', 'Looks fine.');
        expect(replyText(await send(storyId, chatId, 'Second.'))).toBe('Two.');

        // None scripted: the check fails.
        t.gateway.scriptText('turn', '@Mira: Three.');
        expect(replyText(await send(storyId, chatId, 'Third.'))).toBe('Three.');

        // A fault found, but the rewrite fails.
        t.gateway.scriptText('turn', '@Mira: Four.');
        t.gateway.scriptText('reply_check', JSON.stringify({ faults: [{ kind: 'speaks_for_user', who: 'Mira', quote: 'Four.', why: 'It speaks for Ash.' }] }));
        expect(replyText(await send(storyId, chatId, 'Fourth.'))).toBe('Four.');

        expect(t.gateway.textCalls('reply_check')).toHaveLength(4);
        expect(t.gateway.textCalls('reply_rewrite')).toHaveLength(1);
    });

    it('the setting turns the check off; the note goes with the Thoughts setting', async () => {
        const { storyId, chatId } = await createChat();
        const off = await t.http.patch(chatPath(storyId, chatId)).send({ checkReplies: false, characterThoughts: false }).expect(200);
        expect(off.body.checkReplies).toBe(false);

        t.gateway.scriptText('turn', DRAFT);
        const played = await send(storyId, chatId, 'Hello.');
        expect(replyText(played)).toBe('Mira takes the oil can off the shelf.\nUp you go.');
        expect(t.gateway.textCalls('reply_check')).toHaveLength(0);
        expect(t.gateway.textCalls('scene_note')).toHaveLength(0);

        await t.http.patch(chatPath(storyId, chatId)).send({ checkReplies: 'yes' }).expect(400);
    });
});
