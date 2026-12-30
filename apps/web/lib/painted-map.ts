import type { PlaceLight } from './places';

// The painted World Map (CONTEXT.md, "World Map"; brief 2026-12-30-world-map-brief, section 3): how large it lies in its
// window, how far it can be dragged and where a name's plate stands. Numbers only; the drawing is in components/map/painted-map.tsx.

export interface Point {
    x: number;
    y: number;
}
export interface Size {
    width: number;
    height: number;
}

/** Where one big Place lies, in px of the painting (.scratch/world-map/spec.md, "A painted World Map"). */
export interface MapSpot {
    placeId: number;
    touch: { left: number; top: number; right: number; bottom: number };
    nameAt: Point;
    pin: Point;
    ring: Point;
    veil: Point & { across: number; down: number };
    mist: Array<Point & { picture: string; width: number; strength: number }>;
    chimneys: Point[];
}

export interface PaintedMapData extends Size {
    /** The folder of its pictures. */
    key: string;
    chimneys: Point[];
    places: MapSpot[];
}

/** What each light changes: its painting and clouds, the colour of the haze over a Place not visited, and how strong the smoke is. */
export const MAP_LIGHTS: Record<PlaceLight, { picture: string; clouds: string; veil: string; smoke: number }> = {
    day: { picture: 'day.webp', clouds: 'clouds', veil: '226 220 240', smoke: 1 },
    evening: { picture: 'evening.webp', clouds: 'clouds-evening', veil: '226 178 192', smoke: 0.9 },
    night: { picture: 'night.webp', clouds: 'clouds-night', veil: '112 122 184', smoke: 0.6 },
};
/** A browser keeps them for a year: a changed painting is a new key. */
export const mapPicturePath = (key: string, file: string) => `/room/world-map/${key}/${file}`;

/** Smaller than this the names would touch. */
export const LEAST_SCALE = 0.42;
/** A plate keeps this far from the edge of the window. */
const PLATE_AIR = 8;
/** And this far from the next one. */
const PLATE_GAP = 4;

export interface MapFit {
    scale: number;
    /** What is seen of it. */
    window: Size;
    /** All of it, at that scale. */
    ground: Size;
    drags: boolean;
}

/**
 * On a phone the painting covers its window; one that is too wide for it is cut evenly, one that is too high is dragged.
 * Beside the List (`whole`) all of it shows, at most as large as it was painted.
 */
export function fitMap(map: Size, room: Size, whole: boolean): MapFit {
    const [across, down] = [room.width / map.width, room.height / map.height];
    const scale = Math.max(LEAST_SCALE, whole ? Math.min(1, across, down) : Math.max(across, down));
    const ground = { width: map.width * scale, height: map.height * scale };
    const window = { width: Math.min(room.width, ground.width), height: Math.min(room.height, ground.height) };
    const cutWide = ground.width > window.width + 1;
    const cutHigh = ground.height > window.height + 1;
    return { scale, window, ground, drags: cutHigh || (cutWide && scale > Math.max(across, down)) };
}

/** Where the ground's left top corner may be, for its edge never to come into the window. */
export const holdMap = ({ x, y }: Point, { window, ground }: MapFit): Point => ({ x: Math.min(0, Math.max(window.width - ground.width, x)), y: Math.min(0, Math.max(window.height - ground.height, y)) });

/** Where it opens: evenly cut, or when it drags with this point of the painting in the middle, as far as its edges allow. */
export function openMap(fit: MapFit, at: Point | null): Point {
    const middle = fit.drags && at ? { x: at.x * fit.scale, y: at.y * fit.scale } : { x: fit.ground.width / 2, y: fit.ground.height / 2 };
    return holdMap({ x: fit.window.width / 2 - middle.x, y: fit.window.height / 2 - middle.y }, fit);
}

/** The left top corner of a plate on the ground: its middle at `at`, moved clear of the window's edges. One whose middle is out of sight stays there. */
export function platePlace(at: Point, plate: Size, corner: Point, fit: MapFit): Point {
    const place = (middle: number, size: number, from: number, seen: number, inSight: boolean) => {
        const start = middle - size / 2;
        return inSight ? Math.max(PLATE_AIR - from, Math.min(seen - size - PLATE_AIR - from, start)) : start;
    };
    const [x, y] = [at.x * fit.scale, at.y * fit.scale];
    const seen = x + corner.x >= 0 && x + corner.x <= fit.window.width && y + corner.y >= 0 && y + corner.y <= fit.window.height;
    return { x: place(x, plate.width, corner.x, fit.window.width, seen), y: place(y, plate.height, corner.y, fit.window.height, seen) };
}

/** Every plate's place, the first ones first: a later one that would touch steps above or below it, the shorter way. With no room for that it stays. */
export function placePlates(plates: Array<{ at: Point; size: Size }>, corner: Point, fit: MapFit): Point[] {
    const placed: Array<Point & Size> = [];
    for (const { at, size } of plates) {
        const start = platePlace(at, size, corner, fit);
        const free = (y: number) => placed.every((one) => start.x >= one.x + one.width + PLATE_GAP || one.x >= start.x + size.width + PLATE_GAP || y >= one.y + one.height + PLATE_GAP || one.y >= y + size.height + PLATE_GAP);
        const inside = (y: number) => y + corner.y >= PLATE_AIR && y + size.height + corner.y <= fit.window.height - PLATE_AIR;
        const steps = placed.flatMap((one) => [one.y - size.height - PLATE_GAP, one.y + one.height + PLATE_GAP]).filter((y) => inside(y) && free(y));
        const y = free(start.y) || steps.length === 0 ? start.y : steps.reduce((best, one) => (Math.abs(one - start.y) < Math.abs(best - start.y) ? one : best));
        placed.push({ x: start.x, y, ...size });
    }
    return placed.map(({ x, y }) => ({ x, y }));
}

/** The nearest corner that has a plate wholly in sight; for one that gets the keyboard. */
export function showPlate(plate: Point & Size, corner: Point, fit: MapFit): Point {
    const into = (start: number, size: number, from: number, seen: number) => (start + from < PLATE_AIR ? PLATE_AIR - start : start + size + from > seen - PLATE_AIR ? seen - PLATE_AIR - size - start : from);
    return holdMap({ x: into(plate.x, plate.width, corner.x, fit.window.width), y: into(plate.y, plate.height, corner.y, fit.window.height) }, fit);
}
