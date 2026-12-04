import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hide Characters you haven't met (.scratch/hide-characters-not-met/spec.md): whether a Chat shows
 * only the Characters met so far. Chats that exist already keep showing the whole cast; new Chats
 * hide the unmet.
 */
export class HideUnmet1764630000000 implements MigrationInterface {
    name = 'HideUnmet1764630000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "chat" ADD "hide_unmet" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "chat" ALTER COLUMN "hide_unmet" SET DEFAULT true`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "chat" DROP COLUMN "hide_unmet"`);
    }
}
