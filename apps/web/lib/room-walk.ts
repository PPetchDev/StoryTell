// The Room (CONTEXT.md; brief 2026-12-11-story-map-step-2b, sections 3 to 6): a 15 x 18 tile floor with furniture and doors.
// This module is the walking logic only: plain data in, plain data out, no React and no clock. Pieces that block, doors,
// shortest routes, where a Character starts and wanders, and how the camera follows. The screen drives it.

export const COLS = 15;
export const ROWS = 18;
export const TILE = 32;
export const ROOM_W = COLS * TILE;
export const ROOM_H = ROWS * TILE;
/** One tile takes this long, for the owner and for every Character. */
export const STEP_MS = 160;

export type Dir = 'up' | 'down' | 'left' | 'right';
export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Rng = () => number;

export interface Tile {
    col: number;
    row: number;
}

export interface RoomPiece extends Tile {
    piece: string;
    w: number;
    h: number;
}

export interface RoomDoor extends Tile {
    w: number;
    h: number;
    toPlaceId: number;
    /** Whether the Place behind it is open for the Chat (amendment 2b-open-places). */
    open: boolean;
}

export interface RoomLayout {
    pieces: readonly RoomPiece[];
    doors: readonly RoomDoor[];
}

/** The central set: footprints in tiles (brief section 4). The API holds the same list. */
export const PIECE_SIZE: Readonly<Record<string, readonly [number, number]>> = {
    table: [2, 1],
    'long-table': [4, 1],
    'round-table': [2, 2],
    chair: [1, 1],
    bench: [2, 1],
    bed: [1, 2],
    'double-bed': [2, 2],
    shelf: [2, 1],
    altar: [2, 1],
    chest: [1, 1],
    barrel: [1, 1],
    crate: [1, 1],
    counter: [3, 1],
    hearth: [2, 1],
    stove: [1, 1],
    wardrobe: [2, 1],
    bookcase: [2, 1],
    tent: [3, 2],
    tree: [2, 2],
    bush: [1, 1],
    rock: [1, 1],
    pillar: [1, 1],
    statue: [1, 1],
    fountain: [2, 2],
    well: [2, 2],
    throne: [2, 2],
    bonfire: [1, 1],
    'carpet-runner': [1, 3],
    'flower-patch': [2, 2],
};

/** Pieces the owner walks over: drawn under feet. */
export const WALKABLE_PIECES: ReadonlySet<string> = new Set(['carpet-runner', 'flower-patch']);
export const isWalkable = (piece: string) => WALKABLE_PIECES.has(piece);

/** "long-table" reads "Long table". */
export function pieceLabel(piece: string): string {
    const words = piece.replace(/-/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
}

export const tileKey = (tile: Tile) => `${tile.col},${tile.row}`;
export const sameTile = (a: Tile, b: Tile) => a.col === b.col && a.row === b.row;
export const inRoom = (tile: Tile) => tile.col >= 0 && tile.col < COLS && tile.row >= 0 && tile.row < ROWS;

const DELTA: Record<Dir, Tile> = { up: { col: 0, row: -1 }, down: { col: 0, row: 1 }, left: { col: -1, row: 0 }, right: { col: 1, row: 0 } };
const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];
export const nextTile = (tile: Tile, dir: Dir): Tile => ({ col: tile.col + DELTA[dir].col, row: tile.row + DELTA[dir].row });

/** The direction of a one-tile move; `down` when there is none. */
export function facing(from: Tile, to: Tile, fallback: Dir = 'down'): Dir {
    if (to.row < from.row) return 'up';
    if (to.row > from.row) return 'down';
    if (to.col < from.col) return 'left';
    if (to.col > from.col) return 'right';
    return fallback;
}

/** Every tile a rectangle covers. */
export function footprint(box: { col: number; row: number; w: number; h: number }): Tile[] {
    const tiles: Tile[] = [];
    for (let row = box.row; row < box.row + box.h; row++) for (let col = box.col; col < box.col + box.w; col++) tiles.push({ col, row });
    return tiles;
}

/** The edge a door sits on: 2 x 1 on the top or bottom, 1 x 2 on the left or right. */
export function doorSide(door: Pick<RoomDoor, 'col' | 'row' | 'w' | 'h'>): Side {
    if (door.w >= 2) return door.row === 0 ? 'top' : 'bottom';
    return door.col === 0 ? 'left' : 'right';
}

/** The side a door's tiles face into the room. */
const INWARD: Record<Side, Dir> = { top: 'down', bottom: 'up', left: 'right', right: 'left' };
const OUTWARD: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
export const inwardOf = (door: Pick<RoomDoor, 'col' | 'row' | 'w' | 'h'>): Dir => INWARD[doorSide(door)];

/** The tiles just inside a door, across its width: the doorstep. */
export function doorstepTiles(door: RoomDoor): Tile[] {
    const inward = inwardOf(door);
    return footprint(door).map((tile) => nextTile(tile, inward));
}

/** What stands on a tile or in the way of a step. */
export type Thing =
    | { kind: 'floor' }
    | { kind: 'piece'; piece: RoomPiece }
    | { kind: 'door'; door: RoomDoor }
    | { kind: 'wall' }
    | { kind: 'character'; name: string };

/** Who stands where: tile key to the Character's name. */
export type Occupants = ReadonlyMap<string, string>;

export interface Floorplan {
    layout: RoomLayout;
    /** The blocking piece on a tile, or a walkable one when `walkable` is asked for. */
    pieceAt(tile: Tile): RoomPiece | undefined;
    doorAt(tile: Tile): RoomDoor | undefined;
    isDoorstep(tile: Tile): boolean;
    /** Open floor: in the room, no blocking piece, not a door. */
    isFloor(tile: Tile): boolean;
}

export function floorplan(layout: RoomLayout): Floorplan {
    const blocking = new Map<string, RoomPiece>();
    for (const piece of layout.pieces) {
        if (isWalkable(piece.piece)) continue;
        for (const tile of footprint(piece)) blocking.set(tileKey(tile), piece);
    }
    const doors = new Map<string, RoomDoor>();
    const steps = new Set<string>();
    for (const door of layout.doors) {
        for (const tile of footprint(door)) doors.set(tileKey(tile), door);
        for (const tile of doorstepTiles(door)) steps.add(tileKey(tile));
    }
    return {
        layout,
        pieceAt: (tile) => blocking.get(tileKey(tile)),
        doorAt: (tile) => doors.get(tileKey(tile)),
        isDoorstep: (tile) => steps.has(tileKey(tile)),
        isFloor: (tile) => inRoom(tile) && !blocking.has(tileKey(tile)) && !doors.has(tileKey(tile)),
    };
}

/** What is on `tile`: a Character, a door, a piece, or open floor. */
export function thingAt(plan: Floorplan, tile: Tile, others: Occupants): Thing {
    if (!inRoom(tile)) return { kind: 'wall' };
    const name = others.get(tileKey(tile));
    if (name !== undefined) return { kind: 'character', name };
    const door = plan.doorAt(tile);
    if (door) return { kind: 'door', door };
    const piece = plan.pieceAt(tile);
    if (piece) return { kind: 'piece', piece };
    return { kind: 'floor' };
}

/** The owner may stand on floor and on open doors (a door starts the walk into the next room). */
export const ownerMayEnter = (thing: Thing) => thing.kind === 'floor' || (thing.kind === 'door' && thing.door.open);

/** "Bed is in the way." / "Ana is in the way." / "That's the wall." / the closed door's two lines. */
export function blockedText(thing: Thing, placeName: (id: number) => string): { text: string; more?: string } {
    switch (thing.kind) {
        case 'wall':
            return { text: "That's the wall." };
        case 'piece':
            return { text: `${pieceLabel(thing.piece.piece)} is in the way.` };
        case 'character':
            return { text: `${thing.name} is in the way.` };
        case 'door':
            return { text: `The door to ${placeName(thing.door.toPlaceId)} is closed.`, more: "You haven't been there yet." };
        default:
            return { text: '' };
    }
}

/** The step after a one-tile move: it lands, or it is blocked by something. */
export type StepResult = { kind: 'move'; to: Tile; door?: RoomDoor } | { kind: 'blocked'; thing: Thing };

export function stepFrom(plan: Floorplan, from: Tile, dir: Dir, others: Occupants): StepResult {
    const to = nextTile(from, dir);
    const thing = thingAt(plan, to, others);
    if (!ownerMayEnter(thing)) return { kind: 'blocked', thing };
    return thing.kind === 'door' ? { kind: 'move', to, door: thing.door } : { kind: 'move', to };
}

/** Moves the walkers' own rules: open floor only, never a door tile or the tile in front of one. */
export function walkerFree(plan: Floorplan, tile: Tile): boolean {
    return plan.isFloor(tile) && !plan.isDoorstep(tile);
}

interface Search {
    /** The tiles a route may pass through. */
    passable(tile: Tile): boolean;
}

/** The shortest route from `from` to the nearest goal, 4 directions, not counting `from`. null when none is reachable. */
function route(from: Tile, goals: readonly Tile[], search: Search): Tile[] | null {
    const goalKeys = new Set(goals.map(tileKey));
    if (goalKeys.has(tileKey(from))) return [];
    const came = new Map<string, Tile | null>([[tileKey(from), null]]);
    const queue: Tile[] = [from];
    for (let head = 0; head < queue.length; head++) {
        const here = queue[head];
        for (const dir of DIRS) {
            const next = nextTile(here, dir);
            const key = tileKey(next);
            if (came.has(key) || !inRoom(next) || !search.passable(next)) continue;
            came.set(key, here);
            if (goalKeys.has(key)) {
                const path: Tile[] = [next];
                for (let back = here; !sameTile(back, from); back = came.get(tileKey(back)) as Tile) path.unshift(back);
                return path;
            }
            queue.push(next);
        }
    }
    return null;
}

const passableFor = (plan: Floorplan, others: Occupants): Search => ({
    passable: (tile) => plan.isFloor(tile) && !others.has(tileKey(tile)),
});

/** What a tap on the floor does. */
export type TapPlan =
    | { kind: 'walk'; path: Tile[]; door?: RoomDoor }
    /** Walk to the doorstep, then say the door is closed. */
    | { kind: 'closed-door'; path: Tile[]; door: RoomDoor }
    | { kind: 'blocked'; thing: Thing }
    | { kind: 'nothing' }
    | { kind: 'no-route' };

export function planTap(plan: Floorplan, from: Tile, target: Tile, others: Occupants): TapPlan {
    if (!inRoom(target)) return { kind: 'nothing' };
    const thing = thingAt(plan, target, others);
    if (thing.kind === 'character') return { kind: 'nothing' };
    if (thing.kind === 'piece') return { kind: 'blocked', thing };
    const search = passableFor(plan, others);
    if (thing.kind === 'door') {
        const inward = nextTile(target, inwardOf(thing.door));
        const path = sameTile(from, inward) ? [] : route(from, [inward], search);
        if (!path) return { kind: 'no-route' };
        return thing.door.open ? { kind: 'walk', path: [...path, target], door: thing.door } : { kind: 'closed-door', path, door: thing.door };
    }
    const path = route(from, [target], search);
    return path ? { kind: 'walk', path } : { kind: 'no-route' };
}

/** The route to a door's doorstep and through it, for the Doors list: to the nearest of its tiles. */
export function planDoor(plan: Floorplan, from: Tile, door: RoomDoor, others: Occupants): TapPlan {
    const steps = doorstepTiles(door).filter((tile) => !others.has(tileKey(tile)));
    const onStep = doorstepTiles(door).find((tile) => sameTile(tile, from));
    const search = passableFor(plan, others);
    let path: Tile[] | null = onStep ? [] : route(from, steps, search);
    if (!path) return { kind: 'no-route' };
    const last = path.length > 0 ? path[path.length - 1] : from;
    const doorTile = nextTile(last, OUTWARD[inwardOf(door)]);
    path = door.open ? [...path, doorTile] : path;
    return door.open ? { kind: 'walk', path, door } : { kind: 'closed-door', path, door };
}

/** Whether a standing Character has made a planned route impossible: the next tile is no longer free. */
export function routeBlocked(plan: Floorplan, next: Tile, others: Occupants): boolean {
    const thing = thingAt(plan, next, others);
    return !ownerMayEnter(thing);
}

/** The free tile (walker rules) nearest the middle of the room, ties by row then column. */
export function centreSpot(plan: Floorplan, taken: readonly Tile[] = []): Tile | null {
    const used = new Set(taken.map(tileKey));
    let best: Tile | null = null;
    let bestDistance = Infinity;
    for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
            const tile = { col, row };
            if (!walkerFree(plan, tile) || used.has(tileKey(tile))) continue;
            const distance = (col - (COLS - 1) / 2) ** 2 + (row - (ROWS - 1) / 2) ** 2;
            if (distance < bestDistance) {
                best = tile;
                bestDistance = distance;
            }
        }
    }
    return best;
}

/** A random free tile (walker rules) that nobody holds; null when the room has none left. */
export function randomSpot(plan: Floorplan, taken: readonly Tile[], rng: Rng): Tile | null {
    const used = new Set(taken.map(tileKey));
    const free: Tile[] = [];
    for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) if (walkerFree(plan, { col, row }) && !used.has(`${col},${row}`)) free.push({ col, row });
    return free.length === 0 ? null : free[Math.floor(rng() * free.length) % free.length];
}

/** A saved spot kept when it is still a free tile; else a new one is rolled. */
export function keepOrReroll(plan: Floorplan, saved: Tile | null, taken: readonly Tile[], rng: Rng): Tile | null {
    if (saved && walkerFree(plan, saved) && !taken.some((tile) => sameTile(tile, saved))) return saved;
    return randomSpot(plan, taken, rng);
}

/** Where the owner stands when the room opens: a saved free tile, the doorstep of the door they came through, else near the centre. */
export function ownerStart(plan: Floorplan, saved: Tile | null, cameFrom: number | null, taken: readonly Tile[]): Tile {
    const blocked = (tile: Tile) => taken.some((one) => sameTile(one, tile));
    if (cameFrom !== null) {
        const door = plan.layout.doors.find((one) => one.toPlaceId === cameFrom);
        const step = door && doorstepTiles(door).find((tile) => plan.isFloor(tile) && !blocked(tile));
        if (step) return step;
    } else if (saved && plan.isFloor(saved) && !blocked(saved)) return saved;
    return centreSpot(plan, taken) ?? { col: Math.floor(COLS / 2), row: Math.floor(ROWS / 2) };
}

/** A wandering Character's next idea: stay put, or walk up to 3 tiles to a free tile. */
export function wanderPath(plan: Floorplan, from: Tile, taken: readonly Tile[], rng: Rng): Tile[] {
    if (rng() < 0.4) return [];
    const used = new Set(taken.map(tileKey));
    const reach = (tile: Tile) => walkerFree(plan, tile) && !used.has(tileKey(tile));
    const length = 1 + Math.floor(rng() * 3);
    // Every tile reachable in up to `length` steps over free tiles, then one of them.
    const seen = new Map<string, { tile: Tile; from: Tile | null; steps: number }>([[tileKey(from), { tile: from, from: null, steps: 0 }]]);
    const queue: Tile[] = [from];
    for (let head = 0; head < queue.length; head++) {
        const here = queue[head];
        const steps = seen.get(tileKey(here))!.steps;
        if (steps === length) continue;
        for (const dir of DIRS) {
            const next = nextTile(here, dir);
            if (seen.has(tileKey(next)) || !reach(next)) continue;
            seen.set(tileKey(next), { tile: next, from: here, steps: steps + 1 });
            queue.push(next);
        }
    }
    const options = [...seen.values()].filter((one) => one.steps > 0);
    if (options.length === 0) return [];
    let at: { tile: Tile; from: Tile | null; steps: number } | undefined = options[Math.floor(rng() * options.length) % options.length];
    const path: Tile[] = [];
    while (at && at.from) {
        path.unshift(at.tile);
        at = seen.get(tileKey(at.from));
    }
    return path;
}

/** The wait before a Character decides again: 2 to 5 seconds (6 to 10 with reduced motion). */
export function wanderDelay(rng: Rng, reduced: boolean): number {
    return reduced ? 6000 + Math.floor(rng() * 4001) : 2000 + Math.floor(rng() * 3001);
}

/** One axis of the camera: where to scroll so the owner stays in the middle third of the window. null when no scroll is needed. */
export function followScroll(current: number, ownerCentre: number, windowSize: number, roomSize: number): number | null {
    if (roomSize - windowSize <= 4) return null;
    if (ownerCentre >= current + windowSize / 3 && ownerCentre <= current + (windowSize * 2) / 3) return null;
    const target = Math.min(roomSize - windowSize, Math.max(0, ownerCentre - windowSize / 2));
    return target === current ? null : target;
}

/** The pixel centre of a tile's middle. */
export const tileCentre = (tile: Tile) => ({ x: tile.col * TILE + TILE / 2, y: tile.row * TILE + TILE / 2 });

/** The tile under a point of the floor, in room pixels. */
export const tileAt = (x: number, y: number): Tile => ({ col: Math.floor(x / TILE), row: Math.floor(y / TILE) });

/** "column 6, row 4": columns and rows read from 1 would drift from Mio's text, so they stay as written (0 based). */
export const spotWords = (tile: Tile) => `column ${tile.col}, row ${tile.row}`;

const AHEAD: Record<Thing['kind'], string> = { floor: 'empty floor', piece: '', door: '', wall: 'the wall', character: '' };

/** What the screen reader hears is ahead of a step: "empty floor", "the bed", "the door to X", "Ana", "the wall". */
export function aheadWords(thing: Thing, placeName: (id: number) => string): string {
    switch (thing.kind) {
        case 'piece':
            return `the ${thing.piece.piece.replace(/-/g, ' ')}`;
        case 'door':
            return thing.door.open ? `the door to ${placeName(thing.door.toPlaceId)}` : `the closed door to ${placeName(thing.door.toPlaceId)}`;
        case 'character':
            return thing.name;
        default:
            return AHEAD[thing.kind];
    }
}
