import { describe, expect, it } from 'vitest';

import { buildJudgePrompt, JudgePromptInput } from '../src/manager/chat/judge/judge-prompt.js';
import { quietStateFor } from '../src/manager/chat/company/quiet.js';
import { charactersOnStage, memoryIsAbout, memoryNamesAnyOf } from '../src/manager/chat/memory/present.js';
import { readMeanwhile } from '../src/manager/chat/meanwhile/meanwhile.js';
import { mentionsName, nameForms, startsWithName } from '../src/manager/chat/names.js';
import { buildExtractionPrompt } from '../src/manager/chat/memory/memory-prompt.js';
import { buildTurnPrompt, PromptLayersInput, TurnPromptInput } from '../src/manager/chat/turn/prompt.js';
import type { ReplyPart } from '../src/manager/chat/turn/reply-parser.js';
import { THAI_MEANING_RULE } from '../src/manager/chat/thai-meaning.js';
import { Pov, ReplyLength, Tense } from '../src/model/story/entities/story.entity.js';

/**
 * Tickets 05 and 06 (.scratch/lives-of-their-own/issues/): own aims, busy, traces and named
 * Meanwhiles in every Story; one shared Thai reading rule in the turn, Judge and Memory prompts,
 * and the card's rule on forms of address. The eval idioms stay out of every prompt.
 */

const IDIOMS = ['น้ำขึ้นให้รีบตัก', 'ขี่ช้างจับตั๊กแตน', 'ปิดทองหลังพระ', 'วัวหายล้อมคอก', 'น้อยใจตัวเอง', 'ถ้ารู้ก็ดี'];

function layers(): PromptLayersInput {
    return {
        story: {
            setting: 'A harbour bookshop.',
            pov: Pov.Second,
            tense: Tense.Present,
            replyLength: ReplyLength.Medium,
            characters: [
                {
                    name: 'Mira Vance',
                    appearance: 'Tall.',
                    personality: 'Dry.',
                    voice: 'Short, teasing sentences.',
                    exampleLines: [],
                    background: 'Mira runs the bookshop and is behind on the winter rent.',
                    secrets: '',
                },
                {
                    name: 'June',
                    appearance: 'Neat.',
                    personality: 'Brisk.',
                    voice: 'Calls everyone by name; never uses pet names.',
                    exampleLines: [],
                    background: 'June keeps the guild ledger.',
                    secrets: '',
                },
            ],
        },
        identity: { name: 'Ash', description: 'The new keeper.' },
        scene: null,
        bonds: [],
        arcs: [],
        memories: [],
    };
}

function turn(extra: Partial<TurnPromptInput> = {}): TurnPromptInput {
    return { ...layers(), history: [{ role: 'assistant', text: '@Mira Vance: The lamp is out.' }], userText: 'I climb to the lamp.', present: ['Mira Vance'], ...extra };
}

function judge(): JudgePromptInput {
    return {
        cast: [{ name: 'Mira Vance', personality: 'Dry.', arcDirection: '' }],
        identityName: 'Ash',
        bonds: [],
        arcs: [{ name: 'Mira Vance', steps: [] }],
        scene: null,
        recent: [],
        userText: 'Ash asks Mira about the rent.',
        aiText: '@Mira Vance: I will manage.',
    };
}

describe('06 Thai and voices: one shared rule, no idioms, forms of address', () => {
    it('puts the same Thai reading rule in the turn, Judge and Memory extraction prompts', () => {
        const turnPrompt = buildTurnPrompt(turn());
        const judgePrompt = buildJudgePrompt(judge());
        const memoryPrompt = buildExtractionPrompt({
            cast: ['Mira Vance'],
            identityName: 'Ash',
            present: ['Mira Vance'],
            memories: [],
            beliefs: [],
            userText: 'Ash ถาม Mira เรื่องค่าเช่า',
            aiText: '@Mira Vance: I will manage.',
        });
        expect(turnPrompt.messages[0].content).toContain(THAI_MEANING_RULE);
        expect(judgePrompt.messages[0].content).toContain(THAI_MEANING_RULE);
        expect(memoryPrompt.messages[0].content).toContain(THAI_MEANING_RULE);
        for (const prompt of [turnPrompt, judgePrompt, memoryPrompt]) {
            const all = prompt.messages.map((message) => message.content).join('\n');
            for (const idiom of IDIOMS) expect(all).not.toContain(idiom);
        }
    });

    it('keeps the card rule on forms of address in every turn prompt', () => {
        const system = buildTurnPrompt(turn()).messages[0].content;
        expect(system).toContain("A Character's card rule on how they address others holds");
        expect(system).toContain('a Character who uses no pet names uses none');
        expect(system).toContain('a special name belongs only to the Character the card gives it to');
    });
});

describe('05 Aims and traces: few short lines in every Story', () => {
    it('adds own aim, busy-when-invited and traces lines to the cached system message', () => {
        const prompt = buildTurnPrompt(turn());
        const system = prompt.messages[0].content;
        expect(system).toContain('Each Character also has a life and aim of their own on their card (work, family, a craft, a worry), not about Ash');
        expect(system).toContain('keep it going beside the errand they are after now');
        expect(system).toContain('A Character called or invited is sometimes busy: they put it off or leave early, with a reason from their own life');
        expect(system).toContain('not when it is urgent, not for a standing appointment, and never twice in a row for the same Character');
        expect(system).toContain('Now and then a Character present may mention what an absent Character is doing, from the Meanwhiles in play');
        expect(system).toContain('never a Secret, and not in every reply');
        // The Narrator already sees the card's background and the errand Goal; both stay in the prompt.
        expect(system).toContain('Mira runs the bookshop and is behind on the winter rent.');
        const withGoal = buildTurnPrompt(
            turn({
                details: { place: null, weather: null, outfits: [], goals: [{ name: 'Mira Vance', goal: 'Get the lamp lit before the ship passes' }] },
            }),
        );
        expect(withGoal.messages.at(-1)!.content).toContain('What they are after: Mira Vance, Get the lamp lit before the ship passes.');
    });
});

const CAST_NAMES = [
    'Dame Isolde Blauvelt',
    'Lady Aurelie Vellacourt',
    'Juniper "June" Verdane',
    'Mira Vance',
    'Kai',
];
const CAST_MEMBERS = CAST_NAMES.map((name, index) => ({ id: index + 1, name }));

describe('05 review: names in prose (title, quoted nickname, plain two-word, one word)', () => {
    it('reads the full name, quoted nickname and given name after a title; never a title alone', () => {
        expect(nameForms('Dame Isolde Blauvelt', CAST_NAMES)).toEqual(['dame isolde blauvelt', 'isolde']);
        expect(nameForms('Lady Aurelie Vellacourt', CAST_NAMES)).toEqual(['lady aurelie vellacourt', 'aurelie']);
        expect(nameForms('Juniper "June" Verdane', CAST_NAMES)).toEqual(["juniper 'june' verdane", 'june', 'juniper']);
        expect(nameForms('Mira Vance', CAST_NAMES)).toEqual(['mira vance', 'mira']);
        expect(nameForms('Kai', CAST_NAMES)).toEqual(['kai']);

        expect(mentionsName('Dame Isolde Blauvelt brushed her mare.', 'Dame Isolde Blauvelt', CAST_NAMES)).toBe(true);
        expect(mentionsName('Isolde brushed her mare.', 'Dame Isolde Blauvelt', CAST_NAMES)).toBe(true);
        expect(mentionsName('Dame brushed her mare.', 'Dame Isolde Blauvelt', CAST_NAMES)).toBe(false);
        expect(mentionsName('Lady Fox arrived.', 'Lady Aurelie Vellacourt', CAST_NAMES)).toBe(false);
        expect(mentionsName('Aurelie waited by the door.', 'Lady Aurelie Vellacourt', CAST_NAMES)).toBe(true);
        expect(mentionsName('June baked bread before dawn.', 'Juniper "June" Verdane', CAST_NAMES)).toBe(true);
        expect(mentionsName('Juniper baked bread before dawn.', 'Juniper "June" Verdane', CAST_NAMES)).toBe(true);
        expect(mentionsName('Mira lit the lamp.', 'Mira Vance', CAST_NAMES)).toBe(true);
        expect(mentionsName('Kai sold the nets.', 'Kai', CAST_NAMES)).toBe(true);
    });

    it('never matches a word two cast members share, while full names still match', () => {
        const twoMiras = ['Mira Vance', 'Mira Jones'];
        expect(nameForms('Mira Vance', twoMiras)).toEqual(['mira vance']);
        expect(nameForms('Mira Jones', twoMiras)).toEqual(['mira jones']);
        expect(mentionsName('Mira lit the lamp.', 'Mira Vance', twoMiras)).toBe(false);
        expect(mentionsName('Mira lit the lamp.', 'Mira Jones', twoMiras)).toBe(false);
        expect(mentionsName('Mira Vance lit the lamp.', 'Mira Vance', twoMiras)).toBe(true);
        expect(mentionsName('Mira Jones lit the lamp.', 'Mira Jones', twoMiras)).toBe(true);

        const twoJunes = ['Juniper "June" Verdane', 'June Smith'];
        expect(nameForms('Juniper "June" Verdane', twoJunes)).toEqual(["juniper 'june' verdane", 'juniper']);
        expect(mentionsName('June baked bread.', 'Juniper "June" Verdane', twoJunes)).toBe(false);
        expect(mentionsName('June baked bread.', 'June Smith', twoJunes)).toBe(false);
        expect(mentionsName('Juniper "June" Verdane baked bread.', 'Juniper "June" Verdane', twoJunes)).toBe(true);
    });

    it('quiet appointments and visits use the same name forms', () => {
        const start = { role: 'assistant' as const, text: 'They left.', alone: 'start' as const, present: [] };
        const allowed = (who: string) =>
            quietStateFor({
                messages: [start],
                cast: CAST_MEMBERS,
                loose: [{ text: `appointment: ${who} with Ash at noon`, state: 'open', cause: null }],
            }).allowedAppointments;
        expect(allowed('Isolde')).toEqual(['Dame Isolde Blauvelt']);
        expect(allowed('June')).toEqual(['Juniper "June" Verdane']);
        expect(allowed('Mira')).toEqual(['Mira Vance']);
        expect(allowed('Kai')).toEqual(['Kai']);
        expect(allowed('Dame')).toEqual([]);
        expect(allowed('Lady')).toEqual([]);

        const used = (present: string[]) =>
            quietStateFor({
                messages: [start, { role: 'assistant', text: 'Later.', alone: null, present }],
                cast: CAST_MEMBERS,
                loose: [{ text: 'appointment: Isolde with Ash at noon', state: 'open', cause: null }],
            }).usedAppointments;
        expect(used(['Isolde'])).toEqual(['Dame Isolde Blauvelt']);
        expect(used(['Lady'])).toEqual([]);
        expect(used(['Dame Isolde Blauvelt'])).toEqual(['Dame Isolde Blauvelt']);

        const twoMiras = [
            { id: 1, name: 'Mira Vance' },
            { id: 2, name: 'Mira Jones' },
        ];
        expect(
            quietStateFor({ messages: [start], cast: twoMiras, loose: [{ text: 'appointment: Mira with Ash at noon', state: 'open', cause: null }] })
                .allowedAppointments,
        ).toEqual([]);
        expect(
            quietStateFor({ messages: [start], cast: twoMiras, loose: [{ text: 'appointment: Mira Vance with Ash at noon', state: 'open', cause: null }] })
                .allowedAppointments,
        ).toEqual(['Mira Vance']);
    });

    it('Memory about and presence use the same name forms; a speech mention alone is not on stage', () => {
        expect(memoryNamesAnyOf('Isolde brushed her mare.', ['Dame Isolde Blauvelt'])).toBe(true);
        expect(memoryNamesAnyOf('June baked bread.', ['Juniper "June" Verdane'])).toBe(true);
        expect(memoryNamesAnyOf('Mira lit the lamp.', ['Mira Vance'])).toBe(true);
        expect(memoryNamesAnyOf('Kai left the quay.', ['Kai'])).toBe(true);
        expect(memoryNamesAnyOf('Dame brushed her mare.', ['Dame Isolde Blauvelt'])).toBe(false);
        expect(memoryIsAbout('Lady Fox arrived.', ['Lady Aurelie Vellacourt'], 'Ash')).toBe(false);
        expect(memoryIsAbout('Aurelie arrived.', ['Lady Aurelie Vellacourt'], 'Ash')).toBe(true);
        expect(memoryNamesAnyOf('Mira lit the lamp.', ['Mira Vance', 'Mira Jones'])).toBe(false);
        expect(memoryNamesAnyOf('Mira Vance lit the lamp.', ['Mira Vance', 'Mira Jones'])).toBe(true);

        const miraSpeaking: ReplyPart = { kind: 'speech', characterId: 4, speakerName: 'Mira Vance', text: 'Isolde is at the archive.' };
        expect(charactersOnStage(CAST_MEMBERS, [miraSpeaking]).map((character) => character.name)).toEqual(['Mira Vance']);
        expect(
            charactersOnStage(CAST_MEMBERS, [
                miraSpeaking,
                { kind: 'narration', text: 'Lady Fox waited by the door.' },
            ]).map((character) => character.name),
        ).toEqual(['Mira Vance']);
        expect(
            charactersOnStage(CAST_MEMBERS, [
                { kind: 'speech', characterId: 4, speakerName: 'Mira Vance', text: 'June took the ledger, and Kai is at the quay.' },
                { kind: 'narration', text: 'Isolde brushed her mare.' },
            ]).map((character) => character.name),
        ).toEqual(['Dame Isolde Blauvelt', 'Mira Vance']);
        expect(charactersOnStage(CAST_MEMBERS, [{ kind: 'narration', text: 'June waited at the door.' }]).map((character) => character.name)).toEqual([
            'Juniper "June" Verdane',
        ]);
        expect(charactersOnStage(CAST_MEMBERS, [{ kind: 'narration', text: 'Kai waited at the door.' }]).map((character) => character.name)).toEqual(['Kai']);
        expect(
            charactersOnStage(CAST_MEMBERS, [{ kind: 'speech', characterId: 5, speakerName: 'Kai', text: 'Mira is coming.' }]).map((character) => character.name),
        ).toEqual(['Kai']);
    });

    it('Meanwhile starts-with check accepts the same forms and still prefixes anything else', () => {
        const text = JSON.stringify({
            meanwhile: [
                { character: 'Dame Isolde Blauvelt', did: 'Isolde brushed her mare.', goal: null },
                { character: 'Juniper "June" Verdane', did: 'June baked bread before dawn.', goal: null },
                { character: 'Mira Vance', did: 'Mira lit the lamp.', goal: null },
                { character: 'Kai', did: 'Kai sold the nets.', goal: null },
            ],
        });
        expect(readMeanwhile(text, CAST_NAMES, 'Ash')!.map((entry) => entry.did)).toEqual([
            'Isolde brushed her mare.',
            'June baked bread before dawn.',
            'Mira lit the lamp.',
            'Kai sold the nets.',
        ]);
        expect(startsWithName('Dame Isolde Blauvelt brushed her mare.', 'Dame Isolde Blauvelt', CAST_NAMES)).toBe(true);
        expect(startsWithName('Dame brushed her mare.', 'Dame Isolde Blauvelt', CAST_NAMES)).toBe(false);
        expect(startsWithName('Lady brushed her hair.', 'Lady Aurelie Vellacourt', CAST_NAMES)).toBe(false);
        expect(startsWithName('Mira lit the lamp.', 'Mira Vance', ['Mira Vance', 'Mira Jones'])).toBe(false);
        expect(startsWithName('Mira Vance lit the lamp.', 'Mira Vance', ['Mira Vance', 'Mira Jones'])).toBe(true);

        const titleAlone = readMeanwhile(
            JSON.stringify({ meanwhile: [{ character: 'Lady Aurelie Vellacourt', did: 'Lady brushed her hair.', goal: null }] }),
            ['Lady Aurelie Vellacourt'],
            'Ash',
        );
        expect(titleAlone![0].did).toBe('Lady Aurelie Vellacourt lady brushed her hair.');
        const shared = readMeanwhile(
            JSON.stringify({ meanwhile: [{ character: 'Mira Vance', did: 'Mira lit the lamp.', goal: null }] }),
            ['Mira Vance', 'Mira Jones'],
            'Ash',
        );
        expect(shared![0].did).toBe('Mira Vance mira lit the lamp.');
    });
});
