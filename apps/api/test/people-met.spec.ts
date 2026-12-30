import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import pg from 'pg';

import { DetailKind } from '../src/model/ledger/entities/detail-change.entity.js';
import {
    applyPeople,
    ChatPerson,
    currentPeople,
    judgePeopleSection,
    PEOPLE_EXTRA_TOKENS,
    PEOPLE_IN_PROMPT,
    PEOPLE_MAX,
    PEOPLE_PER_TURN,
    PEOPLE_SHAPE,
    peopleBlock,
    peopleState,
    personKey,
    personValue,
    readJudgedPeople,
    readJudgedPeopleFrom,
    removedPersonValue,
    userPersonChange,
    withPeopleJudge,
} from '../src/manager/chat/details/people.js';
import { judgeFactsSection } from '../src/manager/chat/details/facts.js';
import { judgeConditionsSection, withConditionsJudge } from '../src/manager/chat/details/conditions.js';
import { ChatItem, ITEMS_SHAPE, judgeItemsSection, withItemsJudge } from '../src/manager/chat/details/items.js';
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
 * People met (.scratch/people-met/spec.md): the named people a Chat's story made up who are not in
 * the cast, each with one line on who they are. The Judge gives the changes, the code decides; the
 * Narrator reads them after the Items; the user edits them in the People met sheet.
 *
 * The Chat response's `people` field and the Narrator's block wait on chat.service.ts and
 * turn/prompt.ts, the owner's work in progress: until they carry people, the Chat is read here
 * through the next Judge call's `# People met` section, which the same change wires.
 */

const judgePerson = (person: Partial<ChatPerson> & { name: string }, messageId = 7) => ({
    kind: DetailKind.Person,
    value: personValue({ who: '', ...person }),
    messageId,
});
const userPerson = (person: Partial<ChatPerson> & { name: string }) => ({ ...judgePerson(person), messageId: null });

const BERTRAM: ChatPerson = { name: 'Bertram', who: 'innkeeper of the Grey Stag in Velmar; lent {user} a horse' };
const VELL: ChatPerson = { name: 'Captain Vell', who: 'guard captain at the north gate' };
const CONTEXT = { identityName: 'Petch', cast: ['Nara', 'Tavri'] };

describe('People met: what stands (pure)', () => {
    it('keeps the newest record of each, matched loosely, in the order first recorded, with whose each is', () => {
        const state = peopleState([
            judgePerson({ name: 'Bertram', who: 'innkeeper of the Grey Stag in Velmar' }),
            judgePerson({ name: 'Captain Vell', who: 'a guard' }),
            judgePerson({ name: 'captain vell', who: 'guard captain at the north gate' }, 9),
            userPerson({ name: 'BERTRAM!', who: 'innkeeper of the Grey Stag; shut the taproom' }),
            { kind: DetailKind.Fact, value: 'Not a person: no', messageId: 7 },
            { kind: DetailKind.Person, value: 'not json', messageId: 7 },
        ]);
        expect(state.people).toEqual([
            { name: 'Bertram', who: 'innkeeper of the Grey Stag; shut the taproom', byUser: true },
            { name: 'Captain Vell', who: 'guard captain at the north gate', byUser: false },
        ]);
        expect(state.clearedByUser).toEqual([]);
        expect(currentPeople([{ kind: DetailKind.Person, value: 'not json', messageId: 7 }])).toEqual([]);
    });

    it('remembers one the user deleted until something records them again, and matches titles aside', () => {
        const deleted = peopleState([judgePerson({ name: 'The ferryman Seth', who: 'rows the Millbrook crossing' }), { kind: DetailKind.Person, value: removedPersonValue('the ferryman Seth'), messageId: null }]);
        expect(deleted.people).toEqual([]);
        expect(deleted.clearedByUser).toEqual([personKey('the ferryman Seth')]);
        const again = peopleState([{ kind: DetailKind.Person, value: removedPersonValue('the ferryman Seth'), messageId: null }, judgePerson({ name: 'Ferryman Seth', who: 'rows the Millbrook crossing' })]);
        expect(again.clearedByUser).toEqual([]);
        expect(again.people).toHaveLength(1);
        expect(personKey('Old  Bertram!')).toBe('bertram');
        expect(personKey('the ferryman Seth')).toBe(personKey('Ferryman Seth'));
        expect(personKey('The Grey Stag')).toBe('grey stag');
    });
});

describe('People met: what the Judge is asked, and how its answer is read (pure)', () => {
    it('reads the answer loosely', () => {
        expect(readJudgedPeople([{ name: ' Bertram ', who: ' innkeeper ' }, { name: '' }, 'x', { who: 'no name' }])).toEqual([
            { name: 'Bertram', who: 'innkeeper' },
        ]);
        expect(readJudgedPeople(null)).toEqual([]);
        expect(readJudgedPeopleFrom('Sure: {"bond_changes":[],"people":[{"name":"Bertram","who":"innkeeper"}]}')).toEqual([{ name: 'Bertram', who: 'innkeeper' }]);
        expect(readJudgedPeopleFrom('no json')).toEqual([]);
        expect(readJudgedPeopleFrom('{"people": oops}')).toEqual([]);
    });

    it('lists the people, the user as "user", then the rule', () => {
        const section = judgePeopleSection([BERTRAM, VELL]);
        expect(section.startsWith(`# People met\n- Bertram: innkeeper of the Grey Stag in Velmar; lent user a horse\n- Captain Vell: guard captain at the north gate\nPeople met rule:`)).toBe(true);
        expect(section).toContain('"people": [{"name": "...", "who": "..."}]');
        expect(section).toContain('Never a person only imagined');
        expect(section).toContain(`at most ${PEOPLE_PER_TURN} a turn`);
        expect(judgePeopleSection([])).toMatch(/^# People met\n\(none yet\)\nPeople met rule:/);
    });

    it('stops the Facts rule at names of places and things, so a person outside the cast goes to People met', () => {
        expect(judgeFactsSection([])).toContain('a date, a name of a place or thing, or who is related or married to whom');
        expect(judgeFactsSection([])).not.toContain('a date, a name, or who is related');
    });

    it('names the field in the system message on every call, so it stays byte for byte the same; the section goes after the Items', () => {
        const input = { ...JUDGE_FIXTURE_INPUTS[0], factsSection: judgeFactsSection([]) };
        const plain = buildJudgePrompt(input);
        const items = withItemsJudge(plain, judgeItemsSection([]));
        const none = withPeopleJudge(items, judgePeopleSection([]));
        const some = withPeopleJudge(items, judgePeopleSection([BERTRAM, VELL]));
        // Byte-identical system message whatever the people, so the prompt cache holds.
        expect(some.messages[0].content).toBe(none.messages[0].content);
        expect(none.messages[0].content).toBe(items.messages[0].content.replace(/\}\nEmpty arrays when nothing changed\.$/, `,\n ${PEOPLE_SHAPE}}\nEmpty arrays when nothing changed.`));
        expect(none.messages[0].content).toContain(`"items":[{"item":"...","holder":"...","how":"...","end":null}],\n ${PEOPLE_SHAPE}}`);
        // What changes is in the closing user message, after the Items section.
        expect(some.messages[1].content).toBe(`${items.messages[1].content}\n\n${judgePeopleSection([BERTRAM, VELL])}`);
        expect(some.maxTokens).toBe(items.maxTokens + PEOPLE_EXTRA_TOKENS);

        // With a Roll offer, Expressions, Conditions and made-up events: still one system message per kind of call.
        const offering = withPeopleJudge(withItemsJudge(buildJudgePrompt({ ...input, rollOfferSection: judgeRollOfferSection([]) }), judgeItemsSection([])), judgePeopleSection([BERTRAM]));
        expect(offering.messages[0].content).toBe(none.messages[0].content);
        expect(offering.messages[1].content.endsWith(`\n\n${judgePeopleSection([BERTRAM])}`)).toBe(true);
        const parts = [{ kind: 'speech' as const, characterId: 1, speakerName: 'Mira', text: 'Better.' }];
        const tagged = withPeopleJudge(withItemsJudge(buildJudgePrompt({ ...input, expressionParts: parts }), judgeItemsSection([])), judgePeopleSection([]));
        expect(tagged.messages[0].content).toContain(`"roll_offer":null,\n ${ITEMS_SHAPE},\n ${PEOPLE_SHAPE}}`);
        const events = withAiEvents(withConditionsJudge(withPeopleJudge(items, judgePeopleSection([BERTRAM])), judgeConditionsSection([], [], 'Petch', [])), { on: true, offered: true });
        expect(events.messages[0].content).toContain(`,\n ${ITEMS_SHAPE},\n ${PEOPLE_SHAPE},\n "conditions":[{"who":"...","condition":"..."}],\n "new_event":null}`);
        expect(events.messages[0].content).toBe(withAiEvents(withConditionsJudge(withPeopleJudge(items, judgePeopleSection([])), judgeConditionsSection([], [], 'Petch', [])), { on: true, offered: false }).messages[0].content);
    });

    it('leaves the golden fixture as it was: buildJudgePrompt alone sends what it did', () => {
        const recorded = JSON.parse(
            readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/judge/prompts-before-expressions.json'), 'utf8'),
        ) as unknown[];
        expect(JUDGE_FIXTURE_INPUTS.map((input) => buildJudgePrompt(input))).toEqual(recorded);
        for (const input of JUDGE_FIXTURE_INPUTS) expect(buildJudgePrompt(input).messages[0].content).not.toContain('"people"');
    });
});

describe('People met: what the code takes from the Judge (pure)', () => {
    const apply = (judged: Parameters<typeof applyPeople>[1], extra: Partial<Parameters<typeof applyPeople>[0]> = {}) =>
        applyPeople({ current: [BERTRAM, VELL], ...CONTEXT, ...extra }, judged);
    const value = (person: ChatPerson) => ({ kind: DetailKind.Person, characterId: null, value: personValue(person) });

    it('takes a new person and a changed line, writing the user as {user} by any name', () => {
        const { changes, rejected } = apply([
            { name: ' the ferryman Seth ', who: 'Ferryman of the Millbrook crossing; knows Petch by name.' },
            { name: 'Captain Vell', who: 'guard captain at the north gate; waved the user through' },
            { name: 'Bertram', who: 'innkeeper of the Grey Stag in Velmar; lent {user} a horse, then asked for news of the road' },
        ]);
        expect(rejected).toEqual([]);
        expect(changes).toEqual([
            value({ name: 'the ferryman Seth', who: 'Ferryman of the Millbrook crossing; knows {user} by name' }),
            value({ ...VELL, who: 'guard captain at the north gate; waved {user} through' }),
            value({ ...BERTRAM, who: 'innkeeper of the Grey Stag in Velmar; lent {user} a horse, then asked for news of the road' }),
        ]);
    });

    it('drops the same line again, a cast name, the user and a name the author\'s Lore gives', () => {
        const { changes, rejected } = apply([
            { name: 'Bertram', who: 'innkeeper of the Grey Stag in Velmar; lent {user} a horse' },
            { name: 'Nara', who: 'a trader' },
            { name: 'Petch', who: 'the user' },
            { name: 'the user', who: 'whoever they are' },
            { name: 'the Hermit of Dun Fold', who: 'lives on the moor' },
        ], { loreNames: ['The Hermit of Dun Fold'] });
        expect(changes).toEqual([]);
        expect(rejected).toEqual([
            'Person "Bertram": unchanged',
            'Person "Nara": a Character of the cast',
            'Person "Petch": the user',
            'Person "the user": the user',
            'Person "the Hermit of Dun Fold": the author\'s Lore names them',
        ]);
    });

    it('holds to the caps: so many a turn, and so many listed', () => {
        const many = Array.from({ length: PEOPLE_PER_TURN + 1 }, (_, i) => ({ name: `Person ${i}`, who: 'met at the market' }));
        const turn = apply(many);
        expect(turn.changes).toHaveLength(PEOPLE_PER_TURN);
        expect(turn.rejected).toEqual([`Person "Person ${PEOPLE_PER_TURN}": more than ${PEOPLE_PER_TURN} in one turn`]);
        const full = Array.from({ length: PEOPLE_MAX }, (_, i): ChatPerson => ({ name: `Person ${i}`, who: 'met at the market' }));
        const capped = applyPeople({ current: full, ...CONTEXT }, [
            { name: 'Person 3', who: 'left the market' },
            { name: 'One more', who: 'met at the market' },
        ]);
        // A change to a listed one is always taken; a new one past the cap is dropped.
        expect(capped.changes.map((change) => JSON.parse(change.value).name)).toEqual(['Person 3']);
        expect(capped.rejected).toEqual([`Person "One more": ${PEOPLE_MAX} are listed already`]);
        const second = apply([
            { name: 'Bertram', who: 'first change' },
            { name: 'bertram', who: 'a second change' },
        ]);
        expect(second.rejected).toEqual(['Person "Bertram": a second change in one turn']);
    });

    it('keeps a person the user deleted deleted, unless the user\'s own words name them', () => {
        const cleared = [personKey('Seth')];
        const judged = [{ name: 'Seth', who: 'ferryman of the Millbrook crossing' }];
        expect(apply(judged, { clearedByUser: cleared, userText: 'What is that?' }).rejected).toEqual([
            'Person "Seth": the user deleted them, and their words do not name them',
        ]);
        expect(apply(judged, { clearedByUser: cleared, userText: 'Is Seth still out there?' }).changes).toHaveLength(1);
    });

    it('trims a name and a line to their lengths', () => {
        const { changes } = apply([{ name: `${'x'.repeat(70)}`, who: `${'y'.repeat(130)}` }]);
        expect(changes).toHaveLength(1);
        const stored = JSON.parse(changes[0].value) as { name: string; who: string };
        expect(stored.name).toHaveLength(60);
        expect(stored.who).toHaveLength(120);
    });
});

describe("People met: what the Narrator reads (pure)", () => {
    it('lists each person with {user} as the worn name, then one sentence; nothing with no people', () => {
        expect(peopleBlock([], 'Petch')).toBeNull();
        expect(peopleBlock(null, 'Petch')).toBeNull();
        expect(peopleBlock([BERTRAM, VELL], 'Petch')).toBe(
            [
                '# People met (named people the story made up, who are not in the cast; where the Story so far or an earlier reply says otherwise, these win)',
                '- Captain Vell: guard captain at the north gate',
                '- Bertram: innkeeper of the Grey Stag in Velmar; lent Petch a horse',
                'Keep each name and role as listed; a person not listed may still be made up.',
            ].join('\n'),
        );
    });

    it('reads at most so many lines, whoever the latest exchange names first, then the most recently added', () => {
        const people = Array.from({ length: PEOPLE_IN_PROMPT + 5 }, (_, i): ChatPerson => ({ name: `Person ${i}`, who: 'met at the market' }));
        // Without the latest exchange: the most recently added first.
        const plain = peopleBlock(people, 'Petch')!.split('\n').slice(1, -1);
        expect(plain).toHaveLength(PEOPLE_IN_PROMPT);
        expect(plain[0]).toBe('- Person 24: met at the market');
        // Whoever the latest exchange names goes first, in the order first recorded, then the most recently added of the rest.
        const named = peopleBlock(people, 'Petch', 'Person 3 walks in, and Person 1 with him.')!.split('\n').slice(1, -1);
        expect(named[0]).toBe('- Person 1: met at the market');
        expect(named[1]).toBe('- Person 3: met at the market');
        expect(named[2]).toBe('- Person 24: met at the market');
        expect(named).toHaveLength(PEOPLE_IN_PROMPT);
    });

    it('rides the built turn prompt right after the Items, and sends nothing with none', () => {
        const history: PromptHistoryMessage[] = [
            { role: 'user', text: 'Well?' },
            { role: 'assistant', text: '@Nara: The innkeeper nods.' },
        ];
        const items: ChatItem[] = [{ name: 'a copper coin', holder: '{user}', how: 'found on the road', end: null }];
        const promptOf = (people: ChatPerson[] | null | undefined) =>
            buildTurnPrompt(turnInput(history, { items, people })).messages.map((message) => message.content).join('\n');
        const withPeople = promptOf([BERTRAM]);
        expect(withPeople).toContain('# Items');
        expect(withPeople).toContain('# People met');
        expect(withPeople.indexOf('# People met')).toBeGreaterThan(withPeople.indexOf('# Items'));
        expect(withPeople).toContain('- Bertram: innkeeper of the Grey Stag in Velmar; lent Petch a horse');
        // None, null or left out sends no block.
        expect(promptOf([])).not.toContain('# People met');
        expect(promptOf(null)).not.toContain('# People met');
        expect(promptOf(undefined)).not.toContain('# People met');
    });
});

describe("People met: the user's own change (pure)", () => {
    const current = [BERTRAM, VELL];

    it('adds, changes and deletes, a listed name keeping its wording', () => {
        expect(userPersonChange(current, { name: ' A herbalist. ', who: 'herbalist by the north gate' }, CONTEXT)).toEqual({
            value: personValue({ name: 'A herbalist', who: 'herbalist by the north gate' }),
        });
        expect(userPersonChange(current, { name: 'bertram', who: 'Innkeeper of the Grey Stag; shut the taproom.' }, CONTEXT)).toEqual({
            value: personValue({ name: 'Bertram', who: 'Innkeeper of the Grey Stag; shut the taproom' }),
        });
        expect(userPersonChange(current, { name: 'captain vell', remove: true }, CONTEXT)).toEqual({ value: removedPersonValue('Captain Vell') });
        expect(userPersonChange(current, { name: 'Marta', who: 'the user pays her a visit' }, CONTEXT)).toEqual({
            value: personValue({ name: 'Marta', who: '{user} pays her a visit' }),
        });
    });

    it('writes nothing for what is already so, and refuses no name, a cast or user name, or one past the cap', () => {
        expect(userPersonChange(current, { name: 'Bertram', who: 'innkeeper of the Grey Stag in Velmar; lent {user} a horse' }, CONTEXT)).toBe('unchanged');
        expect(userPersonChange(current, { name: 'a stranger', remove: true }, CONTEXT)).toBe('unchanged');
        expect(userPersonChange(current, { name: ' ?! ' }, CONTEXT)).toBe('no-name');
        expect(userPersonChange(current, { name: 'Nara', who: 'a trader' }, CONTEXT)).toBe('cast');
        expect(userPersonChange(current, { name: 'Old Nara', who: 'a trader' }, CONTEXT)).toBe('cast');
        expect(userPersonChange(current, { name: 'Petch', who: 'me' }, CONTEXT)).toBe('cast');
        const full = Array.from({ length: PEOPLE_MAX }, (_, i): ChatPerson => ({ name: `Person ${i}`, who: 'met at the market' }));
        expect(userPersonChange(full, { name: 'One more', who: 'met at the market' }, CONTEXT)).toBe('full');
        // A change to a listed one is always taken.
        expect(userPersonChange(full, { name: 'Person 1', who: 'left the market' }, CONTEXT)).not.toBe('full');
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

describe('People met: the Story so far trigger', () => {
    it('reserves room for the people as it does for the Items', () => {
        const long: PromptHistoryMessage[] = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', text: 'word '.repeat(200) }));
        const people = Array.from({ length: PEOPLE_IN_PROMPT }, (_, i): ChatPerson => ({ name: `A person of some name ${i}`, who: 'innkeeper of the Grey Stag in Velmar; lent the user a horse at the market' }));
        const { history: _history, userText: _userText, ...layers } = turnInput([]);
        // The people ride the layers once chat.service.ts passes them (Owner WIP); the cast only keeps the types honest until then.
        expect(storySoFarCoverage({ ...layers, people } as typeof layers, long, 12_000)).toBeGreaterThan(storySoFarCoverage(layers, long, 12_000) ?? 0);
    });
});

const NO_OPS = '{"operations":[]}';
const judged = (extra: Record<string, unknown> = {}) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, ...extra });

interface ChatBody {
    messages: Array<{ id: number; kind: string; judge?: { status: string }; memory?: { status: string } }>;
    people: Array<{ name: string; who: string; byUser: boolean }>;
}

describe('People met through the API (HTTP)', () => {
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

    const setPerson = (storyId: number, chatId: number, body: Record<string, unknown>, status = 200) =>
        t.http.put(`/api/stories/${storyId}/chats/${chatId}/people`).send(body).expect(status);

    /** The last Judge call's closing user message, where the people as they stand are read. */
    const judgedPeople = () => t.gateway.textCalls('judge').at(-1)!.messages.at(-1)!.content;

    it("records the Judge's people, and the next Judge reads them after the Items; Regenerate takes them back", async () => {
        const { storyId, chatId } = await createChat();
        // The first judgement is asked with "(none yet)" and the shape already on its system message.
        await play(
            storyId,
            chatId,
            '@Nara: The innkeeper serves us.',
            judged({ people: [{ name: 'Bertram', who: 'innkeeper of the Grey Stag; poured the user a cup' }] }),
            'I ask for a room.',
        );
        const firstJudge = t.gateway.textCalls('judge').at(-1)!;
        expect(firstJudge.messages[0].content).toContain(PEOPLE_SHAPE);
        expect(firstJudge.messages.at(-1)!.content).toContain('# People met\n(none yet)\nPeople met rule:');

        // The next judgement sees them listed, with the same system message, after the Items and before the Conditions.
        await play(
            storyId,
            chatId,
            '@Nara: He knows you.',
            judged({ people: [{ name: 'Bertram', who: 'innkeeper of the Grey Stag; poured the user a cup, then shut the taproom' }] }),
            'I thank him.',
        );
        const section = judgedPeople();
        const secondJudge = t.gateway.textCalls('judge').at(-1)!;
        expect(secondJudge.messages[0].content).toBe(firstJudge.messages[0].content);
        expect(section).toContain('# People met\n- Bertram: innkeeper of the Grey Stag; poured user a cup\nPeople met rule:');
        expect(section.indexOf('# People met')).toBeGreaterThan(section.indexOf('# Items'));
        expect(section.indexOf('Conditions rule:')).toBeGreaterThan(section.indexOf('# People met'));

        // Regenerate the reply whose Judge changed the line: its change goes with it.
        const last = (await settled(storyId, chatId)).messages.at(-1)!;
        await regenerate(storyId, chatId, last.id, '@Nara: Hm.', judged());
        await play(storyId, chatId, '@Nara: Rooms?', judged(), 'I ask again.');
        expect(judgedPeople()).toContain('# People met\n- Bertram: innkeeper of the Grey Stag; poured user a cup\nPeople met rule:');
        expect(t.gateway.textCalls('judge').at(-1)!.messages[0].content).toBe(firstJudge.messages[0].content);
    });

    it('lets the user add, change and delete a person; their records survive a rewind and a deleted one stays deleted', async () => {
        const { storyId, chatId } = await createChat();
        const played = await play(storyId, chatId, '@Nara: The ferryman waits.', judged({ people: [{ name: 'Seth', who: 'ferryman of the Millbrook crossing' }] }));
        // Writing what is there writes nothing; give him a new line, and add one more.
        await setPerson(storyId, chatId, { name: 'Seth', who: 'ferryman of the Millbrook crossing' });
        await setPerson(storyId, chatId, { name: 'seth', who: 'ferryman of the Millbrook crossing; owed the user a coin' });
        await setPerson(storyId, chatId, { name: 'Marta', who: 'herbalist by the north gate' });

        // Regenerate the reply whose Judge recorded Seth: the user's own records stay.
        await regenerate(storyId, chatId, played.messages.at(-1)!.id, '@Nara: Hm.', judged());
        await play(storyId, chatId, '@Nara: Who else?', judged(), 'I look around.');
        expect(judgedPeople()).toContain('- Seth: ferryman of the Millbrook crossing; owed user a coin');
        expect(judgedPeople()).toContain('- Marta: herbalist by the north gate');

        // Deleted, they stay deleted until the user's own words name them.
        await setPerson(storyId, chatId, { name: 'Seth', remove: true });
        await play(storyId, chatId, '@Nara: The ferryman grins.', judged({ people: [{ name: 'Seth', who: 'ferryman of the Millbrook crossing' }] }));
        expect(judgedPeople()).toContain('# People met\n- Marta: herbalist by the north gate');
        expect(judgedPeople()).not.toContain('Seth');
        // The user's own words name him: the record comes back with this reply, and the next Judge reads it.
        await play(storyId, chatId, '@Nara: Seth takes the coin.', judged({ people: [{ name: 'Seth', who: 'ferryman of the Millbrook crossing' }] }), 'I pay Seth the coin.');
        await play(storyId, chatId, '@Nara: Done.', judged(), 'I wait.');
        expect(judgedPeople()).toContain('- Seth: ferryman of the Millbrook crossing');
    });

    it('a Branch carries the people met; Reset clears them', async () => {
        const { storyId, chatId } = await createChat();
        const first = await play(storyId, chatId, '@Nara: The innkeeper serves us.', judged({ people: [{ name: 'Bertram', who: 'innkeeper of the Grey Stag' }] }));
        await play(storyId, chatId, '@Nara: And the guard.', judged({ people: [{ name: 'Captain Vell', who: 'guard captain at the north gate' }] }));
        await setPerson(storyId, chatId, { name: 'Marta', who: 'herbalist by the north gate' });
        const { body: branch } = await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages/${first.messages.at(-1)!.id}/branch`).expect(201);
        // The branch kept every record up to its Message, the user's own with no Message included.
        await play(storyId, branch.id as number, '@Nara: Who is here?', judged(), 'I look around.');
        const branched = judgedPeople();
        expect(branched).toContain('- Bertram: innkeeper of the Grey Stag');
        expect(branched).toContain('- Marta: herbalist by the north gate');
        expect(branched).not.toContain('Captain Vell');

        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/reset`).expect(200);
        await play(storyId, chatId, '@Nara: A quiet day.', judged(), 'I sit down.');
        expect(judgedPeople()).toContain('# People met\n(none yet)');
    });

    it('refuses no name, a full Chat, a cast or user name, and a Chat that is not there', async () => {
        const { storyId, chatId } = await createChat();
        expect((await setPerson(storyId, chatId, { name: ' ?! ' }, 422)).body.error.code).toBe('422.004.144');
        expect((await setPerson(storyId, chatId, { name: 'Nara', who: 'a trader' }, 422)).body.error.code).toBe('422.004.146');
        expect((await setPerson(storyId, chatId, { name: 'Petch', who: 'me' }, 422)).body.error.code).toBe('422.004.146');
        await setPerson(storyId, chatId, { name: `x`.repeat(61), who: 'met' }, 400);
        // Deleting one that is not there writes nothing.
        await setPerson(storyId, chatId, { name: 'a stranger', remove: true });
        for (let i = 0; i < PEOPLE_MAX; i++) await setPerson(storyId, chatId, { name: `Person ${i}`, who: 'met at the market' });
        expect((await setPerson(storyId, chatId, { name: 'One more', who: 'met at the market' }, 422)).body.error.code).toBe('422.004.145');
        // A change to a listed one is always taken.
        await setPerson(storyId, chatId, { name: 'Person 3', who: 'left the market' });
        await t.http.put(`/api/stories/${storyId}/chats/999999/people`).send({ name: 'a' }).expect(404);
    });

    it('answers the people in the Chat response, in the order first recorded, with whose each is', async () => {
        const { storyId, chatId } = await createChat();
        expect((await settled(storyId, chatId)).people).toEqual([]);
        await play(storyId, chatId, '@Nara: The innkeeper serves us.', judged({ people: [{ name: 'Bertram', who: 'innkeeper of the Grey Stag; poured the user a cup' }] }));
        await setPerson(storyId, chatId, { name: 'Marta', who: 'herbalist by the north gate' });
        expect((await settled(storyId, chatId)).people).toEqual([
            { name: 'Bertram', who: 'innkeeper of the Grey Stag; poured {user} a cup', byUser: false },
            { name: 'Marta', who: 'herbalist by the north gate', byUser: true },
        ]);
    });
});

describe('People met: the migration', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    it('adds person to the kind check beside the kinds there already, and undoes cleanly', async () => {
        const created = await t.http.post('/api/stories').send({ title: 'The Market' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A summer market.', opening: '@Nara: Peaches?' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Petch', description: 'A trader.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Short.' }).expect(201);
        const chat = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as { id: number };
        const constraint = `SELECT pg_get_constraintdef(c."oid") AS "definition" FROM pg_constraint c JOIN pg_class t ON t."oid" = c."conrelid" WHERE t."relname" = 'detail_change' AND c."conname" = 'detail_change_kind_check'`;

        // Up, on a Chat that holds an Item: both kinds go in.
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            await client.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, 'item', NULL, $2, NULL)`, [
                chat.id,
                JSON.stringify({ name: 'the brass key', holder: '{user}', how: 'found', end: null }),
            ]);
            await client.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, 'person', NULL, $2, NULL)`, [
                chat.id,
                personValue({ name: 'Bertram', who: 'innkeeper of the Grey Stag' }),
            ]);
            const check: Array<{ definition: string }> = (await client.query(constraint)).rows;
            expect(check[0].definition).toContain("'person'");
            expect(check[0].definition).toContain("'item'");
        } finally {
            await client.end();
        }

        // Down on the same Chat: the person records go, the Items stay, and person is refused again. Up once more.
        // MessageRevision, QuietMessage, StoryCompany, BondStretch and LooseEnds follow PeopleMet, so they come down first, in that order.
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
            await dataSource.undoLastMigration({ transaction: 'all' });
            const again = new pg.Client({ connectionString: t.databaseUrl });
            await again.connect();
            try {
                const check: Array<{ definition: string }> = (await again.query(constraint)).rows;
                expect(check[0].definition).not.toContain("'person'");
                expect(check[0].definition).toContain("'item'");
                const left: Array<{ kind: string }> = (await again.query(`SELECT "kind" FROM "detail_change" WHERE "chat_id" = $1 ORDER BY "id"`, [chat.id])).rows;
                expect(left.map((row) => row.kind)).toEqual(['item']);
                await expect(again.query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id") VALUES ($1, 'person', NULL, '{}', NULL)`, [chat.id])).rejects.toThrow();
            } finally {
                await again.end();
            }
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual([
                'PeopleMet1764740000000',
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
