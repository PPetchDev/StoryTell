import type { PaintedRoomData } from './painted-room';

// Whoever walks in more than one painted Room has a picture of their own (town-kit/indoors/SEATED.md, "A picture for each
// person"): /room/people/<file>.webp, with <file>.json for where each drawing lies. A browser keeps both for a year, so
// the next Room does not ask for them again. The Room opens without them, and each person comes when all of theirs is there.

/** One drawing in a picture: x, y, width, height, its foot across and down, and px of the Room's drawing to one of its px. */
export type Rect = [number, number, number, number, number, number, number];

/** <file>.json. The names of the drawings begin with `who` and an underscore. */
export interface PersonAtlas {
    who: string;
    width: number;
    height: number;
    rects: Record<string, Rect>;
}

export interface PersonFiles {
    /** The first part of their pictures' names, as a walker's or a seat's `look`. */
    look: string;
    atlas: PersonAtlas;
    picture: Blob;
}

export const personPath = (file: string) => `/room/people/${file}`;

/** Whether a list is this person's, and every drawing lies inside their picture. Else they stay away: rather nobody than a wrong picture. */
export function isTheirs(look: string, { who, width, height, rects }: PersonAtlas): boolean {
    const all = Object.entries(rects ?? {});
    return who === look && all.length > 0 && all.every(([name, rect]) => name.startsWith(`${look}_`) && rect.length === 7 && rect.every(Number.isFinite) && rect[0] >= 0 && rect[1] >= 0 && rect[0] + rect[2] <= width && rect[1] + rect[3] <= height);
}

/** The Room's own pictures without those of anybody who has a picture of their own: old and new drawings of one person never mix. */
export function withoutTheirs<T>(rects: Record<string, T>, { things, townspeople: { sheets = {} } }: Pick<PaintedRoomData, 'things' | 'townspeople'>): Record<string, T> {
    const looks = Object.keys(sheets);
    if (looks.length === 0) return rects;
    const stand = new Set(things.map((one) => one.picture));
    return Object.fromEntries(Object.entries(rects).filter(([name]) => stand.has(name) || !looks.some((look) => name.startsWith(`${look}_`))));
}
