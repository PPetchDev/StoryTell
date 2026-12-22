import { describe, expect, it } from 'vitest';

import {
    BOND_STRETCH_MAX_EXCHANGES,
    BOND_STRETCH_MAX_TOKENS,
    BOND_STRETCH_REPLIES,
    BondStretchAnswer,
    BondStretchInput,
    bondStretchDue,
    bondStretchExchanges,
    boundBondStretchExchanges,
    buildBondStretchPrompt,
    parseBondStretch,
    stepBondStretchLevels,
    voteBondStretch,
} from '../src/manager/chat/bond-stretch/bond-stretch.js';
import { UnparseableOutputError } from '../src/errors/model-gateway.errors.js';
import { MessageKind } from '../src/model/chat/entities/message.entity.js';
import { BondLevels } from '../src/model/ledger/bond-axes.js';

/**
 * Bonds over a stretch (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md): the
 * Bond-only prompt, parsing, the one-step rule, majority voting over three answers, and when a
 * look is due.
 */

const MIRA = { id: 1, name: 'Mira Vance', personality: 'Dry humour, direct about what she wants, warm once she trusts someone.' };
const KAI = { id: 2, name: 'Kai', personality: 'Cheerful, nosy.' };
const JUNE = { id: 3, name: 'Juniper "June" Verdane', personality: 'Organised.' };

const LEVELS: BondLevels = { trust: 1, affection: 1, desire: 1, tension: 0 };

function input(extra: Partial<BondStretchInput> = {}): BondStretchInput {
    return {
        cast: [MIRA, KAI],
        identityName: 'Ash',
        bonds: [
            { fromCharacterId: 1, toCharacterId: null, label: 'curious warmth', description: 'She likes Ash and is waiting to see whether he will ask.', levels: { ...LEVELS } },
            { fromCharacterId: 2, toCharacterId: null, label: 'Polite distance', description: 'Kai keeps to his own business.', levels: { trust: 0, affection: 0, desire: 0, tension: 1 } },
        ],
        exchanges: [
            { messageId: 11, position: 2, userText: 'Ash helps Mira shelve the new delivery.', aiText: 'Mira handed him a stack and almost smiled.' },
            { messageId: 13, position: 4, userText: 'Ash keeps his promise to fix the shelf.', aiText: 'Mira ran her hand over the mended wood.' },
        ],
        ...extra,
    };
}

const answer = (changes: BondStretchAnswer['bondChanges']): BondStretchAnswer => ({ bondChanges: changes });
const mira = (trust: number, moments: number[] = [1], extra: Record<string, unknown> = {}) => ({
    from: 'Mira Vance',
    to: 'user',
    label: '',
    description: '',
    levels: { ...LEVELS, trust },
    cause: 'They shared a warm day and kept a promise.',
    moments,
    ...extra,
});

describe('Bond stretch: the prompt', () => {
    it('carries the Bond rules, measured Bonds only, beliefs, and numbered exchanges since the last look', () => {
        const prompt = buildBondStretchPrompt(
            input({
                cast: [MIRA, { ...KAI, sittingOut: true }, JUNE],
                bonds: [
                    ...input().bonds,
                    { fromCharacterId: 2, toCharacterId: 3, label: 'Old friends', description: 'They grew up together.', levels: null },
                ],
                beliefs: [{ characterName: 'Mira Vance', text: '{user} keeps his word.' }],
                judgeMovesInStretch: [{ fromCharacterId: 1, toCharacterId: null, before: { ...LEVELS }, after: { ...LEVELS, trust: 2 } }],
                exchanges: [
                    { messageId: 11, position: 2, userText: 'Ash helps Mira shelve the new delivery.', aiText: '@Mira Vance: Put those on the counter.' },
                    { messageId: 13, position: 4, userText: null, aiText: '@Mira Vance: You came back.' },
                ],
            }),
        );
        const system = prompt.messages[0].content;
        const user = prompt.messages[1].content;
        expect(prompt.maxTokens).toBe(BOND_STRETCH_MAX_TOKENS);
        expect(system).toContain('Bond rules:');
        expect(system).toContain('A good in-story day together may move a level ONE step');
        expect(system).toContain("Every change gives the Bond's label and description as they should read now");
        expect(system).toContain('never send new words alone');
        expect(system).toContain('may state only what this stretch itself shows');
        expect(system).toContain('never give the Character credit for what the user did');
        expect(system).toContain('A level the Judge already moved inside this stretch is not moved again the same way');
        expect(system).toContain('"label":"...","description":"..."');
        expect(system).toContain('"moments":[1,4]');
        expect(system).not.toContain('Arc rules:');
        expect(system).not.toContain('Expression rule:');
        expect(user).toContain('# Current Bonds');
        expect(user).toContain('Mira Vance → user: "curious warmth"');
        expect(user).toContain('Trust: inclined to trust (1)');
        expect(user).toContain('Kai → user: "Polite distance"');
        expect(user).not.toContain('Old friends');
        expect(user).toContain('Kai: Cheerful, nosy. [SITTING OUT:');
        expect(user).toContain('# Beliefs');
        expect(user).toContain('- Mira Vance believes: Ash keeps his word.');
        expect(user).toContain('# Already moved by the Judge inside this stretch');
        expect(user).toContain('- Mira Vance → user: Trust 1 → 2');
        expect(user).toContain('### Exchange 1\nAsh: Ash helps Mira shelve the new delivery.');
        expect(user).toContain('### Exchange 2 (the latest)\n(Ash did nothing new; the story went on.)');
        expect(user).not.toContain('Established facts');
        expect(user).not.toContain('Current Scene');
    });
});

describe('Bond stretch: parsing', () => {
    it('reads the JSON loosely, keeps valid moments, levels and new words, and drops items without from and to', () => {
        const parsed = parseBondStretch(
            'Here it is:\n' +
                JSON.stringify({
                    bond_changes: [
                        {
                            from: 'Mira Vance',
                            to: 'user',
                            label: ' Trusting ',
                            description: ' She trusts Ash now. ',
                            levels: { trust: 2, affection: 99, desire: 'x', tension: 0 },
                            cause: 'A good day.',
                            moments: [1, '2', 2.5, -1],
                        },
                        { from: 'Mira Vance', levels: {}, cause: 'No target.', moments: [1] },
                        'not an object',
                    ],
                }),
        );
        expect(parsed.bondChanges).toHaveLength(1);
        expect(parsed.bondChanges[0]).toEqual({
            from: 'Mira Vance',
            to: 'user',
            label: 'Trusting',
            description: 'She trusts Ash now.',
            levels: { trust: 2, tension: 0 },
            cause: 'A good day.',
            moments: [1, 2],
        });
    });

    it('throws UnparseableOutputError when there is no JSON object or it cannot be read', () => {
        expect(() => parseBondStretch('No JSON here.')).toThrow(UnparseableOutputError);
        expect(() => parseBondStretch('{broken')).toThrow(UnparseableOutputError);
        expect(() => parseBondStretch('[1,2]')).toThrow(UnparseableOutputError);
    });
});

describe('Bond stretch: one step a level a run', () => {
    it('moves each axis at most one step, tension included, and stays in range', () => {
        const current: BondLevels = { trust: 1, affection: -2, desire: 0, tension: 2 };
        const up = stepBondStretchLevels(current, { trust: 3, tension: 3 });
        expect(up.levels).toEqual({ trust: 2, affection: -2, desire: 0, tension: 3 });
        expect(up.clamped).toEqual(['Trust 1 → 3 clamped to 2']);
        const down = stepBondStretchLevels(current, { affection: -3, tension: -3 });
        expect(down.levels).toEqual({ trust: 1, affection: -3, desire: 0, tension: 1 });
        expect(down.clamped).toEqual(['Tension 2 → -3 clamped to 1']);
        expect(stepBondStretchLevels({ ...current, trust: 3 }, { trust: 3 }).levels.trust).toBe(3);
        expect(stepBondStretchLevels(current, null).levels).toEqual(current);
    });
});

describe('Bond stretch: voting over three answers', () => {
    it('keeps a change two answers agree on, keeping the label and description as they stand', () => {
        const result = voteBondStretch(input(), [
            answer([mira(2, [1, 2])]),
            answer([mira(2, [2])]),
            answer([]),
        ]);
        expect(result.readable).toBe(3);
        expect(result.changes).toHaveLength(1);
        expect(result.changes[0]).toMatchObject({
            fromCharacterId: 1,
            toCharacterId: null,
            fromName: 'Mira Vance',
            toName: null,
            label: 'curious warmth',
            description: 'She likes Ash and is waiting to see whether he will ask.',
            levels: { trust: 2, affection: 1, desire: 1, tension: 0 },
            cause: 'They shared a warm day and kept a promise.',
            moments: [1, 2],
        });
        expect(result.changes[0].event).toBe('Across exchanges 1, 2 (replies #2, #4): They shared a warm day and kept a promise.');
    });

    it('drops a change only one answer gave, and keeps nothing when all three differ', () => {
        const one = voteBondStretch(input(), [answer([mira(2)]), answer([]), answer([])]);
        expect(one.changes).toEqual([]);
        expect(one.rejected).toContain('Bond Mira Vance → user: no axis moved the same way in 2 of 3 readable answers');
        const allDifferent = voteBondStretch(input(), [
            answer([mira(2)]),
            answer([{ ...mira(1), levels: { ...LEVELS, affection: 2 } }]),
            answer([{ ...mira(1), levels: { ...LEVELS, desire: 2 } }]),
        ]);
        expect(allDifferent.changes).toEqual([]);
        expect(allDifferent.rejected.filter((line) => line.includes('no axis moved the same way'))).toHaveLength(1);
    });

    it('votes axis by axis: two answers agreeing on Trust keep it even when Tension is split', () => {
        const result = voteBondStretch(input(), [
            answer([{ ...mira(2), levels: { ...LEVELS, trust: 2, tension: 1 } }]),
            answer([{ ...mira(2), levels: { ...LEVELS, trust: 2, tension: 0 } }]),
            answer([{ ...mira(1), levels: { ...LEVELS, trust: 1, tension: 0 } }]),
        ]);
        expect(result.changes).toHaveLength(1);
        expect(result.changes[0].levels).toEqual({ trust: 2, affection: 1, desire: 1, tension: 0 });
        // Each axis needs its own majority; one answer alone on Affection does not move it.
        const split = voteBondStretch(input(), [
            answer([{ ...mira(2), levels: { ...LEVELS, trust: 2, affection: 2 } }]),
            answer([{ ...mira(2), levels: { ...LEVELS, trust: 2, affection: 1 } }]),
            answer([{ ...mira(1), levels: { ...LEVELS, trust: 1, affection: 1 } }]),
        ]);
        expect(split.changes[0].levels).toEqual({ trust: 2, affection: 1, desire: 1, tension: 0 });
    });

    it('keeps nothing when fewer than two answers are readable', () => {
        const result = voteBondStretch(input(), [answer([mira(2)]), null, null]);
        expect(result.readable).toBe(1);
        expect(result.changes).toEqual([]);
        expect(result.rejected).toEqual(['fewer than 2 readable answers']);
    });

    it('agrees on the levels after the one-step rule: two asks that want +3 and +1 both become +1', () => {
        const result = voteBondStretch(input(), [
            answer([mira(3)]),
            answer([{ ...mira(2), levels: { ...LEVELS, trust: 2 } }]),
            answer([]),
        ]);
        expect(result.changes).toHaveLength(1);
        expect(result.changes[0].levels.trust).toBe(2);
    });

    it('requires moments in the stretch and a cause for each agreeing answer', () => {
        const noMoments = voteBondStretch(input(), [answer([mira(2, [])]), answer([mira(2, [])]), answer([mira(2, [])])]);
        expect(noMoments.changes).toEqual([]);
        expect(noMoments.rejected.every((line) => line.includes('moments must be exchange numbers 1 to 2'))).toBe(true);
        const outside = voteBondStretch(input(), [answer([mira(2, [3])]), answer([mira(2, [1, 3])]), answer([mira(2, [1])])]);
        expect(outside.changes).toEqual([]);
        const noCause = voteBondStretch(input(), [
            answer([mira(2, [1], { cause: '' })]),
            answer([mira(2, [1], { cause: '' })]),
            answer([]),
        ]);
        expect(noCause.changes).toEqual([]);
        // Two answers agree on the levels but one lacks moments: only one valid answer, so nothing is kept.
        const half = voteBondStretch(input(), [answer([mira(2, [1])]), answer([mira(2, [])]), answer([])]);
        expect(half.changes).toEqual([]);
    });

    it('drops unknown names, self-Bonds, sitting-out Characters, unmeasured Bonds and no-op levels', () => {
        const sitting = input({ sittingOut: [2] });
        const result = voteBondStretch(
            input({
                bonds: [
                    ...input().bonds,
                    { fromCharacterId: 1, toCharacterId: 2, label: 'Old friends', description: 'They grew up together.', levels: null },
                ],
            }),
            [
                answer([
                    mira(2, [1], { from: 'Nobody' }),
                    mira(2, [1], { from: 'Mira Vance', to: 'Mira Vance' }),
                    { ...mira(2, [1]), to: 'Kai' },
                    mira(1, [1]),
                    { ...mira(1, [1]), levels: { ...LEVELS } },
                ]),
                answer([
                    mira(2, [1], { from: 'Nobody' }),
                    mira(2, [1], { from: 'Mira Vance', to: 'Mira Vance' }),
                    { ...mira(2, [1]), to: 'Kai' },
                ]),
                answer([]),
            ],
        );
        expect(result.changes).toEqual([]);
        expect(result.rejected.some((line) => line.includes('unknown name'))).toBe(true);
        expect(result.rejected.some((line) => line.includes("feelings toward itself"))).toBe(true);
        expect(result.rejected.some((line) => line.includes('not a measured Bond'))).toBe(true);
        expect(result.rejected.some((line) => line.includes('no level moved'))).toBe(true);

        const kai = { from: 'Kai', to: 'user', label: '', description: '', levels: { trust: 1, affection: 0, desire: 0, tension: 1 }, cause: 'A good day.', moments: [1] };
        const sittingResult = voteBondStretch(sitting, [answer([kai]), answer([kai]), answer([])]);
        expect(sittingResult.changes).toEqual([]);
        expect(sittingResult.rejected.some((line) => line.includes('Kai is sitting out'))).toBe(true);
    });

    it('writes the new label and description from the agreeing answers, and never changes words without a kept level change', () => {
        const worded = (label: string, description: string, trust = 2) => mira(trust, [1], { label, description });
        const result = voteBondStretch(input(), [
            answer([worded('Trusting', 'She trusts Ash now and no longer waits for him to leave.')]),
            answer([worded('Trusting', 'She trusts Ash now and no longer waits for him to leave.')]),
            answer([worded('Something else', 'A different way to say it.', 2)]),
        ]);
        expect(result.changes).toHaveLength(1);
        expect(result.changes[0]).toMatchObject({
            label: 'Trusting',
            description: 'She trusts Ash now and no longer waits for him to leave.',
            before: { label: 'curious warmth', description: 'She likes Ash and is waiting to see whether he will ask.' },
        });
        // New words alone, with no level moved, are not a change.
        const wordsOnly = voteBondStretch(input(), [
            answer([mira(1, [1], { label: 'Trusting', description: 'She trusts Ash now.' })]),
            answer([mira(1, [1], { label: 'Trusting', description: 'She trusts Ash now.' })]),
            answer([]),
        ]);
        expect(wordsOnly.changes).toEqual([]);
        expect(wordsOnly.rejected).toContain('Bond Mira Vance → user: no level moved');
        // Without new words the old words stand.
        const keptOld = voteBondStretch(input(), [answer([mira(2)]), answer([mira(2)]), answer([])]);
        expect(keptOld.changes[0]).toMatchObject({
            label: 'curious warmth',
            description: 'She likes Ash and is waiting to see whether he will ask.',
        });
    });

    it('never moves a level again the same way the Judge already moved it inside the stretch', () => {
        const afterJudge = input({
            bonds: [
                { ...input().bonds[0], levels: { ...LEVELS, trust: 2 } },
                input().bonds[1],
            ],
            judgeMovesInStretch: [{ fromCharacterId: 1, toCharacterId: null, before: { ...LEVELS }, after: { ...LEVELS, trust: 2 } }],
        });
        const blocked = voteBondStretch(afterJudge, [answer([mira(3)]), answer([mira(3)]), answer([])]);
        expect(blocked.changes).toEqual([]);
        expect(blocked.rejected.some((line) => line.includes('the Judge already moved Trust 2 → 3 that way inside the stretch'))).toBe(true);
        // Other axes may still move; the blocked axis stays where it stands.
        const mixed = voteBondStretch(afterJudge, [
            answer([mira(3, [1], { levels: { ...LEVELS, trust: 3, affection: 2 } })]),
            answer([mira(3, [1], { levels: { ...LEVELS, trust: 3, affection: 2 } })]),
            answer([]),
        ]);
        expect(mixed.changes).toHaveLength(1);
        expect(mixed.changes[0].levels).toEqual({ trust: 2, affection: 2, desire: 1, tension: 0 });
        // The opposite direction is not counted twice either: it is a new move.
        const opposite = voteBondStretch(afterJudge, [answer([mira(1)]), answer([mira(1)]), answer([])]);
        expect(opposite.changes).toHaveLength(1);
        expect(opposite.changes[0].levels.trust).toBe(1);
    });

    it('never moves a Bond the Judge already moved at the same reply', () => {
        const result = voteBondStretch(input({ movedByJudge: [{ fromCharacterId: 1, toCharacterId: null }] }), [
            answer([mira(2)]),
            answer([mira(2)]),
            answer([mira(2)]),
        ]);
        expect(result.changes).toEqual([]);
        expect(result.rejected).toContain('Bond Mira Vance → user: the Judge moved it at this reply');
    });

    it('uses the shared name match for quoted names and keeps only the first change for one Bond in an answer', () => {
        const juneInput = input({
            cast: [MIRA, KAI, JUNE],
            bonds: [{ fromCharacterId: 3, toCharacterId: null, label: 'Auntie Fox', description: 'Warm.', levels: { trust: 2, affection: 2, desire: 0, tension: 0 } }],
        });
        const june = (from: string, trust: number) => ({ from, to: 'user', label: '', description: '', levels: { trust, affection: 2, desire: 0, tension: 0 }, cause: 'Shared supper.', moments: [1] });
        const result = voteBondStretch(juneInput, [
            answer([june("Juniper 'June' Verdane", 3), june('Juniper "June" Verdane', 1)]),
            answer([june('Juniper \u2018June\u2019 Verdane', 3)]),
            answer([]),
        ]);
        expect(result.changes).toHaveLength(1);
        expect(result.changes[0]).toMatchObject({ fromCharacterId: 3, levels: { trust: 3, affection: 2, desire: 0, tension: 0 } });
        expect(result.rejected).toContain('Bond Juniper "June" Verdane → user: a second change in one answer');
    });
});

describe('Bond stretch: when a look is due', () => {
    const messages = (replies: number) => {
        const list: Array<{ id: number; position: number; kind: MessageKind; model: string | null }> = [
            { id: 1, position: 0, kind: MessageKind.Ai, model: 'author' },
        ];
        for (let n = 1; n <= replies; n++) {
            list.push({ id: 10 + n * 2, position: n * 2 - 1, kind: MessageKind.User, model: null });
            list.push({ id: 11 + n * 2, position: n * 2, kind: MessageKind.Ai, model: 'glm-5.3' });
        }
        return list;
    };

    it(`is due after ${BOND_STRETCH_REPLIES} written replies since the last look, not before`, () => {
        expect(bondStretchDue({ messages: messages(BOND_STRETCH_REPLIES - 1), timeChanges: [], lastLookMessageId: null })).toBe(false);
        expect(bondStretchDue({ messages: messages(BOND_STRETCH_REPLIES), timeChanges: [], lastLookMessageId: null })).toBe(true);
        const list = messages(BOND_STRETCH_REPLIES + 9);
        const lastLook = list.find((message) => message.position === 20)!.id;
        expect(bondStretchDue({ messages: list, timeChanges: [], lastLookMessageId: lastLook })).toBe(false);
        expect(bondStretchDue({ messages: messages(BOND_STRETCH_REPLIES + 10), timeChanges: [], lastLookMessageId: lastLook })).toBe(true);
    });

    it('is due when the in-story day turns, not for a first time or a move forward in the same day', () => {
        const list = messages(10);
        const at = list.at(-1)!.id;
        const change = (fromTime: 'dawn' | 'morning' | 'noon' | 'afternoon' | 'evening' | 'night' | null, toTime: 'dawn' | 'morning' | 'noon' | 'afternoon' | 'evening' | 'night') => ({
            messages: list,
            timeChanges: [{ fromTime, toTime, messageId: at }],
            lastLookMessageId: null,
        });
        expect(bondStretchDue(change('night', 'dawn'))).toBe(true);
        expect(bondStretchDue(change('night', 'morning'))).toBe(true);
        expect(bondStretchDue(change('evening', 'dawn'))).toBe(true);
        expect(bondStretchDue(change(null, 'morning'))).toBe(false);
        expect(bondStretchDue(change('morning', 'evening'))).toBe(false);
        expect(bondStretchDue(change('dawn', 'morning'))).toBe(false);
        expect(bondStretchDue(change('evening', 'night'))).toBe(false);
        // A day turn before the last look does not make the next look due.
        expect(bondStretchDue({ ...change('night', 'dawn'), lastLookMessageId: at })).toBe(false);
    });

    it('counts only model-written replies, not the Opening or the user Messages', () => {
        const list = messages(BOND_STRETCH_REPLIES - 1);
        list.push({ id: 999, position: 59, kind: MessageKind.User, model: null });
        list.push({ id: 1000, position: 60, kind: MessageKind.Ai, model: null });
        expect(bondStretchDue({ messages: list, timeChanges: [], lastLookMessageId: null })).toBe(false);
    });

    it('bounds a look to the newest exchanges by count and token budget, always keeping the newest', () => {
        const many = Array.from({ length: 40 }, (_, index) => ({
            messageId: 100 + index,
            position: (index + 1) * 2,
            userText: `Line ${index + 1}.`,
            aiText: `Reply ${index + 1}.`,
        }));
        const capped = boundBondStretchExchanges(many, 'Ash');
        expect(capped).toHaveLength(BOND_STRETCH_MAX_EXCHANGES);
        expect(capped[0].position).toBe((40 - BOND_STRETCH_MAX_EXCHANGES + 1) * 2);
        expect(capped.at(-1)!.position).toBe(80);

        const long = Array.from({ length: 5 }, (_, index) => ({
            messageId: 200 + index,
            position: (index + 1) * 2,
            userText: 'Ash asks a question.',
            aiText: 'word '.repeat(200),
        }));
        const budgeted = boundBondStretchExchanges(long, 'Ash', 30, 500);
        expect(budgeted.at(-1)!.messageId).toBe(204);
        expect(budgeted.length).toBeLessThan(5);
        expect(budgeted.length).toBeGreaterThan(0);

        const one = boundBondStretchExchanges(long.slice(-1), 'Ash', 30, 1);
        expect(one).toHaveLength(1);
        expect(one[0].messageId).toBe(204);
    });

    it('builds the exchanges after the last look through the judged reply only', () => {
        const exchanges = bondStretchExchanges({
            messages: [
                { id: 1, position: 0, kind: MessageKind.Ai, model: 'author', aiText: 'Opening.' },
                { id: 2, position: 2, kind: MessageKind.Ai, model: 'glm-5.3', identityName: 'Ash', userText: 'One.', aiText: 'Reply one.' },
                { id: 3, position: 4, kind: MessageKind.Ai, model: 'glm-5.3', identityName: 'Ash', userText: null, aiText: 'Reply two.' },
                { id: 4, position: 6, kind: MessageKind.Ai, model: 'glm-5.3', identityName: 'Ash', userText: 'Three.', aiText: 'Reply three.' },
            ],
            afterPosition: 2,
            throughPosition: 4,
            identityName: 'Ash',
        });
        expect(exchanges).toEqual([
            { messageId: 3, position: 4, identityName: 'Ash', userText: null, aiText: 'Reply two.' },
        ]);
    });
});
