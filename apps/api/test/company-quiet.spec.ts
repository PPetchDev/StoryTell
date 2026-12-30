import pg from 'pg';
import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest';

import { companyControlLines, quietBlock, quietStateFor } from '../src/manager/chat/company/quiet.js';
import { buildJudgePrompt, JudgePromptInput, parseJudgement, QUIET_JUDGE_EXTRA_TOKENS } from '../src/manager/chat/judge/judge-prompt.js';
import { mapCard } from '../src/manager/character-card/card-mapping.js';
import { readCardJson } from '../src/manager/character-card/card-reader.js';
import { writeCard } from '../src/manager/character-card/card-writer.js';
import { validateDraft } from '../src/manager/story-drafting/draft-schema.js';
import { buildTurnPrompt, PromptLayersInput, styleControlLines, TurnPromptInput } from '../src/manager/chat/turn/prompt.js';
import { Company, Pov, ReplyLength, Tense } from '../src/model/story/entities/story.entity.js';
import { v2Card } from './harness/card-files.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Company and quiet (.scratch/lives-of-their-own/issues/04-company-and-quiet.md): the Story style
 * control, the wish to be alone read by the Judge and kept at the Message, the standing-appointment
 * exception, the Quiet prompt and the unchanged Natural prompt and Judge prompt.
 */

const MIRA = { id: 1, name: 'Mira Vance' };
const TOBIAS = { id: 2, name: 'Tobias Hale' };

function layers(style: Partial<PromptLayersInput['story']> = {}): PromptLayersInput {
    return {
        story: {
            setting: 'A lighthouse.',
            pov: Pov.Second,
            tense: Tense.Present,
            replyLength: ReplyLength.Medium,
            characters: [
                { name: 'Mira Vance', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.', exampleLines: [], background: '', secrets: '' },
                { name: 'Tobias Hale', appearance: 'Broad.', personality: 'Formal.', voice: 'Careful.', exampleLines: [], background: '', secrets: '' },
            ],
            ...style,
        },
        identity: { name: 'Ash', description: 'The keeper.' },
        scene: null,
        bonds: [],
        arcs: [],
        memories: [],
    };
}

function input(extra: Partial<TurnPromptInput> = {}): TurnPromptInput {
    return { ...layers(), history: [{ role: 'assistant', text: '@Mira Vance: The lamp is out.' }], userText: 'I climb to the lamp.', present: ['Mira Vance'], ...extra };
}

function judgeInput(extra: Partial<JudgePromptInput> = {}): JudgePromptInput {
    return {
        cast: [{ name: 'Mira Vance', personality: 'Dry.', arcDirection: '' }],
        identityName: 'Ash',
        bonds: [],
        arcs: [{ name: 'Mira Vance', steps: [] }],
        scene: null,
        recent: [],
        userText: 'Ash sits by the window.',
        aiText: '@Mira Vance: The rain is easing.',
        ...extra,
    };
}

describe('Company and quiet: the Judge\'s kept reading and appointments (pure)', () => {
    it('uses the Judge\'s kept alone reading, not word lists: start holds through plain turns and end releases it', () => {
        const state = (messages: Array<{ role: 'user' | 'assistant'; text: string; alone?: 'start' | 'end' | null; present?: string[] }>) =>
            quietStateFor({ messages, cast: [MIRA, TOBIAS], loose: [] });
        // Word lists are gone: text that looks like a wish changes nothing without the Judge's reading.
        expect(state([{ role: 'user', text: 'Please leave me alone.' }, { role: 'assistant', text: 'They left.' }]).quiet).toBe(false);
        expect(state([{ role: 'assistant', text: 'They left.', alone: 'start' }]).quiet).toBe(true);
        expect(
            state([
                { role: 'assistant', text: 'They left.', alone: 'start' },
                { role: 'user', text: 'I sit by the window.' },
                { role: 'assistant', text: 'The rain fell.', alone: null },
            ]).quiet,
        ).toBe(true);
        expect(
            state([
                { role: 'assistant', text: 'They left.', alone: 'start' },
                { role: 'user', text: 'I go out for a walk.' },
                { role: 'assistant', text: 'The street was quiet.', alone: 'end' },
                { role: 'user', text: 'I sit by the window.' },
                { role: 'assistant', text: 'The rain fell.', alone: null },
            ]).quiet,
        ).toBe(false);
    });

    it('finds a standing appointment in the open Loose ends and lets them come once; a mention is not a visit', () => {
        const appointment = [{ text: 'appointment: Mira with Ash at noon to bring the accounts', state: 'open' as const, cause: null }];
        const start = { role: 'assistant' as const, text: 'They left.', alone: 'start' as const, present: [] };
        expect(quietStateFor({ messages: [start], cast: [MIRA, TOBIAS], loose: appointment }).allowedAppointments).toEqual([MIRA.name]);
        // The send-away reply itself does not use up the appointment.
        expect(
            quietStateFor({ messages: [start, { role: 'user', text: 'I sit by the fire.' }], cast: [MIRA, TOBIAS], loose: appointment }).allowedAppointments,
        ).toEqual([MIRA.name]);
        // A rumour naming Mira in narration is not a visit: the Judge did not place her in the exchange.
        const mentionOnly = quietStateFor({
            messages: [
                start,
                { role: 'user', text: 'I sit by the fire.' },
                { role: 'assistant', text: 'A rumour came that Mira was seen at the market.', alone: null, present: [] },
                { role: 'user', text: 'I read.' },
            ],
            cast: [MIRA, TOBIAS],
            loose: appointment,
        });
        expect(mentionOnly.allowedAppointments).toEqual([MIRA.name]);
        expect(mentionOnly.usedAppointments).toEqual([]);
        // A later reply where she was actually there (speaking, or the Judge placed her there) uses it.
        const afterVisit = quietStateFor({
            messages: [
                start,
                { role: 'user', text: 'I sit by the fire.' },
                { role: 'assistant', text: 'Mira came to the door with the accounts and argued.', alone: null, present: ['Mira Vance'] },
                { role: 'user', text: 'I read.' },
            ],
            cast: [MIRA, TOBIAS],
            loose: appointment,
        });
        expect(afterVisit.allowedAppointments).toEqual([]);
        expect(afterVisit.usedAppointments).toEqual([MIRA.name]);
        // Kept, broken, or ordinary loose ends are not appointments.
        for (const loose of [
            [{ text: 'appointment: Mira with Ash at noon', state: 'kept' as const, cause: 'she came' }],
            [{ text: 'appointment: Mira with Ash at noon', state: 'broken' as const, cause: 'she did not come' }],
            [{ text: 'Mira asked who sent the letter; unanswered', state: 'open' as const, cause: null }],
        ]) {
            expect(quietStateFor({ messages: [start], cast: [MIRA, TOBIAS], loose }).allowedAppointments).toEqual([]);
        }
    });
});

describe('Company and quiet: the Judge prompt (pure)', () => {
    it('leaves the Natural Judge prompt byte for byte as it was and asks alone and present only in a Quiet Story', () => {
        const base = judgeInput();
        const natural = buildJudgePrompt({ ...base, quietStory: false });
        expect(natural).toEqual(buildJudgePrompt(base));
        expect(natural.messages[0].content).not.toContain('"alone"');
        expect(natural.messages[0].content).not.toContain('"present"');
        expect(natural.messages[1].content).not.toContain('Alone rule');

        const quiet = buildJudgePrompt({ ...base, quietStory: true });
        expect(quiet.messages[0].content).toContain('"alone":null');
        expect(quiet.messages[0].content).toContain('"present":[]');
        expect(quiet.messages[1].content).toContain('# Alone and present');
        expect(quiet.messages[1].content).toContain('Alone rule:');
        expect(quiet.messages[1].content).toContain('in whatever language they wrote it');
        expect(quiet.messages[1].content).toContain('Present rule:');
        expect(quiet.messages[1].content).toContain('Never list a Character only mentioned');
        expect(quiet.maxTokens).toBe(natural.maxTokens + QUIET_JUDGE_EXTRA_TOKENS);
    });

    it('reads alone as start, end or null, and present as trimmed names', () => {
        expect(parseJudgement('{"bond_changes":[],"arc_steps":[],"scene":null,"alone":" Start ","present":[" Mira Vance ","",3]}')).toMatchObject({
            alone: 'start',
            present: ['Mira Vance'],
        });
        expect(parseJudgement('{"bond_changes":[],"arc_steps":[],"scene":null,"alone":"END"}').alone).toBe('end');
        expect(parseJudgement('{"bond_changes":[],"arc_steps":[],"scene":null,"alone":"maybe"}').alone).toBeNull();
        expect(parseJudgement('{"bond_changes":[],"arc_steps":[],"scene":null}')).toMatchObject({ alone: null, present: [] });
    });
});

describe('Company and quiet: drafts and cards (pure)', () => {
    const DRAFT = {
        title: 'The Lighthouse',
        setting: 'A storm-cut island.',
        opening: 'The lamp went out.',
        role: { name: 'Ash', description: 'The new keeper.' },
        characters: [{ name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short.' }],
    };

    it('a draft defaults to natural, keeps quiet, and refuses an unknown company', () => {
        expect(validateDraft({ ...DRAFT, style: { pov: 'first' } }).style.company).toBe('natural');
        expect(validateDraft({ ...DRAFT, style: { company: 'quiet' } }).style.company).toBe('quiet');
        expect(() => validateDraft({ ...DRAFT, style: { company: 'loud' } })).toThrow('Style company must be one of quiet, natural.');
    });

    it("a card's Storytell block carries company in and out, and writes it only when quiet", () => {
        const block = (style: object) => v2Card({ extensions: { storytell: { version: 1, character: {}, role: { name: 'Ash', description: '' }, style } } });
        const plan = (card: unknown) => mapCard(readCardJson(JSON.stringify(card)).card, { roleName: 'Ash', greeting: 0 });
        expect(plan(block({ company: 'quiet' })).story.company).toBe('quiet');
        expect(plan(block({ company: 'loud' })).story.company).toBeUndefined();
        expect(plan(block({})).story.company).toBeUndefined();

        const story = (company?: string) =>
            ({
                id: 1,
                title: 'The Lighthouse',
                createdAt: '2026-11-01T10:00:00.000Z',
                updatedAt: '2026-11-02T12:30:00.000Z',
                setting: 'A lighthouse.',
                opening: 'Rain.',
                openingQuestions: [],
                style: {
                    pov: 'second',
                    tense: 'past',
                    replyLength: 'medium',
                    pacing: 'natural',
                    balance: 'balanced',
                    difficulty: 'normal',
                    ...(company ? { company } : {}),
                    imageStyle: '',
                },
                role: { name: 'Ash', description: 'The keeper.' },
                characters: [{ name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.', exampleLines: [], background: '', secrets: '', arcDirections: '' }],
                lore: [],
                loreSets: [],
                narrationVoice: null,
                backdrop: 'none',
            }) as never;
        const exported = (company?: string) => {
            const built = story(company);
            return (writeCard(built, (built as { characters: [{ name: string }] }).characters[0] as never).v2 as { data: { extensions: { storytell: { style: Record<string, unknown> } } } }).data.extensions.storytell.style;
        };
        expect(exported('quiet').company).toBe('quiet');
        expect(exported()).not.toHaveProperty('company');
        expect(exported('natural')).not.toHaveProperty('company');
    });
});

describe('Company and quiet: the turn prompt (pure)', () => {
    it('leaves Natural byte for byte as it was, even with a kept quiet in the history and an appointment', () => {
        const quietHistory = [
            { role: 'user' as const, text: 'Please leave me alone.' },
            { role: 'assistant' as const, text: 'Mira left.', alone: 'start' as const, present: [] },
            { role: 'user' as const, text: 'I sit by the window.' },
        ];
        const loose = [{ text: 'appointment: Mira with Ash at noon', state: 'open' as const, cause: null }];
        const before = buildTurnPrompt(input({ history: quietHistory, loose }));
        const natural = buildTurnPrompt(input({ history: quietHistory, loose, story: { ...layers().story, company: Company.Natural } }));
        expect(natural).toEqual(before);
        expect(before.messages[0].content).not.toContain('Company: quiet.');
        expect(before.messages.at(-1)!.content).not.toContain('# Quiet');
        expect(styleControlLines({ company: Company.Natural }, 'Ash')).toEqual([]);
        expect(companyControlLines(Company.Natural, 'Ash')).toEqual([]);
        expect(companyControlLines(undefined, 'Ash')).toEqual([]);
    });

    it('adds the Quiet company rules to the Style layer, and no Quiet block until an earlier Message keeps a start', () => {
        const story = { ...layers().story, company: Company.Quiet };
        const quiet = buildTurnPrompt(input({ story }));
        expect(quiet.messages[0].content).toContain('Company: quiet. On an ordinary day at most two other Characters are in a scene with Ash');
        expect(quiet.messages[0].content).toContain('If Ash sends people away, says they want to be alone, goes to sleep or asks for quiet, honour it in this reply');
        expect(quiet.messages.at(-1)!.content).not.toContain('# Quiet');
        expect(styleControlLines({ company: Company.Quiet }, 'Ash')).toHaveLength(3);

        // The reply to the user's send-away is covered by the style line; no word list starts the block on that same reply.
        const sameReply = buildTurnPrompt(input({ story, userText: 'Please leave me alone, all of you.' }));
        expect(sameReply.messages.at(-1)!.content).not.toContain('# Quiet (Ash wants to be alone)');
    });

    it('keeps the block on later replies from the kept alone reading, with the appointment exception, until an end reading', () => {
        const story = { ...layers().story, company: Company.Quiet };
        const loose = [{ text: 'appointment: Mira with Ash at noon', state: 'open' as const, cause: null }];
        const nextReply = buildTurnPrompt(
            input({
                story,
                history: [
                    { role: 'user', text: 'Please leave me alone, all of you.' },
                    { role: 'assistant', text: 'Mira and Tobias left.', alone: 'start', present: [] },
                ],
                userText: 'I sit by the window.',
                loose,
            }),
        );
        expect(nextReply.messages.at(-1)!.content).toContain('# Quiet (Ash wants to be alone)');
        expect(nextReply.messages.at(-1)!.content).toContain('One standing appointment may break the quiet once: Mira Vance.');
        expect(nextReply.messages.at(-1)!.content).toContain('they may grumble, sulk or argue a little first, in character');

        const out = buildTurnPrompt(
            input({
                story,
                history: [
                    { role: 'user', text: 'Please leave me alone, all of you.' },
                    { role: 'assistant', text: 'Mira and Tobias left.', alone: 'start', present: [] },
                    { role: 'user', text: 'I go out for a walk.' },
                    { role: 'assistant', text: 'The street was quiet.', alone: 'end', present: [] },
                ],
                userText: 'I come back in.',
                loose,
            }),
        );
        expect(out.messages.at(-1)!.content).not.toContain('# Quiet');

        const used = buildTurnPrompt(
            input({
                story,
                history: [
                    { role: 'user', text: 'Please leave me alone, all of you.' },
                    { role: 'assistant', text: 'Mira and Tobias left.', alone: 'start', present: [] },
                    { role: 'user', text: 'I sit by the window.' },
                    { role: 'assistant', text: 'Mira came to the door and argued, then left.', alone: null, present: ['Mira Vance'] },
                ],
                userText: 'I sit by the window.',
                loose,
            }),
        );
        expect(used.messages.at(-1)!.content).toContain('No Character has a standing appointment to come for now.');
        expect(used.messages.at(-1)!.content).toContain('Mira Vance already came for the appointment and does not come again for it.');
    });

    it('shows the quiet block from quietStateFor only when quiet', () => {
        expect(quietBlock({ quiet: false, appointments: [], usedAppointments: [], allowedAppointments: [] }, 'Ash')).toBeNull();
    });
});

interface Story {
    id: number;
    style: { company: string; pacing: string; balance: string; difficulty: string; replyLength: string };
    characters: Array<{ id: number; name: string }>;
}

const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';

function judgement(fields: { alone?: 'start' | 'end' | null; present?: string[] } = {}): string {
    return JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'nothing yet' }, alone: fields.alone ?? null, present: fields.present ?? [] });
}

describe('Company and quiet: the API and migration', () => {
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

    async function createStory(company?: string): Promise<Story> {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
        const id = created.body.id as number;
        await t.http.patch(`/api/stories/${id}`).send({ setting: 'A lighthouse on a storm-cut island.', opening: 'The lamp went out.\n\n@Mira: Boots off.' }).expect(200);
        await t.http.patch(`/api/stories/${id}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        const story = (await t.http.post(`/api/stories/${id}/characters`).send({ name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short.' }).expect(201)).body as Story;
        if (company) await t.http.patch(`/api/stories/${id}`).send({ company }).expect(200);
        return story;
    }

    async function settled(storyId: number, chatId: number): Promise<void> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body as {
                messages: Array<{ kind: string; judge?: { status: string } | null; memory?: { status: string } | null }>;
            };
            const last = [...chat.messages].reverse().find((message) => message.kind === 'ai' && message.judge);
            if (!last || (last.judge?.status !== 'pending' && last.memory?.status !== 'pending')) return;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    async function play(storyId: number, chatId: number, text: string, options: { reply?: string; alone?: 'start' | 'end' | null; present?: string[] } = {}): Promise<void> {
        t.gateway.scriptText('turn', options.reply ?? '@Mira: Hm.');
        t.gateway.scriptText('judge', judgement({ alone: options.alone, present: options.present }));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text }).expect(201);
        await settled(storyId, chatId);
    }

    const lastTurn = () => t.gateway.textCalls('turn').at(-1)!;
    const lastClosing = () => lastTurn().messages.at(-1)!.content;
    const lastJudge = () => t.gateway.textCalls('judge').at(-1)!;

    it('defaults to natural, saves quiet, rejects an unknown value, duplicates it, and the assistant can set it', async () => {
        const story = await createStory();
        expect(story.style).toMatchObject({ company: 'natural', pacing: 'natural' });
        await t.http.patch(`/api/stories/${story.id}`).send({ company: 'loud' }).expect(400);
        const quiet = (await t.http.patch(`/api/stories/${story.id}`).send({ company: 'quiet' }).expect(200)).body as Story;
        expect(quiet.style.company).toBe('quiet');
        const copy = (await t.http.post(`/api/stories/${story.id}/duplicate`).expect(201)).body as Story;
        expect(copy.style.company).toBe('quiet');

        t.gateway.scriptText(
            'story_assistant',
            JSON.stringify({ reply: 'Natural again.', changes: [{ op: 'set', target: 'style', field: 'company', value: 'natural' }] }),
        );
        const answer = (await t.http.post(`/api/stories/${story.id}/assistant`).send({ instruction: 'Make it natural.' }).expect(200)).body as {
            story: Story;
            changes: Array<{ field: string; before: string; after: string; label: string }>;
        };
        expect(answer.story.style.company).toBe('natural');
        expect(answer.changes[0]).toMatchObject({ field: 'company', before: 'quiet', after: 'natural', label: 'Company' });
    });

    it('asks the Judge for alone and present only in Quiet, keeps them at the Message, honours them next reply, and ends on the Judge\'s end', async () => {
        const story = await createStory('quiet');
        const chatId = (await t.http.post(`/api/stories/${story.id}/chats`).expect(201)).body.id as number;

        await play(story.id, chatId, 'Please leave me alone, all of you.', { reply: '@Mira: Alone it is.', alone: 'start', present: [] });
        expect(lastTurn().messages[0].content).toContain('Company: quiet.');
        expect(lastClosing()).not.toContain('# Quiet (Ash wants to be alone)');
        expect(lastJudge().messages[0].content).toContain('"alone":null');
        expect(lastJudge().messages[0].content).toContain('"present":[]');
        expect(lastJudge().messages.at(-1)!.content).toContain('Alone rule:');

        await play(story.id, chatId, 'I sit by the window and watch the rain.', { alone: null, present: [] });
        expect(lastClosing()).toContain('# Quiet (Ash wants to be alone)');

        await play(story.id, chatId, 'I call Mira.', { reply: '@Mira: You called.', alone: 'end', present: ['Mira'] });
        await play(story.id, chatId, 'I put the kettle on.', { alone: null, present: [] });
        expect(lastClosing()).not.toContain('# Quiet (Ash wants to be alone)');

        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            const rows: Array<{ id: number; alone_wish: string | null; present_character_ids: number[] | null }> = (
                await client.query(`SELECT "id", "alone_wish", "present_character_ids" FROM "message" WHERE "chat_id" = $1 AND "kind" = 'ai' ORDER BY "position"`, [chatId])
            ).rows;
            expect(rows.map((row) => row.alone_wish)).toEqual([null, 'start', null, 'end', null]);
            expect(rows[3].present_character_ids).toEqual([story.characters[0].id]);

            // A Branch copies the kept Quiet state at its Messages, up to the one branched from.
            const branch = (await t.http.post(`/api/stories/${story.id}/chats/${chatId}/messages/${rows[3].id}/branch`).expect(201)).body as { id: number };
            const copied: Array<{ alone_wish: string | null; present_character_ids: number[] | null }> = (
                await client.query(`SELECT "alone_wish", "present_character_ids" FROM "message" WHERE "chat_id" = $1 AND "kind" = 'ai' ORDER BY "position"`, [branch.id])
            ).rows;
            expect(copied.map((row) => row.alone_wish)).toEqual([null, 'start', null, 'end']);
            expect(copied[3].present_character_ids).toEqual([story.characters[0].id]);
        } finally {
            await client.end();
        }
    });

    it('uses up an appointment when the Character spoke, even if the Judge named nobody present', async () => {
        const story = await createStory('quiet');
        const chatId = (await t.http.post(`/api/stories/${story.id}/chats`).expect(201)).body.id as number;
        await t.http
            .put(`/api/stories/${story.id}/chats/${chatId}/loose-ends`)
            .send({ text: 'appointment: Mira with Ash at noon to bring the ledger' })
            .expect(200);
        await play(story.id, chatId, 'Please leave me alone.', { reply: '@Mira: I will come at noon.', alone: 'start', present: [] });
        await play(story.id, chatId, 'I wait.', { reply: '@Mira: I brought the ledger.', alone: null, present: [] });
        await play(story.id, chatId, 'I take the ledger.', { reply: 'The rain went on.', alone: null, present: [] });
        expect(lastClosing()).toContain('Mira already came for the appointment and does not come again for it.');
    });

    it('leaves the Natural Judge prompt untouched and keeps no alone state there', async () => {
        const story = await createStory();
        const chatId = (await t.http.post(`/api/stories/${story.id}/chats`).expect(201)).body.id as number;
        await play(story.id, chatId, 'Please leave me alone, all of you.', { alone: 'start', present: ['Mira'] });
        expect(lastJudge().messages[0].content).not.toContain('"alone"');
        expect(lastJudge().messages.at(-1)!.content).not.toContain('Alone rule');
        expect(lastClosing()).not.toContain('# Quiet');

        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            const rows: Array<{ alone_wish: string | null; present_character_ids: number[] | null }> = (
                await client.query(`SELECT "alone_wish", "present_character_ids" FROM "message" WHERE "chat_id" = $1 AND "kind" = 'ai' ORDER BY "position"`, [chatId])
            ).rows;
            expect(rows).toEqual([
                { alone_wish: null, present_character_ids: null },
                { alone_wish: null, present_character_ids: null },
            ]);
        } finally {
            await client.end();
        }
    });

    it('does not use up an appointment on a mention, and uses it up once on a visit', async () => {
        const story = await createStory('quiet');
        const chatId = (await t.http.post(`/api/stories/${story.id}/chats`).expect(201)).body.id as number;
        await t.http
            .put(`/api/stories/${story.id}/chats/${chatId}/loose-ends`)
            .send({ text: 'appointment: Mira with Ash at noon to bring the ledger' })
            .expect(200);

        // The send-away reply itself does not use the appointment.
        await play(story.id, chatId, 'Please leave me alone.', { reply: '@Mira: I will come at noon.', alone: 'start', present: [] });
        await play(story.id, chatId, 'I wait by the window.', { reply: 'A rumour said Mira had been seen at the market.', alone: null, present: [] });
        expect(lastClosing()).toContain('One standing appointment may break the quiet once: Mira');
        expect(lastClosing()).not.toContain('already came for the appointment');

        // Now the Judge places her in the exchange (even without a speech line): the visit uses it.
        await play(story.id, chatId, 'I look up.', { reply: 'Mira stood in the doorway with the ledger under her arm.', alone: null, present: ['Mira'] });
        await play(story.id, chatId, 'I sit down again.', { reply: 'The rain went on.', alone: null, present: [] });
        expect(lastClosing()).toContain('Mira already came for the appointment and does not come again for it.');
        expect(lastClosing()).toContain('No Character has a standing appointment to come for now.');
    });

    it('migrates company and Quiet message state up and down cleanly, defaulting every Story to natural', async () => {
        const story = await createStory('quiet');
        const dataSource = createDataSource(t.databaseUrl);
        await dataSource.initialize();
        try {
            const client = new pg.Client({ connectionString: t.databaseUrl });
            await client.connect();
            try {
                const column = await client.query(
                    `SELECT data_type, udt_name, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'story' AND column_name = 'company'`,
                );
                expect(column.rows).toEqual([{ data_type: 'USER-DEFINED', udt_name: 'story_company_enum', is_nullable: 'NO', column_default: "'natural'::story_company_enum" }]);
                const quietColumns = await client.query(
                    `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'message' AND column_name IN ('alone_wish', 'present_character_ids') ORDER BY column_name`,
                );
                expect(quietColumns.rows).toEqual([
                    { column_name: 'alone_wish', data_type: 'text', is_nullable: 'YES' },
                    { column_name: 'present_character_ids', data_type: 'jsonb', is_nullable: 'YES' },
                ]);
            } finally {
                await client.end();
            }
            // PaintedRooms, Signature, IntroducedAs, Introductions, StageWeather, ExpressionFrames, MessageRevision, QuietMessage then StoryCompany come down; the rest stays.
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
            const gone = new pg.Client({ connectionString: t.databaseUrl });
            await gone.connect();
            try {
                expect((await gone.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'story' AND column_name = 'company'`)).rows).toEqual([]);
                expect((await gone.query(`SELECT 1 FROM pg_type WHERE typname = 'story_company_enum'`)).rows).toEqual([]);
                expect((await gone.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'message' AND column_name IN ('alone_wish', 'present_character_ids', 'state_revision')`)).rows).toEqual([]);
                expect((await gone.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'character_expression' AND column_name = 'frames'`)).rows).toEqual([]);
            } finally {
                await gone.end();
            }
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual([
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
            expect((await t.http.get(`/api/stories/${story.id}`).expect(200)).body.style.company).toBe('natural');
        } finally {
            await dataSource.destroy();
        }
    });
});
