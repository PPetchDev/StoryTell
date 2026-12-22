import { DetailKind } from '../../../model/ledger/entities/detail-change.entity.js';
import { PromptMessage } from '../../../service/model-gateway/model-gateway.js';
import { sameName } from '../names.js';
import { NewDetail } from './details.js';
import { saidByUser } from './facts.js';

/**
 * People met (.scratch/people-met/spec.md): the named people a Chat's story made up who are not in
 * the cast (an innkeeper, a guard captain, a ferryman), each with one line on who they are, so a
 * name the story gave stays that name. A person met is a detail record of kind `person` whose value
 * is JSON; the newest record of a name wins. The Judge gives the changes an exchange shows and
 * `applyPeople` decides what is taken; the Narrator reads the list in the closing message; the user
 * edits it in the People met sheet. Pure logic over plain inputs.
 */

export const PERSON_NAME_MAX = 60;
export const PERSON_WHO_MAX = 120;
/** The most people a Chat lists: a new one past it is dropped. */
export const PEOPLE_MAX = 40;
/** The most people one judgement may add or change. */
export const PEOPLE_PER_TURN = 3;
/** The lines the Narrator reads, at most. */
export const PEOPLE_IN_PROMPT = 20;
/** What answering about them adds to the Judge's token cap. */
export const PEOPLE_EXTRA_TOKENS = 120;
/** The heading of the Judge's section and of the Narrator's block. */
export const PEOPLE_HEADING = '# People met';
/** How the user is written in a line, whatever identity they wear. */
export const USER_PERSON = '{user}';

/** A person met: their name, and one line on who they are. */
export interface ChatPerson {
    name: string;
    /** Their role, where they belong, and what they are to the user or the cast; `{user}` for the user. */
    who: string;
}

/** A person met as the People met sheet shows it. */
export interface ShownPerson extends ChatPerson {
    /** The current record is the user's own. */
    byUser: boolean;
}

/** A detail record as the people read it. */
export interface PersonRecord {
    kind: DetailKind;
    value: string;
    /** Null for a record the user made in the People met sheet; left out, a Judge's. */
    messageId?: number | null;
}

export interface PeopleState {
    /** In the order they were first recorded. */
    people: ShownPerson[];
    /** The names (as `personKey`) the user deleted, which nothing has recorded since. */
    clearedByUser: string[];
}

/** A title before a name, matched aside like the leading articles are (.scratch/people-met/spec.md: "a leading title"). */
const TITLES = new Set(['captain', 'sergeant', 'sir', 'ser', 'madam', 'master', 'mistress', 'lady', 'lord', 'doctor', 'doc', 'professor', 'father', 'mother', 'uncle', 'aunt', 'brother', 'sister', 'old', 'young']);

/**
 * A name compared loosely: case, punctuation, a leading article and a leading title such as
 * "Captain" or "Old" aside.
 */
export function personKey(name: string): string {
    const words = name
        .toLowerCase()
        .replace(/[’']/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .replace(/^(the|a|an) /, '')
        .split(' ');
    if (words.length > 1 && TITLES.has(words[0])) words.shift();
    return words.join(' ').trim();
}

/** One line, no stray spaces, no full stop at the end, no longer than allowed. */
function tidy(value: string, max: number): string {
    return value.replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '').slice(0, max).trim();
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** How a person met is stored. */
export function personValue(person: ChatPerson): string {
    return JSON.stringify({ name: person.name, who: person.who });
}

/** How the user's delete is stored. */
export function removedPersonValue(name: string): string {
    return JSON.stringify({ name, removed: true });
}

/** A stored value read back; null for one that is not a person's. */
function readValue(value: string): (ChatPerson & { removed: false }) | { name: string; removed: true } | null {
    let json: unknown;
    try {
        json = JSON.parse(value);
    } catch {
        return null;
    }
    if (!isObject(json) || !str(json.name)) return null;
    if (json.removed === true) return { name: str(json.name), removed: true };
    return { name: str(json.name), who: str(json.who), removed: false };
}

/**
 * The people as they stand, in the order first recorded (a changed one keeps its place and its
 * name's wording), with whose record each is, and the names the user deleted that nothing has
 * recorded since.
 */
export function peopleState(records: readonly PersonRecord[]): PeopleState {
    const people = new Map<string, ShownPerson>();
    const cleared = new Set<string>();
    for (const record of records) {
        if (record.kind !== DetailKind.Person) continue;
        const read = readValue(record.value);
        if (!read) continue;
        const key = personKey(read.name);
        if (key === '') continue;
        const byUser = record.messageId === null;
        cleared.delete(key);
        if (read.removed) {
            people.delete(key);
            if (byUser) cleared.add(key);
            continue;
        }
        const listed = people.get(key);
        people.set(key, { name: listed?.name ?? read.name, who: read.who, byUser });
    }
    return { people: [...people.values()], clearedByUser: [...cleared] };
}

/** The people as they stand, without whose record each is. */
export function currentPeople(records: readonly PersonRecord[]): ChatPerson[] {
    return peopleState(records).people.map(({ name, who }) => ({ name, who }));
}

// ---------------------------------------------------------------------------------------------
// The Judge
// ---------------------------------------------------------------------------------------------

/** A line as the Judge reads it: the user as "user". */
function judgeWho(who: string): string {
    return who.replaceAll(USER_PERSON, 'user');
}

/** A line as it is stored: "user", "you" and the worn identity's name written as `{user}`. */
export function personWho(given: string, context: { identityName: string }): string {
    const line = tidy(given, PERSON_WHO_MAX);
    const identity = context.identityName.trim();
    return line
        .replace(/(\{user\})|\bthe user\b|\buser\b|\byou\b/gi, (whole, braced: string) => braced ?? USER_PERSON)
        .replace(identity !== '' ? new RegExp(`(^|[^\\p{L}\\p{N}])${identity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}\\p{N}]|$)`, 'iu') : /$^/, (_whole, before: string, after: string) => `${before}${USER_PERSON}${after}`);
}

/**
 * The Judge's section: the people as they stand, then the rule. Sent on every judgement, so the
 * reply shape that names `people` is on every call and the system message never changes.
 */
export function judgePeopleSection(people: readonly ChatPerson[]): string {
    return [
        PEOPLE_HEADING,
        people.length > 0 ? people.map((person) => `- ${person.name}: ${judgeWho(person.who)}`).join('\n') : '(none yet)',
        `People met rule: add "people": [{"name": "...", "who": "..."}] to your JSON for a person outside the cast the latest exchange names for the first time, someone met or part of the Chat's world, with "who": one line on who they are as the story showed it, their role, where they belong and what they are to the user or the cast, at most one sentence, writing "user" for the player. Also give a listed person whose role or tie the latest exchange changes in fact (found out to be a spy, married, dead), with the whole line again, "name" exactly as listed. Never a person only imagined or only spoken of, a nameless one ("a guard", "the old woman"), a crowd or a group ("the Order"), a Character of the cast, or the user; never a feeling (a Bond), never a guess. Write the line from what the story said.`,
        `Leave "people" out when nothing changed; at most ${PEOPLE_PER_TURN} a turn.`,
    ].join('\n');
}

/** The field the reply shape names, so the Judge returns it (.scratch/story-quality/spec.md, "Real-model check"). */
export const PEOPLE_SHAPE = '"people":[{"name":"...","who":"..."}]';

/**
 * The reply shape with `people`. Added whenever the People met section is, which is every
 * judgement, so the system message is the same from call to call. Added after `items`, where the
 * section goes in the user message, and before whatever another detail adds (`withConditionsJudge`
 * goes on after it). Where the shape no longer ends as expected it is unchanged.
 */
export function withPeopleShape(system: string): string {
    return system.replace(/\}\nEmpty arrays when nothing changed\.$/, `,\n ${PEOPLE_SHAPE}}\nEmpty arrays when nothing changed.`);
}

/**
 * The Judge's prompt with People met added around it: the shape on the system message, and the
 * section after the Items section in the user message, with room to answer. `judge-prompt.ts` is
 * untouched, so a prompt built without this is byte for byte what it was.
 */
export function withPeopleJudge<P extends { messages: PromptMessage[]; maxTokens: number }>(prompt: P, section: string): P {
    const messages = prompt.messages.map((message, index) => {
        if (index === 0 && message.role === 'system') return { ...message, content: withPeopleShape(message.content) };
        if (index === prompt.messages.length - 1 && message.role === 'user') return { ...message, content: `${message.content}\n\n${section}` };
        return message;
    });
    return { ...prompt, messages, maxTokens: prompt.maxTokens + PEOPLE_EXTRA_TOKENS };
}

/** One person the Judge gave, read loosely. */
export interface JudgedPerson {
    name: string;
    who: string;
}

/** Reads `people`: an entry without a name is left out; a "who" that is not text is empty. */
export function readJudgedPeople(value: unknown): JudgedPerson[] {
    return (Array.isArray(value) ? value : []).flatMap((entry): JudgedPerson[] =>
        isObject(entry) && str(entry.name) ? [{ name: str(entry.name), who: str(entry.who) }] : [],
    );
}

/** The `people` of the Judge's reply, read from its JSON as the judgement is; none when there is nothing to read. */
export function readJudgedPeopleFrom(reply: string): JudgedPerson[] {
    const match = reply.match(/\{[\s\S]*\}/);
    if (!match) return [];
    try {
        const json: unknown = JSON.parse(match[0]);
        return isObject(json) ? readJudgedPeople(json.people) : [];
    } catch {
        return [];
    }
}

/** Who a given name is, in the worlds the code knows: a Character of the cast, the user, or a name the author's Lore gives. */
function whoseName(given: string, key: string, context: { identityName: string; cast: readonly string[]; loreNames?: readonly string[] }): 'cast' | 'user' | 'lore' | null {
    if (sameName(given, 'user') || sameName(given, 'you') || (context.identityName.trim() !== '' && sameName(given, context.identityName)) || key === 'user' || key === 'you' || key === personKey(context.identityName)) return 'user';
    if (context.cast.some((name) => sameName(name, given) || personKey(name) === key)) return 'cast';
    if ((context.loreNames ?? []).some((name) => personKey(name) === key)) return 'lore';
    return null;
}

/**
 * What one judgement changes, against the people as they stand. `rejected` says why what the Judge
 * gave was not taken, for the log.
 *
 * - A name is matched loosely (a listed one keeps its wording); a Character of the cast, the user,
 *   or a name a Lore entry of the Story or its Lore sets is dropped, and logged.
 * - A listed person takes a changed line, the whole line again; the same line is no change.
 * - A person the user deleted is recorded again only when the user's own words name them.
 * - At most `PEOPLE_PER_TURN` changes a judgement; a new person past `PEOPLE_MAX` is dropped.
 */
export function applyPeople(
    input: { current: readonly ChatPerson[]; identityName: string; cast: readonly string[]; loreNames?: readonly string[]; userText?: string; clearedByUser?: readonly string[] },
    judged: readonly JudgedPerson[],
): { changes: NewDetail[]; rejected: string[] } {
    const changes: NewDetail[] = [];
    const rejected: string[] = [];
    const listed = new Map(input.current.map((person) => [personKey(person.name), person]));
    const cleared = new Set(input.clearedByUser ?? []);
    let count = listed.size;
    const changed = new Set<string>();
    for (const entry of judged) {
        const given = tidy(entry.name, PERSON_NAME_MAX);
        const key = personKey(given);
        if (key === '') continue;
        const now = listed.get(key);
        const name = now?.name ?? given;
        if (changed.has(key)) {
            rejected.push(`Person "${name}": a second change in one turn`);
            continue;
        }
        const whose = whoseName(given, key, input);
        if (whose === 'cast') {
            rejected.push(`Person "${name}": a Character of the cast`);
            continue;
        }
        if (whose === 'user') {
            rejected.push(`Person "${name}": the user`);
            continue;
        }
        if (whose === 'lore') {
            rejected.push(`Person "${name}": the author's Lore names them`);
            continue;
        }
        const who = personWho(entry.who, input);
        let next: ChatPerson;
        if (!now) {
            if (cleared.has(key) && !saidByUser(given, input.userText ?? '')) {
                rejected.push(`Person "${name}": the user deleted them, and their words do not name them`);
                continue;
            }
            if (count >= PEOPLE_MAX) {
                rejected.push(`Person "${name}": ${PEOPLE_MAX} are listed already`);
                continue;
            }
            next = { name, who };
        } else {
            if (personWho(now.who, input) === who) {
                rejected.push(`Person "${name}": unchanged`);
                continue;
            }
            next = { name, who };
        }
        if (changes.length >= PEOPLE_PER_TURN) {
            rejected.push(`Person "${name}": more than ${PEOPLE_PER_TURN} in one turn`);
            continue;
        }
        changed.add(key);
        if (!now) count++;
        changes.push({ kind: DetailKind.Person, characterId: null, value: personValue(next) });
    }
    return { changes, rejected };
}

// ---------------------------------------------------------------------------------------------
// The Narrator
// ---------------------------------------------------------------------------------------------

/**
 * The Narrator's block (.scratch/people-met/spec.md, "The Narrator"), in the turn's trailing
 * blocks right after the Items: the people named in the latest exchange or the user's message
 * first, then the most recently added, `PEOPLE_IN_PROMPT` lines at most, `{user}` as the worn
 * identity's name, then one sentence. Null with no people.
 */
export function peopleBlock(people: readonly ChatPerson[] | null | undefined, identityName: string, latest?: string | null): string | null {
    if (!people || people.length === 0) return null;
    const seen = latest?.toLowerCase().replace(/[’']/g, '') ?? '';
    const named = (person: ChatPerson): boolean => seen !== '' && seen.includes(personKey(person.name));
    const read = [...people.filter(named), ...people.filter((person) => !named(person)).reverse()].slice(0, PEOPLE_IN_PROMPT);
    const lines = [`${PEOPLE_HEADING} (named people the story made up, who are not in the cast; where the Story so far or an earlier reply says otherwise, these win)`];
    for (const person of read) lines.push(`- ${person.name}: ${person.who.replaceAll(USER_PERSON, identityName)}`);
    lines.push('Keep each name and role as listed; a person not listed may still be made up.');
    return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// The user's own change, in the People met sheet
// ---------------------------------------------------------------------------------------------

/** What the user's change in the People met sheet comes to. */
export type UserPersonChange =
    /** The record to write. */
    | { value: string }
    /** Already so: nothing to write. */
    | 'unchanged'
    /** A name with no letters or digits. */
    | 'no-name'
    /** A name a Character of the cast or the user already has. */
    | 'cast'
    /** A new person, and `PEOPLE_MAX` are listed. */
    | 'full';

/**
 * The user's own person, against the people as they stand: tidied as the Judge's are, the name
 * matched loosely (a listed one keeps its wording), the line read as the Judge's is. `remove`
 * deletes them.
 */
export function userPersonChange(
    current: readonly ChatPerson[],
    given: { name: string; who?: string; remove?: boolean },
    context: { identityName: string; cast: readonly string[] },
): UserPersonChange {
    const name = tidy(given.name, PERSON_NAME_MAX);
    const key = personKey(name);
    if (key === '') return 'no-name';
    if (whoseName(name, key, context) !== null) return 'cast';
    const listed = current.find((person) => personKey(person.name) === key);
    if (given.remove) return listed ? { value: removedPersonValue(listed.name) } : 'unchanged';
    const who = personWho(given.who ?? '', context);
    if (listed && personWho(listed.who, context) === who) return 'unchanged';
    if (!listed && current.length >= PEOPLE_MAX) return 'full';
    return { value: personValue({ name: listed?.name ?? name, who }) };
}
