import { ahead, distance, Face, faceOf, FACES, Spot } from './painted-room';
import type { Stay } from './painted-seated';

// Somebody who walks in a painted Room: the owner, a Character or one of the townspeople. Plain data and one step of walking.

/** Townspeople and Characters stop this far from the owner, and stand this far from each other. */
export const ROOM_TO_STAND = 1;
/** An owner who stops closer than this to somebody has them step aside. */
export const ON_TOP = 0.7;

/** Tiles a second of somebody who is in no hurry: one walk of eight pictures in 0.81 s, which the owner of the app chose. */
export const STROLL = 1.5;

/** Tiles covered in one walk of a sprite (two steps), however many pictures it has. */
const WALK_TILES = 1.22;
/** Who takes shorter steps than that, by look: as far as their feet go back under them in their drawings. */
const SHORT_STEPS: Readonly<Record<string, number>> = { elsie: 0.8 };
/** The owner runs rather than walks. */
const OWNER_TILES = 3.44;
export const tilesOf = (who: Walker): number => (who.look === 'owner' ? OWNER_TILES : (SHORT_STEPS[who.look] ?? WALK_TILES));

export interface Walker {
    /** The first part of their pictures' names, or null for a Character with no sprite of its own. */
    look: string;
    at: Spot;
    /** The way they mean to look. The picture gets there a moment later: `shows`. */
    face: Face;
    /** The way their picture looks now: it turns through the sides in between (`settle`). */
    shows: Face;
    /** The same as an angle, in eighths of a turn from 0 to 8. */
    turned: number;
    /** Which way round they are turning, 0 when they are not. */
    turning: -1 | 0 | 1;
    /** The side of the screen they last looked to, for who has no picture straight from the front or from behind. */
    side: 'e' | 'w';
    /** And whether more from the front or from behind, for who has no picture straight from the side. */
    lean: 's' | 'n';
    /** The last side their picture turned by, and how many seconds ago. */
    went: number;
    since: number;
    path: Spot[];
    /** The way they will look at the end of it, when they know: the last steps bend to it already. */
    ends: Face | null;
    speed: number;
    moving: boolean;
    /** Tiles walked: which step their picture shows. By the way covered, or feet would slide on the ground. */
    walked: number;
    /** How much of their speed they have now, 0 to 1: they start and stop softly (`stroll`). */
    pace: number;
    /** On their way, but turning on the spot first. */
    onSpot: boolean;
    /** Seconds until the next idea. */
    wait: number;
    /** Somebody the owner is walking to or talking with waits. */
    held: boolean;
    /** 0 gone to 1 there: they fade at a door. */
    shown: number;
    /** How far above the ground they are, on the steps to a door, in px of the drawing. */
    lift: number;
    /** On a seat, at a post or at a stop: what they do there. */
    stay: Stay | null;
    /** The thing they are on, by its place in the data's `things`: they are drawn right after it. */
    on: number | null;
}

export function walker(look: string, at: Spot, speed: number, face: Face): Walker {
    const who: Walker = { look, at: { col: at.col, row: at.row }, face, shows: face, turned: 0, turning: 0, side: 'e', lean: 's', went: 0, since: Infinity, path: [], ends: null, speed, moving: false, walked: 0, pace: 0, onSpot: false, wait: 0, held: false, shown: 1, lift: 0, stay: null, on: null };
    settle(who, Infinity);
    return who;
}

export function turn(who: Walker, face: Face): void {
    who.face = face;
}

/** Turns to a spot, whichever way they looked. */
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
        who.walked += Math.min(left, far);
        left -= Math.min(left, far);
        if (part === 1) who.path.shift();
    }
}

/** From standing to their whole speed, in seconds. As long before the end of the way they slow down. */
const SOFT_SECONDS = 0.35;
/** They arrive at this much of their speed, and turn a sharp corner at it. */
const SLOWEST = 0.3;
/** Eighths between the way they look and the way they go: up to the first they walk on, from the second they turn first. */
const GOES_ON = 1;
const TURNS_FIRST = 2.5;

/** The nearest to `walked` where one leg passes the other: just past a quarter and three quarters of every walk. */
function legsPass(who: Walker, walked: number): number {
    const half = tilesOf(who) / 2;
    const from = half * 0.6;
    return Math.max(0, Math.round((walked - from) / half)) * half + from;
}

/** Along the path as people walk: they start and stop softly, and do not walk off backwards. Who goes on through a door does not stop at it. */
export function stroll(who: Walker, seconds: number, most = 1, stops = true): void {
    if (who.path.length === 0) return advance(who, seconds);
    const long = who.path.reduce((sum, to, i) => sum + distance(to, who.path[i - 1] ?? who.at), 0);
    if (who.pace === 0) who.walked = legsPass(who, who.walked + tilesOf(who) / 4);
    const arriving = !stops ? 1 : Math.max(SLOWEST, Math.min(1, Math.sqrt((2 * long) / (who.speed * SOFT_SECONDS))));
    who.pace = Math.min(who.pace + seconds / SOFT_SECONDS, most, arriving);
    const next = who.path.find((to) => distance(to, who.at) > 1e-3);
    const off = next ? Math.abs(between(who.turned, wayTo(who.at, next))) : 0;
    // Looking where they are about to go, they always get on, also round a hairpin bend.
    const looks = Math.abs(between(who.turned, wayAhead(who))) < 0.5;
    const turned = Math.min(1, Math.max(looks ? SLOWEST : 0, (TURNS_FIRST - off) / (TURNS_FIRST - GOES_ON)));
    who.onSpot = turned === 0;
    const before = who.walked;
    // The last steps a little longer or shorter, so that they come to stand as their legs pass each other.
    const steps = stops && long < tilesOf(who) * 1.5 ? Math.min(1.3, Math.max(0.7, (legsPass(who, before + long) - before) / long)) : 1;
    advance(who, seconds * who.pace * turned);
    who.walked = before + (who.walked - before) * steps;
    // For everybody else they are on their way.
    who.moving = true;
}

// ---- the way their picture looks ------------------------------------------------------------------------------------

/** Eighths of a turn a second: side by side, each long enough to be seen. The owner's figure answers at once. */
export const TURN_SPEED = 6.5;
export const OWNER_TURN_SPEED = 45;
/** A small turn is slower: this many times what is left of it, a second. */
const EASES = 6;
const OWNER_EASES = 35;
/** They look to where their way is this far on: a kink is not a turn, and a corner is taken before they are in it. */
const LOOKS_AHEAD = 0.9;
/** A picture stays this far past the border to the next one, in eighths, so that a way beside it does not flicker. */
const KEEPS = 0.68;
/** And so far, for so many seconds after it turned, the way it came from: they do not turn to and fro on a way that winds a little. */
const KEEPS_ON = 0.95;
const TURNED_JUST_NOW = 1.4;

/** At most so many eighths off do the last steps bend to the way they will look: nobody walks up to their place backwards. */
const ENDS_WITHIN = 2;

const wayTo = (from: Spot, to: Spot) => (Math.atan2(to.row - from.row, to.col - from.col) / Math.PI) * 4;
/** From one way to another, the shorter way round: -4 to 4. */
const between = (from: number, to: number) => ((((to - from) % 8) + 12) % 8) - 4;

function wayAhead(who: Walker): number {
    let [at, left] = [who.at, LOOKS_AHEAD];
    for (const to of who.path) {
        const far = distance(at, to);
        if (far >= left) {
            at = { col: at.col + ((to.col - at.col) * left) / far, row: at.row + ((to.row - at.row) * left) / far };
            break;
        }
        at = to;
        left -= far;
        if (to === who.path.at(-1) && who.ends && Math.abs(between(wayTo(who.at, to), FACES.indexOf(who.ends))) <= ENDS_WITHIN) at = ahead(to, who.ends, left);
    }
    return distance(at, who.at) < 0.05 ? FACES.indexOf(who.face) : wayTo(who.at, at);
}

/** Turns their picture towards the way they look, through the sides in between. Once a frame, after they moved. */
export function settle(who: Walker, seconds: number, speed = TURN_SPEED): void {
    if (!who.moving && (who.held || who.path.length === 0)) who.pace = 0;
    if (who.path.length === 0) who.onSpot = false;
    const goal = who.path.length > 0 && !who.held ? wayAhead(who) : FACES.indexOf(who.face);
    let off = between(who.turned, goal);
    // Nearly half a turn: on as they began, or else round by the front.
    if (Math.abs(off) > 3) {
        const way = who.turning || (between(who.turned, FACES.indexOf('s')) < 0 ? -1 : 1);
        if (Math.sign(off) !== way) off += 8 * way;
    }
    const most = seconds * Math.min(speed, Math.max(1.5, Math.abs(off) * (speed === TURN_SPEED ? EASES : OWNER_EASES)));
    // Nobody sees them, or they are on a seat: there already.
    const there = Math.abs(off) <= most || who.shown === 0 || who.on !== null || who.stay?.seat != null;
    who.turning = there ? 0 : off < 0 ? -1 : 1;
    who.turned = (((there ? goal : who.turned + who.turning * most) % 8) + 8) % 8;
    who.since += seconds;
    const past = between(FACES.indexOf(who.shows), who.turned);
    const back = who.moving && !who.onSpot && who.since < TURNED_JUST_NOW && Math.sign(past) === -who.went;
    if (Math.abs(past) > (back && speed !== OWNER_TURN_SPEED ? KEEPS_ON : KEEPS) || (there && seconds === Infinity)) {
        who.shows = FACES[Math.round(who.turned) % 8];
        [who.went, who.since] = [Math.sign(past), 0];
    }
    if (who.shows.includes('e')) who.side = 'e';
    else if (who.shows.includes('w')) who.side = 'w';
    if (who.shows.includes('s')) who.lean = 's';
    else if (who.shows.includes('n')) who.lean = 'n';
}
