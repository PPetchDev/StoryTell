import type { MessagePart } from './chat';

/**
 * A stretch of a speech line as the novel text draws it. `said` stands in “ ”, which are drawn, never
 * stored; `plain` is what stands between: spaces, and words that carry their own quotes; `action` is a
 * `*…*` outside the quotes; `stress` is a `*word*` inside what is said.
 */
export interface NovelRun {
    kind: 'plain' | 'action';
    text: string;
}
export interface SaidRun {
    kind: 'said';
    words: { text: string; stress: boolean }[];
}
export type SpeechRun = NovelRun | SaidRun;

const QUOTED = /^["“][^"“”]*["”]$/;
/** What may follow an action right away and belongs to it: `*She nods*.` is not a line of “.”. */
const CLOSING = /^[.,;:!?…]+$/;
const THAI = /[\u0E00-\u0E7F]/;

/**
 * One word stressed in the middle of a sentence, as in "You mend her *fence*?": it is said, not
 * done, and quotes closed and opened round it would break the sentence. Thai writes no spaces between
 * words, so there every `*…*` is an action.
 */
function isStress(before: string, word: string): boolean {
    return !/\s/.test(word) && !THAI.test(word) && /[\p{L}\p{N}’'] $/u.test(before);
}

/** A speech line as the novel text draws it: what is said, and the actions between. */
export function speechRuns(line: string): SpeechRun[] {
    const text = line.trim();
    const pieces = text.split(/\*([^*\n]+)\*/g);
    // Quotes round the whole line already: only the stars go.
    const wrapped = /^["“]/.test(text) && /["”]$/.test(text) && !/["“”]/.test(text.slice(1, -1));
    const runs: SpeechRun[] = [];
    let said: SaidRun['words'] = [];

    const say = () => {
        const joined = said.map((word) => word.text).join('');
        const trimmed = joined.trim();
        const last = runs.at(-1);
        if (trimmed === '') {
            if (joined !== '') runs.push({ kind: 'plain', text: joined });
        } else if (wrapped || QUOTED.test(trimmed) || (last?.kind === 'action' && !/^\s/.test(joined) && CLOSING.test(trimmed))) {
            runs.push({ kind: 'plain', text: joined });
        } else {
            // The spaces beside an action stay outside the quotes.
            const start = joined.length - joined.trimStart().length;
            const end = joined.length - joined.trimEnd().length;
            if (start > 0) runs.push({ kind: 'plain', text: joined.slice(0, start) });
            const words = said.map((word, index) => ({
                ...word,
                text: (index === said.length - 1 ? word.text.trimEnd() : word.text).slice(index === 0 ? start : 0),
            }));
            runs.push({ kind: 'said', words: words.filter((word) => word.text !== '') });
            if (end > 0) runs.push({ kind: 'plain', text: joined.slice(joined.length - end) });
        }
        said = [];
    };

    pieces.forEach((piece, index) => {
        if (index % 2 === 0) {
            if (piece !== '') said.push({ text: piece, stress: false });
        } else if (isStress(pieces[index - 1], piece)) {
            said.push({ text: piece, stress: true });
        } else {
            say();
            runs.push({ kind: 'action', text: piece });
        }
    });
    say();
    return runs;
}

/**
 * The speech parts of a reply with a line above them that says who speaks: a speaker other than the
 * one before in the same reply, unless a banner right above says it. Same speaker with only narration
 * between: none. It goes by what came before a line, so a growing reply never adds one above.
 */
export function nameLines(parts: readonly MessagePart[], shown: (text: string) => string, banners: readonly number[]): Set<number> {
    const lines = new Set<number>();
    let before: string | null = null;
    for (const [index, part] of parts.entries()) {
        if (part.kind !== 'speech' || shown(part.text).trim() === '') continue;
        const speaker = part.characterId === null ? `name:${part.speakerName}` : `id:${part.characterId}`;
        if (speaker !== before && !banners.includes(index)) lines.add(index);
        before = speaker;
    }
    return lines;
}
