import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { StoryMapTerrainEntity } from './map-terrain.entities.js';

/** Reads and writes a Story's Terrain row. Knows nothing of Accounts or the Terrain rules. */
@Injectable()
export class MapTerrainModelService {
    constructor(@InjectRepository(StoryMapTerrainEntity) private readonly terrains: Repository<StoryMapTerrainEntity>) {}

    /** The Story's saved Terrain, or null when none is saved. Never writes. */
    findByStory(storyId: number): Promise<StoryMapTerrainEntity | null> {
        return this.terrains.findOneBy({ storyId });
    }

    /** Stores the grid as the Story's Terrain, replacing any saved one, in one statement. */
    async save(storyId: number, grid: readonly string[]): Promise<StoryMapTerrainEntity> {
        const rows: Array<{ id: number; story_id: number; grid: string[]; created_at: Date; updated_at: Date }> = await this.terrains.query(
            `INSERT INTO "story_map_terrain" ("story_id", "grid") VALUES ($1, $2::jsonb)
             ON CONFLICT ("story_id") DO UPDATE SET "grid" = EXCLUDED."grid", "updated_at" = now()
             RETURNING "id", "story_id", "grid", "created_at", "updated_at"`,
            [storyId, JSON.stringify(grid)],
        );
        const [row] = rows;
        return this.terrains.create({ id: row.id, storyId: row.story_id, grid: row.grid, createdAt: row.created_at, updatedAt: row.updated_at });
    }
}
