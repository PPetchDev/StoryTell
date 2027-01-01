import { Bearing, DRIFT, FAR, SOON } from './painted-lively';
import { ahead, Face, FACES, toPoint } from './painted-room';

// How the one painting of somebody who stays at a place moves (numbers: painted-lively.ts): from the hips up it leans, nods,
// breathes, shakes with laughter. The painter bends the picture at the hips and at the neck; whoever draws them needs no
// picture for any of this. Always from where it is, never at once.

/** Each way on the screen; a step along a row or a column is 1 to the side. */
const WAY = Object.fromEntries(
    FACES.map((face) => {
        const [here, there] = [toPoint({ col: 0, row: 0 }), toPoint(ahead({ col: 0, row: 0 }, face, 1))];
        return [face, [(there.x - here.x) / 24, (there.y - here.y) / 24]];
    }),
) as Record<Face, [x: number, y: number]>;
const PARTS = ['lean', 'nod', 'side', 'talk', 'laugh'] as const;

export interface Body extends Bearing {
    speed: Bearing;
    /** Their own weight, wherever nothing else asks for something. */
    drift: { side: number; lean: number; left: number };
}
const nothing = (): Bearing => ({ lean: 0, nod: 0, side: 0, talk: 0, laugh: 0 });
export const body = (): Body => ({ ...nothing(), speed: nothing(), drift: { side: 0, lean: 0, left: 0 } });

/** On the way to `wanted` for so long: soft at both ends and never past it, however long a frame takes. */
export function bear(one: Body, wanted: Partial<Bearing>, seconds: number, random: () => number): void {
    const { drift, speed } = one;
    drift.left -= seconds;
    if (drift.left <= 0) {
        drift.left = DRIFT.every[0] + random() * (DRIFT.every[1] - DRIFT.every[0]);
        drift.side = (random() * 2 - 1) * DRIFT.side;
        drift.lean = (random() * 2 - 1) * DRIFT.lean;
    }
    for (const part of PARTS) {
        const to = (wanted[part] ?? 0) + (part === 'side' ? drift.side : part === 'lean' ? drift.lean : 0);
        const soon = SOON[part];
        const gone = Math.exp(-soon * seconds);
        const off = one[part] - to;
        const push = (speed[part] + soon * off) * seconds;
        one[part] = to + (off + push) * gone;
        speed[part] = (speed[part] - soon * push) * gone;
    }
}

/** Where the shoulders and the top of the head are, in px of the drawing from where they are painted; down is more. */
export interface Bend {
    shoulders: readonly [x: number, y: number];
    head: readonly [x: number, y: number];
}

/** `own` is 0 to 1, for each their own, so that no two of them breathe or laugh together. */
export function bendOf(one: Body, face: Face, time: number, own: number): Bend {
    const [x, y] = WAY[face];
    const wave = (aSecond: number, from: number) => Math.sin((time * aSecond * (0.9 + 0.2 * own) + own * 7 + from) * 2 * Math.PI);
    const air = -FAR.breath.much * wave(1 / (FAR.breath.seconds + own), 0);
    const shake = one.laugh * wave(FAR.laugh.aSecond, 0);
    // Two paces over each other, as words are not said to a beat.
    const word = one.talk * (0.6 * wave(FAR.talk.aSecond, 0) + 0.4 * wave(FAR.talk.aSecond * 1.63, 0.3));
    return {
        shoulders: [x * FAR.lean.shoulders * one.lean + FAR.side.shoulders * one.side, y * FAR.lean.shoulders * one.lean + air + FAR.laugh.shoulders * shake],
        head: [
            x * (FAR.lean.head * one.lean + FAR.nod.across * one.nod) + FAR.side.head * one.side + FAR.talk.across * one.talk * wave(FAR.talk.aSecond * 0.61, 0.5),
            y * FAR.lean.head * one.lean + FAR.nod.down * one.nod + air + FAR.laugh.head * shake + FAR.talk.down * word,
        ],
    };
}
