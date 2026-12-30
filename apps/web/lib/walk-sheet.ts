import { CHARACTER_WALK_FRAMES, OWNER_FEET_Y } from './room-iso';

// Everybody's walking pictures for a painted Room: one lossless sheet a person, made by scripts/walk-sheets.mjs. A quarter
// of their size or less, and one file to ask for instead of 36. A way that is another one mirrored has no pictures here.

/** One picture on a sheet: its name in the drawing, where it lies, and where its feet are, all in its own px. */
export interface SheetPicture {
    name: string;
    x: number;
    y: number;
    width: number;
    height: number;
    foot: [number, number];
}

export interface WalkSheet {
    url: string;
    pictures: SheetPicture[];
}

/** A changed sheet needs the next number: a browser keeps /room/ for a year. */
const FILE = 'walk-sheet-2.webp';

type Canvas = Pick<SheetPicture, 'width' | 'height' | 'foot'>;
/** Everybody stands on the same canvas, soles on the same line. */
const STANDING: Canvas = { width: 128, height: 128, foot: [64, OWNER_FEET_Y * 2] };

/** A row for each way: standing first, then the steps. */
function row(look: string, face: string, y: number, cell: number, steps: number, walking: Canvas): SheetPicture[] {
    return [{ name: `${look}_stand_${face}`, x: 0, y, ...STANDING }, ...Array.from({ length: steps }, (_, frame) => ({ name: `${look}_walk_${face}_${frame}`, x: (frame + 1) * cell, y, ...walking }))];
}

const OWNER_CELL = 180;
/** How wide the owner's walking pictures are, and the line their feet are on, measured from the art so that the head stays where it was. */
const OWNER_WALKS: Array<[face: string, steps: number, canvas: Canvas]> = [
    ['s', 8, { width: 176, height: 176, foot: [87, 153] }],
    ['se', 8, { width: 180, height: 180, foot: [92, 153] }],
    ['e', 6, { width: 132, height: 180, foot: [68, 152] }],
    ['ne', 8, { width: 180, height: 180, foot: [92, 156] }],
    ['n', 8, { width: 176, height: 176, foot: [87, 152] }],
];

export const ownerSheet: WalkSheet = {
    url: `/room/owner/${FILE}`,
    pictures: [
        ...OWNER_WALKS.flatMap(([face, steps, canvas], i) => row('owner', face, i * OWNER_CELL, OWNER_CELL, steps, canvas)),
        // Standing south-west is a picture of its own, where the row of east has room.
        { name: 'owner_stand_sw', x: 8 * OWNER_CELL, y: 2 * OWNER_CELL, ...STANDING },
    ],
};

/** A Character has the four diagonals and the front. */
export const characterSheet = (sprite: string): WalkSheet => ({
    url: `/room/characters/${sprite}/${FILE}`,
    pictures: ['ne', 'nw', 'se', 'sw', 's'].flatMap((face, i) => row(sprite, face, i * STANDING.height, STANDING.width, CHARACTER_WALK_FRAMES, STANDING)),
});
