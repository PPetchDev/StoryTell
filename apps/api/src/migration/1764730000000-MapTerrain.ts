import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * World-Map-Slice M3: a Story's Terrain, the ground of its Map. One row per Story, gone with the
 * Story; the grid is 25 strings of 20 letters, checked by terrain-rules.ts before it is stored (the
 * CHECK only guards the row count). No row means all Grass, so nothing is back-filled.
 */
export class MapTerrain1764730000000 implements MigrationInterface {
    name = 'MapTerrain1764730000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            `CREATE TABLE "story_map_terrain" (
                "id" SERIAL NOT NULL,
                "story_id" integer NOT NULL REFERENCES "story"("id") ON DELETE CASCADE,
                "grid" jsonb NOT NULL,
                "created_at" timestamptz NOT NULL DEFAULT now(),
                "updated_at" timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT "pk_story_map_terrain" PRIMARY KEY ("id"),
                CONSTRAINT "uq_story_map_terrain_story" UNIQUE ("story_id"),
                CONSTRAINT "chk_story_map_terrain_grid" CHECK (jsonb_typeof("grid") = 'array' AND jsonb_array_length("grid") = 25)
            )`,
        );
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "story_map_terrain"`);
    }
}
