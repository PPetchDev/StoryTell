import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Introductions (.scratch/app-rework/spec.md, "The Story page: its words"): words for the player on a
 * Story and on a Character, which no prompt ever holds; empty means none.
 *
 * Undone, what was written in them is lost.
 */
export class Introductions1764820000000 implements MigrationInterface {
    name = 'Introductions1764820000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story" ADD COLUMN "introduction" text NOT NULL DEFAULT ''`);
        await queryRunner.query(`ALTER TABLE "character" ADD COLUMN "introduction" text NOT NULL DEFAULT ''`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "character" DROP COLUMN "introduction"`);
        await queryRunner.query(`ALTER TABLE "story" DROP COLUMN "introduction"`);
    }
}
