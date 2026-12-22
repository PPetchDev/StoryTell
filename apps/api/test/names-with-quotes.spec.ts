import { describe, expect, it } from 'vitest';

import { applyJudgement, ApplyInput } from '../src/manager/chat/judge/apply-judgement.js';
import { applyDetails, ChatDetails } from '../src/manager/chat/details/details.js';
import { applyConditions } from '../src/manager/chat/details/conditions.js';
import { applyNow } from '../src/manager/chat/details/now-notes.js';
import { applyExtraction } from '../src/manager/chat/memory/apply-extraction.js';
import { readMeanwhile } from '../src/manager/chat/meanwhile/meanwhile.js';
import { applyPressing } from '../src/manager/chat/details/pressing.js';
import { applyItems, itemHolder } from '../src/manager/chat/details/items.js';
import { applyPeople } from '../src/manager/chat/details/people.js';
import { castMemberNamed, castNameNamed, sameName } from '../src/manager/chat/names.js';
import { DetailKind } from '../src/model/ledger/entities/detail-change.entity.js';

/**
 * Names with quotes (.scratch/lives-of-their-own/issues/03-names-with-quotes.md): straight or curly,
 * single or double quotes are the same name for every caller the Judge, Memory extraction and
 * Meanwhile hand back to, and no lookup matches two different cast members.
 */

const JUNE = 'Juniper "June" Verdane';
/** The same name in the four quote styles a model writes. */
const WAYS = [
    'Juniper "June" Verdane',
    "Juniper 'June' Verdane",
    'Juniper \u201CJune\u201D Verdane',
    'Juniper \u2018June\u2019 Verdane',
];
const CAST = [
    { id: 7, name: JUNE },
    { id: 8, name: 'Mira' },
];
const NOTHING: ChatDetails = { place: null, weather: null, outfits: [], goals: [] };

describe('Names with quotes: the shared name match', () => {
    it('reads straight or curly, single or double quotes as the same, ignoring case and spaces', () => {
        for (const way of WAYS) {
            expect(sameName(JUNE, way)).toBe(true);
            expect(sameName(way, JUNE)).toBe(true);
        }
        expect(sameName("O'Brien", 'O\u2019Brien')).toBe(true);
        expect(sameName('  juniper "JUNE"   verdane ', JUNE)).toBe(true);
    });

    it('never matches a different name, quoted or unquoted', () => {
        expect(sameName(JUNE, 'Juniper June Verdane')).toBe(false);
        expect(sameName(JUNE, 'Juniper "Juniper" Verdane')).toBe(false);
        expect(sameName(JUNE, 'June Verdane')).toBe(false);
        expect(sameName('Mira', 'Mira Vance')).toBe(false);
    });

    it('matches one cast member, and none when two different members match the same name', () => {
        expect(castMemberNamed(CAST, 'Juniper \u2018June\u2019 Verdane')?.id).toBe(7);
        expect(castNameNamed([JUNE, 'Mira'], "Juniper 'June' Verdane")).toBe(JUNE);
        const twoJunes = [
            { id: 1, name: 'Juniper "June" Verdane' },
            { id: 2, name: "Juniper 'June' Verdane" },
        ];
        expect(castMemberNamed(twoJunes, 'Juniper \u201CJune\u201D Verdane')).toBeUndefined();
        expect(castNameNamed([JUNE, "Juniper 'June' Verdane"], JUNE)).toBeUndefined();
        const twoDifferent = [
            { id: 1, name: 'Juniper "June" Verdane' },
            { id: 2, name: 'Juniper "Juniper" Verdane' },
        ];
        expect(castMemberNamed(twoDifferent, 'Juniper \u2018Juniper\u2019 Verdane')?.id).toBe(2);
        expect(castMemberNamed(twoDifferent, 'Juniper \u2018June\u2019 Verdane')?.id).toBe(1);
    });
});

describe('Names with quotes: every caller', () => {
    it('Judge applyJudgement: a Bond change and an Arc step from June written four ways', () => {
        for (const way of WAYS) {
            const input: ApplyInput = {
                cast: CAST,
                identityName: 'Rin',
                bonds: [{ fromCharacterId: 7, toCharacterId: null, label: 'Auntie Fox', description: 'Warm.', levels: { trust: 2, affection: 2, desire: 0, tension: 0 } }],
                scenes: [],
                currentSceneId: null,
            };
            const applied = applyJudgement(input, {
                bondChanges: [
                    {
                        from: way,
                        to: 'user',
                        label: 'Auntie Fox',
                        description: 'Warm and trusting.',
                        cause: 'Shared a meal.',
                        levels: { trust: 3, affection: 2, desire: 0, tension: 0 },
                    },
                ],
                arcSteps: [{ character: way, step: 'Speaks plainly about the guild.', cause: 'Told the truth.' }],
                scenes: [],
                timeOfDay: null,
                expressions: [],
            });
            expect(applied.rejected).toEqual([]);
            expect(applied.bonds).toHaveLength(1);
            expect(applied.bonds[0].fromCharacterId).toBe(7);
            expect(applied.bonds[0].levels?.trust).toBe(3);
            expect(applied.arcs).toEqual([{ characterId: 7, step: 'Speaks plainly about the guild.', event: 'Told the truth.' }]);
        }
    });

    it('Judge applyJudgement: never matches a different cast member, nor an ambiguous name', () => {
        const twoDifferent = [
            { id: 1, name: 'Juniper "June" Verdane' },
            { id: 2, name: 'Juniper "Juniper" Verdane' },
        ];
        const applied = applyJudgement(
            {
                cast: twoDifferent,
                identityName: 'Rin',
                bonds: [
                    { fromCharacterId: 1, toCharacterId: null, label: 'Auntie Fox', description: 'Warm.', levels: null },
                    { fromCharacterId: 2, toCharacterId: null, label: 'Rival', description: 'Wary.', levels: null },
                ],
                scenes: [],
                currentSceneId: null,
            },
            {
                bondChanges: [
                    { from: 'Juniper \u2018Juniper\u2019 Verdane', to: 'user', label: 'Wary rival', description: 'Still wary.', cause: 'Argued.', levels: null },
                ],
                arcSteps: [],
                scenes: [],
                timeOfDay: null,
                expressions: [],
            },
        );
        expect(applied.rejected).toEqual([]);
        expect(applied.bonds[0].fromCharacterId).toBe(2);

        const ambiguous = applyJudgement(
            {
                cast: [
                    { id: 1, name: 'Juniper "June" Verdane' },
                    { id: 2, name: "Juniper 'June' Verdane" },
                ],
                identityName: 'Rin',
                bonds: [],
                scenes: [],
                currentSceneId: null,
            },
            {
                bondChanges: [
                    { from: 'Juniper \u201CJune\u201D Verdane', to: 'user', label: 'Auntie Fox', description: 'Warm.', cause: 'Shared a meal.', levels: null },
                ],
                arcSteps: [],
                scenes: [],
                timeOfDay: null,
                expressions: [],
            },
        );
        expect(ambiguous.bonds).toEqual([]);
        expect(ambiguous.rejected).toEqual(['Bond Juniper \u201CJune\u201D Verdane \u2192 user: unknown name']);
    });

    it('Judge applyDetails: an Outfit and a Goal for June written four ways', () => {
        for (const way of WAYS) {
            const { changes, rejected } = applyDetails(
                { current: NOTHING, cast: CAST },
                {
                    place: null,
                    weather: null,
                    outfits: [{ character: way, outfit: 'A grey travelling cloak' }],
                    goals: [{ character: way, goal: 'Reopen the guild hall' }],
                },
            );
            expect(rejected).toEqual([]);
            expect(changes).toEqual([
                { kind: DetailKind.Outfit, characterId: 7, value: 'A grey travelling cloak' },
                { kind: DetailKind.Goal, characterId: 7, value: 'Reopen the guild hall' },
            ]);
        }
    });

    it('Judge applyConditions: a Condition for June written four ways', () => {
        for (const way of WAYS) {
            const { changes, rejected } = applyConditions({ current: [], cast: CAST, identityName: 'Rin' }, [{ who: way, condition: 'A twisted ankle' }]);
            expect(rejected).toEqual([]);
            expect(changes).toEqual([{ kind: DetailKind.Condition, characterId: 7, value: 'A twisted ankle' }]);
        }
    });

    it('Judge applyNow: a Now note for June written four ways', () => {
        for (const way of WAYS) {
            const { changes, rejected } = applyNow(
                { current: { notes: [], clearedByUser: [] }, cast: CAST, identityName: 'Rin' },
                [{ character: way, note: 'Runs the guild hall in Brambleford.' }],
            );
            expect(rejected).toEqual([]);
            expect(changes).toEqual([{ kind: DetailKind.Now, characterId: 7, value: 'Runs the guild hall in Brambleford.' }]);
        }
    });

    it('Memory applyExtraction: Known by and a Belief for June written four ways', () => {
        for (const way of WAYS) {
            const { changes, beliefChanges, rejected } = applyExtraction(
                {
                    cast: CAST,
                    identityName: 'Rin',
                    memories: [{ id: 10, text: '{user} visited the guild hall.', knownBy: [], locked: false, archived: false }],
                },
                {
                    operations: [
                        { op: 'add', text: '{user} promised to help at the harvest.', knownBy: [way], cause: 'Promise made.' },
                        { op: 'known_by', id: 10, names: [way], cause: 'Told about the visit.' },
                        { op: 'believe', character: way, text: '{user} keeps promises.', contradicts: null, cause: 'Saw it.' },
                    ],
                },
            );
            expect(rejected).toEqual([]);
            expect(changes[0]).toMatchObject({ kind: 'add', knownBy: [7] });
            expect(changes[1]).toMatchObject({ kind: 'known_by', memoryId: 10, add: [7] });
            expect(beliefChanges).toHaveLength(1);
            expect(beliefChanges[0]).toMatchObject({ kind: 'add', characterId: 7 });
        }
    });

    it('Meanwhile readMeanwhile: June written four ways', () => {
        for (const way of WAYS) {
            const text = JSON.stringify({ meanwhile: [{ character: way, did: 'Baked bread before dawn.', goal: 'Save for a new oven.' }] });
            expect(readMeanwhile(text, [JUNE, 'Mira'], 'Rin')).toEqual([
                { character: JUNE, did: `${JUNE} baked bread before dawn.`, goal: 'Save for a new oven.' },
            ]);
        }
    });

    it('Judge applyPressing: a pressing note for June written four ways', () => {
        for (const way of WAYS) {
            const { changes, rejected } = applyPressing([{ character: way, forWhat: 'to say who broke the seal' }], {
                cast: CAST,
                sittingOut: [],
                identityName: 'Rin',
                userSpoke: true,
            });
            expect(rejected).toEqual([]);
            expect(changes).toEqual([{ kind: DetailKind.Pressing, characterId: 7, value: 'to say who broke the seal' }]);
        }
    });

    it('Judge itemHolder and applyItems: June as holder written four ways', () => {
        for (const way of WAYS) {
            expect(itemHolder(way, { identityName: 'Rin', cast: [JUNE, 'Mira'] })).toBe(JUNE);
            const { changes, rejected } = applyItems(
                { current: [], identityName: 'Rin', cast: [JUNE, 'Mira'], userText: '' },
                [{ item: 'the guild ledger', holder: way, how: 'given by the guild', end: null }],
            );
            expect(rejected).toEqual([]);
            expect(JSON.parse(changes[0].value)).toEqual({ name: 'the guild ledger', holder: JUNE, how: 'given by the guild', end: null });
        }
    });

    it('Judge applyPeople: June written four ways is refused as a Character of the cast', () => {
        for (const way of WAYS) {
            const { changes, rejected } = applyPeople({ current: [], identityName: 'Rin', cast: [JUNE, 'Mira'] }, [{ name: way, who: 'A guild clerk.' }]);
            expect(changes).toEqual([]);
            expect(rejected).toEqual([`Person "${way}": a Character of the cast`]);
        }
    });
});
