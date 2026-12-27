/*
 * A Character's Signature (CONTEXT.md): the colour and the piece that tell their words apart at a
 * glance. The drawings are files of the app, so a new piece comes with a release.
 */

interface PieceDrawing {
    /** Its size and its place from the paper's upper left corner, in px. */
    width: number;
    height: number;
    left: number;
    top: number;
    /** It comes far enough over the paper that the words keep clear of it. */
    deep?: boolean;
    /** The folder of /ink/ its drawing is in, for one drawn again: browsers keep a drawing for good (next.config.ts). */
    folder?: number;
}

const PIECES: Readonly<Record<string, PieceDrawing>> = {
    'witch-hat': { width: 60, height: 52.3, left: -8.2, top: -19.3 },
    'ribbon-clasp': { width: 57.3, height: 45.3, left: -14.6, top: -1.8, deep: true },
    'cat-tail': { width: 55, height: 63, left: -12.6, top: -12.3, deep: true },
    sunflower: { width: 61, height: 63, left: -9, top: -17 },
    quill: { width: 50.3, height: 58.7, left: -11.7, top: -16.4 },
    'water-drip': { width: 65.3, height: 42.7, left: -3.5, top: -4.7 },
    'royal-seal': { width: 58, height: 59.3, left: -14.7, top: -11.9, deep: true },
    fan: { width: 61.7, height: 66.3, left: -17.5, top: -21.8 },
    'amethyst-lantern': { width: 37.3, height: 54, left: -16.9, top: -9.5, deep: true, folder: 3 },
    'lily-shield': { width: 59, height: 53.3, left: -6.7, top: -15.4, deep: true },
    'fox-tail': { width: 57, height: 56.7, left: -5.8, top: -17.7, folder: 3 },
};

export interface Piece extends PieceDrawing {
    src: string;
}

/** The drawing of a piece; null for none, and for one a newer API knows and this app does not. */
export function pieceOf(key: string | null | undefined): Piece | null {
    if (!key || !Object.hasOwn(PIECES, key)) return null;
    const drawing = PIECES[key];
    return { ...drawing, src: `/ink/${drawing.folder ?? 2}/pieces/${key}.webp` };
}

/** A balloon or a Message of the player's that a piece may hold, in the order of the thread. */
export interface PieceHolder {
    /** What finds it again: the Message, and the line in it. */
    key: string;
    /** Whose words they are. */
    owner: string;
}

/** How many others must stand between two pieces of the same owner. */
const APART = 8;

/**
 * Which of them have their owner's piece (brief 2026-12-26-ink-step-2-chat, section 4): the first of each
 * owner, and one with at least eight others between it and that owner's last piece. Counted from the
 * start, so a newer line never changes an older one, and by who speaks alone, never by a feeling: it is
 * known while the reply is written, and nothing comes or goes later.
 */
export function withPieces(holders: readonly PieceHolder[]): ReadonlySet<string> {
    const last = new Map<string, number>();
    const keys = new Set<string>();
    for (const [index, { key, owner }] of holders.entries()) {
        const before = last.get(owner);
        if (before !== undefined && index - before <= APART) continue;
        last.set(owner, index);
        keys.add(key);
    }
    return keys;
}
