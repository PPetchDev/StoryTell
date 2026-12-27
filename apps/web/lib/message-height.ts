import type { Message, MessagePart } from './chat';

/** What a Message's height hangs on besides its words. */
export interface ThreadLook {
    /** How wide its text column is, and the size of story text, in px. */
    width: number;
    size: number;
    /** From 1024px, where the pictures are higher. */
    wide: boolean;
    /** Whether a Character has a picture above their first line; null with Pictures in the Chat off. */
    pictured: ((characterId: number) => boolean) | null;
    /** Whether the player has one above their lines, by the Persona worn (null for the Role). */
    player(personaId: number | null | undefined): boolean;
}

/** The width of a letter of story text and the height of a line of it, in its size. */
const LETTER = 0.5;
const LINE = 1.7;
/** Between two blocks of a Message, over and under all of them, and over and under the words of a balloon. */
const GAP = 14;
const EDGES = 16;
const BALLOON = 28;
const BALLOON_SIDES = 36;
const OVER_BALLOON = { pictured: 26, alone: 6 };
const THAI = /[\u0e00-\u0e7f]/;
/** Thai signs that stand over or under a letter take no width. */
const THAI_SIGNS = /[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g;

function lines(text: string, width: number, size: number): number {
    let sum = 0;
    for (const line of text.split('\n')) {
        const letters = THAI.test(line) ? line.replace(THAI_SIGNS, '').length : line.length;
        const rows = (letters * LETTER * size) / width;
        // A word that does not fit goes to the next line whole, so more than one has some room lost.
        sum += rows <= 1 ? 1 : Math.ceil(rows + 0.2);
    }
    return sum;
}

function partHeight(part: MessagePart, drawn: Map<number, string | null>, { width, size, wide, pictured }: ThreadLook): number {
    if (part.kind === 'narration') {
        const paragraphs = part.text.split(/\n\s*\n/).filter((one) => one.trim() !== '');
        return paragraphs.reduce((sum, one) => sum + lines(one.trim(), width, size) * size * LINE + GAP, 0);
    }
    if (part.text.trim() === '') return 0;
    const words = (room: number) => lines(`${part.speakerName}: ${part.text}`, room, size) * size * LINE;
    if (!pictured) return words(width) + GAP;
    let height = words(width - BALLOON_SIDES) + BALLOON + GAP;
    const { characterId, emotion } = part;
    const again = characterId !== null && drawn.has(characterId);
    const face = emotion === 'neutral' ? null : emotion;
    const picture = characterId !== null && pictured(characterId) && (!again || (face !== null && face !== drawn.get(characterId)));
    if (picture) {
        drawn.set(characterId, face);
        height += (wide ? 300 : 240) + GAP;
    }
    return height + (picture ? OVER_BALLOON.pictured : OVER_BALLOON.alone);
}

/** About how high a Message will stand, from its words alone: its room until it has been drawn once. */
export function guessHeight(message: Message, look: ThreadLook): number {
    const { width, size, wide, pictured } = look;
    if (message.kind === 'user') {
        const words = lines(`${message.identityName}: ${message.text}`, width - BALLOON_SIDES, size) * size * LINE;
        return EDGES + words + BALLOON + (pictured && look.player(message.personaId) ? (wide ? 300 : 240) + GAP + OVER_BALLOON.pictured : GAP);
    }
    const drawn = new Map<number, string | null>();
    return EDGES - GAP + message.parts.reduce((sum, part) => sum + partHeight(part, drawn, look), 0);
}
