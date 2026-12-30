import { blend, Look, PaintedPool } from './painted-indoors';

// What moves by itself in a painted Room, by its data (.scratch/painted-rooms/spec.md, "What moves, and light outdoors"):
// mist on still water, steam, flames, lanterns, fireflies and what hangs in the wind. Numbers only: no drawing, and the time comes in.

type Colour = [number, number, number];

/** A picture on black, laid over what is there; `x, y` is its middle, all in px of the drawing. */
export interface PaintedFlame {
    picture: string;
    x: number;
    y: number;
    width: number;
    height: number;
    burns: Look;
}

/** One that stands still. It is drawn right after the thing it is `on`, by its place in the data's `things`; without one it lies on the ground. */
export interface PaintedLantern extends PaintedFlame {
    on?: number;
}

export interface PaintedMist {
    colour: Colour;
    alpha: Look;
    /** How far a bank goes to either side, in px of the drawing, and in how many seconds there and back. */
    drift: number;
    seconds: number;
    /** How much of its thickness comes and goes. */
    breathes: number;
    banks: Array<{ x: number; y: number; width: number; height: number; phase: number }>;
}

export interface PaintedSteam {
    x: number;
    y: number;
    colour: Colour;
    alpha: Look;
    puffs: number;
    /** From the water to gone. */
    seconds: number;
    rise: number;
    spread: number;
    /** How wide a puff is at first and at last. */
    from: number;
    to: number;
}

/** Small lights that wander and glow by turns, over everybody. */
export interface PaintedFireflies {
    /** Added as it is, whatever the hour. */
    colour: Colour;
    alpha: Look;
    /** How wide the dot looks, and the halo round it. */
    size: number;
    halo: number;
    /** Each keeps to one spot: the middle of it, and how far it goes to each side. */
    swarms: Array<{ x: number; y: number; across: number; down: number; count: number }>;
}

/** A thing that hangs from the top edge of its picture. How far its lowest edge goes to either side, in px of the drawing. */
export interface PaintedSway {
    most: number;
    seconds: number;
    /** After the owner gave it a push, and how many seconds until that is gone. */
    pushed: number;
    dies: number;
}

/** What a painted Room may have on top of its things; each is left out where there is none. */
export interface PaintedMoves {
    /** Every light of a Room outdoors, by the rule of `indoors.lights`. The things' own lights are then not drawn as well. */
    lights?: PaintedPool[];
    fire?: PaintedFlame;
    lanterns?: PaintedLantern[];
    mist?: PaintedMist;
    steam?: PaintedSteam[];
    fireflies?: PaintedFireflies;
}

/** A soft round of mist or steam, thickest in its middle. */
export interface Veil {
    x: number;
    y: number;
    width: number;
    height: number;
    alpha: number;
}

/** So long a bank of mist breathes. */
const BREATH_SECONDS = 23;
const wave = (turns: number) => Math.sin(turns * 2 * Math.PI);

export function banksNow(mist: PaintedMist, look: Look, time: number): Veil[] {
    const alpha = blend(look, (name) => mist.alpha[name]);
    return mist.banks.map(({ x, y, width, height, phase }) => ({
        x: x + mist.drift * wave(time / mist.seconds + phase),
        y,
        width,
        height,
        alpha: alpha * (1 - mist.breathes / 2 + (mist.breathes / 2) * wave(time / BREATH_SECONDS + phase)),
    }));
}

export function puffsNow(steam: PaintedSteam, look: Look, time: number): Veil[] {
    const alpha = blend(look, (name) => steam.alpha[name]);
    return Array.from({ length: steam.puffs }, (_, k) => {
        const age = (time / steam.seconds + k / steam.puffs) % 1;
        const size = steam.from + (steam.to - steam.from) * age;
        return {
            x: steam.x + steam.spread * (((k * 0.618) % 1) * 2 - 1) + 3 * Math.sin(6 * age + k),
            y: steam.y - steam.rise * age,
            width: size,
            height: size,
            alpha: alpha * Math.min(1, 5 * age) * (1 - age),
        };
    });
}

/** The second they stand at when nothing may move. */
export const FLIES_STAND_AT = 9.3;

/** Those that shine now, and how brightly, 0 to 1. */
export function fliesNow({ alpha, swarms }: PaintedFireflies, look: Look, time: number): Array<{ x: number; y: number; shine: number }> {
    const most = blend(look, (name) => alpha[name]);
    if (most <= 0) return [];
    return swarms.flatMap(({ x, y, across, down, count }) =>
        Array.from({ length: count }, (_, k) => {
            const [p, q, s] = [(k * 0.618) % 1, (k * 0.382) % 1, (k * 0.271) % 1];
            return {
                x: x + across * (2 * p - 1 + 0.25 * wave(time / (9 + 4 * q) + s)),
                y: y + down * (2 * q - 1 + 0.3 * wave(time / (7 + 3 * p) + s)),
                shine: most * Math.max(0, wave(time / (4 + 3 * s) + p)) ** 2,
            };
        }).filter(({ shine }) => shine > 0),
    );
}

/** How much of a push is left in a swing: `left` runs out evenly, and `felt` follows it, so that nothing jumps when somebody pushes. */
export interface Swinging {
    left: number;
    felt: number;
}

/** So quickly a push is felt, a second. */
const FELT = 5;

export function swingOn(now: Swinging, sway: PaintedSway, passed: number, push: boolean): Swinging {
    const left = push ? 1 : Math.max(0, now.left - passed / sway.dies);
    return { left, felt: now.felt + (left - now.felt) * Math.min(1, passed * FELT) };
}

/** How far the lowest edge of what hangs is to the right now. */
export const swayNow = (sway: PaintedSway, { felt }: Swinging, time: number) => (sway.most + (sway.pushed - sway.most) * felt) * wave(time / sway.seconds);
