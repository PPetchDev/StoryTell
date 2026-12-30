import { readFileSync } from 'node:fs';

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import pg from 'pg';

import { DetailKind } from '../src/model/ledger/entities/detail-change.entity.js';
import {
    applyLoose,
    ChatLooseEnd,
    currentLooseEnds,
    judgeLooseSection,
    LOOSE_CAUSE_MAX,
    LOOSE_EXTRA_TOKENS,
    LOOSE_IN_PROMPT,
    LOOSE_MAX,
    LOOSE_PER_TURN,
    LOOSE_SHAPE,
    LOOSE_TEXT_MAX,
    looseBlock,
    looseEndsState,
    looseKey,
    looseValue,
    readJudgedLoose,
    readJudgedLooseFrom,
    removedLooseValue,
    userLooseChange,
    withLooseJudge,
} from '../src/manager/chat/details/loose-ends.js';
import { judgeFactsSection } from '../src/manager/chat/details/facts.js';
import { judgeConditionsSection, withConditionsJudge } from '../src/manager/chat/details/conditions.js';
import { ITEMS_SHAPE, judgeItemsSection, withItemsJudge } from '../src/manager/chat/details/items.js';
import { PEOPLE_SHAPE, judgePeopleSection, withPeopleJudge } from '../src/manager/chat/details/people.js';
import { buildJudgePrompt } from '../src/manager/chat/judge/judge-prompt.js';
import { judgeRollOfferSection } from '../src/manager/chat/roll-offer/roll-offer.js';
import { withAiEvents } from '../src/manager/chat/sudden-event/ai-events.js';
import { buildTurnPrompt, PromptHistoryMessage, TurnPromptInput } from '../src/manager/chat/turn/prompt.js';
import { storySoFarCoverage } from '../src/manager/chat/story-so-far/story-so-far-prompt.js';
import { Pov, ReplyLength, Tense } from '../src/model/story/entities/story.entity.js';
import { JUDGE_FIXTURE_INPUTS } from './judge-prompt-inputs.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Loose ends (.scratch/open-threads/spec.md): the promises, plans and unanswered questions of one
 * Chat that belong to no Bond, each one line with a state. The Judge gives the changes, the code
 * decides; the Narrator reads the open ones after the People met; the user edits them in the
 * Loose ends sheet.
 */

const judgeLoose = (end: Partial<ChatLooseEnd> & { text: string }, messageId = 7) => ({
    kind: DetailKind.LooseEnd,
    value: looseValue({ state: 'open', cause: null, ...end }),
    messageId,
});
const userLoose = (end: Partial<ChatLooseEnd> & { text: string }) => ({ ...judgeLoose(end), messageId: null });

const KEY: ChatLooseEnd = { text: 'the user promised Nara the key by the festival', state: 'open', cause: null };
const FORD: ChatLooseEnd = { text: 'plan: cross the ford at dawn', state: 'open', cause: null };

describe('Loose ends: what stands (pure)', () => {
    it('keeps the newest record of each, matched by their opening words, in the order first recorded, with whose each is', () => {
        const state = looseEndsState([
            judgeLoose(KEY),
            judgeLoose({ text: 'Plan: cross the ford at dawn', state: 'kept', cause: 'the ford was crossed' }),
            judgeLoose({ text: 'plan: cross the ford at dawn before the guards wake', state: 'broken', cause: 'the ford flooded' }, 9),
            userLoose({ text: 'THE user promised Nara the key by the festival!', state: 'kept', cause: null }),
            { kind: DetailKind.Fact, value: 'Not a loose end: no', messageId: 7 },
            { kind: DetailKind.LooseEnd, value: 'not json', messageId: 7 },
        ]);
        expect(state.loose).toEqual([
            { text: 'the user promised Nara the key by the festival', state: 'kept', cause: null, byUser: true },
            { text: 'Plan: cross the ford at dawn', state: 'broken', cause: 'the ford flooded', byUser: false },
        ]);
        expect(state.clearedByUser).toEqual([]);
        expect(currentLooseEnds([{ kind: DetailKind.LooseEnd, value: 'not json', messageId: 7 }])).toEqual([]);
    });

    it('remembers one the user deleted until something records it again, and matches a reworded tail aside', () => {
        const deleted = looseEndsState([judgeLoose(KEY), { kind: DetailKind.LooseEnd, value: removedLooseValue('the user promised Nara the key by the festival'), messageId: null }]);
        expect(deleted.loose).toEqual([]);
        expect(deleted.clearedByUser).toEqual([looseKey('the user promised Nara the key by the festival')]);
        const again = looseEndsState([
            { kind: DetailKind.LooseEnd, value: removedLooseValue('the user promised Nara the key by the festival'), messageId: null },
            judgeLoose({ text: 'The user promised Nara the key by the harvest feast', state: 'open', cause: null }),
        ]);
        expect(again.clearedByUser).toEqual([]);
        expect(again.loose).toHaveLength(1);
        expect(looseKey('  Nara asked who sent the letter; unanswered ')).toBe('nara asked who sent the letter');
        expect(looseKey('The user promised Nara the key by the feast')).toBe(looseKey(KEY.text));
        expect(looseKey('The user promised Nara the key')).not.toBe(looseKey(KEY.text));
        expect(looseKey('a quiet night in')).not.toBe(looseKey('a quiet night out'));
    });
});

describe('Loose ends: what the Judge is asked, and how its answer is read (pure)', () => {
    it('reads the answer loosely', () => {
        expect(readJudgedLoose([{ text: ' Cross the ford ', state: 'kept', cause: ' dawn came ' }, { text: '' }, 'x', { state: 'open' }])).toEqual([
            { text: 'Cross the ford', state: 'kept', cause: 'dawn came' },
        ]);
        expect(readJudgedLoose(null)).toEqual([]);
        expect(readJudgedLoose([{ text: 'Cross', state: 'shrug', cause: null }])).toEqual([{ text: 'Cross', state: 'open', cause: null }]);
        expect(readJudgedLooseFrom('Sure: {"bond_changes":[],"loose":[{"text":"Cross the ford","state":"kept","cause":"dawn came"}]}')).toEqual([
            { text: 'Cross the ford', state: 'kept', cause: 'dawn came' },
        ]);
        expect(readJudgedLooseFrom('no json')).toEqual([]);
        expect(readJudgedLooseFrom('{"loose": oops}')).toEqual([]);
    });

    it('lists the open ones, then the rule; the settled ones are not asked about', () => {
        const section = judgeLooseSection([KEY, { ...FORD, state: 'kept', cause: 'crossed at dawn' }]);
        expect(section.startsWith(`# Loose ends\n- the user promised Nara the key by the festival\nLoose ends rule:`)).toBe(true);
        expect(section).not.toContain('cross the ford');
        expect(section).toContain('"loose": [{"text": "...", "state": "open|kept|broken", "cause": "..."}]');
        expect(section).toContain('a promise, a plan or a question someone left unanswered that no Bond holds');
        expect(section).toContain(`at most ${LOOSE_PER_TURN} a turn`);
        expect(judgeLooseSection([])).toMatch(/^# Loose ends\n\(none yet\)\nLoose ends rule:/);
    });

    it('names the field in the system message on every call, so it stays byte for byte the same; the section goes after the People met', () => {
        const input = { ...JUDGE_FIXTURE_INPUTS[0], factsSection: judgeFactsSection([]) };
        const plain = buildJudgePrompt(input);
        const items = withItemsJudge(plain, judgeItemsSection([]));
        const people = withPeopleJudge(items, judgePeopleSection([]));
        const none = withLooseJudge(people, judgeLooseSection([]));
        const some = withLooseJudge(people, judgeLooseSection([KEY]));
        // Byte-identical system message whatever the loose ends, so the prompt cache holds.
        expect(some.messages[0].content).toBe(none.messages[0].content);
        expect(none.messages[0].content).toBe(people.messages[0].content.replace(/\}\nEmpty arrays when nothing changed\.$/, `,\n ${LOOSE_SHAPE}}\nEmpty arrays when nothing changed.`));
        expect(none.messages[0].content).toContain(`"people":[{"name":"...","who":"..."}],\n ${LOOSE_SHAPE}}`);
        // What changes is in the closing user message, after the People met section.
        expect(some.messages[1].content).toBe(`${people.messages[1].content}\n\n${judgeLooseSection([KEY])}`);
        expect(some.maxTokens).toBe(people.maxTokens + LOOSE_EXTRA_TOKENS);

        // With a Roll offer, Expressions, Conditions and made-up events: still one system message per kind of call.
        const offering = withLooseJudge(withPeopleJudge(withItemsJudge(buildJudgePrompt({ ...input, rollOfferSection: judgeRollOfferSection([]) }), judgeItemsSection([])), judgePeopleSection([])), judgeLooseSection([KEY]));
        expect(offering.messages[0].content).toBe(none.messages[0].content);
        expect(offering.messages[1].content.endsWith(`\n\n${judgeLooseSection([KEY])}`)).toBe(true);
        const parts = [{ kind: 'speech' as const, characterId: 1, speakerName: 'Mira', text: 'Better.' }];
        const tagged = withLooseJudge(withPeopleJudge(withItemsJudge(buildJudgePrompt({ ...input, expressionParts: parts }), judgeItemsSection([])), judgePeopleSection([])), judgeLooseSection([]));
        expect(tagged.messages[0].content).toContain(`"roll_offer":null,\n ${ITEMS_SHAPE},\n ${PEOPLE_SHAPE},\n ${LOOSE_SHAPE}}`);
        const events = withAiEvents(withConditionsJudge(withLooseJudge(people, judgeLooseSection([KEY])), judgeConditionsSection([], [], 'Petch', [])), { on: true, offered: true });
        expect(events.messages[0].content).toContain(`,\n ${ITEMS_SHAPE},\n ${PEOPLE_SHAPE},\n ${LOOSE_SHAPE},\n "conditions":[{"who":"...","condition":"..."}],\n "new_event":null}`);
        expect(events.messages[0].content).toBe(withAiEvents(withConditionsJudge(withLooseJudge(people, judgeLooseSection([])), judgeConditionsSection([], [], 'Petch', [])), { on: true, offered: false }).messages[0].content);
    });

    it('leaves the golden fixture as it was: buildJudgePrompt alone sends what it did', () => {
        const recorded = JSON.parse(
            readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/judge/prompts-before-expressions.json'), 'utf8'),
        ) as unknown[];
        expect(JUDGE_FIXTURE_INPUTS.map((fixed) => buildJudgePrompt(fixed))).toEqual(recorded);
        for (const fixed of JUDGE_FIXTURE_INPUTS) expect(buildJudgePrompt(fixed).messages[0].content).not.toContain('"loose"');
    });
});

describe('Loose ends: what the code takes from the Judge (pure)', () => {
    const apply = (judged: Parameters<typeof applyLoose>[1], extra: Partial<Parameters<typeof applyLoose>[0]> = {}) =>
        applyLoose({ current: [KEY, FORD], ...extra }, judged);
    const value = (end: ChatLooseEnd) => ({ kind: DetailKind.LooseEnd, characterId: null, value: looseValue(end) });

    it('takes a new one, and settles a listed one only by an event', () => {
        const { changes, rejected } = apply([
            { text: ' Nara asked who sent the letter; unanswered ', state: 'open', cause: null },
            { text: 'The user promised Nara the key by the festival', state: 'kept', cause: 'the key was given at the festival' },
        ]);
        expect(rejected).toEqual([]);
        expect(changes).toEqual([
            value({ text: 'Nara asked who sent the letter; unanswered', state: 'open', cause: null }),
            value({ text: 'the user promised Nara the key by the festival', state: 'kept', cause: 'the key was given at the festival' }),
        ]);
    });

    it('drops the same state again, and takes no more than so many a turn', () => {
        const { changes, rejected } = apply([
            { text: 'the user promised Nara the key by the festival', state: 'open', cause: null },
            { text: 'the user promised Nara the key by the festival', state: 'broken', cause: 'the festival passed' },
            { text: 'plan: cross the ford at dawn', state: 'kept', cause: 'crossed at dawn' },
            { text: 'Nara asked who sent the letter', state: 'open', cause: null },
            { text: 'one more matter entirely', state: 'open', cause: null },
        ]);
        expect(changes).toEqual([
            value({ text: 'the user promised Nara the key by the festival', state: 'broken', cause: 'the festival passed' }),
            value({ text: 'plan: cross the ford at dawn', state: 'kept', cause: 'crossed at dawn' }),
            value({ text: 'Nara asked who sent the letter', state: 'open', cause: null }),
        ]);
        expect(rejected).toEqual([
            `Loose end "the user promised Nara the key by the festival": unchanged`,
            `Loose end "one more matter entirely": more than ${LOOSE_PER_TURN} in one turn`,
        ]);
    });

    it('holds to the caps: so many a turn, and so many open', () => {
        const many = Array.from({ length: LOOSE_PER_TURN + 1 }, (_, i) => ({ text: `Promise ${i} to the ferryman`, state: 'open' as const, cause: null }));
        const turn = apply(many);
        expect(turn.changes).toHaveLength(LOOSE_PER_TURN);
        expect(turn.rejected).toEqual([`Loose end "Promise ${LOOSE_PER_TURN} to the ferryman": more than ${LOOSE_PER_TURN} in one turn`]);
        // Only a new OPEN one is refused past the cap; a listed one settling, and a new one already settled, are taken.
        const open = Array.from({ length: LOOSE_MAX }, (_, i) => ({ text: `Promise ${i} to the ferryman`, state: 'open' as const, cause: null }));
        const full = apply([{ text: 'One more promise', state: 'open', cause: null }, { text: 'plan: cross the ford at dawn', state: 'broken', cause: 'the ford flooded' }], { current: [...open, { ...FORD, state: 'kept', cause: 'crossed at dawn' }] });
        expect(full.rejected).toEqual([`Loose end "One more promise": ${LOOSE_MAX} are open already`]);
        expect(full.changes).toEqual([value({ text: 'plan: cross the ford at dawn', state: 'broken', cause: 'the ford flooded' })]);
        expect(apply([{ text: 'Settled before it was listed', state: 'kept', cause: 'done long ago' }], { current: open }).changes).toHaveLength(1);
    });

    it('keeps one the user deleted deleted, unless the user\'s own words raise it again', () => {
        const cleared = { clearedByUser: [looseKey('Nara asked who sent the letter')] };
        const again = apply([{ text: 'Nara asked who sent the letter', state: 'open', cause: null }], cleared);
        expect(again.changes).toEqual([]);
        expect(again.rejected).toEqual(['Loose end "Nara asked who sent the letter": the user deleted it, and their words do not raise it']);
        const raised = apply([{ text: 'Nara asked who sent the letter', state: 'open', cause: null }], { ...cleared, userText: 'Nara asked who sent the letter, and I still say nothing.' });
        expect(raised.changes).toEqual([value({ text: 'Nara asked who sent the letter', state: 'open', cause: null })]);
    });

    it('trims a text and a cause to their lengths', () => {
        const long = apply([{ text: `nara ${'x'.repeat(200)}`, state: 'open', cause: `c ${'y'.repeat(200)}` }]);
        expect(long.changes).toHaveLength(1);
        const stored = JSON.parse(long.changes[0].value) as { text: string; cause: string };
        expect(stored.text).toHaveLength(LOOSE_TEXT_MAX);
        expect(stored.cause).toHaveLength(LOOSE_CAUSE_MAX);
    });
});

describe('Loose ends: what the Narrator reads (pure)', () => {
    it('lists only the open ones, the newest first, then one sentence; nothing with none open', () => {
        expect(looseBlock([])).toBeNull();
        expect(looseBlock(null)).toBeNull();
        expect(looseBlock([{ ...KEY, state: 'kept', cause: 'given' }])).toBeNull();
        const settled: ChatLooseEnd[] = [
            { text: 'first promise', state: 'kept', cause: 'kept long ago' },
            { text: 'second promise', state: 'open', cause: null },
            { text: 'third promise', state: 'open', cause: null },
        ];
        const block = looseBlock(settled)!;
        expect(block.startsWith('# Loose ends (promises, plans and questions this Chat has left open')).toBe(true);
        expect(block).toContain('\n- third promise\n- second promise\n');
        expect(block).not.toContain('first promise');
        expect(block.endsWith('Keep these in mind and pay each off when the story allows; never close one yourself.')).toBe(true);
    });

    it('reads at most so many lines, the most recently recorded first', () => {
        const many: ChatLooseEnd[] = Array.from({ length: LOOSE_IN_PROMPT + 5 }, (_, i) => ({ text: `Promise ${i} to the ferryman`, state: 'open' as const, cause: null }));
        const lines = looseBlock(many)!.split('\n').slice(1, -1);
        expect(lines).toHaveLength(LOOSE_IN_PROMPT);
        expect(lines[0]).toBe(`- Promise ${LOOSE_IN_PROMPT + 4} to the ferryman`);
        expect(lines.at(-1)).toBe('- Promise 5 to the ferryman');
    });

    it('rides the built turn prompt right after the People met, and sends nothing with none open', () => {
        const history: PromptHistoryMessage[] = [
            { role: 'user', text: 'Well?' },
            { role: 'assistant', text: '@Nara: The innkeeper nods.' },
        ];
        const people = [{ name: 'Bertram', who: 'innkeeper of the Grey Stag in Velmar' }];
        const promptOf = (loose: ChatLooseEnd[] | null | undefined) =>
            buildTurnPrompt(turnInput(history, { people, loose })).messages.map((message) => message.content).join('\n');
        const withLoose = promptOf([KEY]);
        expect(withLoose).toContain('# People met');
        expect(withLoose).toContain('# Loose ends');
        expect(withLoose.indexOf('# Loose ends')).toBeGreaterThan(withLoose.indexOf('# People met'));
        expect(withLoose).toContain('- the user promised Nara the key by the festival');
        expect(promptOf([])).not.toContain('# Loose ends');
        expect(promptOf(null)).not.toContain('# Loose ends');
        expect(promptOf(undefined)).not.toContain('# Loose ends');
    });
});

describe('Loose ends: the user\'s own change (pure)', () => {
    it('adds, marks and deletes one; a listed one keeps its wording, and what is already so writes nothing', () => {
        expect(userLooseChange([], { text: ' I promised Nara the key by the festival ' })).toEqual({
            value: looseValue({ text: 'I promised Nara the key by the festival', state: 'open', cause: null }),
        });
        // Matched loosely by its opening words, the listed wording kept.
        expect(userLooseChange([KEY], { text: 'the user promised Nara the key by the harvest feast', state: 'kept' })).toEqual({
            value: looseValue({ text: 'the user promised Nara the key by the festival', state: 'kept', cause: null }),
        });
        expect(userLooseChange([KEY], { text: 'the user promised Nara the key by the feast' })).toEqual('unchanged');
        expect(userLooseChange([KEY], { text: 'the user promised Nara the key by the feast', remove: true })).toEqual({ value: removedLooseValue('the user promised Nara the key by the festival') });
        expect(userLooseChange([KEY], { text: 'something else again', remove: true })).toEqual('unchanged');
        // The user's own marking carries no cause, and reopening one clears it.
        const marked = userLooseChange([{ text: 'plan: cross the ford at dawn', state: 'kept', cause: 'crossed' }], { text: 'plan: cross the ford at dawn', state: 'open' });
        expect(marked).toEqual({ value: looseValue({ text: 'plan: cross the ford at dawn', state: 'open', cause: null }) });
    });

    it('refuses no text, and a new open one past the cap; a marking is always taken', () => {
        expect(userLooseChange([], { text: ' ?! ' })).toEqual('no-text');
        const open = Array.from({ length: LOOSE_MAX }, (_, i) => ({ text: `Promise ${i} to the ferryman`, state: 'open' as const, cause: null }));
        expect(userLooseChange(open, { text: 'One more promise' })).toEqual('full');
        expect(userLooseChange(open, { text: 'Promise 3 to the ferryman', state: 'kept' })).toEqual({
            value: looseValue({ text: 'Promise 3 to the ferryman', state: 'kept', cause: null }),
        });
        expect(userLooseChange(open, { text: 'A settled matter', state: 'kept' })).toEqual({
            value: looseValue({ text: 'A settled matter', state: 'kept', cause: null }),
        });
    });
});

function turnInput(history: PromptHistoryMessage[], overrides: Partial<TurnPromptInput> = {}): TurnPromptInput {
    return {
        story: {
            setting: 'A summer market.',
            pov: Pov.First,
            tense: Tense.Present,
            replyLength: ReplyLength.Medium,
            characters: [{ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Short.', exampleLines: [], background: '', secrets: '' }],
        },
        identity: { name: 'Petch', description: 'A trader.' },
        scene: null,
        bonds: [],
        arcs: [],
        memories: [],
        history,
        userText: 'I wait.',
        authorsNote: 'Slow burn.',
        ...overrides,
    };
}

describe('Loose ends: the Story so far trigger', () => {
    it('reserves room for the open ones as it does for the People met', () => {
        const long: PromptHistoryMessage[] = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', text: 'word '.repeat(200) }));
        const loose = Array.from({ length: LOOSE_IN_PROMPT }, (_, i): ChatLooseEnd => ({ text: `A promise of some weight ${i}, kept or broken at the ferryman's crossing of the Millbrook by the festival`, state: 'open', cause: null }));
        const { history: _history, userText: _userText, ...layers } = turnInput([]);
        expect(storySoFarCoverage({ ...layers, loose } as typeof layers, long, 12_000)).toBeGreaterThan(storySoFarCoverage(layers, long, 12_000) ?? 0);
    });
});

const NO_OPS = '{"operations":[]}';
const judged = (extra: Record<string, unknown> = {}) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, ...extra });

interface ChatBody {
    messages: Array<{ id: number; kind: string; judge?: { status: string }; memory?: { status: string } }>;
    people: Array<{ name: string; who: string; byUser: boolean }>;
    looseEnds: Array<{ text: string; state: string; cause: string | null; byUser: boolean }>;
}

describe('Loose ends through the API (HTTP)', () => {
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

    async function createChat(): Promise<{ storyId: number; chatId: number }> {
        const created = await t.http.post('/api/stories').send({ title: 'The Market' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A summer market.', opening: '@Nara: Peaches?' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Petch', description: 'A trader.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Short.' }).expect(201);
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body;
        await t.http.patch(`/api/stories/${storyId}/chats/${chat.id}`).send({ characterThoughts: false }).expect(200);
        return { storyId, chatId: chat.id as number };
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

    const setLoose = (storyId: number, chatId: number, body: Record<string, unknown>, status = 200) =>
        t.http.put(`/api/stories/${storyId}/chats/${chatId}/loose-ends`).send(body).expect(status);

    /** The last Judge call's closing user message, where the loose ends as they stand are read. */
    const judgedLoose = () => t.gateway.textCalls('judge').at(-1)!.messages.at(-1)!.content;

    it("records the Judge's loose ends, and the next Judge reads them after the People met; Regenerate takes them back", async () => {
        const { storyId, chatId } = await createChat();
        // The first judgement is asked with "(none yet)" and the shape already on its system message.
        await play(
            storyId,
            chatId,
            '@Nara: The innkeeper serves us.',
            judged({ loose: [{ text: 'Petch promised Nara the brass key by the festival', state: 'open', cause: null }] }),
            'I promise her the key.',
        );
        const firstJudge = t.gateway.textCalls('judge').at(-1)!;
        expect(firstJudge.messages[0].content).toContain(LOOSE_SHAPE);
        expect(firstJudge.messages.at(-1)!.content).toContain('# Loose ends\n(none yet)\nLoose ends rule:');

        // The next judgement sees them listed, with the same system message, after the People met and before the Conditions.
        await play(
            storyId,
            chatId,
            '@Nara: She holds you to it.',
            judged({ loose: [{ text: 'Petch promised Nara the brass key by the festival', state: 'kept', cause: 'the key was given at the festival' }] }),
            'I hand it over.',
        );
        const section = judgedLoose();
        const secondJudge = t.gateway.textCalls('judge').at(-1)!;
        expect(secondJudge.messages[0].content).toBe(firstJudge.messages[0].content);
        expect(section).toContain('# Loose ends\n- Petch promised Nara the brass key by the festival\nLoose ends rule:');
        expect(section.indexOf('# Loose ends')).toBeGreaterThan(section.indexOf('# People met'));
        expect(section.indexOf('Conditions rule:')).toBeGreaterThan(section.indexOf('# Loose ends'));

        // Regenerate the reply whose Judge settled it: the change goes with it.
        const last = (await settled(storyId, chatId)).messages.at(-1)!;
        await regenerate(storyId, chatId, last.id, '@Nara: Hm.', judged());
        await play(storyId, chatId, '@Nara: Still waiting?', judged(), 'I say nothing.');
        expect(judgedLoose()).toContain('# Loose ends\n- Petch promised Nara the brass key by the festival');
        expect(t.gateway.textCalls('judge').at(-1)!.messages[0].content).toBe(firstJudge.messages[0].content);
    });

    it('lets the user add, mark and delete one; their records survive a rewind and a deleted one stays deleted', async () => {
        const { storyId, chatId } = await createChat();
        const played = await play(storyId, chatId, '@Nara: The ferryman waits.', judged({ loose: [{ text: 'Petch promised Nara the brass key by the festival', state: 'open', cause: null }] }));
        // Writing what is there writes nothing; mark one kept, and add another.
        await setLoose(storyId, chatId, { text: 'Petch promised Nara the brass key by the festival' });
        await setLoose(storyId, chatId, { text: 'Petch promised Nara the brass key', state: 'kept' });
        await setLoose(storyId, chatId, { text: 'Nara asked who sent the letter; unanswered' });

        // Regenerate the reply whose Judge recorded the promise: the user's own records stay.
        await regenerate(storyId, chatId, played.messages.at(-1)!.id, '@Nara: Hm.', judged());
        await play(storyId, chatId, '@Nara: Who else?', judged(), 'I look around.');
        expect(judgedLoose()).toContain('- Nara asked who sent the letter; unanswered');
        expect(judgedLoose()).not.toContain('Petch promised Nara the brass key');

        // Deleted, it stays deleted until the user's own words raise it again.
        await setLoose(storyId, chatId, { text: 'Nara asked who sent the letter', remove: true });
        await play(storyId, chatId, '@Nara: She asks again.', judged({ loose: [{ text: 'Nara asked who sent the letter', state: 'open', cause: null }] }));
        expect(judgedLoose()).toContain('# Loose ends\n(none yet)');
        // The user's own words raise it: the record comes back with this reply, and the next Judge reads it.
        await play(storyId, chatId, '@Nara: Well?', judged({ loose: [{ text: 'Nara asked who sent the letter', state: 'open', cause: null }] }), 'Nara asked who sent the letter, and I dodge it.');
        await play(storyId, chatId, '@Nara: Fine.', judged(), 'I wait.');
        expect(judgedLoose()).toContain('- Nara asked who sent the letter');
    });

    it('a Branch carries the loose ends; Reset clears them', async () => {
        const { storyId, chatId } = await createChat();
        const first = await play(storyId, chatId, '@Nara: The innkeeper serves us.', judged({ loose: [{ text: 'Petch promised Nara the brass key by the festival', state: 'open', cause: null }] }));
        await play(storyId, chatId, '@Nara: And the guard.', judged({ loose: [{ text: 'meet the guard captain at the gate by dusk', state: 'open', cause: null }] }));
        await setLoose(storyId, chatId, { text: 'Nara asked who sent the letter; unanswered' });
        const { body: branch } = await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages/${first.messages.at(-1)!.id}/branch`).expect(201);
        // The branch kept every record up to its Message, the user's own with no Message included.
        await play(storyId, branch.id as number, '@Nara: What now?', judged(), 'I look around.');
        const branched = judgedLoose();
        expect(branched).toContain('- Petch promised Nara the brass key by the festival');
        expect(branched).toContain('- Nara asked who sent the letter; unanswered');
        expect(branched).not.toContain('meet the guard captain');

        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/reset`).expect(200);
        await play(storyId, chatId, '@Nara: A quiet day.', judged(), 'I sit down.');
        expect(judgedLoose()).toContain('# Loose ends\n(none yet)');
    });

    it('refuses no text, a full Chat, and a Chat that is not there', async () => {
        const { storyId, chatId } = await createChat();
        expect((await setLoose(storyId, chatId, { text: ' ?! ' }, 422)).body.error.code).toBe('422.004.147');
        await setLoose(storyId, chatId, { text: 'x'.repeat(121) }, 400);
        // Deleting one that is not there writes nothing.
        await setLoose(storyId, chatId, { text: 'a stranger promise', remove: true });
        for (let i = 0; i < LOOSE_MAX; i++) await setLoose(storyId, chatId, { text: `Promise ${i} to the ferryman` });
        expect((await setLoose(storyId, chatId, { text: 'One more promise' }, 422)).body.error.code).toBe('422.004.148');
        // Marking a listed one is always taken.
        await setLoose(storyId, chatId, { text: 'Promise 3 to the ferryman', state: 'kept' });
        await t.http.put(`/api/stories/${storyId}/chats/999999/loose-ends`).send({ text: 'a' }).expect(404);
    });

    it('answers the loose ends in the Chat response, in the order first recorded, with whose each is', async () => {
        const { storyId, chatId } = await createChat();
        expect((await settled(storyId, chatId)).looseEnds).toEqual([]);
        await play(storyId, chatId, '@Nara: The ferryman waits.', judged({ loose: [{ text: 'Petch promised Nara the brass key by the festival', state: 'open', cause: null }] }));
        await setLoose(storyId, chatId, { text: 'Nara asked who sent the letter; unanswered' });
        await play(storyId, chatId, '@Nara: She takes it.', judged({ loose: [{ text: 'Petch promised Nara the brass key by the festival', state: 'kept', cause: 'the key was given at the festival' }] }));
        expect((await settled(storyId, chatId)).looseEnds).toEqual([
            { text: 'Petch promised Nara the brass key by the festival', state: 'kept', cause: 'the key was given at the festival', byUser: false },
            { text: 'Nara asked who sent the letter; unanswered', state: 'open', cause: null, byUser: true },
        ]);
    });
});

describe('Loose ends: the migration', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    it('adds loose_end to the kind check beside the kinds there already, and undoes cleanly', async () => {
        const created = await t.http.post('/api/stories').send({ title: 'The Market' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A summer market.', opening: '@Nara: Peaches?' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Petch', description: 'A trader.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Short.' }).expect(201);
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as { id: number };
        const constraint = `SELECT pg_get_constraintdef(c."oid") AS "definition" FROM pg_constraint c JOIN pg_class t ON t."oid" = c."conrelid" WHERE t."relname" = 'detail_change' AND c."conname" = 'detail_change_kind_check'`;

        // Up, on a Chat that holds an Item and a person: every kind goes in.
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            await client.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, 'item', NULL, $2, NULL)`, [
                chat.id,
                JSON.stringify({ name: 'the brass key', holder: '{user}', how: 'found', end: null }),
            ]);
            await client.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, 'person', NULL, $2, NULL)`, [
                chat.id,
                JSON.stringify({ name: 'Bertram', who: 'innkeeper of the Grey Stag' }),
            ]);
            await client.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, 'loose_end', NULL, $2, NULL)`, [
                chat.id,
                looseValue(KEY),
            ]);
            const check: Array<{ definition: string }> = (await client.query(constraint)).rows;
            expect(check[0].definition).toContain("'loose_end'");
            expect(check[0].definition).toContain("'person'");
            expect(check[0].definition).toContain("'item'");
        } finally {
            await client.end();
        }

        // MessageRevision, QuietMessage, StoryCompany and BondStretch follow LooseEnds, so they come down first, in that order.
        const dataSource = createDataSource(t.databaseUrl);
        await dataSource.initialize();
        try {
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            const again = new pg.Client({ connectionString: t.databaseUrl });
            await again.connect();
            try {
                const check: Array<{ definition: string }> = (await again.query(constraint)).rows;
                expect(check[0].definition).not.toContain("'loose_end'");
                expect(check[0].definition).toContain("'person'");
                const left: Array<{ kind: string }> = (await again.query(`SELECT "kind" FROM "detail_change" WHERE "chat_id" = $1 ORDER BY "id"`, [chat.id])).rows;
                expect(left.map((row) => row.kind)).toEqual(['item', 'person']);
                await expect(again.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, 'loose_end', NULL, '{}', NULL)`, [chat.id])).rejects.toThrow();
            } finally {
                await again.end();
            }
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual([
                'LooseEnds1764750000000',
                'BondStretch1764760000000',
                'StoryCompany1764770000000',
                'QuietMessage1764780000000',
                'MessageRevision1764790000000',
                'ExpressionFrames1764800000000',
                'StageWeather1764810000000',
                'Introductions1764820000000',
                'IntroducedAs1764830000000',
                'Signature1764840000000',
                'PaintedRooms1764850000000',
                'PlacesInside1764860000000',
                'PaintedMap1764870000000',
            ]);
        } finally {
            await dataSource.destroy();
        }
    });
});
