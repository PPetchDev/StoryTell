import { distance, Face, faceOf, Spot } from './painted-room';

// Somebody who walks in a painted Room: the owner, a Character or one of the townspeople. Plain data and one step of walking.

/** Townspeople and Characters stop this far from the owner, and stand this far from each other. */
export const ROOM_TO_STAND = 1;
/** An owner who stops closer than this to somebody has them step aside. */
export const ON_TOP = 0.7;

export interface Walker {
    /** The first part of their pictures' names, or null for a Character with no sprite of its own. */
    look: string;
    at: Spot;
    face: Face;
    /** The side of the screen they last looked to, for who has no picture straight from the front or from behind. */
    side: 'e' | 'w';
    path: Spot[];
    speed: number;
    moving: boolean;
    /** Seconds walked: which step their picture shows. */
    walked: number;
    /** Seconds until the next idea. */
    wait: number;
    /** Somebody the owner is walking to or talking with waits. */
    held: boolean;
    /** 0 gone to 1 there: they fade at a door. */
    shown: number;
    /** How far above the ground they are, on the steps to a door, in px of the drawing. */
    lift: number;
}

export function walker(look: string, at: Spot, speed: number, face: Face): Walker {
    const who: Walker = { look, at: { col: at.col, row: at.row }, face, side: 'e', path: [], speed, moving: false, walked: 0, wait: 0, held: false, shown: 1, lift: 0 };
    turn(who, face);
    return who;
}

export function turn(who: Walker, face: Face): void {
    who.face = face;
    if (face.includes('e')) who.side = 'e';
    else if (face.includes('w')) who.side = 'w';
}

/** Turns to a spot, at once and whichever way they looked. */
export function turnTo(who: Walker, to: Spot): void {
    turn(who, faceOf(to.col - who.at.col, to.row - who.at.row) ?? who.face);
}

/** Along the path for this long. */
export function advance(who: Walker, seconds: number): void {
    who.moving = false;
    let left = who.speed * seconds;
    while (left > 0 && who.path.length > 0) {
        const to = who.path[0];
        const far = distance(to, who.at);
        if (far < 1e-3) {
            who.path.shift();
            continue;
        }
        turn(who, faceOf(to.col - who.at.col, to.row - who.at.row, who.face) ?? who.face);
        const part = Math.min(left, far) / far;
        who.at = part === 1 ? { ...to } : { col: who.at.col + (to.col - who.at.col) * part, row: who.at.row + (to.row - who.at.row) * part };
        who.moving = true;
        left -= Math.min(left, far);
        if (part === 1) who.path.shift();
    }
    if (who.moving) who.walked += seconds;
}
