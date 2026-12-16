import { AppError } from './app-error.js';
import type { TerrainBufferWindow, TerrainCell, TerrainShapeReason } from '../model/stage/terrain-rules.js';

const TERRAIN_NAMES: Record<string, string> = { w: 'Water', r: 'Road', f: 'Forest' };

/** A Terrain grid that is not 25 rows of 20 letters from g, w, r, f (terrain-rules BAD_SHAPE). Nothing changes. */
export class TerrainShapeError extends AppError {
    constructor(reason: TerrainShapeReason) {
        super(
            '422.003.176',
            reason === 'character'
                ? "That Terrain can't be saved: every cell must be g (Grass), w (Water) or r (Road)."
                : "That Terrain can't be saved: it must be 25 rows of 20 cells.",
        );
    }
}

/** A Terrain grid holding a terrain that is not enabled, so far only Forest (terrain-rules NOT_ENABLED). Nothing changes. */
export class TerrainNotEnabledError extends AppError {
    constructor(cells: readonly TerrainCell[]) {
        const names = [...new Set(cells.map((cell) => TERRAIN_NAMES[cell.terrain] ?? cell.terrain))].join(' and ');
        const where = cells.map((cell) => `column ${cell.x}, row ${cell.y}`).join('; ');
        super('422.003.177', `That Terrain can't be saved: ${names} is not available yet (${where}).`);
    }
}

/** A Terrain grid breaking the Grass Buffer: two different non-Grass terrains in one 2 x 2 block (terrain-rules BUFFER). Nothing changes. */
export class TerrainBufferError extends AppError {
    constructor(windows: readonly TerrainBufferWindow[]) {
        const where = windows.map((window) => `the 2 x 2 block from column ${window.x}, row ${window.y}`).join('; ');
        super('422.003.178', `That Terrain can't be saved: different terrains need Grass between them (${where}).`);
    }
}
