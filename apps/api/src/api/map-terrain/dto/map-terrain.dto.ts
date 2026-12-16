import { ApiProperty } from '@nestjs/swagger';
import { Allow } from 'class-validator';

import type { MapTerrainView } from '../../../manager/map-terrain/map-terrain.service.js';
import { TERRAIN_COLS, TERRAIN_ROWS } from '../../../model/stage/terrain-rules.js';

const GRID_DESCRIPTION =
    `${TERRAIN_ROWS} strings (rows, top to bottom) of ${TERRAIN_COLS} letters (cells, left to right): g Grass, w Water, r Road. ` +
    'Forest (f) is not enabled. Two different non-Grass terrains may not share a 2 x 2 block (the Grass Buffer).';

export class SaveMapTerrainRequestBodyDTO {
    // Checked whole by terrain-rules.ts in the manager, so every bad grid gets the same Terrain
    // error codes; @Allow keeps the key through the whitelist without coercing it.
    @ApiProperty({ type: [String], minItems: TERRAIN_ROWS, maxItems: TERRAIN_ROWS, description: GRID_DESCRIPTION })
    @Allow()
    grid: unknown;
}

export class MapTerrainResponseBodyDTO implements MapTerrainView {
    @ApiProperty()
    storyId: number;

    @ApiProperty({ type: [String], minItems: TERRAIN_ROWS, maxItems: TERRAIN_ROWS, description: `${GRID_DESCRIPTION} All Grass when nothing is saved.` })
    grid: string[];

    @ApiProperty({ description: 'False when no Terrain is saved for the Story yet: the grid is then all Grass.' })
    saved: boolean;

    @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'When it was last saved; null when saved is false.' })
    updatedAt: Date | null;
}
