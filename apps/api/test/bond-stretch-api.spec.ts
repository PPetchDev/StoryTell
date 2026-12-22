import pg from 'pg';
import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest';

import { ProviderOutageError } from '../src/errors/model-gateway.errors.js';
import { ChatManagerService } from '../src/manager/chat/chat.service.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Bonds over a stretch (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md), through
 * the HTTP API with the fake gateway: due by a day turn or 30 replies, three asks with majority
 * voting, changes kept at the reply the run came after, taken back with it, and a run overtaken by
 * the next turn dropped.
 */

const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';
const judgement = (extra: Record<string, unknown> = {}): string =>
    JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'nothing yet' }, ...extra });

type Levels = { trust: number; affection: number; desire: number; tension: number };
interface DashboardBond {
    toward: { characterId: number | null; name: string };
    label: string;
    description: string;
    levels: Levels | null;
    history: Array<{ label: string; event: string | null; messageId: number | null }>;
}
interface Dashboard {
    characters: Array<{ name: string; bonds: DashboardBond[] }>;
}
interface Chat {
    id: number;
    messages: Array<{ id: number; kind: string; position: number }>;
}

/** A stretch answer that moves Mira's trust one step from -1 to 0, with new words and two moments of the stretch. */
const MOVE_MIRA = JSON.stringify({
    bond_changes: [
        {
            from: 'Mira',
            to: 'user',
            label: 'Warming',
            description: 'She no longer expects the new keeper to leave by spring.',
            levels: { trust: 0, affection: 0, desire: 0, tension: 1 },
            cause: 'Ash kept his promise and they shared a warm day.',
            moments: [1, 2],
        },
    ],
});

describe('Bonds over a stretch (HTTP)', () => {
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

    async function createStory(): Promise<{ storyId: number; mira: number }> {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A harbour town.', opening: '@Mira: Boots off, keeper.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        const mira = await t.http
            .post(`/api/stories/${storyId}/characters`)
            .send({ name: 'Mira', appearance: 'Tall.', personality: 'Guarded and dry.', voice: 'Short sentences.' })
            .expect(201);
        const miraId = mira.body.characters[0].id as number;
        await t.http
            .post(`/api/stories/${storyId}/starting-bonds`)
            .send({
                fromCharacterId: miraId,
                toCharacterId: null,
                label: 'Wary',
                description: 'She expects the new keeper to leave by spring.',
                trust: -1,
                affection: 0,
                desire: 0,
                tension: 1,
            })
            .expect(201);
        return { storyId, mira: miraId };
    }

    const chatPath = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}`;

    async function getChat(storyId: number, chatId: number): Promise<Chat> {
        return (await t.http.get(chatPath(storyId, chatId)).expect(200)).body as Chat;
    }

    async function settled(storyId: number, chatId: number): Promise<Chat> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = await getChat(storyId, chatId);
            const last = chat.messages.at(-1)!;
            if ((last as any).judge?.status !== 'pending' && (last as any).memory?.status !== 'pending') return chat;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    async function dashboard(storyId: number, chatId: number): Promise<Dashboard> {
        return (await t.http.get(`${chatPath(storyId, chatId)}/dashboard`).expect(200)).body as Dashboard;
    }

    async function miraBond(storyId: number, chatId: number): Promise<DashboardBond> {
        const board = await dashboard(storyId, chatId);
        const bond = board.characters.find((character) => character.name === 'Mira')?.bonds.find((entry) => entry.toward.characterId === null);
        if (!bond) throw new Error('Mira has no Bond toward the user');
        return bond;
    }

    async function countRows(table: string, chatId: number): Promise<number> {
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            const { rows } = await client.query(`SELECT count(*)::int AS n FROM "${table}" WHERE chat_id = $1`, [chatId]);
            return rows[0].n as number;
        } finally {
            await client.end();
        }
    }

    async function play(storyId: number, chatId: number, reply: string, judge: string = NO_CHANGE, stretch?: any[]): Promise<Chat> {
        t.gateway.scriptText('turn', { text: reply, model: 'glm-5.3' });
        t.gateway.scriptText('judge', judge);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        if (stretch) t.gateway.scriptText('bond_stretch', ...stretch);
        await t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text: 'I keep the lamp lit.' }).expect(201);
        await settled(storyId, chatId);
        await t.app.get(ChatManagerService).backgroundIdle(chatId);
        return getChat(storyId, chatId);
    }

    it('is due after 30 written replies, asks three times, keeps what two agree on with the moments and new words', async () => {
        const { storyId } = await createStory();
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;

        for (let n = 1; n <= 29; n++) await play(storyId, chat.id, `@Mira: Step ${n}.`);
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(0);

        // Two answers agree on the move; the third leaves the Bond alone.
        const after = await play(storyId, chat.id, '@Mira: Step 30.', NO_CHANGE, [MOVE_MIRA, MOVE_MIRA, '{"bond_changes":[]}']);
        const calls = t.gateway.textCalls('bond_stretch');
        expect(calls).toHaveLength(3);
        for (const call of calls) {
            expect(call.kind).toBe('bond_stretch');
            expect(call.json).toBe(true);
            expect(call.messages[0].content).toContain('Bond rules:');
            expect(call.messages[1].content).toContain('# Current Bonds');
            expect(call.messages[1].content).toContain('- Mira → user: "Wary"');
            expect(call.messages[1].content).toContain('### Exchange 1\nAsh:');
            expect(call.messages[1].content).toContain('### Exchange 30 (the latest)\nAsh:');
            expect(call.messages[1].content).toContain('Cite each change\'s moments by exchange number (1 to 30).');
        }
        const bond = await miraBond(storyId, chat.id);
        expect(bond).toMatchObject({
            label: 'Warming',
            description: 'She no longer expects the new keeper to leave by spring.',
            levels: { trust: 0, affection: 0, desire: 0, tension: 1 },
        });
        expect(bond.history).toHaveLength(2);
        expect(bond.history[0]).toMatchObject({
            label: 'Warming',
            messageId: after.messages.at(-1)!.id,
            event: 'Across exchanges 1, 2 (replies #2, #4): Ash kept his promise and they shared a warm day.',
        });
        expect(await countRows('bond_stretch', chat.id)).toBe(1);

        // The next reply is not due: the look just happened.
        await play(storyId, chat.id, '@Mira: Step 31.');
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(3);

        // The first known time and a move forward are not a day turning; night to dawn is.
        await play(storyId, chat.id, '@Mira: Step 32.', judgement({ time_of_day: 'night' }));
        await play(storyId, chat.id, '@Mira: Step 33.', judgement({ time_of_day: 'dawn' }), ['{"bond_changes":[]}', '{"bond_changes":[]}', '{"bond_changes":[]}']);
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(6);
        const dayTurn = t.gateway.textCalls('bond_stretch').at(-1)!.messages[1].content;
        expect(dayTurn).toContain('### Exchange 1\nAsh:');
        expect(dayTurn).toContain('### Exchange 3 (the latest)\nAsh:');
        expect(dayTurn).not.toContain('### Exchange 4');
        expect(await countRows('bond_stretch', chat.id)).toBe(2);
    }, 30_000);

    it('does not move a level again the same way the Judge moved it inside the stretch', async () => {
        const { storyId } = await createStory();
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;
        // The Judge moves Mira's trust up inside the stretch (reply one); the look comes at reply two by the day turning.
        const judgeMove = judgement({
            bond_changes: [
                {
                    from: 'Mira',
                    to: 'user',
                    label: 'Wary',
                    description: 'She expects the new keeper to leave by spring.',
                    levels: { trust: 0, affection: 0, desire: 0, tension: 1 },
                    cause: 'Ash kept the lamp lit all night.',
                },
            ],
        });
        await play(storyId, chat.id, '@Mira: One.', judgeMove);
        const stretch = JSON.stringify({
            bond_changes: [
                {
                    from: 'Mira',
                    to: 'user',
                    label: 'Warming',
                    description: 'She trusts the keeper more than she meant to.',
                    levels: { trust: 1, affection: 1, desire: 0, tension: 1 },
                    cause: 'Ash kept his promise and they shared a warm day.',
                    moments: [1, 2],
                },
            ],
        });
        await play(storyId, chat.id, '@Mira: Two.', judgement({ time_of_day: 'night' }));
        await play(storyId, chat.id, '@Mira: Three.', judgement({ time_of_day: 'dawn' }), [stretch, stretch, '{"bond_changes":[]}']);
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(3);
        const bond = await miraBond(storyId, chat.id);
        // Trust was already moved up by the Judge inside the stretch: it stays at 0; affection still moves to 1.
        expect(bond.levels).toEqual({ trust: 0, affection: 1, desire: 0, tension: 1 });
        expect(bond.label).toBe('Warming');
    }, 30_000);

    it('takes a stretch change back with the reply it came after', async () => {
        const { storyId } = await createStory();
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;
        await play(storyId, chat.id, '@Mira: One.', judgement({ time_of_day: 'night' }));
        const second = await play(storyId, chat.id, '@Mira: Two.', judgement({ time_of_day: 'dawn' }), [MOVE_MIRA, MOVE_MIRA, MOVE_MIRA]);
        expect((await miraBond(storyId, chat.id)).levels?.trust).toBe(0);
        expect(await countRows('bond_stretch', chat.id)).toBe(1);
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(3);

        // Regenerate the reply the stretch came after: its Bond change and its look go.
        t.gateway.scriptText('turn', { text: '@Mira: Two, again.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`${chatPath(storyId, chat.id)}/messages/${second.messages.at(-1)!.id}/regenerate`).expect(200);
        await settled(storyId, chat.id);
        await t.app.get(ChatManagerService).backgroundIdle(chat.id);

        const bond = await miraBond(storyId, chat.id);
        expect(bond.levels).toEqual({ trust: -1, affection: 0, desire: 0, tension: 1 });
        expect(bond.history).toHaveLength(1);
        expect(await countRows('bond_stretch', chat.id)).toBe(0);
        // The regenerated reply is not due (no look, no day turn left, only two replies).
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(3);
    }, 30_000);

    it('drops a run overtaken by the next turn', async () => {
        const { storyId } = await createStory();
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;
        await play(storyId, chat.id, '@Mira: One.', judgement({ time_of_day: 'night' }));

        // Reply two is due by the day turning; its three asks are held back so the next turn overtakes them.
        t.gateway.scriptText('turn', { text: '@Mira: Two.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judgement({ time_of_day: 'dawn' }));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        t.gateway.scriptText('bond_stretch', { text: MOVE_MIRA, delayMs: 300 }, { text: MOVE_MIRA, delayMs: 300 }, { text: MOVE_MIRA, delayMs: 300 });
        await t.http.post(`${chatPath(storyId, chat.id)}/messages`).send({ text: 'I keep the lamp lit.' }).expect(201);
        await settled(storyId, chat.id);
        const deadline = Date.now() + 2_000;
        while (t.gateway.textCalls('bond_stretch').length < 3) {
            if (Date.now() > deadline) throw new Error('The Bond stretch did not start');
            await new Promise((resolve) => setTimeout(resolve, 10));
        }

        // The next turn lands while the three asks are still in flight.
        t.gateway.scriptText('turn', { text: '@Mira: Three.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        t.gateway.scriptText('bond_stretch', '{"bond_changes":[]}', '{"bond_changes":[]}', '{"bond_changes":[]}');
        await t.http.post(`${chatPath(storyId, chat.id)}/messages`).send({ text: 'I keep the lamp lit.' }).expect(201);
        await settled(storyId, chat.id);
        await t.app.get(ChatManagerService).backgroundIdle(chat.id);

        // The overtaken run's move never reached the ledger; only the new reply's look did.
        const bond = await miraBond(storyId, chat.id);
        expect(bond.levels).toEqual({ trust: -1, affection: 0, desire: 0, tension: 1 });
        expect(bond.history).toHaveLength(1);
        expect(await countRows('bond_stretch', chat.id)).toBe(1);
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(6);
    }, 30_000);

    it('a Bond stretch run still in flight when the reply is regenerated is dropped', async () => {
        const { storyId } = await createStory();
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;
        await play(storyId, chat.id, '@Mira: One.', judgement({ time_of_day: 'night' }));

        // Reply two is due by the day turning; its three asks are held back while we regenerate the reply.
        t.gateway.scriptText('turn', { text: '@Mira: Two.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judgement({ time_of_day: 'dawn' }));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        t.gateway.scriptText('bond_stretch', { text: MOVE_MIRA, delayMs: 400 }, { text: MOVE_MIRA, delayMs: 400 }, { text: MOVE_MIRA, delayMs: 400 });
        await t.http.post(`${chatPath(storyId, chat.id)}/messages`).send({ text: 'I keep the lamp lit.' }).expect(201);
        await settled(storyId, chat.id);
        const deadline = Date.now() + 2_000;
        while (t.gateway.textCalls('bond_stretch').length < 3) {
            if (Date.now() > deadline) throw new Error('The Bond stretch did not start');
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
        const chatNow = await getChat(storyId, chat.id);
        const aiId = chatNow.messages.at(-1)!.id;
        // Regenerate the same reply while its stretch asks are still in flight. Regenerate does not wait for them.
        t.gateway.scriptText('turn', { text: '@Mira: Two, again.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`${chatPath(storyId, chat.id)}/messages/${aiId}/regenerate`).expect(200);
        await settled(storyId, chat.id);
        await t.app.get(ChatManagerService).backgroundIdle(chat.id);

        const bond = await miraBond(storyId, chat.id);
        expect(bond.levels).toEqual({ trust: -1, affection: 0, desire: 0, tension: 1 });
        expect(await countRows('bond_stretch', chat.id)).toBe(0);
    }, 30_000);

    it('records no look and keeps nothing when fewer than two answers can be read, and tries again next reply', async () => {
        const { storyId } = await createStory();
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;
        await play(storyId, chat.id, '@Mira: One.', judgement({ time_of_day: 'night' }));
        await play(storyId, chat.id, '@Mira: Two.', judgement({ time_of_day: 'dawn' }), [MOVE_MIRA, 'not json', new ProviderOutageError('busy')]);

        expect((await miraBond(storyId, chat.id)).levels?.trust).toBe(-1);
        expect(await countRows('bond_stretch', chat.id)).toBe(0);
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(3);

        // The day turn is still after the last look, so the next reply tries again.
        await play(storyId, chat.id, '@Mira: Three.', NO_CHANGE, ['{"bond_changes":[]}', '{"bond_changes":[]}', '{"bond_changes":[]}']);
        expect(t.gateway.textCalls('bond_stretch')).toHaveLength(6);
        expect(await countRows('bond_stretch', chat.id)).toBe(1);
        expect((await miraBond(storyId, chat.id)).levels?.trust).toBe(-1);
    }, 30_000);
});
