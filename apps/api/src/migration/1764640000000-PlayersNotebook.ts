import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * .scratch/players-notebook/spec.md: each Chat keeps the user's private notes, which no prompt
 * ever reads. Empty for every Chat to begin with.
 */
export class PlayersNotebook1764640000000 implements MigrationInterface {
    name = 'PlayersNotebook1764640000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "chat" ADD COLUMN "notebook" text NOT NULL DEFAULT ''`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "chat" DROP COLUMN "notebook"`);
    }
}
