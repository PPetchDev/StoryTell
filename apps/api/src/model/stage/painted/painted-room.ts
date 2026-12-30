import type { TimeOfDay } from '../../chat/time-of-day.js';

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

/** One step of a round: a stop to stand at, or a door to go in at. */
export type PaintedRoundStep = { stop: string } | { door: string };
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
    /** Tiles a second. */
    speed: number;
    rounds: PaintedRounds;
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
export interface PaintedRoom extends Omit<PaintedRoomData, 'walkable' | 'closed' | 'hidden' | 'shade'> {
    ground: PaintedGround;
}

const within = (area: PaintedArea, col: number, row: number) => col >= area.fromCol && col <= area.toCol && row >= area.fromRow && row <= area.toRow;

/**
 * Works out where feet may stand: a half tile on a walkable area, off the closed ones, clear of
 * every footprint, inside the picture, not hidden by a painted house, and joined to the start.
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

    // Only what the start can reach is ground: a pocket behind a stall is not.
    const joined = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
    const queue: [number, number][] = [[(data.start.col - fromCol) / step, (data.start.row - fromRow) / step]];
    while (queue.length > 0) {
        const [i, j] = queue.pop()!;
        if (!open[j]?.[i] || joined[j][i]) continue;
        joined[j][i] = true;
        queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    return { ...rest, ground: { fromCol, fromRow, step, rows: joined.map((line) => line.map((one) => (one ? '1' : '0')).join('')), shade } };
}

/** True for a half tile of the ground. */
export function canStand(room: PaintedRoom, spot: PaintedSpot): boolean {
    const { fromCol, fromRow, step, rows } = room.ground;
    return rows[(spot.row - fromRow) / step]?.[(spot.col - fromCol) / step] === '1';
}

/** That spot when it is ground, else the nearest half tile that is. */
export function nearestGround(room: PaintedRoom, to: PaintedSpot): PaintedSpot {
    const { fromCol, fromRow, step, rows } = room.ground;
    let nearest: PaintedSpot = { col: room.start.col, row: room.start.row };
    let least = Infinity;
    rows.forEach((line, j) => {
        for (let i = line.indexOf('1'); i !== -1; i = line.indexOf('1', i + 1)) {
            const spot = { col: fromCol + i * step, row: fromRow + j * step };
            const far = (spot.col - to.col) ** 2 + (spot.row - to.row) ** 2;
            if (far < least) [nearest, least] = [spot, far];
        }
    });
    return nearest;
}
