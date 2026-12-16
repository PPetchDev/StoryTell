import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * A Story's Terrain: the ground of its Map, one row per Story (World-Map-Slice M3). The grid is 25
 * strings of 20 letters from g, w, r, checked by terrain-rules.ts before it is stored. A Story with
 * no row has an all-Grass Terrain. Goes with the Story.
 */
@Entity('story_map_terrain')
export class StoryMapTerrainEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ name: 'story_id', type: 'integer', unique: true })
    storyId: number;

    /** Rows top to bottom (y 0 to 24), each 20 letters left to right (x 0 to 19). */
    @Column({ type: 'jsonb' })
    grid: string[];

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt: Date;
}
