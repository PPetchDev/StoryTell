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
}

const PIECES: Readonly<Record<string, PieceDrawing>> = {
    'witch-hat': { width: 62, height: 50, left: -17.1, top: -20.8 },
    'ribbon-clasp': { width: 57.3, height: 45.3, left: -14.6, top: -1.8, deep: true },
    'cat-tail': { width: 77.3, height: 70.3, left: -10.8, top: -9.2, deep: true },
    sunflower: { width: 66.7, height: 58, left: -10.1, top: -13.4 },
    quill: { width: 59.3, height: 57, left: -4.3, top: -10.2 },
    'water-drip': { width: 56, height: 60.3, left: -8, top: -9 },
    'royal-seal': { width: 44.3, height: 66.7, left: -15, top: -11.4, deep: true },
    fan: { width: 63.3, height: 43.7, left: -17.5, top: -24.2 },
    'amethyst-lantern': { width: 35, height: 56, left: -12.7, top: -3.4, deep: true },
    'lily-shield': { width: 55, height: 43.3, left: -16.6, top: -7.4, deep: true },
    'fox-tail': { width: 38.3, height: 56.3, left: -19.9, top: -16.8 },
};

export interface Piece extends PieceDrawing {
    src: string;
}

/** The drawing of a piece; null for none, and for one a newer API knows and this app does not. */
export function pieceOf(key: string | null | undefined): Piece | null {
    if (!key || !Object.hasOwn(PIECES, key)) return null;
    return { ...PIECES[key], src: `/ink/1/pieces/${key}.webp` };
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
