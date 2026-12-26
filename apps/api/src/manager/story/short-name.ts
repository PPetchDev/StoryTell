import { TITLES } from '../chat/names.js';

/**
 * What a Character is called at the start of a spoken line ("Scarlett" for Scarlett Embervale; the owner,
 * 2026-12-25). The Chat works it out in the web (`shortNames` in apps/web/lib/short-name.ts); Home has no
 * cast there, so its last line takes it from here. One rule: short-name.spec.ts holds the two together.
 */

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
    const first = whole
        .split(' ')
        .find((word) => !TITLES.has(word.toLowerCase().replace(/\.$/, '')))
        ?.replace(/[,.;:]+$/, '');
    return first && first.length > 1 && !NOT_A_NAME.has(first.toLowerCase()) ? first : whole;
}

/** `name` as it is called beside the rest of the cast: whole when another of them would be called the same. */
export function shortName(name: string, others: readonly string[]): string {
    const short = calledBy(name);
    return others.some((other) => calledBy(other).toLowerCase() === short.toLowerCase()) ? name : short;
}
