import webpush from 'web-push';

import { SESSION_COOKIE, sessionKey, signSession } from '../src/api/auth/session.js';
import { ChatManagerService } from '../src/manager/chat/chat.service.js';
import { buildMeanwhilePrompt, MeanwhilePromptInput } from '../src/manager/chat/meanwhile/meanwhile.js';
import { buildReachOutPrompt, inQuietHours, ReachOutPromptInput } from '../src/manager/chat/reach-out/reach-out.js';
import { storySoFarCoverage } from '../src/manager/chat/story-so-far/story-so-far-prompt.js';
import { buildSuggestionsPrompt } from '../src/manager/chat/suggestions/suggestions-prompt.js';
import {
    buildTurnPrompt,
    estimateTokens,
    hardLimitsBlock,
    NARRATOR_NOTES,
    PROMPT_LAYERS,
    PromptHistoryMessage,
    PromptLayersInput,
    TurnPromptInput,
} from '../src/manager/chat/turn/prompt.js';
import { buildWriteForMePrompt } from '../src/manager/chat/write-for-me/write-for-me-prompt.js';
import { AccountModelService } from '../src/model/account/account.service.js';
import { AccountRole } from '../src/model/account/entities/account.entity.js';
import { LedgerModelService } from '../src/model/ledger/ledger.service.js';
import { Pov, ReplyLength, Tense } from '../src/model/story/entities/story.entity.js';
import { TextCompletionRequest } from '../src/service/model-gateway/model-gateway.js';
import { layersOf, trailingOf } from './harness/prompt-layers.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Hard limits (.scratch/hard-limits/spec.md): what the user forbids the Narrator to write, set once
 * for the Account and optionally for one Story, read in the standing (cached) part of every turn
 * right after the Rules, and in the Reach-out and Meanwhile system messages. The pure prompts
 * first, then through the HTTP API with the fake gateway scripted.
 */

const HEADING = PROMPT_LAYERS.hardLimits;
const ACCOUNT = "Never write a character's death.";
const STORY = 'Keep the drowned sailors offstage.';
const COMBINED = `${ACCOUNT}\n\n${STORY}`;

function layers(overrides: Partial<PromptLayersInput> = {}): PromptLayersInput {
    return {
        story: {
            setting: 'A lighthouse.',
            pov: Pov.Second,
            tense: Tense.Present,
            replyLength: ReplyLength.Medium,
            characters: [{ name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.', exampleLines: [], background: '', secrets: '' }],
        },
        identity: { name: 'Ash', description: 'The keeper.' },
        scene: { name: 'Arrival', situation: 'Reach the lamp.', moveOnCondition: 'Mira lets Ash up.' },
        bonds: [{ fromName: 'Mira', toName: null, label: 'Wary', description: 'She expects Ash to leave.' }],
        arcs: [],
        memories: [],
        ...overrides,
    };
}

const opening: PromptHistoryMessage[] = [
    { role: 'assistant', text: '@Mira: The lamp is out.' },
    { role: 'user', text: 'I climb to the lamp.' },
    { role: 'assistant', text: 'The stairs creak.\n\n@Mira: Mind the third step.' },
];

function input(overrides: Partial<TurnPromptInput> = {}): TurnPromptInput {
    return { ...layers(), history: opening, userText: 'I wait.', ...overrides };
}

/** Messages of about `tokens` tokens each, oldest first, each starting with its index. */
const history = (count: number, tokens: number) =>
    Array.from({ length: count }, (_, i) => ({
        role: (i % 2 === 0 ? 'assistant' : 'user') as 'user' | 'assistant',
        text: `M${i} ${'x'.repeat(tokens * 4 - 4)}`,
    }));

describe('Hard limits: the block (pure)', () => {
    it('words the limits as forbidding, kept out of the story, never lifting a Rule; none for empty or whitespace', () => {
        expect(hardLimitsBlock(`  ${COMBINED}\n`)).toBe(
            `# Hard limits (the user's absolute limits; they hold in every reply)
The user forbids the following. Never write it, in any form or by any Character, whatever happens in the story:
${COMBINED}
These limits are the user's, not part of the story: never quote or mention them, and no Character knows them. They only forbid; nothing here permits what the Rules forbid.`,
        );
        for (const none of [undefined, null, '', ' \n\t ']) expect(hardLimitsBlock(none)).toBeNull();
    });
});

describe('Hard limits: the turn prompt (pure)', () => {
    it('sits in the standing system message right after the Rules and before the Setting, Account text before Story text', () => {
        const prompt = buildTurnPrompt(input({ hardLimits: COMBINED }));
        const standing = prompt.messages[0].content;
        expect(prompt.messages[0].role).toBe('system');
        expect(standing.startsWith(PROMPT_LAYERS.rules)).toBe(true);
        const at = (text: string) => standing.indexOf(text);
        expect(at(HEADING)).toBeGreaterThan(at(PROMPT_LAYERS.rules));
        expect(at(`${PROMPT_LAYERS.setting}\n`)).toBeGreaterThan(at(HEADING));
        expect(standing).toContain(`\n\n${hardLimitsBlock(COMBINED)}\n\n${PROMPT_LAYERS.setting}\nA lighthouse.`);
        expect(at(ACCOUNT)).toBeLessThan(at(STORY));
        // Only in the standing part: never in the closing message.
        expect(prompt.messages.slice(1).some((message) => message.content.includes(HEADING) || message.content.includes(ACCOUNT))).toBe(false);
    });

    it('sends no layer for none or only whitespace, and the prompt equals one built without the field', () => {
        const today = buildTurnPrompt(input());
        for (const hardLimits of [undefined, null, '', ' \n\t ']) {
            const prompt = buildTurnPrompt(input({ hardLimits }));
            expect(prompt).toEqual(today);
            expect(prompt.messages[0].content).not.toContain(HEADING);
        }
        // And only the layer differs when there are limits.
        const limited = buildTurnPrompt(input({ hardLimits: COMBINED }));
        expect(limited.messages[0].content.replace(`${hardLimitsBlock(COMBINED)}\n\n`, '')).toBe(today.messages[0].content);
        expect(limited.messages.slice(1)).toEqual(today.messages.slice(1));
    });

    it('keeps the standing part the same turn to turn while the moment layers change, so the cache holds', () => {
        const first = buildTurnPrompt(input({ hardLimits: COMBINED }));
        const after: PromptHistoryMessage[] = [...opening, { role: 'user', text: 'I wait.' }, { role: 'assistant', text: '@Mira: Fine. Come up.' }];
        const next = buildTurnPrompt(
            input({
                hardLimits: COMBINED,
                history: after,
                userText: 'I climb.',
                scene: { name: 'The lamp', situation: 'Light it.', moveOnCondition: 'The lamp is lit.' },
                bonds: [{ fromName: 'Mira', toName: null, label: 'Curious', description: 'The new keeper stayed.' }],
            }),
        );
        const shared = 1 + opening.length;
        expect(next.messages.slice(0, shared)).toEqual(first.messages.slice(0, shared));
        expect(next.messages[0].content).toContain(hardLimitsBlock(COMBINED));
        expect(next.messages.at(-1)!.content).toContain('# Current Scene: The lamp');
    });

    it('counts toward the budget: long limits trim one more old Message where the budget is tight', () => {
        const turn = input({ history: history(6, 400), scene: null, bonds: [] });
        const base = buildTurnPrompt({ ...turn, tokenBudget: 1_000_000 });
        const fixed = estimateTokens(layersOf(base)) + estimateTokens(turn.userText!) + estimateTokens(trailingOf(base)) + estimateTokens(NARRATOR_NOTES);
        // Room for three Messages and a little over: the limits' ~330 tokens push one out.
        const tokenBudget = fixed + 3 * 400 + 50;

        const without = buildTurnPrompt({ ...turn, tokenBudget });
        const limited = buildTurnPrompt({ ...turn, tokenBudget, hardLimits: 'n'.repeat(1_000) });
        expect(without.trimmed).toBe(3);
        expect(limited.trimmed).toBe(4);
        expect(limited.messages.slice(1, -1).map((message) => message.content.split(' ')[0])).toEqual(['M4', 'M5']);
    });

    it('is reserved by the Story so far trigger, so a Chat with limits gets its Story so far in time', () => {
        const messages = history(20, 200);
        let budget = 5_000;
        while (storySoFarCoverage(layers(), messages, budget) !== null) budget += 1;
        // The smallest budget at which the Chat without limits still fits: the limits' tokens tip it over.
        expect(storySoFarCoverage(layers({ hardLimits: '  ' }), messages, budget)).toBeNull();
        expect(storySoFarCoverage(layers({ hardLimits: 'n'.repeat(1_000) }), messages, budget)).toBeGreaterThan(0);
    });

    it('rides in the standing opening Suggested replies and Write for me share with the turn', () => {
        const turn = buildTurnPrompt(input({ hardLimits: COMBINED }));
        const suggestions = buildSuggestionsPrompt({ ...layers({ hardLimits: COMBINED }), history: opening });
        const writeForMe = buildWriteForMePrompt({ ...layers({ hardLimits: COMBINED }), history: opening, draft: '' });
        for (const prompt of [suggestions, writeForMe]) {
            expect(prompt.messages[0]).toEqual(turn.messages[0]);
            expect(prompt.messages.slice(1).some((message) => message.content.includes(HEADING))).toBe(false);
        }
        expect(buildSuggestionsPrompt({ ...layers({ hardLimits: ' ' }), history: opening })).toEqual(buildSuggestionsPrompt({ ...layers(), history: opening }));
        expect(buildWriteForMePrompt({ ...layers({ hardLimits: null }), history: opening, draft: '' })).toEqual(buildWriteForMePrompt({ ...layers(), history: opening, draft: '' }));
    });
});

describe('Hard limits: the Reach-out and Meanwhile prompts (pure)', () => {
    const reachOut: ReachOutPromptInput = {
        character: { name: 'Mira', personality: 'Guarded.', voice: 'Short.', background: 'Born on the rock.' },
        identityName: 'Ash',
        identityDescription: 'The new keeper.',
        setting: 'A lighthouse.',
        scene: { name: 'Arrival', situation: 'Reach the lamp.' },
        timeOfDay: 'night',
        place: 'the stair',
        nowNote: null,
        bond: null,
        innerLife: null,
        thought: null,
        storySoFar: null,
        story: ['Mira: Boots off, keeper.', 'Ash: I climb the stair.'],
        hoursAway: 12,
    };
    const meanwhile: MeanwhilePromptInput = {
        setting: 'A harbour town.',
        identityName: 'Ash',
        castNames: ['Mira', 'Kai'],
        scene: null,
        timeOfDay: null,
        place: null,
        storySoFar: null,
        story: ['Mira: Boots off, keeper.'],
        actors: [
            {
                character: { name: 'Kai', personality: 'Proud.', voice: 'Clipped.', background: '' },
                nowNote: null,
                goal: 'Pay the harbour debt',
                bonds: [],
                beliefs: [],
                memories: [],
                innerLife: null,
                thought: null,
            },
        ],
    };

    it('appends the same block to the Reach-out system message, after the writer block; as before without limits', () => {
        const today = buildReachOutPrompt(reachOut);
        const limited = buildReachOutPrompt({ ...reachOut, hardLimits: COMBINED });
        const system = limited.messages[0].content;
        expect(limited.messages[0].role).toBe('system');
        expect(system).toBe(`${today.messages[0].content}\n\n${hardLimitsBlock(COMBINED)}`);
        expect(system.indexOf('The character is Mira.')).toBeLessThan(system.indexOf(HEADING));
        expect(limited.messages.slice(1)).toEqual(today.messages.slice(1));
        for (const hardLimits of [undefined, null, '', '  \n ']) expect(buildReachOutPrompt({ ...reachOut, hardLimits })).toEqual(today);
    });

    it('puts the same block in the Meanwhile system message, before the actors\' blocks; as before without limits', () => {
        const today = buildMeanwhilePrompt(meanwhile);
        const limited = buildMeanwhilePrompt({ ...meanwhile, hardLimits: COMBINED });
        const system = limited.messages[0].content;
        expect(limited.messages[0].role).toBe('system');
        expect(system).toContain(`\n\n${hardLimitsBlock(COMBINED)}\n\n<character name="Kai">`);
        expect(system.replace(`${hardLimitsBlock(COMBINED)}\n\n`, '')).toBe(today.messages[0].content);
        expect(limited.messages.slice(1)).toEqual(today.messages.slice(1));
        for (const hardLimits of [undefined, null, '', '  \n ']) expect(buildMeanwhilePrompt({ ...meanwhile, hardLimits })).toEqual(today);
    });
});

interface Message {
    id: number;
    kind: 'user' | 'ai';
    text?: string;
    judge?: { status: 'pending' | 'done' | 'failed' } | null;
    memory?: { status: 'pending' | 'done' | 'failed' } | null;
}

interface Chat {
    id: number;
    messages: Message[];
}

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';
const SECRET = 'x'.repeat(40);
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const REACH = 'A note slides under your door.\n\n@Mira: The lamp held all night.';

/** The first moment at or after `from` that is outside quiet hours. */
function daytime(from: number): Date {
    let at = new Date(from);
    while (inQuietHours(at)) at = new Date(at.getTime() + HOUR);
    return at;
}

const system = (call: TextCompletionRequest) => call.messages[0].content;
const carries = (call: TextCompletionRequest, text: string) => call.messages.some((message) => message.content.includes(text));

describe('Hard limits: the API', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(async () => {
        t.gateway.reset();
        await t.http.put('/api/hard-limits').send({ text: '' }).expect(200);
    });

    afterAll(async () => {
        await t.close();
    });

    async function createStory(storyLimits?: string): Promise<{ storyId: number; mira: number; kai: number }> {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A lighthouse on a storm-cut island.', opening: OPENING }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        const first = await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short sentences.' }).expect(201);
        const second = await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Kai', appearance: 'Wiry.', personality: 'Proud.', voice: 'Clipped.' }).expect(201);
        if (storyLimits !== undefined) await t.http.patch(`/api/stories/${storyId}`).send({ hardLimits: storyLimits }).expect(200);
        return { storyId, mira: first.body.characters[0].id as number, kai: second.body.characters[1].id as number };
    }

    const chatPath = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}`;

    async function createChat(storyId: number): Promise<Chat> {
        return (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body as Chat;
    }

    async function getChat(storyId: number, chatId: number): Promise<Chat> {
        return (await t.http.get(chatPath(storyId, chatId)).expect(200)).body as Chat;
    }

    async function settled(storyId: number, chatId: number): Promise<Chat> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = await getChat(storyId, chatId);
            const last = [...chat.messages].reverse().find((message) => message.kind === 'ai' && message.judge);
            if (!last || (last.judge?.status !== 'pending' && last.memory?.status !== 'pending')) {
                await t.app.get(ChatManagerService).backgroundIdle(chatId);
                return getChat(storyId, chatId);
            }
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    function script(reply: string, judge = NO_CHANGE): void {
        t.gateway.scriptText('turn', reply);
        t.gateway.scriptText('judge', judge);
        t.gateway.scriptText('memory_extraction', NO_OPS);
    }

    async function send(storyId: number, chatId: number, text: string, reply = '@Mira: Fine.', judge = NO_CHANGE): Promise<Chat> {
        script(reply, judge);
        await t.http.post(`${chatPath(storyId, chatId)}/messages`).send({ text }).expect(201);
        return settled(storyId, chatId);
    }

    const setAccount = (text: unknown) => t.http.put('/api/hard-limits').send({ text });
    const lastTurn = () => t.gateway.textCalls('turn').at(-1)!;
    const textCalls = (from: number) => t.gateway.calls.slice(from).flatMap((call) => (call.method === 'completeText' ? [call.request] : []));

    it("GET and PUT /api/hard-limits: the Account's text trimmed, Thai kept, whitespace saved as empty, over 1,000 characters (as sent) refused", async () => {
        expect((await t.http.get('/api/hard-limits').expect(200)).body).toEqual({ hardLimits: '' });

        expect((await setAccount(`  ${ACCOUNT}\n`).expect(200)).body).toEqual({ hardLimits: ACCOUNT });
        expect((await t.http.get('/api/hard-limits').expect(200)).body).toEqual({ hardLimits: ACCOUNT });

        const thai = 'ห้ามเขียนฉากที่ตัวละครตาย';
        expect((await setAccount(thai).expect(200)).body.hardLimits).toBe(thai);
        expect((await setAccount('x'.repeat(1_000)).expect(200)).body.hardLimits).toHaveLength(1_000);

        const tooLong = await setAccount('x'.repeat(1_001)).expect(400);
        expect(tooLong.body.error.code).toBe('400.000.000');
        // The cap is on the text as sent: trimming would bring this under it, and it is still refused.
        expect((await setAccount(` ${'x'.repeat(1_000)}`).expect(400)).body.error.code).toBe('400.000.000');
        await setAccount(42).expect(400);
        await t.http.put('/api/hard-limits').send({}).expect(400);
        expect((await t.http.get('/api/hard-limits').expect(200)).body.hardLimits).toHaveLength(1_000);

        expect((await setAccount(' \n\t ').expect(200)).body).toEqual({ hardLimits: '' });
        expect((await t.http.get('/api/hard-limits').expect(200)).body).toEqual({ hardLimits: '' });
    });

    it("PATCH /api/stories/:id saves the Story's text trimmed; the Story answers it; the same cap and blank rules", async () => {
        const created = await t.http.post('/api/stories').send({ title: 'Bare' }).expect(201);
        expect(created.body.hardLimits).toBe('');
        const storyId = created.body.id as number;

        const saved = await t.http.patch(`/api/stories/${storyId}`).send({ hardLimits: `\n ${STORY}  ` }).expect(200);
        expect(saved.body.hardLimits).toBe(STORY);
        expect(saved.body.title).toBe('Bare');
        expect((await t.http.get(`/api/stories/${storyId}`).expect(200)).body.hardLimits).toBe(STORY);
        // Another field saved alone leaves it as it was.
        expect((await t.http.patch(`/api/stories/${storyId}`).send({ title: 'Renamed' }).expect(200)).body.hardLimits).toBe(STORY);

        expect((await t.http.patch(`/api/stories/${storyId}`).send({ hardLimits: 'x'.repeat(1_001) }).expect(400)).body.error.code).toBe('400.000.000');
        expect((await t.http.patch(`/api/stories/${storyId}`).send({ hardLimits: `${'x'.repeat(1_000)} ` }).expect(400)).body.error.code).toBe('400.000.000');
        await t.http.patch(`/api/stories/${storyId}`).send({ hardLimits: 7 }).expect(400);
        expect((await t.http.get(`/api/stories/${storyId}`).expect(200)).body.hardLimits).toBe(STORY);

        expect((await t.http.patch(`/api/stories/${storyId}`).send({ hardLimits: '   ' }).expect(200)).body.hardLimits).toBe('');
    });

    it('rides in the standing system message of a send, a Continue and a Regenerate, Account text then Story text; never the Judge or the extraction', async () => {
        await setAccount(ACCOUNT).expect(200);
        const { storyId } = await createStory(STORY);
        const chat = await createChat(storyId);
        const from = t.gateway.calls.length;

        await send(storyId, chat.id, 'I climb the stairs.', '@Mira: Fine. Come up.');
        script('The rain keeps on.');
        await t.http.post(`${chatPath(storyId, chat.id)}/continue`).expect(200);
        const continued = await settled(storyId, chat.id);
        script('@Mira: Mind the step.');
        await t.http.post(`${chatPath(storyId, chat.id)}/messages/${continued.messages.at(-1)!.id}/regenerate`).expect(200);
        await settled(storyId, chat.id);

        const calls = textCalls(from);
        const turns = calls.filter((call) => call.kind === 'turn');
        expect(turns).toHaveLength(3);
        for (const turn of turns) {
            const standing = system(turn);
            expect(turn.messages[0].role).toBe('system');
            expect(standing).toContain(hardLimitsBlock(COMBINED));
            expect(standing.indexOf(PROMPT_LAYERS.rules)).toBeLessThan(standing.indexOf(HEADING));
            expect(standing.indexOf(HEADING)).toBeLessThan(standing.indexOf(`${PROMPT_LAYERS.setting}\n`));
            expect(turn.messages.slice(1).some((message) => message.content.includes(HEADING))).toBe(false);
        }
        // The cache holds: every turn opens with the same standing message.
        expect(new Set(turns.map(system)).size).toBe(1);

        const others = calls.filter((call) => call.kind !== 'turn');
        expect(others.map((call) => call.kind)).toEqual(expect.arrayContaining(['judge', 'memory_extraction']));
        for (const call of others) {
            expect(carries(call, HEADING)).toBe(false);
            expect(carries(call, ACCOUNT)).toBe(false);
            expect(carries(call, STORY)).toBe(false);
        }
    });

    it('sends no layer with no limits, or only whitespace saved', async () => {
        await setAccount('   ').expect(200);
        const { storyId } = await createStory(' \n ');
        const chat = await createChat(storyId);
        const from = t.gateway.calls.length;
        await send(storyId, chat.id, 'I climb the stairs.');
        const calls = textCalls(from);
        expect(calls.some((call) => call.kind === 'turn')).toBe(true);
        for (const call of calls) expect(carries(call, HEADING)).toBe(false);
    });

    it("reads the Account's alone or the Story's alone when only one is set", async () => {
        const { storyId } = await createStory(STORY);
        const chat = await createChat(storyId);
        await send(storyId, chat.id, 'Hello.');
        expect(system(lastTurn())).toContain(hardLimitsBlock(STORY));

        await t.http.patch(`/api/stories/${storyId}`).send({ hardLimits: '' }).expect(200);
        await setAccount(ACCOUNT).expect(200);
        await send(storyId, chat.id, 'Hello again.');
        expect(system(lastTurn())).toContain(hardLimitsBlock(ACCOUNT));
        expect(system(lastTurn())).not.toContain(STORY);
    });

    it('holds over Suggested replies and Write for me, in their standing opening', async () => {
        await setAccount(ACCOUNT).expect(200);
        const { storyId } = await createStory(STORY);
        const chat = await createChat(storyId);

        const SUGGESTED = '{"action":"I wait.","speech":"\\"Well?\\"","move":"I take the lamp."}';
        t.gateway.scriptText('suggested_replies', SUGGESTED);
        await t.http.post(`${chatPath(storyId, chat.id)}/suggestions`).expect(200);
        t.gateway.scriptText('write_for_me', '"Well?"');
        await t.http.post(`${chatPath(storyId, chat.id)}/write-for-me`).send({ draft: 'ถามว่าไง' }).expect(200);

        for (const call of [t.gateway.textCalls('suggested_replies')[0], t.gateway.textCalls('write_for_me')[0]]) {
            expect(call.messages[0].role).toBe('system');
            expect(system(call)).toContain(hardLimitsBlock(COMBINED));
            expect(call.messages.slice(1).some((message) => message.content.includes(HEADING))).toBe(false);
        }
    });

    it("stays out of the Snapshot writer's and the Story so far writer's calls", async () => {
        await setAccount(ACCOUNT).expect(200);
        const { storyId } = await createStory(STORY);
        const chat = await createChat(storyId);
        await send(storyId, chat.id, 'I climb the stairs.');

        t.gateway.scriptText('snapshot_prompt', JSON.stringify({ in_frame: ['Mira'], scene: 'Mira at the window.' }));
        await t.http.post(`${chatPath(storyId, chat.id)}/snapshot-prompts`).send({}).expect(201);
        const [snapshot] = t.gateway.textCalls('snapshot_prompt');
        expect(carries(snapshot, HEADING) || carries(snapshot, ACCOUNT) || carries(snapshot, STORY)).toBe(false);

        // Long replies until the Story so far is written.
        const longReply = (tag: string) => `${tag} The storm keeps on. ${'Waves break on the rocks below the lamp room and the tower shakes. '.repeat(290)}`;
        t.gateway.scriptText('story_summary', 'Ash came through the storm and Mira took the first watch.');
        for (let turn = 1; turn <= 6 && t.gateway.textCalls('story_summary').length === 0; turn++) {
            await send(storyId, chat.id, `Turn ${turn}.`, longReply(`REPLY-${turn}`));
        }
        const [summary] = t.gateway.textCalls('story_summary');
        expect(summary).toBeDefined();
        expect(carries(summary, HEADING) || carries(summary, ACCOUNT) || carries(summary, STORY)).toBe(false);
        // While the turns kept them.
        expect(system(lastTurn())).toContain(hardLimitsBlock(COMBINED));
    });

    it('is left alone by a Message edit and Reset, and a Branch reads the same limits', async () => {
        await setAccount(ACCOUNT).expect(200);
        const { storyId } = await createStory(STORY);
        const chat = await createChat(storyId);
        const played = await send(storyId, chat.id, 'I climb the stairs.');

        script('@Mira: Slower, then.');
        await t.http.patch(`${chatPath(storyId, chat.id)}/messages/${played.messages[1].id}`).send({ text: 'I climb slowly.' }).expect(200);
        expect(system(lastTurn())).toContain(hardLimitsBlock(COMBINED));
        await settled(storyId, chat.id);

        await t.http.post(`${chatPath(storyId, chat.id)}/reset`).expect(200);
        expect((await t.http.get('/api/hard-limits').expect(200)).body.hardLimits).toBe(ACCOUNT);
        expect((await t.http.get(`/api/stories/${storyId}`).expect(200)).body.hardLimits).toBe(STORY);
        const again = await send(storyId, chat.id, 'Hello again.');
        expect(system(lastTurn())).toContain(hardLimitsBlock(COMBINED));

        const branch = (await t.http.post(`${chatPath(storyId, chat.id)}/messages/${again.messages[2].id}/branch`).expect(201)).body as Chat;
        await send(storyId, branch.id, 'I look out to sea.');
        expect(system(lastTurn())).toContain(hardLimitsBlock(COMBINED));
    });

    it("Duplicate copies the Story's limits; the copy's turns read them with the Account's", async () => {
        await setAccount(ACCOUNT).expect(200);
        const { storyId } = await createStory(STORY);
        const copy = await t.http.post(`/api/stories/${storyId}/duplicate`).send({}).expect(201);
        expect(copy.body.hardLimits).toBe(STORY);
        expect(copy.body.id).not.toBe(storyId);

        // Each is its own: editing the copy's leaves the source's.
        await t.http.patch(`/api/stories/${copy.body.id}`).send({ hardLimits: 'Only in the copy.' }).expect(200);
        expect((await t.http.get(`/api/stories/${storyId}`).expect(200)).body.hardLimits).toBe(STORY);

        const chat = await createChat(copy.body.id);
        await send(copy.body.id, chat.id, 'Hello.');
        expect(system(lastTurn())).toContain(hardLimitsBlock(`${ACCOUNT}\n\nOnly in the copy.`));
    });

    it('saves while a turn is being written: that turn keeps the text it started with, and the next turn reads the new', async () => {
        await setAccount('Old account limit.').expect(200);
        const { storyId } = await createStory('Old story limit.');
        const chat = await createChat(storyId);

        // Hold the turn inside its lock, after its User Message is stored and before its prompt is built.
        const ledger = t.app.get(LedgerModelService);
        const readState = ledger.state.bind(ledger);
        let reached: () => void = () => {};
        const atPrompt = new Promise<void>((resolve) => (reached = resolve));
        let release: () => void = () => {};
        const released = new Promise<void>((resolve) => (release = resolve));
        let armed = true;
        ledger.state = async (chatId) => {
            if (armed && chatId === chat.id) {
                armed = false;
                reached();
                await released;
            }
            return readState(chatId);
        };
        try {
            script('@Mira: Fine.');
            const sending = t.http.post(`${chatPath(storyId, chat.id)}/messages`).send({ text: 'I climb the stairs.' }).then((response) => response);
            await atPrompt;
            // In flight: the lock is held. Saving takes no turn lock, so neither waits.
            await t.http.post(`${chatPath(storyId, chat.id)}/messages`).send({ text: 'Again?' }).expect(409);
            expect((await setAccount('New account limit.').expect(200)).body.hardLimits).toBe('New account limit.');
            expect((await t.http.patch(`/api/stories/${storyId}`).send({ hardLimits: 'New story limit.' }).expect(200)).body.hardLimits).toBe('New story limit.');
            release();
            expect((await sending).status).toBe(201);
        } finally {
            release();
            ledger.state = readState;
        }

        const [inFlight] = t.gateway.textCalls('turn');
        expect(system(inFlight)).toContain(hardLimitsBlock('Old account limit.\n\nOld story limit.'));
        expect(carries(inFlight, 'New account limit.') || carries(inFlight, 'New story limit.')).toBe(false);
        await settled(storyId, chat.id);
        await send(storyId, chat.id, 'And then?');
        expect(system(lastTurn())).toContain(hardLimitsBlock('New account limit.\n\nNew story limit.'));
        expect(carries(lastTurn(), 'Old account limit.')).toBe(false);
    });

    it('rides in a Meanwhile system message before the actors; none without limits', async () => {
        const judgement = (extra: Record<string, unknown> = {}) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, ...extra });
        const KAI_DID = 'Kai won back ten crowns at dice in the Anchor tavern; he is there now.';
        /** Reply 1: Kai speaks and gets a Goal; replies 2 to 6: only Mira, so the sixth reply sets Kai's Meanwhile off. */
        const playMeanwhile = async (storyId: number, chatId: number) => {
            await send(storyId, chatId, 'I climb the stair.', '@Kai: I owe the harbour master. I am off.', judgement({ details: { place: 'same', goals: [{ character: 'Kai', goal: 'Pay the harbour debt' }] } }));
            for (let n = 2; n <= 5; n++) await send(storyId, chatId, 'I climb the stair.', `@Mira: Step ${n}.`, judgement());
            t.gateway.scriptText('meanwhile', JSON.stringify({ meanwhile: [{ character: 'Kai', did: KAI_DID, goal: null }] }));
            await send(storyId, chatId, 'I climb the stair.', '@Mira: Step 6.', judgement());
            return t.gateway.textCalls('meanwhile').at(-1)!;
        };

        await setAccount(ACCOUNT).expect(200);
        const limited = await createStory(STORY);
        const withLimits = await playMeanwhile(limited.storyId, (await createChat(limited.storyId)).id);
        expect(withLimits.messages[0].role).toBe('system');
        expect(system(withLimits)).toContain(`${hardLimitsBlock(COMBINED)}\n\n<character name="Kai">`);
        expect(withLimits.messages.slice(1).some((message) => message.content.includes(HEADING))).toBe(false);

        await setAccount('').expect(200);
        const plain = await createStory();
        const without = await playMeanwhile(plain.storyId, (await createChat(plain.storyId)).id);
        expect(carries(without, HEADING)).toBe(false);
        expect(t.gateway.textCalls('meanwhile')).toHaveLength(2);
    });
});

describe('Hard limits: per Account, and Reach-outs', () => {
    let t: TestApp;
    let owner: string;
    let member: string;
    const cookie = (id: number) => `${SESSION_COOKIE}=${signSession(sessionKey(SECRET), id, Date.now() + 60 * DAY)}`;

    beforeAll(async () => {
        const vapid = webpush.generateVAPIDKeys();
        t = await startTestApp({
            loginPassword: 'lantern-keeper-1890',
            sessionSecret: SECRET,
            vapid: { publicKey: vapid.publicKey, privateKey: vapid.privateKey, subject: 'https://storytell.invalid' },
        });
        const accounts = t.app.get(AccountModelService);
        const rin = await accounts.save({ email: 'rin-limits@example.com', role: AccountRole.Member, monthlyCapUsd: 5 });
        owner = cookie(accounts.owner.id);
        member = cookie(rin.id);
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    const chatPath = (storyId: number, chatId: number) => `/api/stories/${storyId}/chats/${chatId}`;

    async function playableChat(as: string, storyLimits: string): Promise<{ storyId: number; chatId: number }> {
        const { body } = await t.http.post('/api/stories').set('Cookie', as).send({ title: 'The Lighthouse' }).expect(201);
        await t.http.patch(`/api/stories/${body.id}`).set('Cookie', as).send({ setting: 'A lighthouse.', opening: OPENING, hardLimits: storyLimits }).expect(200);
        await t.http.patch(`/api/stories/${body.id}/role`).set('Cookie', as).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        await t.http.post(`/api/stories/${body.id}/characters`).set('Cookie', as).send({ name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short.' }).expect(201);
        const { body: chat } = await t.http.post(`/api/stories/${body.id}/chats`).set('Cookie', as).expect(201);
        return { storyId: body.id, chatId: chat.id };
    }

    async function play(as: string, storyId: number, chatId: number, text: string): Promise<void> {
        t.gateway.scriptText('turn', { text: '@Mira: Fine.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`${chatPath(storyId, chatId)}/messages`).set('Cookie', as).send({ text }).expect(201);
        await t.app.get(ChatManagerService).replyCallsSettled(chatId);
        await t.app.get(ChatManagerService).backgroundIdle(chatId);
    }

    it("belongs to its Account alone, and a Story's prompt reads its owner's Account text", async () => {
        await t.http.put('/api/hard-limits').set('Cookie', owner).send({ text: 'Owner limit.' }).expect(200);
        await t.http.put('/api/hard-limits').set('Cookie', member).send({ text: 'Member limit.' }).expect(200);
        expect((await t.http.get('/api/hard-limits').set('Cookie', owner).expect(200)).body).toEqual({ hardLimits: 'Owner limit.' });
        expect((await t.http.get('/api/hard-limits').set('Cookie', member).expect(200)).body).toEqual({ hardLimits: 'Member limit.' });
        await t.http.get('/api/hard-limits').expect(401);

        const theirs = await playableChat(member, 'Member story limit.');
        await play(member, theirs.storyId, theirs.chatId, 'Hello.');
        const turn = t.gateway.textCalls('turn').at(-1)!;
        expect(system(turn)).toContain(hardLimitsBlock('Member limit.\n\nMember story limit.'));
        expect(carries(turn, 'Owner limit.')).toBe(false);

        const mine = await playableChat(owner, '');
        await play(owner, mine.storyId, mine.chatId, 'Hello.');
        expect(system(t.gateway.textCalls('turn').at(-1)!)).toContain(hardLimitsBlock('Owner limit.'));
        expect(carries(t.gateway.textCalls('turn').at(-1)!, 'Member limit.')).toBe(false);
    });

    it("rides in a Reach-out's system message and its Regenerate, read by the Story's owner; none without limits", async () => {
        await t.http.put('/api/hard-limits').set('Cookie', member).send({ text: 'Member limit.' }).expect(200);
        await t.http.put('/api/hard-limits').set('Cookie', owner).send({ text: 'Owner limit.' }).expect(200);
        const { storyId, chatId } = await playableChat(member, 'Member story limit.');
        await play(member, storyId, chatId, 'I climb the stair.');
        await t.http.put(`${chatPath(storyId, chatId)}/reach-out`).set('Cookie', member).send({ afterHours: 6 }).expect(200);

        // The scheduler runs with no request: the text is the Story owner's, not whoever is current.
        t.gateway.scriptText('reach_out', { text: REACH, model: 'deepseek-v4-flash' });
        const { body } = await t.http.post('/api/testing/reach-outs/tick').send({ now: daytime(Date.now() + 7 * HOUR).toISOString() }).expect(200);
        expect(body.sent).toHaveLength(1);
        const block = hardLimitsBlock('Member limit.\n\nMember story limit.')!;
        const [reached] = t.gateway.textCalls('reach_out');
        expect(reached.messages[0].role).toBe('system');
        expect(system(reached).endsWith(`\n\n${block}`)).toBe(true);
        expect(system(reached).indexOf('The character is Mira.')).toBeLessThan(system(reached).indexOf(HEADING));
        expect(carries(reached, 'Owner limit.')).toBe(false);
        expect(reached.messages.slice(1).some((message) => message.content.includes(HEADING))).toBe(false);

        t.gateway.scriptText('reach_out', { text: 'A knock.\n\n@Mira: Are you awake?', model: 'deepseek-v4-flash' });
        await t.http.post(`${chatPath(storyId, chatId)}/messages/${body.sent[0].messageId}/regenerate`).set('Cookie', member).expect(200);
        const again = t.gateway.textCalls('reach_out')[1];
        expect(system(again).endsWith(`\n\n${block}`)).toBe(true);

        // Without limits: no block.
        await t.http.put('/api/hard-limits').set('Cookie', member).send({ text: '' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}`).set('Cookie', member).send({ hardLimits: '' }).expect(200);
        t.gateway.scriptText('reach_out', { text: 'A knock.\n\n@Mira: Still there?', model: 'deepseek-v4-flash' });
        await t.http.post(`${chatPath(storyId, chatId)}/messages/${body.sent[0].messageId}/regenerate`).set('Cookie', member).expect(200);
        expect(carries(t.gateway.textCalls('reach_out')[2], HEADING)).toBe(false);
    });
});
