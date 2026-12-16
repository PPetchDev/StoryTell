import { Injectable } from '@nestjs/common';

import { TerrainBufferError, TerrainNotEnabledError, TerrainShapeError } from '../../errors/map-terrain.errors.js';
import { StoryNotFoundError } from '../../errors/story.errors.js';
import { MapTerrainModelService } from '../../model/map-terrain/map-terrain.service.js';
import { StoryModelService } from '../../model/story/story.service.js';
import { TERRAIN_COLS, TERRAIN_ROWS, validateTerrain } from '../../model/stage/terrain-rules.js';

/** A Story's Terrain as the API answers it. */
export interface MapTerrainView {
    storyId: number;
    grid: string[];
    /** False: nothing saved, so the grid is all Grass. */
    saved: boolean;
    updatedAt: Date | null;
}

/** The Terrain of a Story with none saved. */
function allGrass(): string[] {
    return Array.from({ length: TERRAIN_ROWS }, () => 'g'.repeat(TERRAIN_COLS));
}

/**
 * A Story's Terrain, the ground of its Map (World-Map-Slice M3). Only the Story's Account sees or
 * saves it: another Account's Story is StoryNotFoundError. Saving checks the grid with
 * terrain-rules.ts as it is (Forest off, the Grass Buffer on) and stores it whole or not at all.
 * Never touches Places, Rooms or the Story itself.
 */
@Injectable()
export class MapTerrainManagerService {
    constructor(
        private readonly stories: StoryModelService,
        private readonly terrains: MapTerrainModelService,
    ) {}

    /** Read only: with nothing saved it answers all Grass and stores nothing. */
    async get(storyId: number): Promise<MapTerrainView> {
        await this.requireStory(storyId);
        const saved = await this.terrains.findByStory(storyId);
        if (!saved) return { storyId, grid: allGrass(), saved: false, updatedAt: null };
        return { storyId, grid: saved.grid, saved: true, updatedAt: saved.updatedAt };
    }

    /** 404 first, then the terrain-rules checks in their order; the first failure is the error. */
    async save(storyId: number, grid: unknown): Promise<MapTerrainView> {
        await this.requireStory(storyId);
        const checked = validateTerrain(grid);
        switch (checked.outcome) {
            case 'BAD_SHAPE':
                throw new TerrainShapeError(checked.reason);
            case 'NOT_ENABLED':
                throw new TerrainNotEnabledError(checked.cells);
            case 'BUFFER':
                throw new TerrainBufferError(checked.windows);
        }
        const stored = await this.terrains.save(storyId, checked.grid);
        return { storyId, grid: stored.grid, saved: true, updatedAt: stored.updatedAt };
    }

    private async requireStory(storyId: number): Promise<void> {
        if (!(await this.stories.exists(storyId))) throw new StoryNotFoundError();
    }
}
