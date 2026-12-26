/** How long a Story card's hook may get before it is cut. */
const HOOK_LENGTH = 120;
/** How long a Chat's latest line may get in the Chat list before it is cut. */
const LATEST_LINE_LENGTH = 100;

/** Titles whose full stop does not end a sentence. */
const TITLES = new Set(['mr', 'mrs', 'ms', 'mx', 'dr', 'st', 'mt', 'prof', 'capt', 'col', 'gen', 'lt', 'sgt', 'rev', 'fr', 'sr', 'jr']);

/**
 * Collapses whitespace and cuts the text to at most `max` characters, at a word break where
 * there is one, ending with an ellipsis when anything was cut.
 */
function clip(text: string, max: number): string {
    const flat = text.replace(/\s+/g, ' ').trim();
    if (flat.length <= max) return flat;
    // Never half of an emoji.
    const cut = flat.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '');
    const lastSpace = cut.lastIndexOf(' ');
    const atWord = lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut;
    return `${atWord.replace(/[\s,;:.!?-]+$/, '')}…`;
}

/** The text up to its first sentence end: an end mark (and any closing quote) before a space or the end. */
function firstSentence(text: string): string {
    for (const end of text.matchAll(/[.!?…]["'”’)]*(?=\s|$)/g)) {
        const before = text.slice(0, end.index);
        const word = before.match(/(\S+)$/)?.[1].toLowerCase();
        if (end[0].startsWith('.') && word && TITLES.has(word)) continue;
        return text.slice(0, end.index + end[0].length);
    }
    return text;
}

/** A Story card's hook: the Setting's first sentence, cut to about 120 characters. */
export function storyHook(setting: string): string {
    return clip(firstSentence(setting.replace(/\s+/g, ' ').trim()), HOOK_LENGTH);
}

/**
 * A Message as one plain line for the Chat list: a User Message without its `*action*`
 * marks, or an AI Message's narration as it is and its speech after the speaker's name;
 * cut to about 100 characters.
 */
export function latestLine(
    message: { text: string | null; parts: Array<{ speakerName: string | null; text: string }> } | undefined,
): string {
    if (!message) return '';
    const text =
        message.text !== null
            ? message.text.replace(/\*/g, '')
            : message.parts.map((part) => (part.speakerName ? `${part.speakerName}: ${part.text}` : part.text)).join(' ');
    return clip(text, LATEST_LINE_LENGTH);
}

/** How long a Character's last line on Home may get before it is cut. */
const SPOKEN_LENGTH = 200;
/** `*(a pause)*`: brackets are how a reply marks a stage direction. */
const BRACKETED = /^\s*\(.*\)[.…]?\s*$/;
/** Several words from a small letter that do not end as a cry or a question: `quietly, to the door`. */
const DIRECTION = /^\s*\p{Ll}\S*\s+\S.*[^\s?!]\s*$/u;
/** Nothing before it, or a sentence that is over; an ellipsis or a dash is not the end of one. */
const SENTENCE_OVER = /^\s*$|[^.][.!?]["”’)]*\s*$/;
/** What starts a sentence of its own. */
const SENTENCE_BEGINS = /^\s*["“‘(—–…]*\s*(?:\.\.\.|[\p{Lu}\p{N}…—–])/u;

/**
 * Whether a `*…*` in a line is surely a stage direction and not words said with weight. Replies write both
 * the same way, and far more often the second (.scratch/ink-look/issues/02-look-home-story-web.md, Hana, 1),
 * so only two shapes count: one in brackets, and a phrase from a small letter where a sentence would begin,
 * with a sentence after it. Everything else may have been said.
 */
function isDirection(before: string, words: string, after: string): boolean {
    return BRACKETED.test(words) || (DIRECTION.test(words) && SENTENCE_OVER.test(before) && SENTENCE_BEGINS.test(after));
}

/**
 * A Character's line as Home shows it: what is said, as one plain line cut to about 200 characters. Stars
 * go, and with them a stage direction that is surely one. What cannot be told stays, since a word lost from
 * what was said is worse than an action left in. Empty when nothing is said.
 */
export function spokenExcerpt(line: string): string {
    const pieces = line.trim().split(/\*([^*\n]+)\*/g);
    const isLeftOut = (index: number) => index % 2 === 1 && isDirection(pieces[index - 1], pieces[index], pieces[index + 1]);
    let said = pieces.map((piece, index) => (isLeftOut(index) ? ' ' : piece)).join('').replace(/\*/g, '');
    if (pieces.some((_piece, index) => isLeftOut(index))) {
        // The marks that stood round it: no space before a comma, no two dashes in a row, none to begin with.
        said = said
            .replace(/\s+([,!?;:]|\.(?!\.))/g, '$1')
            .replace(/([—–])\s+[—–]/g, '$1')
            .replace(/^[\s,;:—–]+/, '');
    }
    return /[\p{L}\p{N}]/u.test(said) ? clip(said, SPOKEN_LENGTH) : '';
}

/** How long a Document passage's excerpt in Documents in play may get before it is cut. */
const PASSAGE_EXCERPT_LENGTH = 160;

/** A Document passage as Documents in play shows it: its first ~160 characters, whitespace collapsed. */
export function passageExcerpt(text: string): string {
    return clip(text, PASSAGE_EXCERPT_LENGTH);
}
