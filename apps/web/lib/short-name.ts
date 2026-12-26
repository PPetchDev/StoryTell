/** Never a name by itself; the given name is the word after it. As the API reads names in prose (manager/chat/names.ts). */
const TITLES = new Set(
    (
        'admiral ambassador archbishop aunt baron baroness bishop brother captain cardinal chancellor chief chieftain colonel commander consul corporal count countess czar dame ' +
        "detective doctor dr duchess duke earl elder emperor empress ensign excellency father general governor grandfather grandma grandmother grandpa highness honorable honourable imam inspector kaiser king lady lieutenant lord lt ma'am " +
        'madam madame mademoiselle majesty major marquess marquis master mayor miss mister mistress mother mr mrs ms mx officer pastor pharaoh prince princess private prof professor queen rabbi rev reverend ' +
        'saint senator sergeant sheriff sir sister st sultan sultana tsar uncle viscount viscountess warden'
    ).split(' '),
);
/** A first word that names nobody: "The Captain", "Old Marrow" keep their whole name. */
const NOT_A_NAME = new Set(['a', 'an', 'the', 'of', 'old', 'young', 'little', 'big']);
const NICKNAME = /["“”]([^"“”]+)["“”]/;
/** Thai puts no spaces between the parts of a name the way Latin letters do, so one with Thai in it stays whole. */
const THAI = /[\u0E00-\u0E7F]/;

/** The one word a Character is called by: the nickname in quotes, else the given name after any title; the whole name when neither is there. */
function calledBy(name: string): string {
    const whole = name.replace(/\s+/g, ' ').trim();
    if (THAI.test(whole)) return whole;
    const nickname = NICKNAME.exec(whole)?.[1].trim();
    if (nickname) return nickname;
    const words = whole.split(' ');
    const first = words.find((word) => !TITLES.has(word.toLowerCase().replace(/\.$/, '')))?.replace(/[,.;:]+$/, '');
    return first && first.length > 1 && !NOT_A_NAME.has(first.toLowerCase()) ? first : whole;
}

/**
 * The cast's short names by Character id, for the start of a spoken line ("Scarlett" for Scarlett
 * Embervale; the owner, 2026-12-25). Two who would be called the same keep their whole names.
 */
export function shortNames(cast: readonly { id: number; name: string }[]): ReadonlyMap<number, string> {
    const called = cast.map(({ id, name }) => ({ id, name, short: calledBy(name) }));
    const times = new Map<string, number>();
    for (const { short } of called) times.set(short.toLowerCase(), (times.get(short.toLowerCase()) ?? 0) + 1);
    return new Map(called.map(({ id, name, short }) => [id, times.get(short.toLowerCase()) === 1 ? short : name]));
}
