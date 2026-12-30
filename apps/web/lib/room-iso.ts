// The Room's isometric drawing numbers (brief 2026-12-21-room-isometric-brief, section 1; owner-approved
// direction A). The locked Room sizes stay where they are (COLS, ROWS, TILE, ROOM_W, ROOM_H in room-walk.ts):
// this module adds the iso world beside them, and never edits them. Pure maths only: no React and no clock,
// so the walking logic in room-walk.ts keeps working on the same 15 x 18 grid.

import { COLS, Dir, doorSide, inRoom, isWalkable, PIECE_SIZE, ROWS, RoomDoor, RoomPiece, Tile } from './room-walk';

/** One diamond of the Floor: 48 wide, 24 high (the 2:1 iso ratio). */
export const ISO_W = 48;
export const ISO_H = 24;
/** Headroom above the top corner for the back walls and the tall pieces. */
export const ISO_HEAD = 48;
/** The whole iso world: every diamond's reach, plus the headroom. */
export const ISO_WORLD_W = ((COLS + ROWS) * ISO_W) / 2;
export const ISO_WORLD_H = ((COLS + ROWS) * ISO_H) / 2 + ISO_HEAD;
/** Where cell (0,0)'s diamond starts: its top corner. */
export const ISO_ORIGIN_X = (ROWS * ISO_W) / 2;
export const ISO_ORIGIN_Y = ISO_HEAD;
/** The back walls rise this far above the Floor's far edges. */
export const ISO_WALL_H = 28;
/** Piece heights: one tile high (a bed, a chest, a table) and two (a bookcase, a tree, a tent). Never taller. */
export const ISO_LOW = 24;
export const ISO_TALL = 48;
/** The owner's sprite, drawn at an exact half scale (brief section 6). */
export const ISO_SPRITE = 64;

/** The pieces that stand two tiles high; every other piece is one. */
export const TALL_PIECES: ReadonlySet<string> = new Set(['bookcase', 'wardrobe', 'shelf', 'hearth', 'tree', 'tent', 'statue', 'throne', 'fountain', 'well', 'pillar']);
export const pieceHeight = (piece: string): number => (TALL_PIECES.has(piece) ? ISO_TALL : ISO_LOW);

/**
 * Whether a stored instance has its footprint swapped from the central size (a rotated table), so its
 * one sprite draws mirrored (furniture addendum, section 2). Square footprints never mirror.
 */
export function mirroredInstance(piece: RoomPiece): boolean {
    const size = PIECE_SIZE[piece.piece];
    return size !== undefined && size[0] !== size[1] && piece.w === size[1] && piece.h === size[0];
}

/** A cell's diamond, by its top corner: x runs right with the column, left with the row. */
export const isoTop = (col: number, row: number) => ({ x: (col - row) * (ISO_W / 2) + ISO_ORIGIN_X, y: (col + row) * (ISO_H / 2) + ISO_ORIGIN_Y });

/** The centre of a cell's diamond: where feet stand. */
export const isoCentre = (tile: Tile) => {
    const top = isoTop(tile.col, tile.row);
    return { x: top.x, y: top.y + ISO_H / 2 };
};

/** The cell under a point of the world, or null when the point is off the Floor (no walk). */
export const isoCellAt = (x: number, y: number): Tile | null => {
    const dx = x - ISO_ORIGIN_X;
    const dy = y - ISO_ORIGIN_Y;
    const col = Math.floor((dy / (ISO_H / 2) + dx / (ISO_W / 2)) / 2);
    const row = Math.floor((dy / (ISO_H / 2) - dx / (ISO_W / 2)) / 2);
    return inRoom({ col, row }) ? { col, row } : null;
};

/** A tap on the screen, by the Floor's rectangle (which moves when the window pans). */
export const isoTap = (clientX: number, clientY: number, rect: { left: number; top: number }): Tile | null => isoCellAt(clientX - rect.left, clientY - rect.top);

/** A door in a back wall by its opening: a point of the world on it, or at most `slack` px beside or above it. A mat at a near edge is Floor, so never here. */
export function isoDoorAt<T extends Pick<RoomDoor, 'col' | 'row' | 'w' | 'h'>>(x: number, y: number, doors: readonly T[], slack = 0): T | null {
    for (const door of doors) {
        const side = doorSide(door);
        if (side !== 'top' && side !== 'left') continue;
        const from = side === 'top' ? isoTop(door.col, 0) : isoTop(0, door.row);
        const to = side === 'top' ? isoTop(door.col + door.w, 0) : isoTop(0, door.row + door.h);
        const along = (x - from.x) / (to.x - from.x);
        const past = slack / Math.abs(to.x - from.x);
        const foot = from.y + (to.y - from.y) * along;
        if (along >= -past && along <= 1 + past && y <= foot && y >= foot - ISO_WALL_H - slack) return door;
    }
    return null;
}

/** A drawn box's corners: its footprint diamond (T top, R right, B bottom, L left) and its screen rectangle. */
export function isoBox(box: { col: number; row: number; w?: number; h?: number }, height = 0) {
    const w = box.w ?? 1;
    const h = box.h ?? 1;
    const far = isoTop(box.col + w - 1, box.row + h - 1);
    const T = isoTop(box.col, box.row);
    const R = { x: isoTop(box.col + w - 1, box.row).x + ISO_W / 2, y: isoTop(box.col + w - 1, box.row).y + ISO_H / 2 };
    const B = { x: far.x, y: far.y + ISO_H };
    const L = { x: isoTop(box.col, box.row + h - 1).x - ISO_W / 2, y: isoTop(box.col, box.row + h - 1).y + ISO_H / 2 };
    return { T, R, B, L, rect: { left: L.x, right: R.x, top: T.y - height, bottom: B.y } };
}

/** The draw order key: the far-front cell's col + row. What is nearer the front (higher) draws last, on top. */
export const isoDepth = (box: { col: number; row: number; w?: number; h?: number }): number => box.col + (box.w ?? 1) - 1 + box.row + (box.h ?? 1) - 1;

export type IsoKind = 'piece' | 'character' | 'owner';
/** On a depth tie, pieces draw under Characters, and the owner draws last of all. */
export const ISO_KIND_ORDER: Record<IsoKind, number> = { piece: 0, character: 1, owner: 2 };

export interface IsoDrawable {
    kind: IsoKind;
    box: { col: number; row: number; w?: number; h?: number };
}

/** Low depth draws first. On a tie: pieces, then Characters, then the owner. */
export function isoDrawOrder<T extends IsoDrawable>(a: T, b: T): number {
    const depth = isoDepth(a.box) - isoDepth(b.box);
    return depth !== 0 ? depth : ISO_KIND_ORDER[a.kind] - ISO_KIND_ORDER[b.kind];
}

/** Whether a piece in front covers the owner's sprite, so the 50% ghost must show (brief section 2). */
export function ownerHidden(owner: Tile, pieces: readonly RoomPiece[]): boolean {
    const feet = { x: isoCentre(owner).x, y: isoCentre(owner).y + 2 };
    const sprite = { left: feet.x - ISO_SPRITE / 2, top: feet.y - ISO_SPRITE, right: feet.x + ISO_SPRITE / 2, bottom: feet.y };
    for (const piece of pieces) {
        if (isWalkable(piece.piece)) continue;
        if (isoDepth(piece) <= isoDepth(owner)) continue;
        const { rect } = isoBox(piece, pieceHeight(piece.piece));
        if (rect.left < sprite.right && rect.right > sprite.left && rect.top < sprite.bottom && rect.bottom > sprite.top) return true;
    }
    return false;
}

/** The owner's sprite: one set of art directions, picked by the single MODE below (brief section 6). */
export const OWNER_SPRITE_MODE = 8;
const SPRITE_DIR_8: Record<Dir, string> = { up: 'north-east', right: 'south-east', down: 'south-west', left: 'north-west' };
const SPRITE_DIR_4: Record<Dir, string> = { up: 'north', right: 'east', down: 'south', left: 'west' };
export function ownerSpriteDir(dir: Dir, mode: number): string {
    return (mode === 8 ? SPRITE_DIR_8 : SPRITE_DIR_4)[dir];
}

/**
 * The owner's feet, measured once from the art (brief section 6): the lowest opaque row of an idle frame
 * (row 125 of the 128 canvas, every direction the same) and of the first walk frame. In drawn pixels,
 * from the top of the image to the feet point.
 */
export const OWNER_FEET_Y = 63;
/** Walk canvases are wider than 128: 176 (south-east, drawn 88) and 180 (north-east / north-west, drawn 90). */
export const WALK_CANVAS: Record<string, { drawn: number; feetY: number; mirror?: boolean }> = {
    'south-east': { drawn: 88, feetY: 75 },
    'north-east': { drawn: 90, feetY: 76 },
    'north-west': { drawn: 90, feetY: 76 },
};
/** South-west walks with the south-east frames mirrored; its idle is its own (NOTES.md). */
export const mirroredWalkDir = (spriteDir: string): string | null => (spriteDir === 'south-west' ? 'south-east' : null);

/**
 * The Characters that have their own sprite, by exact name: the folder in public/room/characters. Everyone else is
 * the letter badge. The next Character is one more line here and a folder with the same file names. The art stands
 * like the owner's idle: a 128 canvas drawn at half scale, soles on row 125 (OWNER_FEET_Y).
 */
const CHARACTER_SPRITES: ReadonlyMap<string, string> = new Map([
    ['Mother Liora Halvendel', 'liora'],
]);
export const characterSprite = (name: string): string | null => CHARACTER_SPRITES.get(name) ?? null;

export const CHARACTER_WALK_FRAMES = 8;
const CHARACTER_DIR: Record<Dir, string> = { up: 'ne', right: 'se', down: 'sw', left: 'nw' };
/** One picture of a Character's sprite: a walk frame, or the standing picture when frame is null. */
export const characterSpriteFile = (sprite: string, dir: Dir, frame: number | null): string =>
    `/room/characters/${sprite}/${frame === null ? `stand_${CHARACTER_DIR[dir]}` : `walk_${CHARACTER_DIR[dir]}_${frame}`}.png`;
/** Every picture of a Character's sprite, to load before the first is drawn. */
export const characterSpriteFiles = (sprite: string): string[] =>
    (Object.keys(CHARACTER_DIR) as Dir[]).flatMap((dir) => [null, ...Array(CHARACTER_WALK_FRAMES).keys()].map((frame) => characterSpriteFile(sprite, dir, frame)));
