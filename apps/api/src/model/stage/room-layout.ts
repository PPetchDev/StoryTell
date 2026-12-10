/**
 * A Place's room on the Map (Map, step 2b): a 15 x 18 tile floor with furniture from one central set
 * and doors to the neighbour Places. Pure and self-contained (no imports), so the `# Rooms` import
 * script runs it with Node directly.
 */

export const ROOM_COLS = 15;
export const ROOM_ROWS = 18;
export const ROOM_TILES = ROOM_COLS * ROOM_ROWS;
export const ROOM_MAX_PIECES = 30;
export const ROOM_MAX_DOORS = 8;
/** At most this many doors on one edge of a room. */
export const ROOM_MAX_DOORS_PER_SIDE = 4;
/** At least this share of the room's tiles stays free to walk. */
export const ROOM_MIN_FREE_SHARE = 0.6;
/** Wandering Characters need at least this many free tiles. */
export const ROOM_MIN_FREE_TILES = 8;

export interface RoomPieceKind {
    w: number;
    h: number;
    /** Drawn under feet: the owner and Characters walk over it. */
    walkable: boolean;
}

/** The central set: every Story's rooms use these pieces, named and sized as here. */
export const ROOM_PIECES: Readonly<Record<string, RoomPieceKind>> = {
    table: { w: 2, h: 1, walkable: false },
    'long-table': { w: 4, h: 1, walkable: false },
    'round-table': { w: 2, h: 2, walkable: false },
    chair: { w: 1, h: 1, walkable: false },
    bench: { w: 2, h: 1, walkable: false },
    bed: { w: 1, h: 2, walkable: false },
    'double-bed': { w: 2, h: 2, walkable: false },
    shelf: { w: 2, h: 1, walkable: false },
    altar: { w: 2, h: 1, walkable: false },
    chest: { w: 1, h: 1, walkable: false },
    barrel: { w: 1, h: 1, walkable: false },
    crate: { w: 1, h: 1, walkable: false },
    counter: { w: 3, h: 1, walkable: false },
    hearth: { w: 2, h: 1, walkable: false },
    stove: { w: 1, h: 1, walkable: false },
    wardrobe: { w: 2, h: 1, walkable: false },
    bookcase: { w: 2, h: 1, walkable: false },
    tent: { w: 3, h: 2, walkable: false },
    tree: { w: 2, h: 2, walkable: false },
    bush: { w: 1, h: 1, walkable: false },
    rock: { w: 1, h: 1, walkable: false },
    pillar: { w: 1, h: 1, walkable: false },
    statue: { w: 1, h: 1, walkable: false },
    fountain: { w: 2, h: 2, walkable: false },
    well: { w: 2, h: 2, walkable: false },
    throne: { w: 2, h: 2, walkable: false },
    bonfire: { w: 1, h: 1, walkable: false },
    'carpet-runner': { w: 1, h: 3, walkable: true },
    'flower-patch': { w: 2, h: 2, walkable: true },
};

export const ROOM_PIECE_NAMES: readonly string[] = Object.keys(ROOM_PIECES);

export interface RoomPiece {
    piece: string;
    col: number;
    row: number;
    w: number;
    h: number;
}

export interface RoomDoor {
    col: number;
    row: number;
    w: number;
    h: number;
    toPlaceId: number;
}

/** A Place's room; a Place with none opens a bare floor with no doors. */
export interface PlaceRoom {
    pieces: RoomPiece[];
    doors: RoomDoor[];
}

export type RoomSide = 'top' | 'bottom' | 'left' | 'right';

/** One broken rule, with the piece or door it is about (their index in the room), if one. */
export interface RoomProblem {
    message: string;
    piece?: number;
    door?: number;
}

/** A place's name as a key: lowercased, its spaces tidied. The same as the stage's key, so a Place's key matches. */
export function placeKey(text: string): string {
    return text.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** The edge a door sits on, from its shape and tile; null when it is on none. */
export function doorSide(door: Pick<RoomDoor, 'col' | 'row' | 'w' | 'h'>): RoomSide | null {
    if (door.w === 2 && door.h === 1) {
        if (door.row === 0) return 'top';
        if (door.row === ROOM_ROWS - 1) return 'bottom';
    }
    if (door.w === 1 && door.h === 2) {
        if (door.col === 0) return 'left';
        if (door.col === ROOM_COLS - 1) return 'right';
    }
    return null;
}

/** The tile just inside each tile of a door, which stays empty. */
export function doorstepTiles(door: RoomDoor): Array<[number, number]> {
    const side = doorSide(door);
    if (side === 'top') return [[door.col, 1], [door.col + 1, 1]];
    if (side === 'bottom') return [[door.col, ROOM_ROWS - 2], [door.col + 1, ROOM_ROWS - 2]];
    if (side === 'left') return [[1, door.row], [1, door.row + 1]];
    if (side === 'right') return [[ROOM_COLS - 2, door.row], [ROOM_COLS - 2, door.row + 1]];
    return [];
}

function tilesOf(box: { col: number; row: number; w: number; h: number }): Array<[number, number]> {
    const tiles: Array<[number, number]> = [];
    for (let col = box.col; col < box.col + box.w; col++) for (let row = box.row; row < box.row + box.h; row++) tiles.push([col, row]);
    return tiles;
}

const inside = (col: number, row: number) => col >= 0 && col < ROOM_COLS && row >= 0 && row < ROOM_ROWS;
const isCorner = (col: number, row: number) => (col === 0 || col === ROOM_COLS - 1) && (row === 0 || row === ROOM_ROWS - 1);
const at = (col: number, row: number) => `${col},${row}`;

/**
 * Every rule of a room's shape (2b brief, section 4, rules 3 to 8) that `room` breaks: pieces from
 * the set at their size, inside the room, never on each other, a door or a doorstep; doors 2x1 on
 * the top or bottom edge or 1x2 on the left or right, never in a corner, at most 4 on an edge with a
 * free tile between two; at most 30 pieces and 8 doors; at least 60% of the tiles free, all of them
 * connected. Which Place a door goes to is the caller's to check. Empty when it keeps them all.
 */
export function roomProblems(room: PlaceRoom): RoomProblem[] {
    const problems: RoomProblem[] = [];
    if (room.pieces.length > ROOM_MAX_PIECES) problems.push({ message: `A room has at most ${ROOM_MAX_PIECES} pieces; this one has ${room.pieces.length}.` });
    if (room.doors.length > ROOM_MAX_DOORS) problems.push({ message: `A room has at most ${ROOM_MAX_DOORS} doors; this one has ${room.doors.length}.` });

    // What stands on each tile: a door, or the first piece there.
    const doorAt = new Map<string, number>();
    const doorsBySide = new Map<RoomSide, number[]>();
    room.doors.forEach((door, index) => {
        const side = doorSide(door);
        if (side === null) {
            const shaped = (door.w === 2 && door.h === 1) || (door.w === 1 && door.h === 2);
            problems.push({
                door: index,
                message: shaped
                    ? `The door at ${at(door.col, door.row)} is not on an edge: a 2x1 door goes on row 0 or 17, a 1x2 door on column 0 or 14.`
                    : `The door at ${at(door.col, door.row)} is ${door.w}x${door.h}: a door is 2x1 on the top or bottom edge, or 1x2 on the left or right edge.`,
            });
            return;
        }
        const tiles = tilesOf(door);
        if (tiles.some(([col, row]) => !inside(col, row))) {
            problems.push({ door: index, message: `The door at ${at(door.col, door.row)} runs out of the room.` });
            return;
        }
        if (tiles.some(([col, row]) => isCorner(col, row))) {
            problems.push({ door: index, message: `The door at ${at(door.col, door.row)} is in a corner; corner tiles take no door.` });
            return;
        }
        doorsBySide.set(side, [...(doorsBySide.get(side) ?? []), index]);
        for (const [col, row] of tiles) {
            if (doorAt.has(at(col, row))) problems.push({ door: index, message: `The door at ${at(door.col, door.row)} overlaps another door.` });
            else doorAt.set(at(col, row), index);
        }
    });
    for (const [side, indexes] of doorsBySide) {
        if (indexes.length > ROOM_MAX_DOORS_PER_SIDE) problems.push({ message: `The ${side} edge has ${indexes.length} doors; an edge has at most ${ROOM_MAX_DOORS_PER_SIDE}.` });
        const along = (index: number) => (side === 'top' || side === 'bottom' ? room.doors[index].col : room.doors[index].row);
        const sorted = [...indexes].sort((a, b) => along(a) - along(b));
        for (let i = 1; i < sorted.length; i++) {
            const gap = along(sorted[i]) - along(sorted[i - 1]) - 2;
            if (gap === 0) problems.push({ door: sorted[i], message: `The door at ${at(room.doors[sorted[i]].col, room.doors[sorted[i]].row)} touches the door before it; leave a free tile between two doors.` });
        }
    }

    const doorsteps = new Set<string>();
    for (const door of room.doors) if (doorSide(door) !== null) for (const [col, row] of doorstepTiles(door)) doorsteps.add(at(col, row));

    const pieceAt = new Map<string, number>();
    const blocked = new Set<string>();
    room.pieces.forEach((piece, index) => {
        const kind = ROOM_PIECES[piece.piece];
        if (!kind) {
            problems.push({ piece: index, message: `"${piece.piece}" is not a piece of the set.` });
            return;
        }
        if (kind.w !== piece.w || kind.h !== piece.h) {
            problems.push({ piece: index, message: `A ${piece.piece} is ${kind.w}x${kind.h}, not ${piece.w}x${piece.h}.` });
            return;
        }
        const tiles = tilesOf(piece);
        if (tiles.some(([col, row]) => !inside(col, row))) {
            problems.push({ piece: index, message: `The ${piece.piece} at ${at(piece.col, piece.row)} runs out of the room (columns 0 to 14, rows 0 to 17).` });
            return;
        }
        const hit = (reason: string) => problems.push({ piece: index, message: `The ${piece.piece} at ${at(piece.col, piece.row)} ${reason}.` });
        const onOther = tiles.map(([col, row]) => pieceAt.get(at(col, row))).find((other) => other !== undefined);
        if (onOther !== undefined) hit(`overlaps the ${room.pieces[onOther].piece} at ${at(room.pieces[onOther].col, room.pieces[onOther].row)}`);
        else if (tiles.some(([col, row]) => doorAt.has(at(col, row)))) hit('covers a door');
        else if (tiles.some(([col, row]) => doorsteps.has(at(col, row)))) hit("stands on a door's doorstep, which stays empty");
        for (const [col, row] of tiles) {
            if (!pieceAt.has(at(col, row))) pieceAt.set(at(col, row), index);
            if (!kind.walkable) blocked.add(at(col, row));
        }
    });

    // Free: no blocking piece and no door. Walkable pieces are free.
    const free = new Set<string>();
    for (let col = 0; col < ROOM_COLS; col++) for (let row = 0; row < ROOM_ROWS; row++) if (!blocked.has(at(col, row)) && !doorAt.has(at(col, row))) free.add(at(col, row));
    const minFree = Math.max(Math.ceil(ROOM_TILES * ROOM_MIN_FREE_SHARE), ROOM_MIN_FREE_TILES);
    if (free.size < minFree) problems.push({ message: `Only ${free.size} of the ${ROOM_TILES} tiles are free; keep at least ${minFree} (60%) free.` });
    // The free tiles in groups that touch; all but the biggest group are cut off.
    const groups: Set<string>[] = [];
    const grouped = new Set<string>();
    for (const start of free) {
        if (grouped.has(start)) continue;
        const group = new Set<string>([start]);
        grouped.add(start);
        const queue = [start];
        while (queue.length > 0) {
            const [col, row] = queue.shift()!.split(',').map(Number);
            for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const next = at(col + dc, row + dr);
                if (free.has(next) && !grouped.has(next)) {
                    grouped.add(next);
                    group.add(next);
                    queue.push(next);
                }
            }
        }
        groups.push(group);
    }
    if (groups.length > 1) {
        const biggest = groups.reduce((best, group) => (group.size > best.size ? group : best));
        const cut = [...free].filter((tile) => !biggest.has(tile));
        problems.push({ message: `${cut.length} free tile${cut.length === 1 ? '' : 's'} can't be reached from the rest (first at ${cut[0]}); every free tile and doorstep must connect.` });
    }
    return problems;
}

/** One `# Map` line: a Place, where it sits and the Places it connects to. */
export interface MapEntry {
    name: string;
    x: number | null;
    y: number | null;
    connects: string[];
    line: number;
}

/** A Story Place, as the import matches the text against it. */
export interface RoomsTextPlace {
    id: number;
    name: string;
    x: number | null;
    y: number | null;
}

export interface RoomsTextError {
    /** The Place the block is for, or `# Map` / `# Rooms` for a line outside any block. */
    place: string;
    /** 1-based line in the text. */
    line: number;
    message: string;
}

export interface ParsedRoom {
    placeId: number;
    place: string;
    line: number;
    room: PlaceRoom;
}

export interface RoomsTextResult {
    rooms: ParsedRoom[];
    errors: RoomsTextError[];
}

/** The lines of a top-level section (`# Map`, `# Rooms`), with their 1-based numbers; null without it. */
function section(lines: string[], title: string): Array<{ text: string; line: number }> | null {
    const start = lines.findIndex((text) => new RegExp(`^#\\s+${title}\\b`).test(text));
    if (start < 0) return null;
    const out: Array<{ text: string; line: number }> = [];
    for (let i = start + 1; i < lines.length; i++) {
        if (/^#\s/.test(lines[i])) break;
        out.push({ text: lines[i], line: i + 1 });
    }
    return out;
}

/** The `# Map` section's Place lines: `- <name>: x N, y N, floor F; connects to A, B`. */
export function parseMapSection(text: string): { entries: MapEntry[]; errors: RoomsTextError[] } {
    const lines = section(text.split(/\r?\n/), 'Map');
    const entries: MapEntry[] = [];
    const errors: RoomsTextError[] = [];
    for (const { text: raw, line } of lines ?? []) {
        if (!raw.startsWith('- ')) continue;
        const match = /^-\s+(.+?):\s*(.*)$/.exec(raw.trim());
        if (!match) {
            errors.push({ place: '# Map', line, message: `Can't read this # Map line: "${raw.trim()}".` });
            continue;
        }
        const [, name, rest] = match;
        const [about, ...links] = rest.split(';');
        const connects = links.join(';').trim().replace(/^connects to\s+/i, '');
        const x = /\bx\s+(\d+)/.exec(about)?.[1];
        const y = /\by\s+(\d+)/.exec(about)?.[1];
        entries.push({
            name: name.trim(),
            x: x !== undefined && y !== undefined ? Number(x) : null,
            y: x !== undefined && y !== undefined ? Number(y) : null,
            connects: connects === '' ? [] : connects.split(',').map((one) => one.trim()).filter((one) => one !== ''),
            line,
        });
    }
    return { entries, errors };
}

/** Which edge a door to a neighbour goes on (rule 2): the Map's dx scaled by 4.8 and dy by 6, the bigger one wins. */
export function expectedSide(from: { x: number; y: number }, to: { x: number; y: number }): RoomSide {
    const dx = (to.x - from.x) * 4.8;
    const dy = (to.y - from.y) * 6;
    if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? 'top' : 'bottom';
    return dx < 0 ? 'left' : 'right';
}

/**
 * Reads the `# Rooms` section of a story.md against its `# Map` section and the Story's Places
 * (2b brief, section 4): every block a Place, every line a piece or a door, and rules 1 to 8. A
 * Place's position is its Story x,y, else its `# Map` x,y; a door with no position on either side
 * is not checked for its edge or order. Rooms with any error are left out of `rooms`.
 */
export function parseRoomsText(text: string, places: readonly RoomsTextPlace[]): RoomsTextResult {
    const lines = text.split(/\r?\n/);
    const errors: RoomsTextError[] = [];
    const rooms: ParsedRoom[] = [];
    const byKey = new Map(places.map((place) => [placeKey(place.name), place]));
    const map = parseMapSection(text);
    errors.push(...map.errors);
    const mapByKey = new Map(map.entries.map((entry) => [placeKey(entry.name), entry]));
    const positionOf = (place: RoomsTextPlace): { x: number; y: number } | null => {
        if (place.x !== null && place.y !== null) return { x: place.x, y: place.y };
        const entry = mapByKey.get(placeKey(place.name));
        return entry && entry.x !== null && entry.y !== null ? { x: entry.x, y: entry.y } : null;
    };

    const body = section(lines, 'Rooms');
    if (body === null) return { rooms, errors: [...errors, { place: '# Rooms', line: 1, message: 'There is no # Rooms section.' }] };

    interface Block {
        title: string;
        line: number;
        items: Array<{ text: string; line: number }>;
    }
    const blocks: Block[] = [];
    for (const entry of body) {
        const title = /^##\s+(.+?)\s*$/.exec(entry.text);
        if (title) {
            blocks.push({ title: title[1], line: entry.line, items: [] });
            continue;
        }
        if (entry.text.trim() === '') continue;
        // The words before the first block (the grid note) are for Mio; inside a block every line counts.
        if (blocks.length > 0) blocks.at(-1)!.items.push(entry);
    }

    const seen = new Set<string>();
    for (const block of blocks) {
        const fail = (line: number, message: string) => errors.push({ place: block.title, line, message });
        const before = errors.length;
        const place = byKey.get(placeKey(block.title));
        if (!place) {
            fail(block.line, `"${block.title}" is not one of the Story's Places.`);
            continue;
        }
        if (seen.has(place.name)) {
            fail(block.line, `"${place.name}" has a second block; one block per Place.`);
            continue;
        }
        seen.add(place.name);

        const room: PlaceRoom = { pieces: [], doors: [] };
        const pieceLines: number[] = [];
        const doorLines: number[] = [];
        const doorNames: string[] = [];
        for (const item of block.items) {
            const line = item.text.trim();
            const piece = /^-\s+piece:\s+([a-z-]+)\s+(\d+),(\d+)\s+(\d+)x(\d+)$/.exec(line);
            const door = /^-\s+door:\s+(\d+),(\d+)\s+(\d+)x(\d+)\s+->\s+(.+)$/.exec(line);
            if (piece) {
                const [, name, col, row, w, h] = piece;
                if (!ROOM_PIECES[name]) {
                    fail(item.line, `"${name}" is not a piece of the set.`);
                    continue;
                }
                room.pieces.push({ piece: name, col: Number(col), row: Number(row), w: Number(w), h: Number(h) });
                pieceLines.push(item.line);
            } else if (door) {
                const [, col, row, w, h, toName] = door;
                const to = byKey.get(placeKey(toName));
                if (!to) {
                    fail(item.line, `The door goes to "${toName.trim()}", which is not one of the Story's Places.`);
                    continue;
                }
                if (to.id === place.id) {
                    fail(item.line, 'A door never leads back into its own room.');
                    continue;
                }
                room.doors.push({ col: Number(col), row: Number(row), w: Number(w), h: Number(h), toPlaceId: to.id });
                doorLines.push(item.line);
                doorNames.push(to.name);
            } else {
                fail(item.line, `Only "- piece: <name> <col>,<row> <w>x<h>" and "- door: <col>,<row> <w>x<h> -> <Place>" lines go in a room: "${line}".`);
            }
        }

        for (const problem of roomProblems(room)) {
            const line = problem.piece !== undefined ? pieceLines[problem.piece] : problem.door !== undefined ? doorLines[problem.door] : block.line;
            fail(line, problem.message);
        }

        // Rule 1: one door per link in # Map, and no door to a Place it does not link to.
        const links = mapByKey.get(placeKey(place.name))?.connects ?? [];
        const linkKeys = new Set(links.map(placeKey));
        const doorCount = new Map<string, number>();
        doorNames.forEach((name, index) => {
            const key = placeKey(name);
            doorCount.set(key, (doorCount.get(key) ?? 0) + 1);
            if (!linkKeys.has(key)) fail(doorLines[index], `The door to ${name} goes to a Place that ${place.name} does not connect to in # Map.`);
            else if (doorCount.get(key) === 2) fail(doorLines[index], `A second door to ${name}; each link has exactly one door.`);
        });
        for (const link of links) if (!doorCount.has(placeKey(link))) fail(block.line, `No door to ${link}, which ${place.name} connects to in # Map.`);

        // Rules 2 and 3: the edge each door is on, and their order along it.
        const here = positionOf(place);
        const sides = new Map<RoomSide, Array<{ index: number; along: number }>>();
        room.doors.forEach((door, index) => {
            const side = doorSide(door);
            const to = byKey.get(placeKey(doorNames[index]))!;
            const there = positionOf(to);
            if (side === null || here === null || there === null) return;
            const want = expectedSide(here, there);
            if (want !== side) fail(doorLines[index], `The door to ${to.name} is on the ${side} edge; by the Map it goes on the ${want} edge.`);
            sides.set(side, [...(sides.get(side) ?? []), { index, along: side === 'top' || side === 'bottom' ? there.x : there.y }]);
        });
        for (const [side, doors] of sides) {
            const byTile = [...doors].sort((a, b) => {
                const one = room.doors[a.index];
                const two = room.doors[b.index];
                return side === 'top' || side === 'bottom' ? one.col - two.col : one.row - two.row;
            });
            for (let i = 1; i < byTile.length; i++) {
                if (byTile[i].along < byTile[i - 1].along) {
                    fail(doorLines[byTile[i].index], `The doors on the ${side} edge are not in the order of their Places ${side === 'top' || side === 'bottom' ? 'from left to right' : 'from top to bottom'} on the Map.`);
                    break;
                }
            }
        }

        if (errors.length === before) rooms.push({ placeId: place.id, place: place.name, line: block.line, room });
    }
    return { rooms, errors: errors.sort((a, b) => a.line - b.line) };
}

/** The errors as the import prints them: one per line, the Place and the line first. */
export function formatRoomsErrors(errors: readonly RoomsTextError[]): string {
    return errors.map((error) => `${error.place}, line ${error.line}: ${error.message}`).join('\n');
}
