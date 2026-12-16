import { SESSION_COOKIE, sessionKey, signSession } from '../src/api/auth/session.js';
import { OutOfCreditError } from '../src/errors/model-gateway.errors.js';
import { ChatManagerService } from '../src/manager/chat/chat.service.js';
import { AccountModelService } from '../src/model/account/account.service.js';
import { AccountEntity, AccountRole } from '../src/model/account/entities/account.entity.js';
import { requestScope } from '../src/model/account/request-scope.js';
import { UsageRecordModelService } from '../src/model/usage-record/usage-record.service.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * What a turn waits on before its reply, in what order. The Thoughts and the Scene note read
 * nothing the Memory search finds, so they run beside it; the text credit and the Monthly cap are
 * both read before anything is saved, together. Everything a turn stores is as before.
 */

const NO_OPS = '{"operations":[]}';
const NO_CHANGE = JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' } });
const SCENE_NOTE = '- Ash holds the oil can.';
const OUT_OF_TEXT_CREDIT = '402.001.003';
const CAP_REACHED = '402.010.009';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `ready` for up to `ms`; whether it came true. */
async function waitUntil(ready: () => boolean, ms = 2_000): Promise<boolean> {
    const deadline = Date.now() + ms;
    while (!ready()) {
        if (Date.now() > deadline) return false;
        await sleep(10);
    }
    return true;
}

interface Chat {
    id: number;
    messages: Array<{ id: number; kind: 'user' | 'ai'; judge?: { status: string } | null; memory?: { status: string } | null; thoughts?: Array<{ text: string }> }>;
}

async function createChat(t: TestApp, cookie?: string): Promise<{ storyId: number; chatId: number }> {
    const as = <T extends { set(name: string, value: string): T }>(request: T): T => (cookie ? request.set('Cookie', cookie) : request);
    const created = await as(t.http.post('/api/stories')).send({ title: 'The Lighthouse' }).expect(201);
    const storyId = created.body.id as number;
    await as(t.http.patch(`/api/stories/${storyId}`)).send({ setting: 'A lighthouse.', opening: '@Mira: Boots off, keeper.\n\n@Kai: Welcome!' }).expect(200);
    await as(t.http.patch(`/api/stories/${storyId}/role`)).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
    await as(t.http.post(`/api/stories/${storyId}/characters`)).send({ name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short.' }).expect(201);
    await as(t.http.post(`/api/stories/${storyId}/characters`)).send({ name: 'Kai', appearance: 'Wiry.', personality: 'Restless.', voice: 'Quick.' }).expect(201);
    const chat = (await as(t.http.post(`/api/stories/${storyId}/chats`)).expect(201)).body as Chat;
    return { storyId, chatId: chat.id };
}

describe('A turn: the Thoughts and the Scene note run beside the Memory search', () => {
    let t: TestApp;
    const chatPath = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}`;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    async function settled(storyId: number, chatId: number): Promise<Chat> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = (await t.http.get(chatPath(storyId, chatId)).expect(200)).body as Chat;
            const last = chat.messages.at(-1)!;
            if (last.judge?.status !== 'pending' && last.memory?.status !== 'pending') return chat;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await sleep(20);
        }
    }

    /** A Chat with a Memory in it, so a turn makes its one `context_search`. */
    async function chatWithMemory(): Promise<{ storyId: number; chatId: number }> {
        const ids = await createChat(t);
        await t.http.post(`${chatPath(ids.storyId, ids.chatId)}/memories`).send({ text: '{user} carried the oil up alone.' }).expect(201);
        await t.app.get(ChatManagerService).backgroundIdle(ids.chatId);
        t.gateway.reset();
        return ids;
    }

    it('asks for the Thoughts and the Scene note while the search is still running; the reply reads them all as before', async () => {
        const { storyId, chatId } = await chatWithMemory();
        t.gateway.scriptText('character_thought', 'I want this keeper gone by spring.', 'The new one seems fun!');
        t.gateway.scriptText('scene_note', SCENE_NOTE);
        t.gateway.scriptText('turn', { text: '@Mira: Fine.\n\n@Kai: Great!', model: 'glm-5.3' });
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);

        const embed = t.gateway.embedTexts.bind(t.gateway);
        let thinkingWhileSearching = false;
        vi.spyOn(t.gateway, 'embedTexts').mockImplementation(async (request) => {
            // The search holds here until the Thoughts and the note were asked for: run in turn, they never are.
            if (request.kind === 'context_search') {
                thinkingWhileSearching = await waitUntil(() => t.gateway.textCalls('character_thought').length === 2 && t.gateway.textCalls('scene_note').length === 1);
            }
            return embed(request);
        });

        await t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text: 'I climb the stair.' }).expect(201);
        const played = await settled(storyId, chatId);

        expect(t.gateway.embeddingCalls('context_search')).toHaveLength(1);
        expect(thinkingWhileSearching).toBe(true);
        // The reply's prompt reads the Memory the search chose, both Thoughts and the note; the reply keeps the Thoughts.
        const trailing = t.gateway.textCalls('turn').at(-1)!.messages.at(-1)!.content;
        expect(trailing).toContain('What the Characters are thinking right now');
        expect(trailing).toContain('I want this keeper gone by spring.');
        expect(trailing).toContain('The new one seems fun!');
        expect(trailing).toContain(`keep to it:\n${SCENE_NOTE}`);
        expect(JSON.stringify(t.gateway.textCalls('turn').at(-1)!.messages)).toContain('carried the oil up alone');
        expect(played.messages.at(-1)!.kind).toBe('ai');
        expect(played.messages.at(-1)!.thoughts!.map((thought) => thought.text).sort()).toEqual(['I want this keeper gone by spring.', 'The new one seems fun!']);
    });

    it('a search refused for credit fails the turn with nothing stored, once the Thoughts and the note are in', async () => {
        const { storyId, chatId } = await chatWithMemory();
        const before = ((await t.http.get(chatPath(storyId, chatId)).expect(200)).body as Chat).messages;
        t.gateway.scriptEmbedding('context_search', new OutOfCreditError('text'));
        t.gateway.scriptText('character_thought', 'One.', 'Two.');
        t.gateway.scriptText('scene_note', SCENE_NOTE);

        const complete = t.gateway.completeText.bind(t.gateway);
        let finished = 0;
        vi.spyOn(t.gateway, 'completeText').mockImplementation(async (request) => {
            await sleep(150);
            const result = await complete(request);
            finished++;
            return result;
        });

        const { body } = await t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text: 'I climb the stair.' }).expect(402);

        expect(body.error.code).toBe(OUT_OF_TEXT_CREDIT);
        // All three side calls were done before the answer came back.
        expect(finished).toBe(3);
        expect(t.gateway.textCalls('turn')).toEqual([]);
        const after = ((await t.http.get(chatPath(storyId, chatId)).expect(200)).body as Chat).messages;
        // Only the user's Message, as before: no reply.
        expect(after.filter((message) => message.kind === 'ai')).toHaveLength(before.filter((message) => message.kind === 'ai').length);
    });

    it('a Chat with Thoughts off asks for neither the Thoughts nor the note, and still searches', async () => {
        const { storyId, chatId } = await chatWithMemory();
        await t.http.patch(chatPath(storyId, chatId)).send({ characterThoughts: false }).expect(200);
        t.gateway.scriptText('turn', { text: '@Mira: Fine.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);

        await t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text: 'I climb the stair.' }).expect(201);
        await settled(storyId, chatId);

        expect(t.gateway.embeddingCalls('context_search')).toHaveLength(1);
        expect(t.gateway.textCalls('character_thought')).toEqual([]);
        expect(t.gateway.textCalls('scene_note')).toEqual([]);
        expect(t.gateway.textCalls('turn')).toHaveLength(1);
    });
});

describe('A send: the text credit and the Monthly cap are read together, before anything is saved', () => {
    const SECRET = 'x'.repeat(40);
    const DAY = 24 * 60 * 60 * 1000;
    let t: TestApp;
    let accounts: AccountModelService;
    let usage: UsageRecordModelService;
    const cookie = (id: number) => `${SESSION_COOKIE}=${signSession(sessionKey(SECRET), id, Date.now() + 60 * DAY)}`;
    const OUT = { text: { remainingUsd: 0, limitUsd: 10 } };

    beforeAll(async () => {
        t = await startTestApp({ loginPassword: 'lantern-keeper-1890', sessionSecret: SECRET });
        accounts = t.app.get(AccountModelService);
        usage = t.app.get(UsageRecordModelService);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    async function spend(account: AccountEntity, costUsd: number): Promise<void> {
        const record = { kind: 'turn', pool: 'text', model: 'm', host: 'h', promptTokens: 1, completionTokens: 1, images: null, costUsd, storyId: null, chatId: null, characters: null } as never;
        await requestScope.run({ account }, () => usage.record(record));
    }

    async function messageCount(as: string, storyId: number, chatId: number): Promise<number> {
        return ((await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).set('Cookie', as).expect(200)).body.messages as unknown[]).length;
    }

    it('starts reading the cap while the credit is still being read', async () => {
        const member = await accounts.save({ email: 'overlap-a@example.com', role: AccountRole.Member, monthlyCapUsd: 5 });
        const as = cookie(member.id);
        const { storyId, chatId } = await createChat(t, as);
        await spend(member, 5);

        const spentSince = vi.spyOn(usage, 'spentSince');
        const credit = t.gateway.remainingCredit.bind(t.gateway);
        let capReadDuringCredit = false;
        vi.spyOn(t.gateway, 'remainingCredit').mockImplementation(async () => {
            // Read in turn, the cap is asked only after this answers.
            capReadDuringCredit = await waitUntil(() => spentSince.mock.calls.length > 0, 1_000);
            return credit();
        });

        const before = await messageCount(as, storyId, chatId);
        const refused = await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).set('Cookie', as).send({ text: 'Hello?' }).expect(402);

        expect(capReadDuringCredit).toBe(true);
        expect(refused.body.error.code).toBe(CAP_REACHED);
        expect(await messageCount(as, storyId, chatId)).toBe(before);
        expect(t.gateway.textCalls('turn')).toHaveLength(0);
        expect(t.gateway.embeddingCalls()).toEqual([]);
    });

    it('tells credit out before the cap, as before, and saves nothing either way', async () => {
        const member = await accounts.save({ email: 'overlap-b@example.com', role: AccountRole.Member, monthlyCapUsd: 5 });
        const as = cookie(member.id);
        const { storyId, chatId } = await createChat(t, as);
        await spend(member, 5);
        const before = await messageCount(as, storyId, chatId);

        // Both refused: credit out is the one told.
        t.gateway.setRemainingCredit(OUT);
        const both = await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).set('Cookie', as).send({ text: 'Hello?' }).expect(402);
        expect(both.body.error.code).toBe(OUT_OF_TEXT_CREDIT);

        // A Member under the cap with credit out: credit out.
        const fresh = await accounts.save({ email: 'overlap-c@example.com', role: AccountRole.Member, monthlyCapUsd: 5 });
        const freshAs = cookie(fresh.id);
        const other = await createChat(t, freshAs);
        const freshBefore = await messageCount(freshAs, other.storyId, other.chatId);
        const out = await t.http.post(`/api/stories/${other.storyId}/chats/${other.chatId}/messages`).set('Cookie', freshAs).send({ text: 'Hello?' }).expect(402);
        expect(out.body.error.code).toBe(OUT_OF_TEXT_CREDIT);

        expect(await messageCount(as, storyId, chatId)).toBe(before);
        expect(await messageCount(freshAs, other.storyId, other.chatId)).toBe(freshBefore);
        expect(t.gateway.textCalls('turn')).toHaveLength(0);
        expect(t.gateway.embeddingCalls()).toEqual([]);
    });
});
