import { blend, Look } from './painted-indoors';
import { Spot, toPoint, toSpot } from './painted-room';
import { chance, downwind } from './painted-wind';

// What moves in a painted Room under water, by its data (the town kit's last3/WATER.md): light on the floor, bubbles, a
// shoal and weed. Numbers only: no drawing, and the time comes in. With reduced motion none of it is asked for.

/** Red, green and blue, 0 to 1. */
type Colour = [number, number, number];

/** Thin bright lines that wander over the floor, under things and people: the picture there is this much brighter. Indoors only. */
export interface PaintedRipples {
    colour: Colour;
    strength: Look;
    /** Until the pattern is as it was. */
    seconds: number;
    /** The walls that stand in the room, by their footprints, as they are painted into the background: no light on them. At most `MOST_WALLS`. */
    walls?: Array<{ fromCol: number; fromRow: number; toCol: number; toRow: number }>;
}
export const MOST_WALLS = 4;

/** Where bubbles come from. On the footprint of a thing they rise from that, and whoever walks before it is before them. */
export interface PaintedWell extends Spot {
    /** Px of the drawing over the floor: where they leave it, and how far they get from there. */
    up: number;
    rise: number;
    /** How many at most at once, and from the first to the last of one, about. */
    count: number;
    seconds: number;
    /** So far to each side, in px of the drawing. */
    across: number;
}

export interface PaintedBubbles {
    /** How wide, in px of the drawing. */
    size: { from: number; to: number };
    alpha: Look;
    wells: PaintedWell[];
}

/** Fish that go round together. They give way to whoever stands or walks there. */
export interface PaintedShoal extends Spot {
    /** How far the round goes to each side of its middle, in tiles, and how long it takes. */
    cols: number;
    rows: number;
    seconds: number;
    /** How far a fish may be from that way, in tiles. */
    spread: number;
    /** Px of the drawing over the floor. */
    up: { from: number; to: number };
    /** How long a fish is, in px of the drawing. */
    length: number;
    fish: Array<{ count: number; back: Colour; belly: Colour }>;
}

/** Plants that stand on the floor and give to the water: the things with these pictures. Indoors only; outdoors the wind has its own. */
export interface PaintedWeed {
    pictures: string[];
    /** How far the tip goes to either side, in px of the drawing, at most `MOST_WEED`. */
    most: number;
    seconds: number;
}
/** The free px round a picture of the atlas are no wider. */
export const MOST_WEED = 7;

/** Each is left out where there is none. */
export interface PaintedUnderwater {
    ripples?: PaintedRipples;
    bubbles?: PaintedBubbles;
    shoals?: PaintedShoal[];
    weed?: PaintedWeed;
}

const TURN = 2 * Math.PI;

/** Of ten bubbles that could come, so many do: a well stops now and then. */
const COMES = 0.65;
/** How far a bubble swings, and how far it rises meanwhile, in px of the drawing. */
const SWINGS = 3.5;
const SWING_RISE = 62;

export function bubblesNow({ size, alpha }: PaintedBubbles, well: PaintedWell, look: Look, time: number): Array<{ x: number; y: number; size: number; alpha: number }> {
    const most = blend(look, (name) => alpha[name]);
    const from = toPoint(well);
    return Array.from({ length: well.count }, (_, k) => {
        const own = chance(well.col * 3.7 + well.row * 9.1 + k);
        const turns = time / (well.seconds * (0.85 + 0.3 * own)) + own * 7;
        const round = Math.floor(turns);
        const age = turns - round;
        const one = chance(k * 5.3 + (round % 997) * 1.7 + own);
        if (one > COMES) return null;
        const wide = (size.from + (size.to - size.from) * chance(one * 91)) * (0.7 + 0.3 * age);
        return {
            x: from.x + well.across * (2 * chance(one * 57) - 1) + SWINGS * Math.min(1, age * 4) * Math.sin(TURN * ((age * well.rise) / SWING_RISE + one)),
            y: from.y - well.up - well.rise * age,
            size: wide,
            alpha: most * Math.min(1, age * 7) * Math.min(1, (1 - age) * 4),
        };
    }).filter((one) => one !== null);
}

/** One fish: the spot of its shadow, how high it swims, and where it looks. */
export interface Fish {
    at: Spot;
    up: number;
    /** Which of the data's `fish`, and how far its tail is, 0 to 1. */
    look: number;
    tail: number;
    /** On the screen: to the left, how much of its length shows, and how far it goes down for each px to the right. */
    left: boolean;
    shows: number;
    slope: number;
}

/** No fish swims over somebody: round the middle of their picture, `up` over their feet, lies an oval of so many px of the drawing to each side. */
const PERSON = { up: 34, across: 32, down: 46 };
/** From so many of those on a fish begins to give way; and how quickly, a second. */
const SEES = 2.6;
const GIVES_WAY = 2.5;
/** And no more of them than this. */
const FASTEST = 1.3;
/** Of its length shows this much when it comes towards us. */
const NARROW = 0.4;
const TAIL_SECONDS = 0.62;

export class Shoal {
    private readonly fish: Array<{ look: number; own: number; cols: number; rows: number; up: number; aside: number }>;

    constructor(private readonly data: PaintedShoal) {
        const { spread, up } = data;
        this.fish = data.fish
            .flatMap(({ count }, look) => Array.from({ length: count }, () => look))
            .map((look, k) => {
                const [p, q, s] = [(k * 0.618 + 0.2) % 1, (k * 0.382 + 0.5) % 1, (k * 0.271 + 0.1) % 1];
                return { look, own: s, cols: spread * (2 * p - 1), rows: spread * (2 * q - 1), up: up.from + (up.to - up.from) * s, aside: 0 };
            });
    }

    /** Where they are. `passed` is what has gone by since the last time: they give way step by step. */
    now(time: number, passed: number, people: readonly Spot[]): Fish[] {
        const { col, row, cols, rows, seconds } = this.data;
        return this.fish.map((one) => {
            // Each a little ahead or behind, by turns.
            const on = (at: number): Spot => {
                const turn = TURN * (((at / seconds) % 1) + 0.035 * Math.sin(TURN * (at / 11 + one.own)) + 0.05 * one.own);
                return { col: col + cols * Math.cos(turn) + one.cols + 0.2 * Math.sin(TURN * (at / 7 + one.own)), row: row + rows * Math.sin(turn) + one.rows + 0.2 * Math.cos(TURN * (at / 9 + one.own)) };
            };
            const [at, next] = [on(time), on(time + 0.1)];
            const [from, to] = [toPoint(at), toPoint(next)];
            const [x, y] = [to.x - from.x, to.y - from.y];
            const up = one.up + 3 * Math.sin(TURN * (time / 5 + one.own));
            // All of this on the screen, where the oval is a circle of 1: to the side of their way that is the nearer one past everybody.
            const far = Math.hypot(x / PERSON.across, y / PERSON.down) || 1;
            const way = { x: x / PERSON.across / far, y: y / PERSON.down / far };
            let aside = 0;
            for (const who of people) {
                const feet = toPoint(who);
                const off = { x: (from.x - feet.x) / PERSON.across, y: (from.y - up - feet.y + PERSON.up) / PERSON.down };
                const side = off.y * way.x - off.x * way.y;
                const away = Math.hypot(off.x, off.y);
                if (away >= SEES || Math.abs(side) >= 1) continue;
                // Once on one side of somebody they stay there.
                const to = Math.abs(one.aside) > 0.1 && Math.abs(side) < 0.6 ? Math.sign(one.aside) : side < 0 ? -1 : 1;
                const wanted = (to - side) * Math.min(1, (SEES - away) / (SEES - 1.2));
                if (Math.abs(wanted) > Math.abs(aside)) aside = wanted;
            }
            const more = (aside - one.aside) * Math.min(1, passed * GIVES_WAY);
            one.aside += Math.max(-FASTEST * passed, Math.min(FASTEST * passed, more));
            const beside = toSpot(-way.y * one.aside * PERSON.across, way.x * one.aside * PERSON.down);
            const across = Math.abs(x) / (Math.hypot(x, y) || 1);
            return {
                at: { col: at.col + beside.col, row: at.row + beside.row },
                up,
                look: one.look,
                tail: (time / TAIL_SECONDS + one.own * 5) % 1,
                left: x < 0,
                shows: NARROW + (1 - NARROW) * across,
                slope: Math.max(-0.5, Math.min(0.5, y / (x || 1))),
            };
        });
    }
}

/** How far on a plant is in its sway, in turns: the same water reaches one after the other. */
export const weedMoment = (x: number, y: number) => downwind(x, y) * 0.5;
