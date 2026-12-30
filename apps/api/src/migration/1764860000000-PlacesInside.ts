import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What a Chat is shown of a Story's Places (.scratch/world-map/spec.md): the bigger Place one lies
 * inside, or none, and whether it stays unseen until the Chat has been there. Every Place there is
 * keeps to today's: inside none, never hidden. Down forgets both.
 */
export class PlacesInside1764860000000 implements MigrationInterface {
    name = 'PlacesInside1764860000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story_place" ADD "inside_id" integer`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD "hidden_until_visited" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD CONSTRAINT "chk_story_place_not_inside_itself" CHECK ("inside_id" <> "id")`);
        // A bigger Place that is removed leaves what lay inside it as Places of their own.
        await queryRunner.query(`ALTER TABLE "story_place" ADD CONSTRAINT "fk_story_place_inside" FOREIGN KEY ("inside_id") REFERENCES "story_place" ("id") ON DELETE SET NULL`);
        await queryRunner.query(`CREATE INDEX "idx_story_place_inside" ON "story_place" ("inside_id")`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story_place" DROP COLUMN "hidden_until_visited"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP COLUMN "inside_id"`);
    }
}
