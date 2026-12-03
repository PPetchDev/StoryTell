import { CUE_MAX, Message } from './chat';
import { paragraphsOf } from './novel-steps';

/**
 * Bring a line back (.scratch/bring-a-line-back/spec.md): one line of a Message, quoted into the
 * Cue for the next reply. Nothing here is stored; the quote is an ordinary Cue.
 */
export interface BroughtLine {
    /** Who said it, for a Character's speech line; null for narration and the user's own lines. */
    speaker: string | null;
    /** The line as the thread shows it. */
    text: string;
}

/**
 * A Message's lines, the units the thread renders: each narration paragraph and each speech part
 * of a reply, after `shown` (the Chat's On AI Messages Replace rules); each paragraph of a User
 * Message as written. Always the English original, never a Thai reading.
 */
export function messageLines(message: Message, shown: (text: string) => string): BroughtLine[] {
    if (message.kind === 'user') return paragraphsOf(message.text).map((text) => ({ speaker: null, text }));
    return message.parts.flatMap((part): BroughtLine[] => {
        if (part.kind === 'narration') return paragraphsOf(shown(part.text)).map((text) => ({ speaker: null, text }));
        const text = shown(part.text).trim();
        return text === '' ? [] : [{ speaker: part.speakerName, text }];
    });
}

/** Below this much room for the line itself, a quote is no use: the Cue counts as full. */
const LEAST_ROOM = 40;

export interface BroughtCue {
    /** What the Cue sheet opens with. */
    cue: string;
    /** The Cue already set left too little room: it is unchanged, and the sheet says so. */
    noRoom: boolean;
}

/** Cuts `text` to at most `room` characters at a word boundary, ending in "…". */
function shorten(text: string, room: number): string {
    if (text.length <= room) return text;
    const cut = text.slice(0, room - 1);
    const space = cut.lastIndexOf(' ');
    return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The Cue with the line quoted after the Cue already set (never cut), the line shortened to fit
 * CUE_MAX: `Bring back this moment: Mira: "…"`, or without a name for narration and the user's lines.
 */
export function bringBackCue(current: string, line: BroughtLine): BroughtCue {
    const before = current.trim() === '' ? '' : `${current.trim()} `;
    const head = `Bring back this moment: ${line.speaker ? `${line.speaker}: ` : ''}"`;
    const room = CUE_MAX - before.length - head.length - 1;
    // Only a Cue already set can leave no room; with none, the line is quoted however short it must be.
    if (before !== '' && room < LEAST_ROOM) return { cue: current, noRoom: true };
    return { cue: `${before}${head}${shorten(line.text, room)}"`, noRoom: false };
}
