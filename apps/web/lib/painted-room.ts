import type { PaintedIndoors } from './painted-indoors';
import type { PaintedMoves, PaintedSway } from './painted-moves';
import type { PaintedUnderwater } from './painted-underwater';

// A painted Room (CONTEXT.md; .scratch/painted-rooms/spec.md; brief 2026-12-29-valcrest-painted-room-brief): one large
// picture with loose things, doors, things to use and townspeople. This module is its numbers and rules only: no React, no
// drawing and no clock. The API serves the data (GET /api/painted-rooms/:key) and is its only copy.

/** Along a column is 'se' or 'nw', along a row 'sw' or 'ne', straight down the screen 's'. */
export type Face = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
export type TimeOfDay = 'dawn' | 'morning' | 'noon' | 'afternoon' | 'evening' | 'night';

export interface Spot {
    col: number;
    row: number;
}

export interface PaintedArt {
    width: number;
    height: number;
    /** Px of the background to one px of the drawing. */
    scale: number;
    left: number;
    top: number;
}

export interface PaintedThing extends Spot {
    picture: string;
    w: number;
    h: number;
    mirrored?: boolean;
    tall?: boolean;
    lights?: { x: number; y: number }[];
    use?: string;
    sways?: PaintedSway;
}

export interface PaintedDoor extends Spot {
    key: string;
    place: string;
    label: string;
    closedLine: string | null;
    reach: number;
    tapHeight: number;
    step: Spot & { face: Face };
}

export interface PaintedUse extends Spot {
    key: string;
    name: string;
    label: string;
    line: string;
    reach: number;
    labelHeight: number;
    tapHeight?: number;
    againLine?: string;
    effect?: 'splash' | 'hearts';
    gives?: 'rose';
}

export interface PaintedPerson {
    key: string;
    name: string;
    called: string;
    line: string;
}

export interface PaintedGround {
    fromCol: number;
    fromRow: number;
    step: number;
    rows: string[];
    shade: string[];
}

/** One step of somebody's round: a stop to stand at, or a door to go in at. With `sit` they take a free seat at that table, and stand at the stop when there is none; with `act` they do that once when they have come there. */
export type PaintedRoundStep = { stop: string; sit?: string; act?: string } | { door: string };
/** Walked in order, then from the start again. */
export type PaintedRound = PaintedRoundStep[];

/** Where somebody stands, and which way they face there; at a door, the way they face to go in. */
export interface PaintedStop extends Spot {
    key: string;
    face: Face;
}

export interface PaintedSeconds {
    from: number;
    to: number;
}

/** Where somebody sits: the middle of the stool, or of their part of the bench, on the floor. Without `on` it is the post of somebody who stands there. */
export interface PaintedSeat extends Spot {
    /** Towards the table. */
    face: Face;
    /** The bench or stool, by its place in `things`: whoever sits is drawn right after it. */
    on?: number;
    /** Somebody who is always here; with the same key in `people` they can be talked to. */
    who?: string;
    /** Whose pictures they have, when not their own. */
    look?: string;
    /** Who dances goes round this spot, so many tiles from it and in so many seconds. */
    circle?: { tiles: number; seconds: number };
}

/** The seats and posts of one company: they drink and laugh with each other, and play and dance to the same music. */
export interface PaintedTable {
    key: string;
    /** What a tap on one of them who has nothing to say uses: the key of one of `uses`. */
    use?: string;
    seats: PaintedSeat[];
}

export interface PaintedTownspeople {
    roseLine: string;
    reach: number;
    labelHeight: number;
    people: PaintedPerson[];
    /** `look`: whose pictures they have, when not their own. */
    walkers: Array<{ person: string; look?: string; speed: number; rounds: Record<TimeOfDay | 'none', PaintedRound> }>;
    stops: PaintedStop[];
    doors: PaintedStop[];
    /** How long they stand at a stop, and stay indoors. */
    stand: PaintedSeconds;
    inside: PaintedSeconds;
    /** Only a Room where people sit has them, and how long who comes by stays seated. */
    tables?: PaintedTable[];
    sit?: PaintedSeconds;
    /** Who has a picture of their own, by `look`: the name of its files (lib/painted-people). The others are in the Room's. */
    sheets?: Record<string, string>;
}

/** A good spot for a Character to stand; with `for`, the Character's whose own it is. */
export interface PaintedStanding extends Spot {
    face: Face;
    for?: string;
    /** Only behind a closed counter: the half tiles they walk on from there, as `ground.rows`. None is in the ground, so nobody else gets there. */
    rows?: string[];
}

/** GET /painted-rooms/:key */
export interface PaintedRoomData extends PaintedMoves {
    key: string;
    name: string;
    art: PaintedArt;
    start: Spot & { face: Face };
    /** Where Characters stand who have no saved spot, the best first; a Room without it lets chance choose. */
    standing?: PaintedStanding[];
    ground: PaintedGround;
    doors: PaintedDoor[];
    uses: PaintedUse[];
    townspeople: PaintedTownspeople;
    /** Only a Room indoors has it. */
    indoors?: PaintedIndoors;
    /** Only a Room under water has it. */
    underwater?: PaintedUnderwater;
    /** Which way the river or stream runs on the screen; none for still water, or no water. */
    flow?: Face;
    /** Where smoke leaves the roofs, in px of the drawing. */
    chimneys: { x: number; y: number }[];
    things: PaintedThing[];
}

/** What the Room's answer in a Chat adds: which painted Room, its light, and where its doors lead. */
export interface PaintedRoomInChat {
    key: string;
    timeOfDay: TimeOfDay | null;
    /** `door` is all of one that is in no Room's data, as its Place is hidden until the Chat has been there. */
    doors: Array<{ key: string; toPlaceId: number | null; open: boolean; door?: PaintedDoor }>;
}

export const paintedRoomPath = (key: string) => `/painted-rooms/${key}`;
/** The pictures are the web's own, one folder a key. */
export const paintedArtPath = (key: string, file: string) => `/room/painted/${key}/${file}`;

// ---- the drawing: a tile is 48 x 24 px ------------------------------------------------------------------------------

export const TILE_X = 24;
export const TILE_Y = 12;

export const toPoint = (spot: Spot) => ({ x: (spot.col - spot.row) * TILE_X, y: (spot.col + spot.row) * TILE_Y });
export const toSpot = (x: number, y: number): Spot => ({ col: (x / TILE_X + y / TILE_Y) / 2, row: (y / TILE_Y - x / TILE_X) / 2 });
export const distance = (a: Spot, b: Spot) => Math.hypot(a.col - b.col, a.row - b.row);

/** The eight ways on the ground, an eighth of a turn apart: from along the columns to along the rows. */
export const FACES: readonly Face[] = ['se', 's', 'sw', 'w', 'nw', 'n', 'ne', 'e'];
const EIGHTH = Math.PI / 4;
/** Somebody who faces one way keeps it this far past its border, or a way beside a border would flicker. */
const PAST_BORDER = (8 * Math.PI) / 180;

/** How near the straight way from one spot to another passes by somebody. */
export function fromLine(who: Spot, from: Spot, to: Spot): number {
    const [cols, rows] = [to.col - from.col, to.row - from.row];
    const long = cols * cols + rows * rows;
    const part = long === 0 ? 0 : Math.min(1, Math.max(0, ((who.col - from.col) * cols + (who.row - from.row) * rows) / long));
    return Math.hypot(from.col + cols * part - who.col, from.row + rows * part - who.row);
}

/** Which way someone faces who moves by this many columns and rows; null when they do not move. */
export function faceOf(cols: number, rows: number, before?: Face): Face | null {
    if (Math.hypot(cols, rows) < 1e-6) return null;
    const way = Math.atan2(rows, cols) / EIGHTH;
    if (before) {
        const off = Math.abs(way - FACES.indexOf(before)) % 8;
        if (Math.min(off, 8 - off) <= 0.5 + PAST_BORDER / EIGHTH) return before;
    }
    return FACES[(Math.round(way) + 8) % 8];
}

export const opposite = (face: Face): Face => FACES[(FACES.indexOf(face) + 4) % 8];

/** The spot so many tiles in front of another. */
export function ahead(from: Spot, face: Face, tiles: number): Spot {
    const way = FACES.indexOf(face) * EIGHTH;
    return { col: from.col + Math.cos(way) * tiles, row: from.row + Math.sin(way) * tiles };
}

// ---- where feet may stand -------------------------------------------------------------------------------------------

/** How far before and after a corner its bend begins and ends, where there is room; under the second there is none. */
const BEND = 1.4;
const NO_BEND = 0.2;
const BEND_PIECES = 6;
/** So many times its length a way along the edge of a thing counts for who has time to keep off it. */
const ALONG_EDGE = 1.8;
const NEAR_ENDS = 2.5;

/** What a corner counts for against tiles of way: each, and by how far round it goes. */
const CORNER = 0.6;
const CORNER_TURN = 1.2;
function turnCost(from: Spot, at: Spot, to: Spot): number {
    if (distance(from, at) < 1e-3) return 0;
    const turn = Math.abs(Math.atan2(to.row - at.row, to.col - at.col) - Math.atan2(at.row - from.row, at.col - from.col));
    const least = Math.min(turn, 2 * Math.PI - turn);
    return least < 0.02 ? 0 : CORNER + CORNER_TURN * least;
}

const towards = (from: Spot, to: Spot, part: number): Spot => ({ col: from.col + (to.col - from.col) * part, row: from.row + (to.row - from.row) * part });

/** The API's own rule (spec, "The rule for feet"): a point is ground when its nearest half tile is. */
export class Ground {
    readonly cols: number;
    readonly rows: number;
    private readonly open: Uint8Array;
    private readonly shaded: Uint8Array;

    constructor(private readonly data: PaintedGround) {
        this.rows = data.rows.length;
        this.cols = data.rows[0]?.length ?? 0;
        const bits = (lines: string[]) => Uint8Array.from(lines.join(''), (one) => (one === '1' ? 1 : 0));
        this.open = bits(data.rows);
        this.shaded = bits(data.shade);
    }

    /** The same ground with some of it closed. */
    without(closed: (spot: Spot) => boolean): Ground {
        return new Ground({ ...this.data, rows: this.data.rows.map((line, j) => Array.from(line, (one, i) => (one === '1' && !closed(this.spotOf(j * this.cols + i)) ? '1' : '0')).join('')) });
    }

    /** The ground no more than `far` tiles' walk from a spot of it, by half tiles straight and across. */
    around(from: Spot, far: number): Ground {
        const walk = new Map([[this.cell(from.col, from.row), 0]]);
        const next = [...walk.keys()];
        for (const cell of next) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const to = cell + dy * this.cols + dx;
                    const all = walk.get(cell)! + Math.hypot(dx, dy) * this.data.step;
                    // Never between two corners that touch.
                    if (!this.open[to] || Math.abs((to % this.cols) - (cell % this.cols)) > 1 || (dx && dy && (!this.open[cell + dx] || !this.open[cell + dy * this.cols]))) continue;
                    if (all > far || all >= (walk.get(to) ?? Infinity) - 1e-6) continue;
                    walk.set(to, all);
                    next.push(to);
                }
            }
        }
        return this.without((spot) => !walk.has(this.cell(spot.col, spot.row)));
    }

    private cell(col: number, row: number): number {
        const i = Math.round((col - this.data.fromCol) / this.data.step);
        const j = Math.round((row - this.data.fromRow) / this.data.step);
        return i < 0 || j < 0 || i >= this.cols || j >= this.rows ? -1 : j * this.cols + i;
    }

    private spotOf(cell: number): Spot {
        return { col: this.data.fromCol + (cell % this.cols) * this.data.step, row: this.data.fromRow + Math.floor(cell / this.cols) * this.data.step };
    }

    isGround(spot: Spot): boolean {
        return this.open[this.cell(spot.col, spot.row)] === 1;
    }

    inShade(spot: Spot): boolean {
        return this.shaded[this.cell(spot.col, spot.row)] === 1;
    }

    private readonly narrow = new Map<number, boolean>();

    /** Whether somebody who stands on this half tile closes a passage: without it, the ground around it falls apart. */
    isNarrow(spot: Spot): boolean {
        const middle = this.cell(spot.col, spot.row);
        const known = this.narrow.get(middle);
        if (known !== undefined) return known;
        const [x, y] = [middle % this.cols, Math.floor(middle / this.cols)];
        const around = (cell: number) => cell !== middle && Math.abs((cell % this.cols) - x) <= 3 && Math.abs(Math.floor(cell / this.cols) - y) <= 3 && this.open[cell] === 1;
        /** Everything next to `from`, step by step, never between two corners that touch. */
        const reach = (from: number, open: (cell: number) => boolean) => {
            const found = new Set([from]);
            for (const cell of found) {
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const next = cell + dy * this.cols + dx;
                        if (open(next) && (!dx || !dy || (open(cell + dx) && open(cell + dy * this.cols)))) found.add(next);
                    }
                }
            }
            return found;
        };
        const before = [...reach(middle, (cell) => cell === middle || around(cell))].filter((cell) => cell !== middle);
        const narrow = before.length > 0 && reach(before[0], around).size < before.length;
        this.narrow.set(middle, narrow);
        return narrow;
    }

    /** The ground's half tile with the lowest `cost`; a cost of Infinity rules one out. Null when all are. */
    best(cost: (spot: Spot) => number): Spot | null {
        let best: Spot | null = null;
        let least = Infinity;
        for (let cell = 0; cell < this.open.length; cell++) {
            if (!this.open[cell]) continue;
            const spot = this.spotOf(cell);
            const now = cost(spot);
            if (now < least) [best, least] = [spot, now];
        }
        return best;
    }

    /** The nearest half tile somebody can stand on. */
    nearest(to: Spot, allowed: (spot: Spot) => boolean = () => true): Spot | null {
        let nearest: Spot | null = null;
        let least = Infinity;
        for (let cell = 0; cell < this.open.length; cell++) {
            if (!this.open[cell]) continue;
            const { fromCol, fromRow, step } = this.data;
            const far = (fromCol + (cell % this.cols) * step - to.col) ** 2 + (fromRow + Math.floor(cell / this.cols) * step - to.row) ** 2;
            // The question may be a long one, so it is asked only of a spot that would win.
            if (far >= least) continue;
            const spot = this.spotOf(cell);
            if (allowed(spot)) [nearest, least] = [spot, far];
        }
        return nearest;
    }

    /** Whether one can walk straight from one spot to another. */
    clear(from: Spot, to: Spot, open: Uint8Array = this.open): boolean {
        const parts = Math.ceil(distance(from, to) * 16);
        for (let k = 1; k <= parts; k++) {
            if (open[this.cell(from.col + ((to.col - from.col) * k) / parts, from.row + ((to.row - from.row) * k) / parts)] !== 1) return false;
        }
        return true;
    }

    /** The way there in straight pieces, its end the ground's nearest half tile to `to`; empty when already there or no way exists. */
    route(from: Spot, to: Spot): Spot[] {
        return this.way(from, to, this.open, []) ?? [];
    }

    /**
     * The same, but never nearer than `far` to the middle of anybody in `people`; null when there is no such way. Who stands
     * nearer than that to its start or its end already is passed no nearer than they are now.
     */
    routeAround(from: Spot, to: Spot, people: readonly Spot[], far: number): Spot[] | null {
        const { open, circles } = this.keptFrom(from, to, people, far);
        return this.way(from, to, open, circles);
    }

    /**
     * `routeAround` for who has time: not along the very edge of things where there is room beside it, and round a corner in a
     * bend instead of on the spot. `ends` is the way they look when they are there: a way that arrives like that is the better one.
     */
    strollAround(from: Spot, to: Spot, people: readonly Spot[], far: number, ends: Face | null = null): Spot[] | null {
        const { open, circles } = this.keptFrom(from, to, people, far);
        // Near their place and where they come from they may: both lie at a thing, and a step away from it is a turn more.
        const edge = this.edge().map((one, cell) => (one && Math.min(distance(this.spotOf(cell), from), distance(this.spotOf(cell), to)) > NEAR_ENDS ? 1 : 0));
        const way = this.way(from, to, open, circles, { edge, ends });
        return way && this.bends(from, way, (a, b) => this.clear(a, b, open) && circles.every((one) => fromLine(one.at, a, b) >= one.far));
    }

    private keptFrom(from: Spot, to: Spot, people: readonly Spot[], far: number): { open: Uint8Array; circles: Array<{ at: Spot; far: number }> } {
        const open = this.open.slice();
        const { step, fromCol, fromRow } = this.data;
        const circles = people.map((at) => ({ at, far: Math.min(far, distance(at, from) - 0.01, distance(at, to) - 0.01) }));
        for (const { at, far: least } of circles) {
            for (let row = Math.ceil((at.row - least - fromRow) / step) * step + fromRow; row < at.row + least; row += step) {
                for (let col = Math.ceil((at.col - least - fromCol) / step) * step + fromCol; col < at.col + least; col += step) {
                    const cell = this.cell(col, row);
                    if (cell >= 0 && Math.hypot(col - at.col, row - at.row) < least) open[cell] = 0;
                }
            }
        }
        return { open, circles };
    }

    private edges: Uint8Array | null = null;

    /** The half tiles with something closed beside them. */
    private edge(): Uint8Array {
        const { open, cols, rows } = this;
        return (this.edges ??= open.map((one, cell) => {
            if (!one) return 0;
            const [x, y] = [cell % cols, Math.floor(cell / cols)];
            if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) return 1;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!open[cell + dy * cols + dx]) return 1;
            return 0;
        }));
    }

    /** How much of a straight way lies along an edge, in tiles. */
    private alongEdge(from: Spot, to: Spot, edge: Uint8Array): number {
        const long = distance(from, to);
        const parts = Math.ceil(long * 4);
        let on = 0;
        for (let k = 1; k <= parts; k++) on += edge[this.cell(from.col + ((to.col - from.col) * k) / parts, from.row + ((to.row - from.row) * k) / parts)] === 1 ? 1 : 0;
        return parts ? (on / parts) * long : 0;
    }

    /** The same way in long straight pieces: of all the ways to join its half tiles the one with the least of length, edges and turns. */
    private fewTurns(from: Spot, steps: readonly Spot[], { edge, ends }: { edge: Uint8Array; ends: Face | null }, free: (from: Spot, to: Spot) => boolean): Spot[] {
        // Where it bends, and some between: enough to choose from.
        const straight = (i: number) => Math.abs(steps[i + 1].col - 2 * steps[i].col + steps[i - 1].col) + Math.abs(steps[i + 1].row - 2 * steps[i].row + steps[i - 1].row) < 1e-6;
        const spots = [from, ...steps.filter((_, i) => i === 0 || i === steps.length - 1 || i % 3 === 0 || !straight(i))];
        const last = spots.length - 1;
        /** For each spot the pieces that end there: from which one, what all of it costs so far, and the piece before. */
        const pieces: Array<Array<{ start: number; cost: number; before: number }>> = spots.map(() => []);
        for (let end = 1; end <= last; end++) {
            for (let start = 0; start < end; start++) {
                if ((start > 0 && pieces[start].length === 0) || (end !== start + 1 && !free(spots[start], spots[end]))) continue;
                const own = distance(spots[start], spots[end]) + (ALONG_EDGE - 1) * this.alongEdge(spots[start], spots[end], edge);
                let [cost, before] = [start === 0 ? own : Infinity, -1];
                pieces[start].forEach((one, i) => {
                    const all = one.cost + own + turnCost(spots[one.start], spots[start], spots[end]);
                    if (all < cost) [cost, before] = [all, i];
                });
                pieces[end].push({ start, cost, before });
            }
        }
        const out: Spot[] = [];
        let end = last;
        const arrives = ({ start, cost }: (typeof pieces)[number][number]) => cost + (ends ? turnCost(spots[start], spots[last], ahead(spots[last], ends, 1)) : 0);
        let one = pieces[last].reduce((best, piece) => (arrives(piece) < arrives(best) ? piece : best));
        for (;;) {
            out.push(spots[end]);
            if (one.start === 0) return out.reverse();
            end = one.start;
            one = pieces[end][one.before];
        }
    }

    /** Every corner a bend, as wide as there is room for. */
    private bends(from: Spot, way: readonly Spot[], free: (from: Spot, to: Spot) => boolean): Spot[] {
        const out: Spot[] = [];
        let at = from;
        way.forEach((corner, i) => {
            const next = way[i + 1];
            if (!next) return out.push(corner);
            const [before, after] = [distance(way[i - 1] ?? from, corner), distance(corner, next)];
            // Two corners share the way between them.
            let wide = Math.min(BEND, i === 0 ? before : before / 2, i === way.length - 2 ? after : after / 2);
            for (; wide > NO_BEND; wide /= 1.6) {
                const start = towards(corner, way[i - 1] ?? from, wide / before);
                const end = towards(corner, next, wide / after);
                const bend = Array.from({ length: BEND_PIECES + 1 }, (_, k) => {
                    const part = k / BEND_PIECES;
                    return towards(towards(start, corner, part), towards(corner, end, part), part);
                });
                if (![at, ...bend].every((spot, k, all) => k === 0 || free(all[k - 1], spot))) continue;
                out.push(...bend);
                at = end;
                return;
            }
            out.push(corner);
            at = corner;
        });
        return out;
    }

    /** Of somebody who strolls the half tiles along the edge of things count for more. */
    private way(from: Spot, to: Spot, open: Uint8Array, circles: ReadonlyArray<{ at: Spot; far: number }>, stroll?: { edge: Uint8Array; ends: Face | null }): Spot[] | null {
        const first = this.nearest(from);
        const last = this.nearest(to);
        if (!first || !last) return null;
        const start = this.cell(first.col, first.row);
        const end = this.cell(last.col, last.row);
        if (start === end) return distance(from, last) < 0.01 ? [] : [last];
        open[end] = this.open[end];
        const { cols } = this;
        const spent = new Float32Array(open.length).fill(Infinity);
        const cameFrom = new Int32Array(open.length).fill(-1);
        const done = new Uint8Array(open.length);
        const endX = end % cols;
        const endY = Math.floor(end / cols);
        const ahead = (cell: number) => {
            const x = Math.abs((cell % cols) - endX);
            const y = Math.abs(Math.floor(cell / cols) - endY);
            return Math.max(x, y) + (Math.SQRT2 - 1) * Math.min(x, y);
        };
        const heap = new Heap();
        spent[start] = 0;
        heap.push(start, ahead(start));
        for (let cell = heap.pop(); cell !== null && cell !== end; cell = heap.pop()) {
            if (done[cell]) continue;
            done[cell] = 1;
            const x = cell % cols;
            const y = Math.floor(cell / cols);
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if ((!dx && !dy) || x + dx < 0 || x + dx >= cols || y + dy < 0 || y + dy >= this.rows) continue;
                    const next = cell + dy * cols + dx;
                    // Never between two corners that touch.
                    if (!open[next] || (dx && dy && (!open[cell + dx] || !open[cell + dy * cols]))) continue;
                    const cost = spent[cell] + (dx && dy ? Math.SQRT2 : 1) * (stroll?.edge[next] ? ALONG_EDGE : 1);
                    if (cost >= spent[next] - 1e-4) continue;
                    spent[next] = cost;
                    cameFrom[next] = cell;
                    heap.push(next, cost + ahead(next));
                }
            }
        }
        if (cameFrom[end] < 0) return null;
        const steps: Spot[] = [];
        for (let cell = end; cell !== start; cell = cameFrom[cell]) steps.push(this.spotOf(cell));
        steps.push(first);
        steps.reverse();
        if (stroll) return this.fewTurns(from, steps, stroll, (a, b) => circles.every((one) => fromLine(one.at, a, b) >= one.far) && this.clear(a, b, open));
        // Straight pieces instead of a staircase of half tiles.
        const out: Spot[] = [];
        let at = from;
        for (let i = 0; i < steps.length; ) {
            let far = steps.length - 1;
            while (far > i && !(circles.every((one) => fromLine(one.at, at, steps[far]) >= one.far) && this.clear(at, steps[far], open))) far--;
            out.push(steps[far]);
            at = steps[far];
            i = far + 1;
        }
        return out;
    }
}

/** The lowest cost first. */
class Heap {
    private readonly cells: number[] = [];
    private readonly costs: number[] = [];

    push(cell: number, cost: number): void {
        const { cells, costs } = this;
        let at = cells.length;
        while (at > 0) {
            const up = (at - 1) >> 1;
            if (costs[up] <= cost) break;
            cells[at] = cells[up];
            costs[at] = costs[up];
            at = up;
        }
        cells[at] = cell;
        costs[at] = cost;
    }

    pop(): number | null {
        const { cells, costs } = this;
        if (cells.length === 0) return null;
        const top = cells[0];
        const cell = cells.pop()!;
        const cost = costs.pop()!;
        const count = cells.length;
        if (count > 0) {
            let at = 0;
            for (;;) {
                let down = at * 2 + 1;
                if (down >= count) break;
                if (down + 1 < count && costs[down + 1] < costs[down]) down++;
                if (costs[down] >= cost) break;
                cells[at] = cells[down];
                costs[at] = costs[down];
                at = down;
            }
            cells[at] = cell;
            costs[at] = cost;
        }
        return top;
    }
}

// ---- in front and behind --------------------------------------------------------------------------------------------

/** A loose thing with its picture's size in px of the drawing. */
export interface PlacedThing extends PaintedThing {
    /** Its place in the data's `things`. */
    index: number;
    /** The middle of its picture. */
    x: number;
    /** Where its picture ends below: a little in front of the middle of its footprint. */
    foot: number;
    width: number;
    height: number;
    /** What is further back draws first. */
    depth: number;
}

/** Whether one thing must draw before another: their pictures share some of the screen, and its footprint is further back. */
function under(a: PlacedThing, b: PlacedThing): boolean {
    if (Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || a.foot <= b.foot - b.height || b.foot <= a.foot - a.height) return false;
    const behind = a.col + a.w / 2 <= b.col - b.w / 2 || a.row + a.h / 2 <= b.row - b.h / 2;
    const front = a.col - a.w / 2 >= b.col + b.w / 2 || a.row - a.h / 2 >= b.row + b.h / 2;
    return behind && !front;
}

/** A thing's picture as drawn; `middle` is where the middle of its painted base is, from its left and top, when that was measured. */
export interface PictureSize {
    width: number;
    height: number;
    middle?: readonly [number, number];
}

/** The things of the Room, by their middles, the furthest back first. One without a picture is left out. */
export function placeThings(things: readonly PaintedThing[], sizeOf: (picture: string) => PictureSize | null): PlacedThing[] {
    return things
        .flatMap((thing, index) => {
            const size = sizeOf(thing.picture);
            if (!size) return [];
            const { width, height, middle } = size;
            const { x, y } = toPoint(thing);
            // The painted base on the footprint, or it floats off it.
            const placed = middle ? { x: x + (width / 2 - middle[0]) * (thing.mirrored ? -1 : 1), foot: y + height - middle[1] } : { x, foot: y + (thing.tall ? 0.3 : 0.5) * (thing.w + thing.h) * 5 };
            return [{ ...thing, ...placed, index, width, height, depth: thing.col + thing.row + (thing.tall ? 0.2 : 0) }];
        })
        .sort((a, b) => a.depth - b.depth);
}

/** Whether someone at this spot stands in front of a thing. On both of its sides at once, the nearer middle wins. */
export function inFrontOf(spot: Spot, thing: PlacedThing): boolean {
    const side = sideOf(spot, thing);
    return side === null ? spot.col + spot.row >= thing.depth : side === 'front';
}

/** Which side of a thing somebody stands on; null beside it, on both sides at once, where either order looks right. */
export function sideOf(spot: Spot, thing: PlacedThing): 'front' | 'behind' | null {
    const front = spot.col >= thing.col + thing.w / 2 || spot.row >= thing.row + thing.h / 2;
    const behind = spot.col <= thing.col - thing.w / 2 || spot.row <= thing.row - thing.h / 2;
    return front === behind ? null : front ? 'front' : 'behind';
}

/** A person's picture around their feet, in px of the drawing. */
const PERSON = { half: 24, up: 72, down: 4 };

/** Whether the pictures of two people share any of the screen. */
export function peopleMeet(a: Spot, b: Spot): boolean {
    return Math.abs(a.col - a.row - b.col + b.row) * TILE_X < PERSON.half * 2 && Math.abs(a.col + a.row - b.col - b.row) * TILE_Y < PERSON.up + PERSON.down;
}

/** Whether a thing's picture and a person's picture share any of the screen. */
export function meets(spot: Spot, thing: PlacedThing): boolean {
    const x = (spot.col - spot.row) * TILE_X;
    const y = (spot.col + spot.row) * TILE_Y;
    return Math.abs(thing.x - x) < thing.width / 2 + PERSON.half && y - PERSON.up < thing.foot && y + PERSON.down > thing.foot - thing.height;
}

/**
 * The order everything draws in, back to front. Of two people whose pictures meet, the one lower on the screen is in front;
 * a person is in front of a thing or behind it by its footprint, and so is a thing with another. People stand between
 * things, so no place in one fixed row of things is right for all of them: each draws once whatever lies under it has.
 */
export class DrawOrder {
    /** For each thing, the things that lie under it. */
    private readonly below: number[][];

    constructor(readonly things: readonly PlacedThing[]) {
        this.below = things.map((thing) => things.flatMap((other, i) => (other !== thing && under(other, thing) ? [i] : [])));
    }

    /** Things by their place in `things`; people after them, by their place in `people`. `seen` leaves out the things that are 0 in it. */
    of(people: readonly Spot[], seen?: Uint8Array): number[] {
        const { things } = this;
        const first = things.length;
        const depth = (one: number) => (one < first ? things[one].depth : people[one - first].col + people[one - first].row);
        const below: number[][] = [...this.below, ...people.map(() => [] as number[])];
        people.forEach((spot, k) => {
            things.forEach((thing, i) => {
                if (seen?.[i] === 0) return;
                const side = meets(spot, thing) ? sideOf(spot, thing) : null;
                if (side === 'front') below[first + k].push(i);
                // The list of a thing is shared from frame to frame, so it is copied before a person joins it.
                else if (side === 'behind') below[i] = [...below[i], first + k];
            });
            for (let other = 0; other < k; other++) {
                if (!peopleMeet(spot, people[other])) continue;
                const [back, front] = depth(first + other) <= depth(first + k) ? [other, k] : [k, other];
                below[first + front].push(first + back);
            }
        });
        const out: number[] = [];
        const done = new Uint8Array(below.length);
        if (seen) seen.forEach((shown, i) => (done[i] = shown ? 0 : 1));
        const add = (one: number) => {
            if (done[one]) return;
            done[one] = 1;
            for (const other of below[one].sort((a, b) => depth(a) - depth(b))) add(other);
            out.push(one);
        };
        below
            .flatMap((_, one) => (done[one] ? [] : [one]))
            .sort((a, b) => depth(a) - depth(b))
            .forEach(add);
        return out;
    }
}

/** Behind a table with things on it, so much of the picture's top is beside whoever stands there, not over them. */
const OVER_EDGE = 26;

/** Whether a thing over 70 px high hides someone who stands behind it, so it turns see-through. */
export function hides(thing: PlacedThing, spot: Spot): boolean {
    if (thing.height <= 70 || inFrontOf(spot, thing)) return false;
    const { x, y } = toPoint(spot);
    return Math.abs(thing.x - x) < thing.width * 0.42 && y < thing.foot && y > thing.foot - thing.height + OVER_EDGE;
}

/** So much of somebody's feet and legs may be behind a thing, in px of the drawing; a letter badge is no higher than this twice. */
const LEGS = 16;

/** Whether a thing of any height, such as a table with jars, covers more of someone who stands there than their legs. */
export function tucksAway(thing: PlacedThing, spot: Spot): boolean {
    if (inFrontOf(spot, thing)) return false;
    const { x, y } = toPoint(spot);
    return Math.abs(thing.x - x) < thing.width / 2 && y - LEGS > thing.foot - thing.height && y - PERSON.up < thing.foot;
}

/** A pillar, a tall lamp or a candelabrum: narrow, and as high as somebody. Its picture is nearly all of its box, so behind it means hidden. */
export function behindPost(thing: PlacedThing, spot: Spot): boolean {
    return thing.width <= 60 && thing.height >= 90 && tucksAway(thing, spot);
}

// ---- light ----------------------------------------------------------------------------------------------------------

export interface Light {
    /** What the picture is multiplied with, 0 to 1 a colour. */
    colour: [number, number, number];
    /** The windows. */
    glow: number;
    lamps: number;
    sun: number;
}

export type LightName = 'day' | 'evening' | 'night';

export const LIGHTS: Record<LightName, Light> = {
    day: { colour: [1, 250 / 255, 244 / 255], glow: 0.1, lamps: 0, sun: 0.45 },
    evening: { colour: [1, 232 / 255, 214 / 255], glow: 0.62, lamps: 0.42, sun: 1 },
    night: { colour: [84 / 255, 92 / 255, 158 / 255], glow: 1, lamps: 1, sun: 0 },
};

/** Six Times of day and none, three lights (brief, section 8): at dawn the sun is low and the lamps still burn. */
export function lightOf(time: TimeOfDay | null): LightName {
    if (time === 'morning' || time === 'noon' || time === 'afternoon') return 'day';
    return time === 'night' ? 'night' : 'evening';
}

// ---- camera ---------------------------------------------------------------------------------------------------------

export const CLOSEST = 1.9;
/** Never nearer than this to the picture's edge, in px of the drawing. */
const EDGE = 4;
/** The camera aims this far above the feet. */
export const AIM_UP = 52;

/** How large the drawing shows before anyone looks closer; W and H are the picture area's. */
export function startZoom(width: number, height: number, art: PaintedArt): number {
    return Math.max(width < 700 ? 1 : 1.05, width / (art.width / art.scale - 20), height / (art.height / art.scale - 20), Math.min(1.7, height / 800));
}

/** The nearest middle to `x, y` that shows no edge of the picture. */
export function keepInside(x: number, y: number, viewWidth: number, viewHeight: number, art: PaintedArt): { x: number; y: number } {
    const clamp = (value: number, from: number, size: number, view: number) => Math.min(Math.max(value, from + view / 2 + EDGE), from + size - view / 2 - EDGE);
    return { x: clamp(x, art.left, art.width / art.scale, viewWidth), y: clamp(y, art.top, art.height / art.scale, viewHeight) };
}

// ---- what can be used -----------------------------------------------------------------------------------------------

/** One more thing within reach of the owner: how far, 0 (on it) to 1 (just in reach). */
export interface InReach<T> {
    target: T;
    far: number;
    /** A townsperson on the move. */
    walking: boolean;
    person: boolean;
    /** A Character at their counter or desk, with the owner right before them. */
    before?: boolean;
}

/** How much nearer another must be to take the label. */
const CLEARLY = 0.85;

/** Which one has the label (brief, section 4): the one that has it keeps it until it is out of reach or another is clearly nearer. */
export function labelled<T>(before: T | null, inReach: ReadonlyArray<InReach<T>>): T | null {
    const nearest = (some: ReadonlyArray<InReach<T>>) => some.reduce<InReach<T> | null>((best, one) => (best === null || one.far < best.far ? one : best), null);
    // Whoever is stood before comes first: what lies on their counter has the label from beside them.
    const met = nearest(inReach.filter((one) => one.before));
    if (met) return met.target;
    const holds = inReach.find((one) => one.target === before);
    // Somebody passing by never takes it from a thing or a door.
    const fixed = holds ? !holds.person : inReach.some((one) => !one.person);
    const best = nearest(fixed ? inReach.filter((one) => !(one.person && one.walking)) : inReach);
    if (!holds) return best?.target ?? null;
    return best && best.far < holds.far * CLEARLY ? best.target : holds.target;
}

/** What is said at a door this Chat has not been through: the approved line, then that. */
export function closedDoorWords(door: PaintedDoor): { name: string; line: string; more: string | null } {
    return door.closedLine === null
        ? { name: door.place, line: `You haven't been to ${door.place} yet.`, more: null }
        : { name: door.place, line: door.closedLine, more: "You haven't been there yet." };
}
