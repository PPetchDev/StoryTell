import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';

import { Logger } from '@nestjs/common';
import pg from 'pg';
import { DataSource } from 'typeorm';

import { ProviderOutageError } from '../src/errors/model-gateway.errors.js';
import { ChatManagerService } from '../src/manager/chat/chat.service.js';
import { choiceMemories } from '../src/manager/chat/memory/chat-memory-choice.js';
import { chooseMemories } from '../src/manager/chat/memory/memory-choice.js';
import { chatProgress } from '../src/manager/chat/progress.js';
import { unitLength } from '../src/manager/document/document-search.js';
import { BackgroundStatus } from '../src/model/chat/entities/message.entity.js';
import { MemoryEntity } from '../src/model/memory/entities/memory.entity.js';
import { MemoryModelService } from '../src/model/memory/memory.service.js';
import type { StoryEntity } from '../src/model/story/entities/story.entity.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Speed, round one (.scratch/speed/): what a turn reads before it writes, the line it leaves in the
 * log (issue 01), and the small read that takes the whole Chat's place after a reply (issue 02).
 */

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const REPLY = 'The wind drops.\n\n@Mira: Sit down before the stove goes cold.';
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';
const MODEL = 'test/model';

describe('Speed', () => {
    let t: TestApp;
    let db: pg.Client;
    let origin: string;

    beforeAll(async () => {
        t = await startTestApp();
        db = new pg.Client({ connectionString: t.databaseUrl });
        await db.connect();
        await t.app.listen(0, '127.0.0.1');
        origin = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
    });

    afterEach(() => {
        t.gateway.reset();
        vi.restoreAllMocks();
    });

    afterAll(async () => {
        await db.end();
        await t.close();
    });

    async function playableChat(): Promise<{ storyId: number; chatId: number; characterIds: number[]; base: string }> {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A lighthouse on a storm-cut island.', opening: OPENING }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        for (const name of ['Mira', 'Oren', 'Kai']) {
            await t.http.post(`/api/stories/${storyId}/characters`).send({ name, appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201);
        }
        const characterIds = ((await t.http.get(`/api/stories/${storyId}`).expect(200)).body.characters as Array<{ id: number }>).map(({ id }) => id);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        return { storyId, chatId, characterIds, base: `/api/stories/${storyId}/chats/${chatId}` };
    }

    const scriptBackground = () => {
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
    };
    const idle = (chatId: number) => t.app.get(ChatManagerService).backgroundIdle(chatId);

    describe('The Memories a turn reads', () => {
        /** As many as the longest Chat on live, each known by one to three Characters, with vectors of the live size. */
        const COUNT = 1_500;
        const SIZE = 1_024;

        it('are the same as one join gives, and the same ones are chosen in the same order', async () => {
            const { storyId, chatId, characterIds } = await playableChat();
            // A fixed run of numbers, so a failure comes back the same.
            let seed = 7;
            const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647 - 0.5;
            const vector = () => unitLength(Array.from({ length: SIZE }, next));
            const themes = Array.from({ length: 12 }, vector);
            /** Close to a theme, as real Memories are to a moment, so scores crowd above and under the floor. */
            const near = (theme: number[]) => unitLength(theme.map((value) => value + next() * 0.08));

            for (let from = 0; from < COUNT; from += 250) {
                const rows = Array.from({ length: 250 }, (_, n) => {
                    const at = from + n;
                    // Some have no vector yet, some are archived, some locked.
                    return { text: `Fact ${at} about the ${['lamp', 'stair', 'boat'][at % 3]}.`, vector: at % 97 === 0 ? null : near(themes[at % 12]), archived: at % 11 === 0, locked: at % 151 === 0 };
                });
                await db.query(
                    `INSERT INTO memory (chat_id, text, written_by, locked, archived, embedding, embedding_model)
                     SELECT $1, r.text, 'ai', r.locked, r.archived, r.vector::real[], CASE WHEN r.vector IS NULL THEN NULL ELSE $2 END
                     FROM unnest($3::text[], $4::text[], $5::boolean[], $6::boolean[]) AS r(text, vector, archived, locked)`,
                    [chatId, MODEL, rows.map((row) => row.text), rows.map((row) => (row.vector ? `{${row.vector.join(',')}}` : null)), rows.map((row) => row.archived), rows.map((row) => row.locked)],
                );
            }
            await db.query(
                `INSERT INTO memory_known_by (memory_id, character_id)
                 SELECT m.id, c.id FROM memory m, unnest($2::int[]) WITH ORDINALITY AS c(id, n) WHERE m.chat_id = $1 AND c.n <= 1 + m.id % 3`,
                [chatId, characterIds],
            );

            const joined = await t.app.get(DataSource).getRepository(MemoryEntity).find({ where: { chatId }, relations: { knownBy: true }, order: { id: 'ASC' } });
            const read = await t.app.get(MemoryModelService).findByChat(chatId);

            expect(read).toHaveLength(COUNT);
            const rest = (memory: MemoryEntity) => ({ ...memory, embedding: memory.embedding?.length ?? null, knownBy: memory.knownByIds() });
            expect(read.map(rest)).toEqual(joined.map(rest));
            for (const [at, memory] of read.entries()) {
                // The very number stored, to the last bit a `real` holds.
                if (memory.embedding) expect(memory.embedding.every((value, n) => value === Math.fround(joined[at].embedding![n]))).toBe(true);
            }

            const story = { id: storyId, characters: characterIds.map((id, n) => ({ id, name: ['Mira', 'Oren', 'Kai'][n] })) } as unknown as StoryEntity;
            const chosen = (memories: MemoryEntity[], query: number[]) =>
                chooseMemories({ memories: choiceMemories(story, memories), beliefs: [], cast: ['Mira', 'Oren', 'Kai'], present: ['Mira'], identityName: 'Ash', query: { vector: query, model: MODEL } }).memories.map(
                    ({ memory, reason }) => `${memory.id} ${reason}`,
                );
            for (let turn = 0; turn < 30; turn++) {
                const query = near(themes[turn % 12]);
                const before = chosen(joined, query);
                expect(before.some((line) => line.endsWith('meaning'))).toBe(true);
                expect(chosen(read, query)).toEqual(before);
            }
        });
    });

    /** A streamed turn, as the page asks for one; `onParts` may stop it. Answers the events' names. */
    async function streamTurn(base: string, path: string, body: object, onParts?: (stop: () => Promise<unknown>) => void): Promise<string[]> {
        const turnId = randomUUID();
        const response = await fetch(`${origin}${base}${path}`, {
            method: 'POST',
            headers: { Accept: 'text/event-stream', 'X-Turn-Id': turnId, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const names: string[] = [];
        let stopping: Promise<unknown> | undefined;
        for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
            for (const [, name] of chunk.matchAll(/^event: (\w+)$/gm)) names.push(name);
            if (names.includes('parts')) onParts?.(() => (stopping ??= fetch(`${origin}${base}/turns/${turnId}/stop`, { method: 'POST' })));
        }
        await stopping;
        return names;
    }

    describe('The line a turn leaves in the log', () => {
        /** Every line of the turns log since the test began, read into its fields. */
        function turnLines(): () => Array<{ text: string; fields: Record<string, string> }> {
            const spies = [vi.spyOn(Logger.prototype, 'log'), vi.spyOn(Logger.prototype, 'warn')];
            return () =>
                spies
                    .flatMap((spy) => spy.mock.calls.map(([message]) => String(message)))
                    .filter((text) => text.startsWith('turn='))
                    .map((text) => ({ text, fields: Object.fromEntries([...text.matchAll(/(\w+)=(\S+)/g)].map(([, name, value]) => [name, value])) }));
        }

        it('tells the model, the route, the times and each step, with no word of the Chat', async () => {
            const { chatId, base } = await playableChat();
            await t.http.patch(base).send({ characterThoughts: true, checkReplies: false }).expect(200);
            const lines = turnLines();
            t.gateway.scriptText('turn', { text: REPLY, pieceSize: 10, pieceDelayMs: 10 });
            scriptBackground();

            await streamTurn(base, '/messages', { text: 'I sit down by the stove.' });

            expect(lines()).toHaveLength(1);
            const [{ text, fields }] = lines();
            const chat = (await t.http.get(base).expect(200)).body;
            expect(fields).toMatchObject({ turn: 'send', chat: String(chatId), message: String(chat.messages.at(-1).id), ended: 'done', code: '-', route: 'fake' });
            expect(fields.model).toBe(chat.messages.at(-1).model);
            const times = ['first', 'shown', 'stored', 'end'].map((name) => Number(fields[name]));
            expect(times.every(Number.isInteger)).toBe(true);
            expect(times).toEqual([...times].sort((a, b) => a - b));
            for (const step of ['load', 'gate', 'reads', 'search', 'thoughts', 'note', 'write', 'repair']) expect(Number(fields[step])).toBeGreaterThanOrEqual(0);
            // Letters only in what the app names: nothing the user or a model wrote, and no name.
            for (const word of ['stove', 'wind', 'lamp', 'Mira', 'Ash', 'Lighthouse', 'keeper']) expect(text).not.toContain(word);
            expect(text).toMatch(/^[\w=\-./: |]+$/);
        });

        it('shows the reply later than its first word while Check replies is on', async () => {
            const { base } = await playableChat();
            await t.http.patch(base).send({ characterThoughts: false, checkReplies: true }).expect(200);
            const lines = turnLines();
            t.gateway.scriptText('turn', { text: REPLY, pieceSize: 10, pieceDelayMs: 20 });
            t.gateway.scriptText('reply_check', '{"faults":[]}');
            scriptBackground();

            await streamTurn(base, '/messages', { text: 'I sit.' });

            const [{ fields }] = lines();
            expect(Number(fields.shown)).toBeGreaterThan(Number(fields.first) + 50);
            expect(Number(fields.check)).toBeGreaterThanOrEqual(0);
            expect(fields).not.toHaveProperty('thoughts');
        });

        it('a failed turn and a stopped one can be told apart, and a failure keeps its code but not its words', async () => {
            const { base } = await playableChat();
            await t.http.patch(base).send({ characterThoughts: false, checkReplies: false }).expect(200);
            const lines = turnLines();
            t.gateway.scriptText('turn', { text: REPLY, pieceSize: 10, failAfterPieces: 2, failWith: new ProviderOutageError('Mira said something the host quoted.') });
            expect(await streamTurn(base, '/messages', { text: 'I sit.' })).toContain('error');

            t.gateway.scriptText('turn', { text: REPLY, pieceSize: 5, pieceDelayMs: 100 });
            expect(await streamTurn(base, '/retry', {}, (stop) => void stop())).toContain('stopped');

            const failed = lines().find(({ fields }) => fields.turn === 'send')!;
            const stopped = lines().find(({ fields }) => fields.turn === 'retry')!;
            expect(failed.fields).toMatchObject({ turn: 'send', ended: 'failed', code: new ProviderOutageError('').code, message: '-', stored: '-', route: 'fake' });
            expect(failed.text).not.toContain('quoted');
            expect(stopped.fields).toMatchObject({ turn: 'retry', ended: 'stopped', code: '-', message: '-', stored: '-' });
            expect(Number(stopped.fields.first)).toBeGreaterThan(0);
        });

        it('a turn the gate refuses is told with its code; an edit of an AI Message is no turn', async () => {
            const { base } = await playableChat();
            const lines = turnLines();
            const opening = (await t.http.get(base).expect(200)).body.messages[0].id as number;
            await t.http.patch(`${base}/messages/${opening}`).send({ text: 'The lamp is lit.' }).expect(200);
            expect(lines()).toEqual([]);

            t.gateway.scriptText('turn', REPLY);
            // Both tries fail: the Judge's result is missing, and the next send is refused for it.
            t.gateway.scriptText('judge', new ProviderOutageError('down'));
            t.gateway.scriptText('judge', new ProviderOutageError('down'));
            t.gateway.scriptText('memory_extraction', NO_OPS);
            await t.http.post(`${base}/messages`).send({ text: 'I sit.' }).expect(201);
            await idle(Number(base.split('/').at(-1)));
            const refused = await t.http.post(`${base}/messages`).send({ text: 'I stand.' });

            expect(refused.status).toBeGreaterThanOrEqual(400);
            expect(lines().map(({ fields }) => [fields.ended, fields.code])).toEqual([
                ['done', '-'],
                ['failed', refused.body.error.code],
            ]);
        });
    });

    describe('What is still being worked out after a reply', () => {
        const progressOf = async (base: string) => (await t.http.get(`${base}/progress`).expect(200)).body as { working: boolean; state: string };
        const wholeOf = async (base: string) => (await t.http.get(base).expect(200)).body;

        it('is the same in the small read and in the whole Chat, and changes as each part ends', async () => {
            const { chatId, base } = await playableChat();
            const opened = await wholeOf(base);
            expect(opened.progress).toEqual({ working: false, state: expect.any(String) });
            expect(await progressOf(base)).toEqual(opened.progress);

            t.gateway.scriptText('turn', REPLY);
            t.gateway.scriptText('judge', { text: NO_CHANGE, delayMs: 400 });
            t.gateway.scriptText('memory_extraction', { text: NO_OPS, delayMs: 900 });
            const answered = (await t.http.post(`${base}/messages`).send({ text: 'I sit.' }).expect(201)).body;
            expect(answered.progress.working).toBe(true);
            expect(answered.progress.state).not.toBe(opened.progress.state);

            // As the page does it: ask, and read the whole Chat only when the word is another one.
            const states = [answered.progress.state as string];
            let whole = answered;
            while (whole.progress.working) {
                const small = await progressOf(base);
                if (small.state === whole.progress.state) {
                    await new Promise((resolve) => setTimeout(resolve, 40));
                    continue;
                }
                whole = await wholeOf(base);
                states.push(whole.progress.state);
            }
            await idle(chatId);
            const reply = whole.messages.at(-1);
            expect([reply.judge.status, reply.memory.status, whole.diaryWriting]).toEqual(['done', 'done', false]);
            // The Judge, Memory extraction and the Diary: never more than three whole reads.
            expect(states.length - 1).toBeLessThanOrEqual(3);
            expect(new Set(states).size).toBe(states.length);
            expect(await progressOf(base)).toEqual((await wholeOf(base)).progress);
        });

        it('moves at most three times, whatever ends first and however many Diary entries land', () => {
            const reply = (judgeStatus: BackgroundStatus, memoryStatus: BackgroundStatus) => ({ id: 8, stateRevision: 0, versionOrdinal: null, judgeStatus, memoryStatus });
            const { Pending, Done, Failed } = BackgroundStatus;
            const none = { diaryId: 0, meanwhileId: 0, bondChangeId: 3 };
            for (const [first, second] of [
                [reply(Done, Pending), reply(Done, Done)],
                [reply(Pending, Done), reply(Failed, Done)],
            ]) {
                const states = [
                    chatProgress(8, reply(Pending, Pending), false, none),
                    chatProgress(8, reply(Pending, Pending), true, none),
                    chatProgress(8, first, true, { ...none, bondChangeId: 4 }),
                    chatProgress(8, second, true, { ...none, bondChangeId: 4 }),
                    chatProgress(8, second, true, { ...none, bondChangeId: 4, diaryId: 1 }),
                    chatProgress(8, second, true, { ...none, bondChangeId: 4, diaryId: 2, meanwhileId: 5 }),
                    chatProgress(8, second, false, { ...none, bondChangeId: 4, diaryId: 2, meanwhileId: 5 }),
                ];
                expect(states.map(({ working }) => working)).toEqual([true, true, true, true, true, true, false]);
                expect(new Set(states.map(({ state }) => state)).size).toBe(4);
            }
        });

        it('tells of a rollback and of another newest Message', async () => {
            const { chatId, base } = await playableChat();
            const seen: string[] = [(await progressOf(base)).state];
            for (const text of ['I sit.', 'I stand.']) {
                t.gateway.scriptText('turn', REPLY);
                scriptBackground();
                await t.http.post(`${base}/messages`).send({ text }).expect(201);
                await idle(chatId);
                seen.push((await progressOf(base)).state);
            }
            const newest = (await wholeOf(base)).messages.at(-1).id as number;
            t.gateway.scriptText('turn', REPLY);
            scriptBackground();
            await t.http.post(`${base}/messages/${newest}/regenerate`).send({}).expect(200);
            await idle(chatId);
            seen.push((await progressOf(base)).state);
            expect(new Set(seen).size).toBe(4);
        });

        it('answers 404 as the whole Chat does', async () => {
            const { storyId, base } = await playableChat();
            const other = await playableChat();
            for (const path of [`/api/stories/${storyId}/chats/${other.chatId}`, `/api/stories/${storyId}/chats/999999`, '/api/stories/999999/chats/1']) {
                const whole = await t.http.get(path).expect(404);
                const small = await t.http.get(`${path}/progress`).expect(404);
                expect(small.body).toEqual(whole.body);
            }
            await t.http.get(`${base}/progress`).expect(200);
        });
    });
});
