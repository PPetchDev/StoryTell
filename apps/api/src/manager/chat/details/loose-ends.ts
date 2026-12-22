import { DetailKind } from '../../../model/ledger/entities/detail-change.entity.js';
import { PromptMessage } from '../../../service/model-gateway/model-gateway.js';
import { NewDetail } from './details.js';
import { saidByUser } from './facts.js';

/**
 * Loose ends (.scratch/open-threads/spec.md): the promises, plans and unanswered questions one
 * Chat's story has made that belong to no Bond (a promise between the user and a Character stays
 * in the Bond), each one line with a state: open, kept or broken. A loose end is a detail record
 * of kind `loose_end` whose value is JSON; the newest record of a text wins. The Judge gives the
 * changes an exchange shows and `applyLoose` decides what is taken; the Narrator reads the open
 * ones in the closing message; the user edits them in the Loose ends sheet. Pure logic over
 * plain inputs.
 */

export const LOOSE_TEXT_MAX = 120;
/** How long the event that settled one may run; the spec caps the text, and this mirrors it. */
export const LOOSE_CAUSE_MAX = 120;
/** The most open ones a Chat lists: a new one past it is dropped. */
export const LOOSE_MAX = 30;
/** The most changes one judgement may make. */
export const LOOSE_PER_TURN = 3;
/** The lines the Narrator reads, at most. */
export const LOOSE_IN_PROMPT = 15;
/** What answering about them adds to the Judge's token cap. */
export const LOOSE_EXTRA_TOKENS = 120;
/** The heading of the Judge's section and of the Narrator's block. */
export const LOOSE_HEADING = '# Loose ends';

export type LooseState = 'open' | 'kept' | 'broken';

const LOOSE_STATES: readonly string[] = ['open', 'kept', 'broken'];

/** A loose end: one line on what is promised, planned or asked, its state, and what settled it. */
export interface ChatLooseEnd {
    text: string;
    state: LooseState;
    /** The event that kept or broke it, as the story showed it; null while it is open. */
    cause: string | null;
}

/** A loose end as the Loose ends sheet shows it. */
export interface ShownLooseEnd extends ChatLooseEnd {
    /** The current record is the user's own. */
    byUser: boolean;
}

/** A detail record as the loose ends read it. */
export interface LooseEndRecord {
    kind: DetailKind;
    value: string;
    /** Null for a record the user made in the Loose ends sheet; left out, a Judge's. */
    messageId?: number | null;
}

export interface LooseEndsState {
    /** In the order they were first recorded. */
    loose: ShownLooseEnd[];
    /** The texts (as `looseKey`) the user deleted, which nothing has recorded since. */
    clearedByUser: string[];
}

/** How many opening words tell two texts apart: enough to match a reworded tail, not a new matter. */
const KEY_WORDS = 6;

/**
 * A text compared loosely: case, punctuation and a leading article aside, by its opening words,
 * as the spec says. The tail may be reworded; a different opening is a different matter.
 */
export function looseKey(text: string): string {
    const words = text
        .toLowerCase()
        .replace(/[’']/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .replace(/^(the|a|an) /, '')
        .split(' ')
        .filter((word) => word !== '');
    return words.slice(0, KEY_WORDS).join(' ').trim();
}

/** One line, no stray spaces, no full stop at the end, no longer than allowed. */
function tidy(value: string, max: number): string {
    return value.replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '').slice(0, max).trim();
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const stateOf = (value: unknown): LooseState => (LOOSE_STATES.includes(str(value)) ? (str(value) as LooseState) : 'open');

/** How a loose end is stored. */
export function looseValue(end: ChatLooseEnd): string {
    return JSON.stringify({ text: end.text, state: end.state, cause: end.cause });
}

/** How the user's delete is stored. */
export function removedLooseValue(text: string): string {
    return JSON.stringify({ text, removed: true });
}

/** A stored value read back; null for one that is not a loose end's. */
function readValue(value: string): (ChatLooseEnd & { removed: false }) | { text: string; removed: true } | null {
    let json: unknown;
    try {
        json = JSON.parse(value);
    } catch {
        return null;
    }
    if (!isObject(json) || !str(json.text)) return null;
    if (json.removed === true) return { text: str(json.text), removed: true };
    return { text: str(json.text), state: stateOf(json.state), cause: str(json.cause) || null, removed: false };
}

/**
 * The loose ends as they stand, in the order first recorded (a changed one keeps its place and
 * its text's wording), with whose record each is, and the texts the user deleted that nothing has
 * recorded since.
 */
export function looseEndsState(records: readonly LooseEndRecord[]): LooseEndsState {
    const loose = new Map<string, ShownLooseEnd>();
    const cleared = new Set<string>();
    for (const record of records) {
        if (record.kind !== DetailKind.LooseEnd) continue;
        const read = readValue(record.value);
        if (!read) continue;
        const key = looseKey(read.text);
        if (key === '') continue;
        const byUser = record.messageId === null;
        cleared.delete(key);
        if (read.removed) {
            loose.delete(key);
            if (byUser) cleared.add(key);
            continue;
        }
        const listed = loose.get(key);
        loose.set(key, { text: listed?.text ?? read.text, state: read.state, cause: read.cause, byUser });
    }
    return { loose: [...loose.values()], clearedByUser: [...cleared] };
}

/** The loose ends as they stand, without whose record each is. */
export function currentLooseEnds(records: readonly LooseEndRecord[]): ChatLooseEnd[] {
    return looseEndsState(records).loose.map(({ text, state, cause }) => ({ text, state, cause }));
}

// ---------------------------------------------------------------------------------------------
// The Judge
// ---------------------------------------------------------------------------------------------

/**
 * The Judge's section: the open ones as they stand, then the rule. Sent on every judgement, so
 * the reply shape that names `loose` is on every call and the system message never changes.
 */
export function judgeLooseSection(loose: readonly ChatLooseEnd[]): string {
    const open = loose.filter((end) => end.state === 'open');
    return [
        LOOSE_HEADING,
        open.length > 0 ? open.map((end) => `- ${end.text}`).join('\n') : '(none yet)',
        `Loose ends rule: add "loose": [{"text": "...", "state": "open|kept|broken", "cause": "..."}] to your JSON when the latest exchange makes a promise, a plan or a question someone left unanswered that no Bond holds (a promise, a grudge or a debt between the user and a Character stays in the Bond). A standing appointment between a Character and the user is a plan: write the Character's name in it ("appointment: Mira with the user at noon"). Also give a listed one whose state the latest exchange settles by an event in it, with "text" exactly as listed, "state": "kept" or "broken" and "cause": the event, in a few words. Never a feeling (a Bond), a fact already true (Established facts), a guess, a Scene's goal, or something only imagined; time and friendly turns settle nothing. Write the line from what the story said.`,
        `Leave "loose" out when nothing changed; at most ${LOOSE_PER_TURN} a turn.`,
    ].join('\n');
}

/** The field the reply shape names, so the Judge returns it (.scratch/story-quality/spec.md, "Real-model check"). */
export const LOOSE_SHAPE = '"loose":[{"text":"...","state":"open|kept|broken","cause":"..."}]';

/**
 * The reply shape with `loose`. Added whenever the Loose ends section is, which is every
 * judgement, so the system message is the same from call to call. Added after `people`, where the
 * section goes in the user message, and before whatever another detail adds (`withConditionsJudge`
 * goes on after it). Where the shape no longer ends as expected it is unchanged.
 */
export function withLooseShape(system: string): string {
    return system.replace(/\}\nEmpty arrays when nothing changed\.$/, `,\n ${LOOSE_SHAPE}}\nEmpty arrays when nothing changed.`);
}

/**
 * The Judge's prompt with Loose ends added around it: the shape on the system message, and the
 * section after the People met section in the user message, with room to answer. `judge-prompt.ts`
 * is untouched, so a prompt built without this is byte for byte what it was.
 */
export function withLooseJudge<P extends { messages: PromptMessage[]; maxTokens: number }>(prompt: P, section: string): P {
    const messages = prompt.messages.map((message, index) => {
        if (index === 0 && message.role === 'system') return { ...message, content: withLooseShape(message.content) };
        if (index === prompt.messages.length - 1 && message.role === 'user') return { ...message, content: `${message.content}\n\n${section}` };
        return message;
    });
    return { ...prompt, messages, maxTokens: prompt.maxTokens + LOOSE_EXTRA_TOKENS };
}

/** One loose end the Judge gave, read loosely. */
export interface JudgedLooseEnd {
    text: string;
    state: LooseState;
    cause: string | null;
}

/** Reads `loose`: an entry without text is left out; a "state" that is not one of the three reads as open. */
export function readJudgedLoose(value: unknown): JudgedLooseEnd[] {
    return (Array.isArray(value) ? value : []).flatMap((entry): JudgedLooseEnd[] =>
        isObject(entry) && str(entry.text) ? [{ text: str(entry.text), state: stateOf(entry.state), cause: str(entry.cause) || null }] : [],
    );
}

/** The `loose` of the Judge's reply, read from its JSON as the judgement is; none when there is nothing to read. */
export function readJudgedLooseFrom(reply: string): JudgedLooseEnd[] {
    const match = reply.match(/\{[\s\S]*\}/);
    if (!match) return [];
    try {
        const json: unknown = JSON.parse(match[0]);
        return isObject(json) ? readJudgedLoose(json.loose) : [];
    } catch {
        return [];
    }
}

/**
 * What one judgement changes, against the loose ends as they stand. `rejected` says why what the
 * Judge gave was not taken, for the log.
 *
 * - A text is matched loosely by its opening words (a listed one keeps its wording); the same
 *   state again is no change.
 * - A new one is open; a new one past `LOOSE_MAX` open ones is dropped, and logged.
 * - A loose end the user deleted is recorded again only when the user's own words raise it again.
 * - At most `LOOSE_PER_TURN` changes a judgement.
 */
export function applyLoose(
    input: { current: readonly ChatLooseEnd[]; userText?: string; clearedByUser?: readonly string[] },
    judged: readonly JudgedLooseEnd[],
): { changes: NewDetail[]; rejected: string[] } {
    const changes: NewDetail[] = [];
    const rejected: string[] = [];
    const listed = new Map(input.current.map((end) => [looseKey(end.text), end]));
    const cleared = new Set(input.clearedByUser ?? []);
    const openCount = input.current.filter((end) => end.state === 'open').length;
    const changed = new Set<string>();
    let count = openCount;
    for (const entry of judged) {
        const text = tidy(entry.text, LOOSE_TEXT_MAX);
        const key = looseKey(text);
        if (key === '') continue;
        const now = listed.get(key);
        const cause = entry.cause !== null ? tidy(entry.cause, LOOSE_CAUSE_MAX) : null;
        let next: ChatLooseEnd;
        if (!now) {
            if (cleared.has(key) && !saidByUser(key, input.userText ?? '')) {
                rejected.push(`Loose end "${text}": the user deleted it, and their words do not raise it`);
                continue;
            }
            // Only a new OPEN one is refused past the cap; one the exchange itself settles is not an open one.
            if (entry.state === 'open' && count >= LOOSE_MAX) {
                rejected.push(`Loose end "${text}": ${LOOSE_MAX} are open already`);
                continue;
            }
            next = { text, state: entry.state, cause };
        } else {
            if (now.state === entry.state) {
                rejected.push(`Loose end "${now.text}": unchanged`);
                continue;
            }
            next = { text: now.text, state: entry.state, cause };
        }
        if (changes.length >= LOOSE_PER_TURN) {
            rejected.push(`Loose end "${next.text}": more than ${LOOSE_PER_TURN} in one turn`);
            continue;
        }
        changed.add(key);
        if (!now && entry.state === 'open') count++;
        changes.push({ kind: DetailKind.LooseEnd, characterId: null, value: looseValue(next) });
    }
    return { changes, rejected };
}

// ---------------------------------------------------------------------------------------------
// The Narrator
// ---------------------------------------------------------------------------------------------

/**
 * The Narrator's block (.scratch/open-threads/spec.md, "The Narrator"), in the turn's trailing
 * blocks right after the People met: the open ones only, the most recently recorded first,
 * `LOOSE_IN_PROMPT` lines at most, then one sentence. Null with no open ones.
 */
export function looseBlock(loose: readonly ChatLooseEnd[] | null | undefined): string | null {
    const open = (loose ?? []).filter((end) => end.state === 'open');
    if (open.length === 0) return null;
    const read = [...open].reverse().slice(0, LOOSE_IN_PROMPT);
    const lines = [`${LOOSE_HEADING} (promises, plans and questions this Chat has left open; where the Story so far or an earlier reply says otherwise, these win)`];
    for (const end of read) lines.push(`- ${end.text}`);
    lines.push('Keep these in mind and pay each off when the story allows; never close one yourself.');
    return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// The user's own change, in the Loose ends sheet
// ---------------------------------------------------------------------------------------------

/** What the user's change in the Loose ends sheet comes to. */
export type UserLooseChange =
    /** The record to write. */
    | { value: string }
    /** Already so: nothing to write. */
    | 'unchanged'
    /** A text with no letters or digits. */
    | 'no-text'
    /** A new one, and `LOOSE_MAX` are open. */
    | 'full';

/**
 * The user's own loose end, against the ones as they stand: tidied as the Judge's are, the text
 * matched loosely by its opening words (a listed one keeps its wording). `state` marks one kept or
 * broken, or reopens it; the user's own marking carries no cause. `remove` deletes it.
 */
export function userLooseChange(
    current: readonly ChatLooseEnd[],
    given: { text: string; state?: LooseState; remove?: boolean },
): UserLooseChange {
    const text = tidy(given.text, LOOSE_TEXT_MAX);
    const key = looseKey(text);
    if (key === '') return 'no-text';
    const listed = current.find((end) => looseKey(end.text) === key);
    if (given.remove) return listed ? { value: removedLooseValue(listed.text) } : 'unchanged';
    const state = given.state ?? (listed ? listed.state : 'open');
    if (listed && listed.state === state) return 'unchanged';
    if (!listed && state === 'open' && current.filter((end) => end.state === 'open').length >= LOOSE_MAX) return 'full';
    return { value: looseValue({ text: listed?.text ?? text, state, cause: null }) };
}
