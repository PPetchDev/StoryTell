import type { ReplyFault } from './reply-check.js';

/**
 * Foreign letters (.scratch/characters-think-first/spec.md, "Foreign letters"): now and then the play model lets a word of another
 * language slip into a reply, such as a Chinese letter in the middle of an English line. Found here by code alone, so a reply without
 * one costs nothing. Letters are told apart by their writing (Han, Cyrillic, Thai ...), never by language: Latin letters are never a slip.
 */

/** Other than Latin; a letter of any writing that is not here counts as "another". */
const WRITINGS = [
    'Han', 'Hiragana', 'Katakana', 'Hangul', 'Bopomofo', 'Cyrillic', 'Greek', 'Thai', 'Lao', 'Khmer', 'Myanmar', 'Arabic', 'Hebrew', 'Devanagari',
    'Bengali', 'Tamil', 'Telugu', 'Gujarati', 'Gurmukhi', 'Kannada', 'Malayalam', 'Sinhala', 'Georgian', 'Armenian', 'Ethiopic', 'Mongolian', 'Tibetan',
] as const;
type Writing = (typeof WRITINGS)[number] | 'another';
const OF_WRITING = WRITINGS.map((writing) => [writing, new RegExp(`\\p{Script=${writing}}`, 'u')] as const);

/** A letter that is not Latin. */
const LETTER = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}\P{L}]/gu;
/** Such letters in a row, with the vowel and tone marks that go with them. */
const RUN = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+/gu;

/** How many of the newest replies say which language the story is told in, and how much of their letters a writing needs for it. A slip an earlier reply kept is far less. */
export const TELLING_REPLIES = 6;
export const TELLING_SHARE = 0.05;
/** A reply with this much of its letters in one writing is told in it (the user asked for it): that is no slip. */
export const REPLY_SHARE = 0.5;
/** How much of its line a slip is quoted with, on each side. */
const QUOTED_AROUND = 80;

export interface KnownWords {
    /** The Story's own words; asked for only when a reply has a letter that is not Latin. */
    story: () => string;
    /** The replies before this one, oldest first. */
    replies: string[];
    /** What the user just wrote. */
    said: string | null;
}

/** One line of a reply with a slip in it. */
export interface ForeignWords {
    words: string[];
    /** They and what stands around them, as the reply has it. */
    quote: string;
}

const writingOf = (letter: string): Writing => OF_WRITING.find(([, regex]) => regex.test(letter))?.[0] ?? 'another';

function counted(text: string): Map<Writing, number> {
    const counts = new Map<Writing, number>();
    for (const [letter] of text.matchAll(LETTER)) {
        const writing = writingOf(letter);
        counts.set(writing, (counts.get(writing) ?? 0) + 1);
    }
    return counts;
}

/** The writings that make up at least `share` of a text's letters. */
function writtenIn(text: string, share: number): Writing[] {
    const letters = text.match(/\p{L}/gu)?.length ?? 0;
    return [...counted(text)].filter(([, count]) => count >= letters * share).map(([writing]) => writing);
}

/** The words in a reply, line by line, whose letters belong neither to the language of the telling, nor to the Story, nor to what the user just wrote. */
export function foreignWords(reply: string, known: KnownWords): ForeignWords[] {
    const found = counted(reply);
    if (found.size === 0) return [];
    const fine = new Set<Writing>([
        ...writtenIn(reply, REPLY_SHARE),
        ...writtenIn(known.replies.slice(-TELLING_REPLIES).join('\n'), TELLING_SHARE),
        ...counted(known.said ?? '').keys(),
        ...counted(known.story()).keys(),
    ]);
    // Japanese is written with Han letters too.
    if (fine.has('Hiragana') || fine.has('Katakana')) for (const writing of ['Han', 'Hiragana', 'Katakana'] as const) fine.add(writing);
    if ([...found.keys()].every((writing) => fine.has(writing))) return [];
    return reply.split('\n').flatMap((line) => {
        const slips = [...line.matchAll(RUN)].filter(([word]) => [...counted(word).keys()].some((writing) => !fine.has(writing)));
        if (slips.length === 0) return [];
        const last = slips[slips.length - 1];
        const quote = line.slice(Math.max(0, slips[0].index - QUOTED_AROUND), last.index + last[0].length + QUOTED_AROUND).trim();
        return [{ words: slips.map(([word]) => word), quote }];
    });
}

/** How much of a reply slipped, to hold two tries side by side. */
export const slipSize = (lines: readonly ForeignWords[]): number => lines.reduce((sum, { words }) => sum + [...words.join('')].length, 0);

/** The slips as faults of the reply, for the one rewrite there is. */
export function foreignFaults(lines: readonly ForeignWords[]): ReplyFault[] {
    return lines.map(({ words, quote }) => ({
        kind: 'foreign_letters',
        who: '',
        quote,
        why: `${words.map((word) => `"${word}"`).join(', ')} slipped in from another language. Say it in the language the story is told in. If this line is a heading, note or summary about the story and no part of it, leave it out with everything that stands under it.`,
    }));
}
