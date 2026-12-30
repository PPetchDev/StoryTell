import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A Story's painted World Map (.scratch/world-map/spec.md): its key, and which Place of the Story each
 * spot on it is, `{ "valcrest": 46 }`. One row per Story, gone with the Story; no row, no painted map.
 * A Place that is gone is left out when it is read, so its id needs no reference here.
 */
export class PaintedMap1764870000000 implements MigrationInterface {
    name = 'PaintedMap1764870000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            `CREATE TABLE "story_painted_map" (
                "story_id" integer NOT NULL REFERENCES "story"("id") ON DELETE CASCADE,
                "key" text NOT NULL,
                "places" jsonb NOT NULL,
                CONSTRAINT "pk_story_painted_map" PRIMARY KEY ("story_id"),
                CONSTRAINT "chk_story_painted_map_places" CHECK (jsonb_typeof("places") = 'object')
            )`,
        );
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "story_painted_map"`);
    }
}
