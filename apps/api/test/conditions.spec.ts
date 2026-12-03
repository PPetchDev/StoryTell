import { DetailKind } from '../src/model/ledger/entities/detail-change.entity.js';
import { buildTurnPrompt, TurnPromptInput } from '../src/manager/chat/turn/prompt.js';
import { Pov, ReplyLength, Tense } from '../src/model/story/entities/story.entity.js';
import { applyConditions, ConditionRecord, conditionsBlock, currentConditions, judgeConditionsSection, promptConditions, readJudgedConditionsFrom, withConditionsJudge } from '../src/manager/chat/details/conditions.js';

/**
 * Conditions (.scratch/scene-state/spec.md): how the user and each Character are right now in body
 * or senses ("left ankle twisted, cannot run"). The Judge gives the changes, the code decides; the
 * Narrator, the Scene note and the Reply check read them; the user can change or clear one.
 */

const MIRA = 1;
const TOBIAS = 2;
const CAST = [
    { id: MIRA, name: 'Mira Vance' },
    { id: TOBIAS, name: 'Tobias Hale' },
];

const record = (characterId: number | null, value: string, messageId: number | null = 10): ConditionRecord => ({ kind: DetailKind.Condition, characterId, value, messageId });

describe('Conditions: as they stand', () => {
    it('keeps the newest of each person, the user’s with no Character, and an empty one clears it', () => {
        const current = currentConditions([
            record(MIRA, 'left ankle twisted', 10),
            record(null, 'soaked to the skin', 11),
            { kind: DetailKind.Outfit, characterId: TOBIAS, value: 'a flour-dusted apron', messageId: 11 },
            record(TOBIAS, 'drunk', 12),
            record(MIRA, 'left ankle twisted, cannot run', 13),
            record(TOBIAS, '', 14),
        ]);

        expect(current).toEqual([
            { characterId: null, condition: 'soaked to the skin', byUser: false, messageId: 11 },
            { characterId: MIRA, condition: 'left ankle twisted, cannot run', byUser: false, messageId: 13 },
        ]);
    });

    it('marks the user’s own edit, which has no Message', () => {
        expect(currentConditions([record(MIRA, 'blindfolded', null)])).toEqual([{ characterId: MIRA, condition: 'blindfolded', byUser: true, messageId: null }]);
    });
});

describe('Conditions: what one judgement changes', () => {
    const input = { current: currentConditions([record(MIRA, 'left ankle twisted')]), cast: CAST, sittingOut: [], identityName: 'Ash' };

    it('takes a new one, a change and a clear, for the user or a Character, matched loosely by name', () => {
        const { changes } = applyConditions(input, [
            { who: 'tobias hale', condition: 'drunk, slurring his words' },
            { who: 'Ash', condition: 'soaked and shivering' },
            { who: 'Mira Vance', condition: '' },
        ]);

        expect(changes).toEqual([
            { kind: DetailKind.Condition, characterId: TOBIAS, value: 'drunk, slurring his words' },
            { kind: DetailKind.Condition, characterId: null, value: 'soaked and shivering' },
            { kind: DetailKind.Condition, characterId: MIRA, value: '' },
        ]);
    });

    it('reads "{user}", "you" and "the user" as the user', () => {
        for (const who of ['{user}', 'you', 'The user']) {
            expect(applyConditions(input, [{ who, condition: 'hands bound' }]).changes).toEqual([{ kind: DetailKind.Condition, characterId: null, value: 'hands bound' }]);
        }
    });

    it('drops an unknown name, a Character sitting out, an unchanged one, a clear of nothing and a second for one person', () => {
        const { changes, rejected } = applyConditions({ ...input, sittingOut: [TOBIAS] }, [
            { who: 'Nara', condition: 'asleep' },
            { who: 'Tobias Hale', condition: 'asleep' },
            { who: 'Mira Vance', condition: 'Left ankle twisted' },
            { who: 'Ash', condition: '' },
            { who: 'Ash', condition: 'exhausted' },
            { who: 'Ash', condition: 'asleep' },
        ]);

        expect(changes).toEqual([{ kind: DetailKind.Condition, characterId: null, value: 'exhausted' }]);
        expect(rejected).toHaveLength(5);
    });

    it('takes at most three in a turn and cuts one to its cap at a word', () => {
        const { changes } = applyConditions({ ...input, cast: [...CAST, { id: 3, name: 'Nara' }] }, [
            { who: 'Ash', condition: 'exhausted' },
            { who: 'Tobias Hale', condition: 'drunk' },
            { who: 'Nara', condition: `bruised ${'and battered '.repeat(20)}` },
            { who: 'Mira Vance', condition: 'asleep' },
        ]);

        expect(changes).toHaveLength(3);
        expect(changes[2].value.length).toBeLessThanOrEqual(120);
        // Cut between words, never inside one.
        expect(`bruised ${'and battered '.repeat(20)}`.startsWith(`${changes[2].value} `)).toBe(true);
    });
});

describe('Conditions: the Judge', () => {
    const current = currentConditions([record(MIRA, 'left ankle twisted', 5), record(null, 'soaked', 40)]);
    const messageIds = Array.from({ length: 41 }, (_, index) => index + 1);

    it('shows each person as they stand, the user first, with the age of an old one, then the rule and the field', () => {
        const section = judgeConditionsSection(current, CAST, 'Ash', messageIds);

        expect(section).toContain('Ash (the user): soaked');
        expect(section).toContain('Mira Vance: left ankle twisted (last noted 36 messages ago)');
        expect(section).toContain('Tobias Hale: none');
        expect(section).toContain('"conditions"');
        expect(section).toMatch(/never a feeling/i);
    });

    it('adds the field to the reply shape and the section after the exchange, and reads the answer', () => {
        const prompt = withConditionsJudge(
            {
                messages: [
                    { role: 'system' as const, content: 'Answer with JSON {"bond_changes":[]}.' },
                    { role: 'user' as const, content: 'The latest exchange.' },
                ],
                maxTokens: 100,
            },
            '# Conditions\nAsh (the user): none',
        );

        expect(prompt.messages[0].content).toContain('"conditions":[{"who":"...","condition":"..."}]');
        expect(prompt.messages[1].content).toBe('The latest exchange.\n\n# Conditions\nAsh (the user): none');
        expect(prompt.maxTokens).toBeGreaterThan(100);

        expect(readJudgedConditionsFrom('```json\n{"bond_changes":[],"conditions":[{"who":"Mira Vance","condition":"limping"},{"who":"Ash","condition":null},{"condition":"x"},{"who":"Tobias Hale","condition":3}]}\n```')).toEqual([
            { who: 'Mira Vance', condition: 'limping' },
            { who: 'Ash', condition: '' },
        ]);
        expect(readJudgedConditionsFrom('not json')).toEqual([]);
    });
});

describe('Conditions: what the Narrator reads', () => {
    it('one line each under their name, the user as the worn identity, told they hold until the story ends them; nothing without any', () => {
        const people = promptConditions(currentConditions([record(MIRA, 'left ankle twisted', 5), record(null, 'soaked', 6), record(99, 'gone from the cast', 7)]), CAST, 'Ash');
        expect(people).toEqual([
            { name: 'Ash', condition: 'soaked' },
            { name: 'Mira Vance', condition: 'left ankle twisted' },
        ]);

        const block = conditionsBlock(people)!;
        expect(block).toContain('- Ash: soaked');
        expect(block).toContain('- Mira Vance: left ankle twisted');
        expect(block).toMatch(/until the story ends/);
        expect(conditionsBlock([])).toBeNull();
    });
});

describe('Conditions: the turn prompt', () => {
    const turn: TurnPromptInput = {
        story: {
            setting: 'A lighthouse.',
            pov: Pov.Third,
            tense: Tense.Past,
            replyLength: ReplyLength.Medium,
            characters: [{ name: 'Mira Vance', appearance: '', personality: 'Dry.', voice: '', exampleLines: [], background: '', secrets: '' }],
        },
        identity: { name: 'Ash', description: 'The new keeper.' },
        scene: null,
        bonds: [],
        arcs: [],
        memories: [],
        history: [],
        userText: 'I climb the stair.',
    };
    const conditions = [{ name: 'Mira Vance', condition: 'left ankle twisted, cannot run' }];
    const closing = (input: TurnPromptInput) => buildTurnPrompt(input).messages.map((message) => message.content).join('\n');

    it('reads them in the trailing blocks; without any the prompt is as before; an Epilogue never has them', () => {
        expect(closing({ ...turn, conditions })).toContain('- Mira Vance: left ankle twisted, cannot run');
        expect(buildTurnPrompt({ ...turn, conditions: [] }).messages).toEqual(buildTurnPrompt(turn).messages);
        const epilogue = { ...turn, userText: null, epilogue: { endingName: 'The light kept', note: '' }, conditions };
        expect(closing(epilogue)).not.toContain('left ankle twisted');
    });
});
