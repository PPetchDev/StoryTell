import type { Chat, TimeOfDay } from './chat';

/*
 * The words the Chat's bar and its door, "About this Chat", say about the Chat
 * (brief 2026-12-24-app-rework-step-2-door). Each says only what the Chat already has loaded, and
 * falls back to a plain fixed line: never a spinner, never a request.
 */

const TIME_WORDS: Record<TimeOfDay, string> = { dawn: 'dawn', morning: 'morning', noon: 'noon', afternoon: 'afternoon', evening: 'evening', night: 'night' };

/** "1 loose end", "4 loose ends". */
export const counted = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** The bar's second line: where the story is, which may be cut, and the time of day, which never is. */
export function barLine(chat: Pick<Chat, 'place' | 'timeOfDay' | 'currentScene' | 'identityName'>): { where: string; time: string | null } {
    const where = chat.place ?? chat.currentScene?.name ?? null;
    if (where === null) return { where: `as ${chat.identityName}`, time: null };
    return { where, time: chat.timeOfDay ? TIME_WORDS[chat.timeOfDay] : null };
}

/** "Where you are": the Place, the time and the weather. */
export function whereLine(chat: Pick<Chat, 'place' | 'timeOfDay' | 'weather'>): string {
    const known = [chat.place, chat.timeOfDay ? TIME_WORDS[chat.timeOfDay] : null, chat.weather].filter((word): word is string => !!word);
    if (known.length === 0) return "The Story's Places and who is here";
    const line = known.join(', ');
    return line[0].toUpperCase() + line.slice(1);
}

/*
 * What is inside the three rows that open a page, most wanted first (Nao, 2026-12-25): a row that said
 * what the Chat has now ("Playing as Ash") did not say what to look for in it.
 */
export const HAPPENED_LINE = 'Memory, how they feel, loose ends';
export const THIS_CHAT_LINE = 'Text size, name, who you play, copies';
export const STEER_LINE = "Cue, note, who's in, ending";

/** "Steer the story": what is set, for the next reply or for good; with nothing set, what is inside. */
export function steerLine(chat: Pick<Chat, 'authorsNote' | 'sittingOut'>, cue: string | null): string {
    const set = [
        cue !== null ? 'Cue set' : null,
        chat.authorsNote.trim() !== '' ? "Author's note set" : null,
        chat.sittingOut.length > 0 ? `${chat.sittingOut.length} sitting out` : null,
    ].filter((word): word is string => word !== null);
    return set.length > 0 ? set.join('. ') : STEER_LINE;
}

/** One of the Chat's records on "What has happened". */
export interface RecordRow {
    key: 'loose' | 'people' | 'items' | 'facts' | 'conditions';
    label: string;
    /** What is in it now. */
    line: string;
    /** Nothing was ever written in it: it folds into "Nothing yet". One the API left out is never called empty. */
    empty: boolean;
}

/** The Chat's records in the brief's order. `nameOf` gives a Character's name; null for one the Story no longer has. */
export function recordRows(chat: Pick<Chat, 'looseEnds' | 'people' | 'items' | 'facts' | 'conditions'>, nameOf: (characterId: number) => string | null): RecordRow[] {
    const { looseEnds, people, items, facts, conditions } = chat;
    const open = (looseEnds ?? []).filter((end) => end.state === 'open').length;
    const held = (items ?? []).filter((item) => item.end === null).length;
    const how = (conditions ?? []).flatMap((entry) => {
        const name = entry.characterId === null ? 'You' : nameOf(entry.characterId);
        return name === null ? [] : [`${name}: ${entry.condition}`];
    });
    return [
        { key: 'loose', label: 'Loose ends', line: looseEnds === undefined ? 'Promises, plans and open questions' : open > 0 ? `${open} open` : 'None open', empty: looseEnds?.length === 0 },
        { key: 'people', label: 'People met', line: people === undefined ? 'Those the story made up' : String(people.length), empty: people?.length === 0 },
        { key: 'items', label: 'Items', line: items === undefined ? 'Who has what' : held > 0 ? `${held} held` : 'None held now', empty: items?.length === 0 },
        { key: 'facts', label: 'Established facts', line: facts === undefined ? 'What the story holds to' : String(facts.length), empty: facts?.length === 0 },
        { key: 'conditions', label: 'Conditions', line: conditions === undefined ? 'How each is now' : how.join('; '), empty: conditions !== undefined && how.length === 0 },
    ];
}

/** "Nothing yet: items, conditions". */
export const nothingYet = (rows: readonly Pick<RecordRow, 'label'>[]): string => `Nothing yet: ${rows.map((row) => row.label.toLowerCase()).join(', ')}`;
