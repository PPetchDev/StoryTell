import { mentionsName } from '../names.js';
import { CastName, ReplyPart } from '../turn/reply-parser.js';
import { USER_PLACEHOLDER } from './render-user.js';

/**
 * Which Characters were present in an exchange (spec: "which Characters were present"). The
 * app tracks no presence, so this reads it off the exchange: a Character who speaks in the
 * reply or is named in the user's text or the reply. When that finds nobody, everyone is
 * taken as present rather than nobody, so a user-added Memory is never known by no one.
 */
export function presentCharacters(cast: CastName[], userText: string, reply: ReplyPart[]): CastName[] {
    const present = charactersInExchange(cast, userText, reply);
    return present.length > 0 ? present : [...cast];
}

/** The Characters who speak in the reply or are named in it or the user's text; possibly none. */
export function charactersInExchange(cast: CastName[], userText: string, reply: ReplyPart[]): CastName[] {
    const spoke = new Set(reply.flatMap((part) => (part.kind === 'speech' && part.characterId !== null ? [part.characterId] : [])));
    const text = `${userText}\n${reply.map((part) => part.text).join('\n')}`;
    const castNames = cast.map((character) => character.name);
    return cast.filter((character) => spoke.has(character.id) || mentionsName(text, character.name, castNames));
}

/**
 * The Characters on stage in a reply: who speaks there, and who is named in the narration.
 * A Character only spoken of in someone else's speech is not on stage (a trace about them does
 * not put them in the scene).
 */
export function charactersOnStage(cast: CastName[], reply: ReplyPart[]): CastName[] {
    const spoke = new Set(reply.flatMap((part) => (part.kind === 'speech' && part.characterId !== null ? [part.characterId] : [])));
    const narration = reply.flatMap((part) => (part.kind === 'narration' ? [part.text] : [])).join('\n');
    const castNames = cast.map((character) => character.name);
    return cast.filter((character) => spoke.has(character.id) || mentionsName(narration, character.name, castNames));
}

/**
 * Whether a Memory's text is about one of `names` or about the worn identity: it names them, or
 * carries `{user}`. The API side of the Memory graph's "about", read the way this file reads names.
 */
export function memoryIsAbout(text: string, names: string[], identityName: string): boolean {
    if (text.includes(USER_PLACEHOLDER)) return true;
    const all = [identityName, ...names];
    return all.some((name) => mentionsName(text, name, all));
}

/** Whether a Memory's text names one of `names` by full or first name; `{user}` alone does not count. */
export function memoryNamesAnyOf(text: string, names: string[]): boolean {
    return names.some((name) => mentionsName(text, name, names));
}
