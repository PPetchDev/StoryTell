import { LightName, PaintedArt, Spot, TILE_X, TILE_Y, toPoint } from './painted-room';

// A painted Room indoors (.scratch/painted-rooms/spec.md, "Indoors"): the numbers of its light, and how a small room is
// looked at. No React, no drawing and no clock; the light itself is drawn in components/map/painted/indoors.ts.

export type Look = Record<LightName, number>;
type Colour = [number, number, number];

/** An oval of light, fading from its middle; in px of the drawing. */
export interface PaintedPool {
    x: number;
    y: number;
    across: number;
    down: number;
    /** A shine in the air, added to whatever is there; else light on what is drawn there. */
    halo?: boolean;
    colour: Colour;
    burns: Look;
}

export interface PaintedIndoors {
    /** Two back walls, from the corner at 0, 0; the other two sides are open. Height in px of the drawing. */
    walls: { cols: number; rows: number; height: number };
    looks: Record<LightName, { colour: Colour; glass: Colour; glimmer?: number; sun: { picture: string; strength: number } | null }>;
    lights: PaintedPool[];
    fire?: { picture: string; x: number; y: number; width: number; height: number; burns: Look };
}

// ---- light ----------------------------------------------------------------------------------------------------------

const NAMES: readonly LightName[] = ['day', 'evening', 'night'];
export const onlyLook = (name: LightName): Look => ({ day: 0, evening: 0, night: 0, [name]: 1 });

/** One step of the way from the light now to another. The parts always make 1. */
export function towards(now: Look, to: LightName, part: number): Look {
    const next = { ...now };
    for (const name of NAMES) next[name] += ((name === to ? 1 : 0) - next[name]) * part;
    return next[to] > 0.998 ? onlyLook(to) : next;
}

export const blend = (look: Look, of: (name: LightName) => number) => NAMES.reduce((sum, name) => sum + look[name] * of(name), 0);

/** The numbers the whole picture shares. */
export function lookNow({ looks, fire }: PaintedIndoors, look: Look) {
    const colour = (of: (name: LightName, channel: number) => number) => [0, 1, 2].map((channel) => blend(look, (name) => of(name, channel))) as Colour;
    return {
        colour: colour((name, channel) => looks[name].colour[channel]),
        glass: colour((name, channel) => looks[name].glass[channel]),
        /** What is painted bright in the glass. */
        glimmer: colour((name, channel) => looks[name].glimmer ?? looks[name].glass[channel]),
        sun: { day: look.day * (looks.day.sun?.strength ?? 0), evening: look.evening * (looks.evening.sun?.strength ?? 0) },
        fire: fire ? blend(look, (name) => fire.burns[name]) : 0,
    };
}

/** A map of light over the whole picture, red green blue and an empty fourth; one of its px is `step` px of the drawing. */
export interface PoolMap {
    width: number;
    height: number;
    step: number;
    light: Float32Array<ArrayBuffer>;
}

export function poolMap(art: PaintedArt, step: number): PoolMap {
    const [width, height] = [Math.ceil(art.width / art.scale / step), Math.ceil(art.height / art.scale / step)];
    return { width, height, step, light: new Float32Array(width * height * 4) };
}

/** Adds up every pool of light, once for a light and not for each pixel of each frame: a hall has forty. */
export function fillPools(map: PoolMap, art: PaintedArt, pools: readonly PaintedPool[], look: Look): void {
    const { width, height, step, light } = map;
    light.fill(0);
    for (const pool of pools) {
        const burns = blend(look, (name) => pool.burns[name]);
        if (burns <= 0) continue;
        const [x, y] = [(pool.x - art.left) / step - 0.5, (pool.y - art.top) / step - 0.5];
        const [across, down] = [pool.across / step, pool.down / step];
        const [red, green, blue] = pool.colour.map((one) => one * burns);
        for (let j = Math.max(0, Math.ceil(y - down)); j <= Math.min(height - 1, y + down); j++) {
            for (let i = Math.max(0, Math.ceil(x - across)); i <= Math.min(width - 1, x + across); i++) {
                const far = Math.hypot((i - x) / across, (j - y) / down);
                if (far >= 1) continue;
                const shine = (1 - far) ** 1.6;
                const at = (j * width + i) * 4;
                light[at] += red * shine;
                light[at + 1] += green * shine;
                light[at + 2] += blue * shine;
            }
        }
    }
}

// ---- camera ---------------------------------------------------------------------------------------------------------

/** The dark around the room that shows when all of it does, in px of the drawing. */
const AROUND = 24;
/** The floor's own thickness, under its front edge. */
const FLOOR = 10;
/** On a phone this much of the room shows across, in px of the drawing: from the Cathedral's door as far as its altar. A smaller room shows four fifths of itself. */
const ACROSS = 460;
/** How far from the middle of the screen the owner may be, of half of it. */
const LEAN = 0.78;

/** The room on the screen: its left, top, width and height in px of the drawing. */
export function boxOf({ walls }: PaintedIndoors) {
    return { left: -walls.rows * TILE_X, top: -walls.height, width: (walls.cols + walls.rows) * TILE_X, height: walls.height + (walls.cols + walls.rows) * TILE_Y + FLOOR };
}

/** How large it shows before anyone looks closer: all of the room where that is large enough, else as much as fits a phone well. */
export function indoorZoom(width: number, height: number, indoors: PaintedIndoors): number {
    const box = boxOf(indoors);
    const whole = Math.min(width / (box.width + AROUND * 2), height / (box.height + AROUND * 2));
    return Math.min(1.7, Math.max(whole, Math.min(1, width / Math.min(ACROSS, box.width * 0.8))));
}

/** The nearest middle to `x, y` that shows no more dark than there must be; a room smaller than the view is in its middle. */
export function insideRoom(x: number, y: number, viewWidth: number, viewHeight: number, indoors: PaintedIndoors): { x: number; y: number } {
    const box = boxOf(indoors);
    const clamp = (value: number, from: number, size: number, view: number) => {
        const spare = (size - view) / 2 + AROUND;
        const middle = from + size / 2;
        return spare <= 0 ? middle : Math.min(middle + spare, Math.max(middle - spare, value));
    };
    return { x: clamp(x, box.left, box.width, viewWidth), y: clamp(y, box.top, box.height, viewHeight) };
}

/** What the room is about, for the eye: its largest light, such as an altar or a hearth. */
export function heartOf({ lights }: PaintedIndoors): { x: number; y: number } | null {
    return lights.reduce<PaintedPool | null>((best, one) => (one.halo || (best && best.across * best.down >= one.across * one.down) ? best : one), null);
}

/** Half of a door's picture and the air beside it, in px of the drawing. */
const DOOR = 38;
/** With less than this of it on the screen past its middle, a door is as good as out of sight. */
const DOOR_SEEN = 12;
/** The owner's feet stay this far above the lower edge, also in the far corner of a long room on a phone held sideways. */
const FEET = 12;

/**
 * Where the camera looks: between the owner and the heart of the room, with the owner always well in view. Closer up, more at the owner.
 * A `door` out of sight at the side comes in whole, when the owner and the heart stay in view with it.
 */
export function indoorAim(owner: Spot, up: number, viewWidth: number, viewHeight: number, closer: number, indoors: PaintedIndoors, door: Spot | null = null): { x: number; y: number } {
    const at = toPoint(owner);
    const heart = heartOf(indoors) ?? at;
    const lean = (from: number, to: number, view: number) => {
        const most = ((view / 2) * LEAN) / closer;
        return from + Math.min(most, Math.max(-most, (to - from) / 2 / closer));
    };
    const look = insideRoom(lean(at.x, heart.x, viewWidth), Math.max(lean(at.y - up, heart.y, viewHeight), at.y + FEET - viewHeight / 2), viewWidth, viewHeight, indoors);
    const out = door ? toPoint(door).x - look.x : 0;
    if (Math.abs(out) <= viewWidth / 2 - DOOR_SEEN) return look;
    const { x } = insideRoom(look.x + out - Math.sign(out) * (viewWidth / 2 - DOOR), look.y, viewWidth, viewHeight, indoors);
    const shows = (one: number, half: number) => Math.abs(one - x) <= half;
    return shows(toPoint(door!).x, viewWidth / 2) && shows(at.x, (viewWidth / 2) * LEAN) && shows(heart.x, viewWidth / 2) ? { x, y: look.y } : look;
}

/** The same look moved to the side no further than it takes to have somebody in it whom the owner stands before, while the owner stays well in view. */
export function withThem(look: { x: number; y: number }, them: Spot, owner: Spot, viewWidth: number, viewHeight: number, indoors: PaintedIndoors): { x: number; y: number } {
    const out = toPoint(them).x - look.x;
    const most = viewWidth / 2 - DOOR;
    if (Math.abs(out) <= most) return look;
    const moved = insideRoom(look.x + out - Math.sign(out) * most, look.y, viewWidth, viewHeight, indoors);
    return Math.abs(toPoint(owner).x - moved.x) <= (viewWidth / 2) * LEAN ? moved : look;
}
