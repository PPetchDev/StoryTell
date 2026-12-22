import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Quiet Story Message state (.scratch/lives-of-their-own/issues/04-company-and-quiet.md): what the
 * Judge read in the user's line (`alone_wish`) and who was actually there (`present_character_ids`),
 * kept at the AI Message so rollback, Reset and Branch take the quiet state with the Messages.
 */
export class QuietMessage1764780000000 implements MigrationInterface {
    name = 'QuietMessage1764780000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "message" ADD "alone_wish" text`);
        await queryRunner.query(`ALTER TABLE "message" ADD "present_character_ids" jsonb`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "message" DROP COLUMN "present_character_ids"`);
        await queryRunner.query(`ALTER TABLE "message" DROP COLUMN "alone_wish"`);
    }
}
