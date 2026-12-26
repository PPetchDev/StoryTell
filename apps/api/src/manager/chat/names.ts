/**
 * One name match for what the Judge, Memory extraction and Meanwhile hand back (.scratch/lives-of-their-own/issues/03-names-with-quotes.md):
 * straight or curly, single or double quotes are the same; case and spaces are ignored as before.
 * Only quote style is folded: a quoted name never matches an unquoted one, or a different name.
 * A lookup never matches two different cast members: when more than one matches, it matches none.
 *
 * Names in prose (.scratch/lives-of-their-own/issues/05-aims-and-traces.md, review): a Character
 * is mentioned by their full name, a quoted nickname, or the given name after any title. A title
 * alone is never a name, and a word two cast members share matches neither of them.
 */

/** Straight and curly single or double quotes, and prime marks: all read as the straight apostrophe. */
const QUOTES = /[\u0022\u0027\u2018\u2019\u201A\u201B\u201C\u201D\u201E\u201F\u2032\u2033]/g;

/** A title word is never a name on its own; the given name is the first word after it. */
export const TITLES: ReadonlySet<string> = new Set([
    'admiral',
    'ambassador',
    'archbishop',
    'aunt',
    'baron',
    'baroness',
    'bishop',
    'brother',
    'captain',
    'cardinal',
    'chancellor',
    'chief',
    'chieftain',
    'colonel',
    'commander',
    'consul',
    'corporal',
    'count',
    'countess',
    'czar',
    'dame',
    'detective',
    'doctor',
    'dr',
    'duchess',
    'duke',
    'earl',
    'elder',
    'emperor',
    'empress',
    'ensign',
    'excellency',
    'father',
    'general',
    'governor',
    'grandfather',
    'grandma',
    'grandmother',
    'grandpa',
    'highness',
    'honorable',
    'honourable',
    'imam',
    'inspector',
    'kaiser',
    'king',
    'lady',
    'lieutenant',
    'lord',
    'lt',
    'ma\'am',
    'madam',
    'madame',
    'mademoiselle',
    'majesty',
    'major',
    'marquess',
    'marquis',
    'master',
    'mayor',
    'miss',
    'mister',
    'mistress',
    'mother',
    'mr',
    'mrs',
    'ms',
    'mx',
    'officer',
    'pastor',
    'pharaoh',
    'prince',
    'princess',
    'private',
    'prof',
    'professor',
    'queen',
    'rabbi',
    'rev',
    'reverend',
    'saint',
    'senator',
    'sergeant',
    'sheriff',
    'sir',
    'sister',
    'st',
    'sultan',
    'sultana',
    'tsar',
    'uncle',
    'viscount',
    'viscountess',
    'warden',
]);

/** A quoted nickname inside a name: straight or curly, single or double. */
const QUOTED_NICKNAME =
    /["\u201C\u201D]([^"\u201C\u201D]+)["\u201C\u201D]|(?<![\p{L}\p{N}])['\u2018\u2019]([^'\u2018\u2019]+)['\u2018\u2019](?![\p{L}\p{N}])/gu;

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A name as it is compared: quotes unified, spaces collapsed and trimmed, lower case. */
export function nameKey(name: string): string {
    return name.replace(QUOTES, "'").replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Whether two names are the same name: straight or curly, single or double quotes read alike; case and spaces ignored. */
export function sameName(a: string, b: string): boolean {
    return nameKey(a) === nameKey(b);
}

/** The one cast member named `given`; undefined when none matches, or when two different members do. */
export function castMemberNamed<T extends { name: string }>(cast: readonly T[], given: string): T | undefined {
    const wanted = nameKey(given);
    const matches = cast.filter((member) => nameKey(member.name) === wanted);
    return matches.length === 1 ? matches[0] : undefined;
}

/** The one name in a list of cast names matching `given`; undefined when none matches, or when two do. */
export function castNameNamed(names: readonly string[], given: string): string | undefined {
    const wanted = nameKey(given);
    const matches = names.filter((name) => nameKey(name) === wanted);
    return matches.length === 1 ? matches[0] : undefined;
}

/** The raw ways a single name may be said: full name, quoted nickname(s), given name after any title. */
function rawNameForms(name: string): string[] {
    const clean = name.replace(/\s+/g, ' ').trim();
    if (clean === '') return [];
    const forms = new Set<string>();
    const add = (value: string) => {
        const key = nameKey(value);
        if (key.length > 1 && !TITLES.has(key.replace(/\.$/, ''))) forms.add(key);
    };
    add(clean);
    for (const match of clean.matchAll(QUOTED_NICKNAME)) {
        const nickname = (match[1] ?? match[2] ?? '').trim();
        if (nickname !== '') add(nickname);
    }
    const unquoted = clean.replace(QUOTED_NICKNAME, ' ').trim();
    const words = unquoted
        .split(/\s+/)
        .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
        .filter((word) => word !== '');
    let index = 0;
    while (index < words.length && TITLES.has(words[index].toLowerCase().replace(/\.$/, ''))) index++;
    if (index < words.length) add(words[index]);
    return [...forms];
}

/**
 * The ways `name` may be called in prose, in `nameKey` form: the full name, the quoted nickname
 * and the given name after any title. Never a title alone, and never a word two cast members
 * share: a short form another member of `cast` also has is left out.
 */
export function nameForms(name: string, cast: readonly string[] = [name]): string[] {
    const forms = rawNameForms(name);
    if (cast.length <= 1) return forms;
    const counts = new Map<string, number>();
    for (const member of cast) {
        for (const form of new Set(rawNameForms(member))) counts.set(form, (counts.get(form) ?? 0) + 1);
    }
    return forms.filter((form) => counts.get(form) === 1);
}

/** Whether `text` names `name` by any form allowed for it, as a whole word. */
export function mentionsName(text: string, name: string, cast: readonly string[] = [name]): boolean {
    const haystack = nameKey(text);
    if (haystack === '') return false;
    return nameForms(name, cast).some((form) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(form)}(?![\\p{L}\\p{N}])`, 'u').test(haystack));
}

/** Whether `text` opens with `name`, by any form allowed for it (a leading quote around a nickname is allowed). */
export function startsWithName(text: string, name: string, cast: readonly string[] = [name]): boolean {
    const start = nameKey(text);
    if (start === '') return false;
    return nameForms(name, cast).some((form) => new RegExp(`^'?${escapeRegExp(form)}(?![\\p{L}\\p{N}])`, 'u').test(start));
}
