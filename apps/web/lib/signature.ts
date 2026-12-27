/*
 * A Character's Signature (CONTEXT.md): the colour and the piece that tell their words apart at a
 * glance. The drawings are files of the app, so a new piece comes with a release. In the Chat every balloon
 * under a picture holds its speaker's piece, and no other does (.scratch/ink-look/issues/05-a-piece-under-every-picture.md).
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
