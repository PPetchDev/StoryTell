import { apiFetch } from '@/lib/api';
import { PaintedRoomData, paintedArtPath, paintedRoomPath, placeThings } from '@/lib/painted-room';
import { IndoorPictures } from './indoors';
import { isTheirs, PersonAtlas, personPath, PersonFiles, Rect, withoutTheirs } from '@/lib/painted-people';
import { characterSheet, ownerSheet, WalkSheet } from '@/lib/walk-sheet';

// What a painted Room needs before it opens (brief 2026-12-29-valcrest-painted-room-brief, section 7): its data, its
// pictures and the walking sprites. Whatever has come is kept, so Try again asks only for what is missing.

export type { Rect };

export interface Atlas {
    width: number;
    height: number;
    bytes: Record<string, number>;
    rects: Record<string, Rect>;
    /** Where the middle of a thing's painted base is in its picture, in px of the drawing. */
    middles: Record<string, [number, number]>;
}

export interface RoomFiles {
    data: PaintedRoomData;
    atlas: Atlas;
    background: Blob;
    things: Blob;
    /** The windows' light; the Room opens without it when it does not come. */
    glow: Blob | null;
    /** Where the river is, and the fountain's water. Without them the water stands still. */
    water: Blob | null;
    fountain: Blob | null;
    /** Only of a Room indoors, which has none of the three above; each may be missing. */
    indoors: IndoorPictures<Blob | null> | null;
    /** The pictures on black of a Room outdoors, its flames and lanterns; one that did not come is left out. */
    flames: Array<{ name: string; blob: Blob }>;
    sheets: Array<WalkSheet & { blob: Blob }>;
    /** Whoever has a picture of their own and has come by now. The Room does not wait for them (`person`). */
    people: PersonFiles[];
}

/** The walking sheets are not in the atlas' own count. */
const SHEET_BYTES = 60_000;

/** A browser keeps them for a year: changed ones take the next number, here and in scripts/painted-room-art.py. */
const THINGS = { picture: 'things-4.webp', where: 'things-4.json' };
/** What the page shows while the rest comes, blurred: the Room's first frame from the start. */
export const OPENING = 'opening-2.webp';

/** The Room's things where they stand, in the size of their pictures. */
export const placedThings = (data: PaintedRoomData, { rects, middles }: Pick<Atlas, 'rects' | 'middles'>) =>
    placeThings(data.things, (name) => {
        const rect = rects[name];
        return rect ? { width: rect[2] * rect[6], height: rect[3] * rect[6], middle: middles[name] } : null;
    });

/** Seconds until somebody whose picture did not come is asked for again. */
const AGAIN = [2, 8];

export class RoomLoader {
    private readonly kept = new Map<string, Blob>();
    private readonly people: PersonFiles[] = [];
    private data: PaintedRoomData | null = null;
    private atlas: Atlas | null = null;
    private readonly sheets: WalkSheet[];

    constructor(
        private readonly key: string,
        characterSprites: readonly string[],
    ) {
        this.sheets = [ownerSheet, ...characterSprites.map(characterSheet)];
    }

    /** Asks for everything that has not come yet. `onProgress` gets 0 to 1. */
    async load(signal: AbortSignal, onProgress: (share: number) => void): Promise<RoomFiles> {
        const here = new Map([...this.kept].map(([url, blob]) => [url, blob.size]));
        const report = () => {
            const total = (this.atlas ? Object.values(this.atlas.bytes).reduce((sum, one) => sum + one, 0) : 3_100_000) + this.sheets.length * SHEET_BYTES;
            onProgress(Math.min(1, [...here.values()].reduce((sum, one) => sum + one, 0) / total));
        };
        const file = async (url: string): Promise<Blob> => {
            const before = this.kept.get(url);
            if (before) return before;
            const response = await fetch(url, { signal });
            if (!response.ok || !response.body) throw new Error(`${url} answered ${response.status}`);
            const parts: Uint8Array<ArrayBuffer>[] = [];
            let size = 0;
            const reader = response.body.getReader();
            for (let part = await reader.read(); !part.done; part = await reader.read()) {
                parts.push(part.value as Uint8Array<ArrayBuffer>);
                size += part.value.length;
                here.set(url, size);
                report();
            }
            const blob = new Blob(parts, { type: response.headers.get('content-type') ?? '' });
            this.kept.set(url, blob);
            return blob;
        };
        const art = (name: string) => file(paintedArtPath(this.key, name));
        // Without their sheet that person is a letter badge, as in a grid Room.
        const walking = (sheet: WalkSheet) => file(sheet.url).then((blob) => [{ ...sheet, blob }], () => []);
        const about = this.data ? Promise.resolve(this.data) : apiFetch<PaintedRoomData>(paintedRoomPath(this.key), { signal });
        const maybe = (name: string | undefined) => (name ? art(`${name}.webp`).catch(() => null) : null);
        const where = this.atlas ? Promise.resolve(this.atlas) : art(THINGS.where).then(async (blob) => JSON.parse(await blob.text()) as Atlas);
        /** A few KB, asked for once the data says whether the Room is indoors, and the list whether it has one. */
        const outdoors = (name: string) => Promise.all([about, where]).then(([{ indoors }, { bytes }]) => (indoors || !(`${name}.webp` in bytes) ? null : maybe(name)));
        const inside = about.then(async ({ indoors }): Promise<RoomFiles['indoors']> => {
            if (!indoors) return null;
            const { looks, fire } = indoors;
            const [glass, sunDay, sunEvening, flames] = await Promise.all(['glass', looks.day.sun?.picture, looks.evening.sun?.picture, fire?.picture].map(maybe));
            return { glass, sunDay, sunEvening, fire: flames };
        });
        const burning = about.then(({ fire, lanterns = [] }) => Promise.all([...new Set([...(fire ? [fire] : []), ...lanterns].map((one) => one.picture))].map(async (name) => ({ name, blob: await maybe(name) })))).then((all) => all.flatMap(({ name, blob }) => (blob ? [{ name, blob }] : [])));
        const [data, atlas, background, things, glow, water, fountain, indoors, flames, ...sheets] = await Promise.all([
            about,
            where,
            art('background.webp'),
            art(THINGS.picture),
            outdoors('glow'),
            outdoors('water'),
            outdoors('fountain'),
            inside,
            burning,
            ...this.sheets.map(walking),
        ].map((one, i) => Promise.resolve(one).then((value) => {
            if (i === 0) this.data = value as PaintedRoomData;
            if (i === 1) this.atlas = value as Atlas;
            return value;
        }))) as [PaintedRoomData, Atlas, Blob, Blob, Blob | null, Blob | null, Blob | null, RoomFiles['indoors'], RoomFiles['flames'], ...RoomFiles['sheets'][]];
        signal.throwIfAborted();
        return { data, atlas: { ...atlas, rects: withoutTheirs(atlas.rects, data) }, background, things, glow, water, fountain, indoors, flames, sheets: sheets.flat(), people: this.people };
    }

    /** All of one person, or null when it will not come: then they are not in the Room. */
    async person(look: string, file: string, signal: AbortSignal): Promise<PersonFiles | null> {
        const ask = async (type: string, again: boolean) => {
            // An answer that was no picture may be kept for a year as well.
            const response = await fetch(`${personPath(file)}.${type}`, { signal, priority: 'low', cache: again ? 'reload' : 'default' });
            if (!response.ok) throw new Error(`${file}.${type} answered ${response.status}`);
            return response;
        };
        for (let tries = 0; ; tries++) {
            try {
                const [atlas, picture] = await Promise.all([ask('json', tries > 0).then((one) => one.json() as Promise<PersonAtlas>), ask('webp', tries > 0).then((one) => one.blob())]);
                return isTheirs(look, atlas) ? { look, atlas, picture } : null;
            } catch {
                if (signal.aborted || tries >= AGAIN.length) return null;
                await new Promise((go) => setTimeout(go, AGAIN[tries] * 1000));
                if (signal.aborted) return null;
            }
        }
    }
}
