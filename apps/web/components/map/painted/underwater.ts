import { PaintedShoal, PaintedUnderwater } from '@/lib/painted-underwater';

// The small pictures of a Room under water, drawn once when it opens: a bubble, and each look of fish in a few positions of
// its tail. They go into the texture of the Room's things, so a bubble costs no more than any other piece.

type Colour = readonly [number, number, number];
export interface Drawn {
    name: string;
    picture: HTMLCanvasElement;
}

export const BUBBLE = 'bubble';
/** Positions of the tail from one beat to the next. */
export const TAILS = 8;
export const fishName = (shoal: number, look: number, tail: number) => `fish-${shoal}-${look}-${tail}`;
/** A fish's picture, in its lengths: some room for its tail and its line. */
export const FISH_PICTURE = { wide: 1.2, high: 0.56 };

const INK = 'rgb(28 48 88)';
const css = (colour: Colour, alpha = 1) => `rgb(${colour.map((one) => Math.round(one * 255)).join(' ')} / ${alpha})`;
function sheet(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const picture = Object.assign(document.createElement('canvas'), { width, height });
    return [picture, picture.getContext('2d')!];
}

/** A thin skin of light, thickest at its rim, with the shine of the surface at the upper left. */
function bubble(): HTMLCanvasElement {
    const [picture, pen] = sheet(48, 48);
    const skin = pen.createRadialGradient(24, 24, 8, 24, 24, 22);
    skin.addColorStop(0, 'rgb(200 240 255 / 0.12)');
    skin.addColorStop(0.55, 'rgb(190 236 255 / 0.3)');
    skin.addColorStop(0.74, 'rgb(244 253 255 / 0.95)');
    // A darker line round it, or none shows on a pale floor.
    skin.addColorStop(0.89, 'rgb(36 92 160 / 0.9)');
    skin.addColorStop(1, 'rgb(44 104 170 / 0)');
    pen.fillStyle = skin;
    pen.fillRect(0, 0, 48, 48);
    pen.fillStyle = 'rgb(255 255 255 / 0.95)';
    pen.beginPath();
    pen.ellipse(17, 16, 5, 3.4, -0.7, 0, 7);
    pen.fill();
    pen.beginPath();
    pen.arc(31, 32, 1.8, 0, 7);
    pen.fill();
    return picture;
}

/** To the right, a `length` of 80 px. */
function fish({ back, belly }: PaintedShoal['fish'][number], tail: number): HTMLCanvasElement {
    const long = 80;
    const [picture, pen] = sheet(long * FISH_PICTURE.wide, Math.round(long * FISH_PICTURE.high));
    const [left, middle] = [(picture.width - long) / 2, picture.height / 2];
    /** From the nose, 0, to the end of the tail, 1: the water bends it more the further back. */
    const at = (part: number, side: number): [number, number] => [left + long * (1 - part), middle + side + 7 * part * part * Math.sin(2 * Math.PI * tail - part * 2.4)];
    const thick = (part: number) => 12.5 * Math.sqrt(Math.sin(Math.PI * Math.min(1, part / 0.84) ** 0.72)) + 2.2 * part;
    const body = new Path2D();
    const line = (from: number, to: number, side: 1 | -1) => {
        for (let k = 0; k <= 16; k++) body.lineTo(...at(from + ((to - from) * k) / 16, side * thick(from + ((to - from) * k) / 16)));
    };
    body.moveTo(...at(0, 0));
    line(0, 0.76, -1);
    body.lineTo(...at(1, -13));
    body.lineTo(...at(0.91, 0));
    body.lineTo(...at(1, 12));
    line(0.76, 0, 1);
    body.closePath();
    const fins = new Path2D();
    fins.moveTo(...at(0.3, -10));
    fins.quadraticCurveTo(...at(0.46, -21), ...at(0.64, -15));
    fins.lineTo(...at(0.62, -6));
    fins.closePath();
    fins.moveTo(...at(0.5, 9));
    fins.lineTo(...at(0.66, 17));
    fins.lineTo(...at(0.66, 6));
    fins.closePath();
    pen.lineJoin = 'round';
    pen.lineWidth = 3;
    pen.strokeStyle = INK;
    for (const shape of [fins, body]) {
        const skin = pen.createLinearGradient(0, middle - 12, 0, middle + 12);
        skin.addColorStop(0, css(back));
        skin.addColorStop(shape === body ? 0.42 : 1, css(back));
        if (shape === body) skin.addColorStop(0.72, css(belly));
        pen.stroke(shape);
        pen.fillStyle = skin;
        pen.fill(shape);
    }
    // Light from above along its back, and the eye.
    pen.strokeStyle = 'rgb(255 255 255 / 0.5)';
    pen.lineWidth = 2.2;
    pen.beginPath();
    for (let k = 2; k <= 9; k++) pen.lineTo(...at(k * 0.065, -6.5));
    pen.stroke();
    pen.fillStyle = INK;
    pen.beginPath();
    pen.arc(...at(0.14, -2), 2.9, 0, 7);
    pen.fill();
    return picture;
}

export const underwaterPictures = ({ bubbles, shoals = [] }: PaintedUnderwater): Drawn[] => [
    ...(bubbles ? [{ name: BUBBLE, picture: bubble() }] : []),
    ...shoals.flatMap((shoal, i) => shoal.fish.flatMap((look, j) => Array.from({ length: TAILS }, (_, k) => ({ name: fishName(i, j, k), picture: fish(look, k / TAILS) })))),
];
