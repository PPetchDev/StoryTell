import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Wardrobe References (.scratch/outfit-references/spec.md): a Character's Wardrobes, at most four, each
 * with a name, the words for the clothing, and a picture drawn from the Reference image with the words
 * it was drawn from (null until drawn). Unique per Character by position (deferred, so a reorder can
 * swap positions inside one transaction) and by lower-cased name. Goes with its Character.
 */
export class CharacterWardrobes1764670000000 implements MigrationInterface {
    name = 'CharacterWardrobes1764670000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "character_wardrobe" (
                "id" SERIAL PRIMARY KEY,
                "character_id" integer NOT NULL REFERENCES "character"("id") ON DELETE CASCADE,
                "position" smallint NOT NULL CONSTRAINT "chk_character_wardrobe_position" CHECK ("position" BETWEEN 0 AND 3),
                "name" text NOT NULL,
                "words" text NOT NULL DEFAULT '',
                "image_path" text,
                "drawn_from_words" text,
                CONSTRAINT "uq_character_wardrobe_position" UNIQUE ("character_id", "position") DEFERRABLE INITIALLY DEFERRED
            )
        `);
        await queryRunner.query(`CREATE INDEX "idx_character_wardrobe_character" ON "character_wardrobe" ("character_id")`);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_character_wardrobe_name" ON "character_wardrobe" ("character_id", lower("name"))`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "character_wardrobe"`);
    }
}
