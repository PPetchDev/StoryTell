import { apiFetch } from '@/lib/api';
import { PaintedRoomData, paintedArtPath, paintedRoomPath } from '@/lib/painted-room';
import { characterSheet, ownerSheet, WalkSheet } from '@/lib/walk-sheet';

// What a painted Room needs before it opens (brief 2026-12-29-valcrest-painted-room-brief, section 7): its data, its
// pictures and the walking sprites. Whatever has come is kept, so Try again asks only for what is missing.

/** One picture in the atlas: x, y, width, height, its foot across and down, and px of the drawing to one of its px. */
export type Rect = [number, number, number, number, number, number, number];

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
    sheets: Array<WalkSheet & { blob: Blob }>;
}

/** The walking sheets are not in the atlas' own count. */
const SHEET_BYTES = 60_000;

/** A browser keeps them for a year: changed ones take the next number, here and in scripts/painted-room-art.py. */
const THINGS = { picture: 'things-4.webp', where: 'things-4.json' };
/** What the page shows while the rest comes, blurred: the Room's first frame from the start. */
export const OPENING = 'opening-2.webp';

export class RoomLoader {
    private readonly kept = new Map<string, Blob>();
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
        const [data, atlas, background, things, glow, water, fountain, ...sheets] = await Promise.all([
            this.data ?? apiFetch<PaintedRoomData>(paintedRoomPath(this.key), { signal }),
            this.atlas ?? art(THINGS.where).then(async (blob) => JSON.parse(await blob.text()) as Atlas),
            art('background.webp'),
            art(THINGS.picture),
            art('glow.webp').catch(() => null),
            art('water.webp').catch(() => null),
            art('fountain.webp').catch(() => null),
            ...this.sheets.map(walking),
        ].map((one, i) => Promise.resolve(one).then((value) => {
            if (i === 0) this.data = value as PaintedRoomData;
            if (i === 1) this.atlas = value as Atlas;
            return value;
        }))) as [PaintedRoomData, Atlas, Blob, Blob, Blob | null, Blob | null, Blob | null, ...RoomFiles['sheets'][]];
        signal.throwIfAborted();
        return { data, atlas, background, things, glow, water, fountain, sheets: sheets.flat() };
    }
}
