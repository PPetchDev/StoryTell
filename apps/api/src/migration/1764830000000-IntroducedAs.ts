import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Introduced as (.scratch/app-rework/issues/06-introduced-as.md): the name a Character has on the Story
 * page, which no prompt ever holds; empty means the card's own name.
 *
 * Undone, what was written in it is lost.
 */
export class IntroducedAs1764830000000 implements MigrationInterface {
    name = 'IntroducedAs1764830000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "character" ADD COLUMN "introduced_as" text NOT NULL DEFAULT ''`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "character" DROP COLUMN "introduced_as"`);
    }
}
