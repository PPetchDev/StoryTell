import { DetailKind } from '../../../model/ledger/entities/detail-change.entity.js';
import { castMemberNamed, sameName } from '../names.js';

/**
 * Conditions (.scratch/scene-state/spec.md): how the user and each Character are right now in body
 * or senses ("left ankle twisted, cannot run", "soaked and shivering"), kept as detail records. A
 * Character's carries their id; the user's carries none. The current Conditions read from the
 * records, what the Judge is asked and how its answer is applied, and what the Narrator reads. Pure
 * logic over plain inputs: the managers gather them.
 */

/** The longest a Condition may be, in characters: a short phrase. */
export const CONDITION_MAX = 120;

/** At most this many Conditions change in one judgement. */
export const CONDITIONS_PER_TURN = 3;

/** A recorded change, oldest first in a list. `messageId` null is the user's own edit. */
export interface ConditionRecord {
    kind: DetailKind;
    characterId: number | null;
    value: string;
    messageId?: number | null;
}

/** One person's Condition as it stands; `characterId` null is the user's. */
export interface ChatCondition {
    characterId: number | null;
    condition: string;
    /** The user wrote it themselves. */
    byUser: boolean;
    /** The Message whose judgement set it; null for the user's own edit. */
    messageId: number | null;
}

/** The current Conditions: each person's newest record, in the order they were last set; an empty one clears theirs. */
export function currentConditions(records: readonly ConditionRecord[]): ChatCondition[] {
    const conditions = new Map<number | null, ChatCondition>();
    for (const record of records) {
        if (record.kind !== DetailKind.Condition) continue;
        conditions.delete(record.characterId);
        const messageId = record.messageId ?? null;
        if (record.value !== '') conditions.set(record.characterId, { characterId: record.characterId, condition: record.value, byUser: record.messageId === null, messageId });
    }
    return [...conditions.values()];
}

export interface ConditionCastMember {
    id: number;
    name: string;
}

/** What the Judge gave for one person; a condition of "" clears theirs. */
export interface JudgedCondition {
    who: string;
    condition: string;
}

/** A change to record against the judged Message. */
export interface NewCondition {
    kind: DetailKind.Condition;
    characterId: number | null;
    value: string;
}

const same = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

/** One line, no stray spaces, no closing full stop, and no longer than `CONDITION_MAX`, cut at a word. */
export function tidyCondition(text: string): string {
    const line = text.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
    if (line.length <= CONDITION_MAX) return line;
    const head = line.slice(0, CONDITION_MAX);
    const word = head.lastIndexOf(' ');
    return (word > 0 ? head.slice(0, word) : head).replace(/[\s,;:]+$/, '');
}

/** Who a name is: the user (null), a Character of the cast, or nobody known (undefined). */
function whoIs(given: string, cast: readonly ConditionCastMember[], identityName: string): ConditionCastMember | null | undefined {
    if (['{user}', 'user', 'the user', 'you'].some((alias) => sameName(alias, given)) || (identityName.trim() !== '' && sameName(given, identityName))) return null;
    return castMemberNamed(cast, given);
}

/**
 * What one judgement changes. A Condition needs the user or a Character of the cast who is not
 * sitting out, one a person a turn and at most `CONDITIONS_PER_TURN`; the same as now is not a
 * change. `rejected` says why what the Judge gave was not taken, for the log.
 */
export function applyConditions(
    input: { current: readonly ChatCondition[]; cast: readonly ConditionCastMember[]; sittingOut?: readonly number[]; identityName: string },
    judged: readonly JudgedCondition[],
): { changes: NewCondition[]; rejected: string[] } {
    const changes: NewCondition[] = [];
    const rejected: string[] = [];
    const sittingOut = new Set(input.sittingOut ?? []);
    const done = new Set<number | null>();
    for (const entry of judged) {
        const person = whoIs(entry.who, input.cast, input.identityName);
        if (person === undefined) {
            rejected.push(`Condition of ${entry.who}: unknown name`);
            continue;
        }
        const label = person === null ? 'the user' : person.name;
        const characterId = person === null ? null : person.id;
        if (characterId !== null && sittingOut.has(characterId)) {
            rejected.push(`Condition of ${label}: sitting out`);
            continue;
        }
        if (done.has(characterId)) {
            rejected.push(`Condition of ${label}: a second one in one turn`);
            continue;
        }
        const value = tidyCondition(entry.condition);
        const now = input.current.find((condition) => condition.characterId === characterId)?.condition;
        if (value === '' ? now === undefined : now !== undefined && same(now, value)) {
            rejected.push(`Condition of ${label}: unchanged`);
            continue;
        }
        if (changes.length >= CONDITIONS_PER_TURN) {
            rejected.push(`Condition of ${label}: more than ${CONDITIONS_PER_TURN} in one turn`);
            continue;
        }
        done.add(characterId);
        changes.push({ kind: DetailKind.Condition, characterId, value });
    }
    return { changes, rejected };
}

/** A Condition noted this many Messages ago or more is shown to the Judge with its age, so it looks again at whether it still holds. */
export const CONDITION_AGE_SHOWN = 20;

/** What answering about them adds to the Judge's token cap. */
export const CONDITIONS_EXTRA_TOKENS = 100;

export const CONDITIONS_HEADING = '# Conditions';

export const CONDITIONS_SHAPE = '"conditions":[{"who":"...","condition":"..."}]';

export const CONDITIONS_RULE = `Conditions rule: a Condition is how someone is right now in body or senses, in a way that limits or changes what they can do or notice, lasting minutes to days: an injury ("left ankle twisted, cannot run"), exhaustion, being soaked, cold, drunk, drugged, asleep, unconscious, bound, gagged, blindfolded or blinded. Never a feeling or a mood, never clothes (that is the Outfit), never a lasting change to someone's life such as a scar for good or a marriage, and never a number or a name. Add ${CONDITIONS_SHAPE} for each person whose Condition the latest exchange begins, changes or ends: "who" is the name as listed above, or "{user}" for the user; "condition" is a short phrase, or "" when it has passed (dried off, slept it off, the ankle healed). Give the whole new phrase, keeping what still holds. Leave out everyone whose Condition still holds as listed. An old one ("last noted N messages ago") that the story has plainly left behind gets "".`;

/**
 * The Judge's section about the Conditions: the user first, then each Character, as they stand
 * before the judged reply, an old one with its age; then the rule. Read after the latest exchange.
 * `messageIds` runs oldest first and ends with the judged Message.
 */
export function judgeConditionsSection(current: readonly ChatCondition[], cast: readonly ConditionCastMember[], identityName: string, messageIds: readonly number[]): string {
    const line = (label: string, characterId: number | null): string => {
        const held = current.find((condition) => condition.characterId === characterId);
        if (!held) return `${label}: none`;
        const index = held.messageId === null ? -1 : messageIds.indexOf(held.messageId);
        const age = index < 0 ? null : messageIds.length - 1 - index;
        return `${label}: ${held.condition}${age !== null && age >= CONDITION_AGE_SHOWN ? ` (last noted ${age} messages ago)` : ''}`;
    };
    return [CONDITIONS_HEADING, line(`${identityName} (the user)`, null), ...cast.map((member) => line(member.name, member.id)), CONDITIONS_RULE].join('\n');
}

/**
 * The reply shape with `conditions`, inside the shape itself as Items are (a field only described
 * in prose was left out by the real model: .scratch/story-quality/spec.md, "Real-model check").
 * Where the shape does not end as expected, one line naming the field follows the message instead.
 */
export function withConditionsShape(system: string): string {
    const shaped = system.replace(/\}\nEmpty arrays when nothing changed\.$/, `,\n ${CONDITIONS_SHAPE}}\nEmpty arrays when nothing changed.`);
    return shaped !== system ? shaped : `${system}\nThe JSON also has ${CONDITIONS_SHAPE}, an empty list when none changes.`;
}

interface JudgePromptLike {
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    maxTokens: number;
}

/**
 * The Judge's prompt with the Conditions: the field named in the system message's reply shape (on
 * every judgement, so the system message never changes) and the section after the exchange.
 */
export function withConditionsJudge<P extends JudgePromptLike>(prompt: P, section: string): P {
    const messages = prompt.messages.map((message, index) => {
        if (index === 0 && message.role === 'system') return { ...message, content: withConditionsShape(message.content) };
        if (index === prompt.messages.length - 1 && message.role === 'user') return { ...message, content: `${message.content}\n\n${section}` };
        return message;
    });
    return { ...prompt, messages, maxTokens: prompt.maxTokens + CONDITIONS_EXTRA_TOKENS };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The `conditions` of the Judge's reply, read loosely: a null condition clears; an entry without a name, or with a condition that is not text, is left out. */
export function readJudgedConditionsFrom(reply: string): JudgedCondition[] {
    const match = reply.match(/\{[\s\S]*\}/);
    if (!match) return [];
    let json: unknown;
    try {
        json = JSON.parse(match[0]);
    } catch {
        return [];
    }
    const list = isObject(json) && Array.isArray(json.conditions) ? json.conditions : [];
    return list.flatMap((entry): JudgedCondition[] => {
        if (!isObject(entry) || typeof entry.who !== 'string' || entry.who.trim() === '') return [];
        const condition = entry.condition === null ? '' : typeof entry.condition === 'string' ? entry.condition : null;
        return condition === null ? [] : [{ who: entry.who.trim(), condition }];
    });
}

/** A Condition under a name, as the Narrator, the Scene note and the Reply check read it. */
export interface PromptCondition {
    name: string;
    condition: string;
}

/** The Conditions under each name: the user's first, as the worn identity, then the cast's in cast order; one gone from the cast is left out. */
export function promptConditions(current: readonly ChatCondition[], cast: readonly ConditionCastMember[], identityName: string): PromptCondition[] {
    const user = current.find((condition) => condition.characterId === null);
    return [
        ...(user ? [{ name: identityName, condition: user.condition }] : []),
        ...cast.flatMap((member) => {
            const held = current.find((condition) => condition.characterId === member.id);
            return held ? [{ name: member.name, condition: held.condition }] : [];
        }),
    ];
}

/** The Narrator's block: one line per person with a Condition. Null with none, so the prompt reads exactly as before. */
export function conditionsBlock(people: readonly PromptCondition[] | null | undefined): string | null {
    if (!people || people.length === 0) return null;
    return `${CONDITIONS_HEADING} (how they are now in body or senses; each limits what that person can do or notice until the story ends it)
${people.map((person) => `- ${person.name}: ${person.condition}`).join('\n')}`;
}
