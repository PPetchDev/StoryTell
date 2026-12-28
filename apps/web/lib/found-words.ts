import type { SearchHit } from './chat-search';

/** What a Search result found: the words, in what stands round them. */
export type FoundWords = Pick<SearchHit, 'snippet' | 'match'>;

/** A place in one of the texts. */
export interface TextPlace {
    text: number;
    at: number;
}

/** The API folds case so too: one unit at a time, one whose lower case is longer as it is. */
function fold(unit: string): string {
    const lower = unit.toLowerCase();
    return lower.length === 1 ? lower : unit;
}

/** What two spellings of a line have in common: the page draws no stars, and has its own breaks between paragraphs. */
const KEPT_OUT = /[\s*]/u;
const bare = (text: string) => Array.from({ length: text.length }, (_, at) => text[at]).filter((unit) => !KEPT_OUT.test(unit)).map(fold).join('');

/**
 * Where the words of a Search result stand in the texts a Message is drawn with, which run on from one to
 * the next (a word in italics is a text of its own). By what stands round them, so the right one of several is
 * found; without it, the first. Null where they are not there.
 */
export function placeOfWords(texts: readonly string[], { snippet, match }: FoundWords): { start: TextPlace; end: TextPlace } | null {
    const words = bare(snippet.slice(match.start, match.start + match.length));
    if (words === '') return null;
    // Cut short there by the search.
    const before = bare(snippet.slice(0, match.start).replace(/^…/u, ''));
    const after = bare(snippet.slice(match.start + match.length).replace(/…$/u, ''));
    let all = '';
    const places: TextPlace[] = [];
    texts.forEach((text, index) => {
        for (let at = 0; at < text.length; at++) {
            if (KEPT_OUT.test(text[at])) continue;
            all += fold(text[at]);
            places.push({ text: index, at });
        }
    });
    const round = all.indexOf(before + words + after);
    const from = round < 0 ? all.indexOf(words) : round + before.length;
    if (from < 0) return null;
    const last = places[from + words.length - 1];
    return { start: places[from], end: { text: last.text, at: last.at + 1 } };
}
