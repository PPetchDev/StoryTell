import type { TimeOfDay } from '../../chat/time-of-day.js';
import { placeKey } from '../room-layout.js';

/**
 * Painted Rooms (.scratch/painted-rooms/spec.md): a Place drawn as one large picture with loose
 * things, doors, things to use and townspeople. Each is one data file beside this one, the only
 * copy: the API checks spots against it and serves it to the web. Texts here never reach the
 * database or a prompt.
 */

/** Which way someone faces on the screen. Along a column is 'se' or 'nw', along a row 'sw' or 'ne', straight down the screen 's'. */
export const PAINTED_FACES = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type PaintedFace = (typeof PAINTED_FACES)[number];

/** A tile is 48 x 24 px of the drawing: x = (col - row) * 24, y = (col + row) * 12. */
const TILE_X = 24;
/** Nobody's middle comes closer than this to the left or right edge of the picture, in px. */
const EDGE = 26;
/** Feet stay this far from a thing's footprint, in tiles. */
const CLEAR = 0.28;

/** The half-tile grid every painted Room uses: from column and row -10, 160 across and 128 down. */
export const PAINTED_GRID = { fromCol: -10, fromRow: -10, step: 0.5, cols: 160, rows: 128 } as const;
/** No painted Room has a column or row further out than this, either way. */
export const PAINTED_SPOT_MAX = 100;

export interface PaintedSpot {
    col: number;
    row: number;
}

export interface PaintedStand extends PaintedSpot {
    face: PaintedFace;
}

interface PaintedArea {
    fromCol: number;
    fromRow: number;
    toCol: number;
    toRow: number;
}

/** The picture's size in its own px, how many of those one px of the drawing is, and where its top left corner lies in the drawing. */
export interface PaintedArt {
    width: number;
    height: number;
    scale: number;
    left: number;
    top: number;
}

/** A loose thing, drawn over the background so people can walk behind it. col, row is the middle of its footprint. */
export interface PaintedThing extends PaintedSpot {
    picture: string;
    w: number;
    h: number;
    mirrored?: boolean;
    /** A tree: stands deeper in its footprint, and sways. */
    tall?: boolean;
    /** Lamps on it, in px of the drawing right of and up from its foot. */
    lights?: { x: number; y: number }[];
    /** The key of the thing to use it is. */
    use?: string;
    /** It hangs from the top edge of its picture and swings. */
    sways?: PaintedSways;
}

/** How far the lowest edge of a hanging thing goes to each side, in px of the drawing, and seconds. */
export interface PaintedSways {
    most: number;
    /** For once to and fro. */
    seconds: number;
    /** How far right after the owner used it, */
    pushed: number;
    /** and in how many seconds it is back at `most`. */
    dies: number;
}

/** A door to another Place, named as the Story names that Place. */
export interface PaintedDoor extends PaintedSpot {
    key: string;
    place: string;
    label: string;
    /** Said when the Place is not open to the Chat; null when no line was approved. */
    closedLine: string | null;
    /** From how many tiles away it can be used. */
    reach: number;
    /** How high above its spot a tap still means the door, in px of the drawing. */
    tapHeight: number;
    /** Where the owner stands after coming back through it. */
    step: PaintedStand;
    /** Nobody is told of it before the Chat has been behind it: not in the data that is served, only in that Chat's answer. */
    hidden?: true;
}

/** A thing to use: shows one line, nothing more. */
export interface PaintedUse extends PaintedSpot {
    key: string;
    name: string;
    label: string;
    line: string;
    reach: number;
    /** How high above its spot the label sits, in px of the drawing. */
    labelHeight: number;
    /** A shop door in the painted wall, which no loose thing marks: how high a tap still means it. */
    tapHeight?: number;
    /** Said from the second time on; {n} is how many times. */
    againLine?: string;
    effect?: 'splash' | 'hearts';
    gives?: 'rose';
}

/** Someone of the town: scenery, never a Character or a person met. */
export interface PaintedPerson {
    key: string;
    name: string;
    /** The name inside a sentence: "Talk to a courier". */
    called: string;
    line: string;
}

/**
 * One step of a round: a stop to stand at, or a door to go in at. With `sit` they take a free seat at that table, and stand at
 * the stop when there is none; with `act` they do that once when they have come there.
 */
export type PaintedRoundStep = { stop: string; sit?: string; act?: string } | { door: string };
/** Walked in order, then from the start again. */
export type PaintedRound = PaintedRoundStep[];
/** A round for every Time of day, and for a Chat that has none yet. */
export type PaintedRounds = Record<TimeOfDay | 'none', PaintedRound>;

/** Where someone stands and which way they face there; at a door, the way they face to go in. */
export interface PaintedStop extends PaintedStand {
    key: string;
}

export interface PaintedSeconds {
    from: number;
    to: number;
}

/** Someone who walks the town; several may look like one person. */
export interface PaintedWalker {
    person: string;
    /** Whose pictures they have, when not their own. */
    look?: string;
    /** Tiles a second. */
    speed: number;
    rounds: PaintedRounds;
}

/** Where somebody sits: the middle of the stool, or of their part of the bench. Without `on` it is the post of somebody who stands there. */
export interface PaintedSeat extends PaintedStand {
    /** The bench or stool, by its place in `things`, from 0. */
    on?: number;
    /** Somebody who is always here, by the name of their pictures; without it the seat is free for who comes by. */
    who?: string;
    /** Whose pictures they have, when not their own. */
    look?: string;
    /** Who dances goes round this spot, so many tiles from it and in so many seconds. */
    circle?: { tiles: number; seconds: number };
}

/** The seats and posts of one company, who drink and laugh with each other. */
export interface PaintedTable {
    key: string;
    /** The key of the thing to use that a tap on somebody without words of their own is. */
    use?: string;
    seats: PaintedSeat[];
}

export interface PaintedTownspeople {
    /** What anyone answers when given the rose. */
    roseLine: string;
    reach: number;
    labelHeight: number;
    people: PaintedPerson[];
    walkers: PaintedWalker[];
    /** What the rounds are made of. */
    stops: PaintedStop[];
    doors: PaintedStop[];
    /** How long they stand at a stop, and stay inside a door. */
    stand: PaintedSeconds;
    inside: PaintedSeconds;
    /** Only a Room where people sit or have a post has them, and how long who comes by stays seated. */
    sit?: PaintedSeconds;
    tables?: PaintedTable[];
    /** Who here has a picture of their own, by look: the name of its files. Never in a data file: `withSheets` gives it from the one list. */
    sheets?: Record<string, string>;
}

/** A good spot for a Character without a saved one. How they are given out: .scratch/painted-rooms/spec.md, "Where Characters stand". */
export interface PaintedStanding extends PaintedStand {
    /** The name of the one Character it is for; nobody else is put there. */
    for?: string;
}

/** The same as it is served. */
export interface PaintedStandingServed extends PaintedStanding {
    /**
     * Only for a spot `for` somebody behind a closed counter: the half tiles they can walk to from there, as `ground.rows`.
     * Theirs alone. None of them is in `ground`, so the owner and everybody else never gets there.
     */
    rows?: string[];
}

/** The lights of an indoor Room; each Time of day has one of them (the web's own mapping, as outdoors). */
export interface PaintedByLook<T> {
    day: T;
    evening: T;
    night: T;
}
/** Red, green, blue: what a colour from 0 to 1 is multiplied with, or a light that is added; it may be over 1. */
export type PaintedColour = [number, number, number];

/** How an indoor Room looks in one light. */
export interface PaintedLook {
    /** The picture, times this. */
    colour: PaintedColour;
    /** The window glass, the white of the picture `glass`, times this instead. */
    glass: PaintedColour;
    /** What is painted bright in the glass (red over .72, green over .45) times this instead. */
    glimmer?: number;
    /** The picture of the sun on the floor, in its colours, and how much light its white is; null without sun. */
    sun: { picture: string; strength: number } | null;
}

/** An oval of light, fading from its middle; x, y, across and down (from the middle to the edge) in px of the drawing. */
export interface PaintedPool {
    x: number;
    y: number;
    across: number;
    down: number;
    /** True: a shine in the air, added. Else light on what is drawn there: added times the picture. */
    halo?: boolean;
    colour: PaintedColour;
    /** How much of it burns, 0 to 1. */
    burns: PaintedByLook<number>;
}

/** A fire, a picture on black laid over the hearth; x, y is its middle, in px of the drawing. */
export interface PaintedFire {
    picture: string;
    x: number;
    y: number;
    width: number;
    height: number;
    burns: PaintedByLook<number>;
}

/** A lantern, a picture on black laid over what is there as a fire is; it stands still. */
export interface PaintedLantern extends PaintedFire {
    /** What it hangs or stands on: that place in `things`, from 0. Left out: it lies on the ground, under everybody. */
    on?: number;
}

/** A flat, soft bank of mist; x, y is its middle, in px of the drawing. */
export interface PaintedMistBank {
    x: number;
    y: number;
    width: number;
    height: number;
    /** Where in its round it starts, 0 to 1. */
    phase: number;
}

/** Mist over the water of a Room, under people and things. */
export interface PaintedMist {
    /** Its own colour, from 0 to 1. */
    colour: PaintedColour;
    /** How thick a bank is in its middle, 0 to 1. */
    alpha: PaintedByLook<number>;
    /** How far each bank goes to either side, in px of the drawing, and the seconds for once to and fro. */
    drift: number;
    seconds: number;
    /** How much of it comes and goes, 0 to 1. */
    breathes: number;
    banks: PaintedMistBank[];
}

/** Soft puffs that rise from x, y and fade; sizes in px of the drawing. */
export interface PaintedSteam {
    x: number;
    y: number;
    /** From 0 to 1. */
    colour: PaintedColour;
    alpha: PaintedByLook<number>;
    /** How many are in the air at once, and the seconds each lasts. */
    puffs: number;
    seconds: number;
    rise: number;
    /** How far to either side of x they begin. */
    spread: number;
    /** How wide a puff is when it begins and when it is gone. */
    from: number;
    to: number;
}

/** Fireflies that keep to one spot: the middle of it and how far they go to each side, in px of the drawing. */
export interface PaintedSwarm {
    x: number;
    y: number;
    across: number;
    down: number;
    count: number;
}

/** Small lights that wander and glow by turns, over everybody. How they fly: .scratch/painted-rooms/spec.md, "Fireflies". */
export interface PaintedFireflies {
    /** Added as it is, whatever the hour. */
    colour: PaintedColour;
    /** How brightly they shine at most, 0 to 1. */
    alpha: PaintedByLook<number>;
    /** How wide the dot is, and the halo round it, in px of the drawing. */
    size: number;
    halo: number;
    swarms: PaintedSwarm[];
}

/** Thin bright lines that wander over the floor, under things and people: the picture there is this much brighter. Indoors only. */
export interface PaintedRipples {
    colour: PaintedColour;
    strength: PaintedByLook<number>;
    /** Until the pattern is as it was. */
    seconds: number;
    /** The walls that stand in the room, painted into the background: no light on them. Four at most, which is what the web can draw. */
    walls?: PaintedArea[];
}

/** Where bubbles come from; on the footprint of a thing they belong to that. Lengths in px of the drawing. */
export interface PaintedWell extends PaintedSpot {
    /** How high over the floor they begin, and how far they rise from there. */
    up: number;
    rise: number;
    /** How many at most at once, and the seconds each lasts, about. */
    count: number;
    seconds: number;
    /** How far to each side they begin. */
    across: number;
}

export interface PaintedBubbles {
    /** How wide, in px of the drawing. */
    size: { from: number; to: number };
    alpha: PaintedByLook<number>;
    wells: PaintedWell[];
}

/** Fish that go round together; col, row is the middle of their round. They give way to people. */
export interface PaintedShoal extends PaintedSpot {
    /** How far the round goes to each side, in tiles, and the seconds it takes. */
    cols: number;
    rows: number;
    seconds: number;
    /** How far a fish may be from that way, in tiles. */
    spread: number;
    /** How high over the floor, in px of the drawing. */
    up: { from: number; to: number };
    /** How long a fish is, in px of the drawing. */
    length: number;
    fish: { count: number; back: PaintedColour; belly: PaintedColour }[];
}

/** Plants that give to the water: the things with these pictures. Indoors only. */
export interface PaintedWeed {
    pictures: string[];
    /** How far the tip goes to each side, in px of the drawing, 7 at most. */
    most: number;
    seconds: number;
}

/** What moves in a Room under water; the web draws it without a picture. How: .scratch/painted-rooms/spec.md, "Under water". */
export interface PaintedUnderwater {
    ripples?: PaintedRipples;
    bubbles?: PaintedBubbles;
    shoals?: PaintedShoal[];
    weed?: PaintedWeed;
}

/** What only a Room indoors has: its walls and its light. How it is drawn: .scratch/painted-rooms/spec.md, "Indoors". */
export interface PaintedIndoors {
    /** Two back walls, from the corner at 0, 0 along the columns and the rows; height in px of the drawing. The other two sides are open. */
    walls: { cols: number; rows: number; height: number };
    looks: PaintedByLook<PaintedLook>;
    /** Every lamp, candle and hearth of the Room, those on loose things too: indoors the things' own `lights` are not drawn. */
    lights: PaintedPool[];
    fire?: PaintedFire;
}

/** What a painted Room's data file holds. */
export interface PaintedRoomData {
    key: string;
    name: string;
    art: PaintedArt;
    /** Where the owner stands the first time. */
    start: PaintedStand;
    walkable: PaintedArea[];
    closed: PaintedArea[];
    doors: PaintedDoor[];
    uses: PaintedUse[];
    townspeople: PaintedTownspeople;
    /** The best first; left out: the web picks a spot near the owner. */
    standing?: PaintedStanding[];
    /** Only a Room indoors has it. */
    indoors?: PaintedIndoors;
    /** Outdoors: every light of the Room, as `indoors.lights`; the things' own `lights` are then not drawn. Left out: the things' own are. */
    lights?: PaintedPool[];
    lanterns?: PaintedLantern[];
    /** A fire outdoors. */
    fire?: PaintedFire;
    mist?: PaintedMist;
    steam?: PaintedSteam[];
    fireflies?: PaintedFireflies;
    underwater?: PaintedUnderwater;
    /** Which way its river or stream runs on the screen, one way for the whole Room; left out without water, and when it is still. */
    flow?: PaintedFace;
    /** Where smoke leaves the roofs, in px of the drawing. */
    chimneys: { x: number; y: number }[];
    things: PaintedThing[];
    /** On PAINTED_GRID, a string a row. */
    hidden: string[];
    shade: string[];
}

/** Half tiles as strings, one a row; character i of string j is column fromCol + i * step, row fromRow + j * step. */
export interface PaintedGround {
    fromCol: number;
    fromRow: number;
    step: number;
    /** '1' where feet may stand. */
    rows: string[];
    /** '1' in the shadow of a house. */
    shade: string[];
}

/** A painted Room as it is served: its data with the ground worked out. */
export interface PaintedRoom extends Omit<PaintedRoomData, 'walkable' | 'closed' | 'hidden' | 'shade' | 'standing'> {
    ground: PaintedGround;
    standing?: PaintedStandingServed[];
}

/** The Room with the files of those of its people who have a picture of their own, out of the one list for all Rooms; as it was without any. */
export function withSheets(data: PaintedRoomData, people: Readonly<Record<string, string>>): PaintedRoomData {
    const { walkers, tables = [] } = data.townspeople;
    const looks = new Set([...walkers.map(({ person, look }) => look ?? person), ...tables.flatMap(({ seats }) => seats.flatMap(({ who, look }) => look ?? who ?? []))]);
    const theirs = Object.entries(people).filter(([look]) => looks.has(look));
    return theirs.length === 0 ? data : { ...data, townspeople: { ...data.townspeople, sheets: Object.fromEntries(theirs) } };
}

/** The Room as anyone may read it: without its hidden doors. */
export function openlyTold(room: PaintedRoom): PaintedRoom {
    return room.doors.some((door) => door.hidden) ? { ...room, doors: room.doors.filter((door) => !door.hidden) } : room;
}

const within = (area: PaintedArea, col: number, row: number) => col >= area.fromCol && col <= area.toCol && row >= area.fromRow && row <= area.toRow;

/**
 * Works out where feet may stand: a half tile on a walkable area, off the closed ones, clear of
 * every footprint, inside the picture, not hidden by a painted house, and joined to the start.
 * A spot `for` somebody on free half tiles the start does not reach gets those as its own `rows`.
 */
export function paintedRoom(data: PaintedRoomData): PaintedRoom {
    const { walkable, closed, hidden, shade, ...rest } = data;
    const { fromCol, fromRow, step, cols, rows } = PAINTED_GRID;
    const middle = data.art.left + data.art.width / data.art.scale / 2;
    const halfWidth = data.art.width / data.art.scale / 2 - EDGE;
    const free = (col: number, row: number, i: number, j: number) =>
        hidden[j][i] !== '1' &&
        Math.abs((col - row) * TILE_X - middle) < halfWidth &&
        walkable.some((area) => within(area, col, row)) &&
        !closed.some((area) => within(area, col, row)) &&
        !data.things.some((thing) => Math.abs(col - thing.col) < thing.w / 2 + CLEAR && Math.abs(row - thing.row) < thing.h / 2 + CLEAR);
    const open = Array.from({ length: rows }, (_, j) => Array.from({ length: cols }, (__, i) => free(fromCol + i * step, fromRow + j * step, i, j)));

    /** Every free half tile one can walk to from a spot, a string a row. */
    const joined = (from: PaintedSpot) => {
        const reached = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
        const queue: [number, number][] = [[(from.col - fromCol) / step, (from.row - fromRow) / step]];
        while (queue.length > 0) {
            const [i, j] = queue.pop()!;
            if (!open[j]?.[i] || reached[j][i]) continue;
            reached[j][i] = true;
            queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
        }
        return reached.map((line) => line.map((one) => (one ? '1' : '0')).join(''));
    };
    // Only what the start can reach is ground: a pocket behind a stall is not.
    const ground = { fromCol, fromRow, step, rows: joined(data.start), shade };
    const served = (one: PaintedStanding): PaintedStandingServed => {
        if (one.for === undefined || standsOn(ground.rows, one)) return one;
        const own = joined(one);
        return standsOn(own, one) ? { ...one, rows: own } : one;
    };
    return { ...rest, ...(rest.standing ? { standing: rest.standing.map(served) } : {}), ground };
}

/** Whether a spot is one of the half tiles in these rows. */
function standsOn(rows: string[], spot: PaintedSpot): boolean {
    const { fromCol, fromRow, step } = PAINTED_GRID;
    return rows[(spot.row - fromRow) / step]?.[(spot.col - fromCol) / step] === '1';
}

/** The ground, and with a Character's name what is theirs alone behind a closed counter; names as the web compares them. */
function groundsOf(room: PaintedRoom, name?: string): string[][] {
    const own = name === undefined ? [] : (room.standing ?? []).filter((one) => one.rows && one.for !== undefined && placeKey(one.for) === placeKey(name));
    return [room.ground.rows, ...own.map((one) => one.rows!)];
}

/** True for a half tile of the ground; with a Character's name, of the ground that is only theirs too. */
export function canStand(room: PaintedRoom, spot: PaintedSpot, name?: string): boolean {
    return groundsOf(room, name).some((rows) => standsOn(rows, spot));
}

/** That spot when one can stand there, as `canStand` has it, else the nearest half tile where one can. */
export function nearestGround(room: PaintedRoom, to: PaintedSpot, name?: string): PaintedSpot {
    const { fromCol, fromRow, step } = PAINTED_GRID;
    let nearest: PaintedSpot = { col: room.start.col, row: room.start.row };
    let least = Infinity;
    for (const rows of groundsOf(room, name)) {
        rows.forEach((line, j) => {
            for (let i = line.indexOf('1'); i !== -1; i = line.indexOf('1', i + 1)) {
                const spot = { col: fromCol + i * step, row: fromRow + j * step };
                const far = (spot.col - to.col) ** 2 + (spot.row - to.row) ** 2;
                if (far < least) [nearest, least] = [spot, far];
            }
        });
    }
    return nearest;
}
