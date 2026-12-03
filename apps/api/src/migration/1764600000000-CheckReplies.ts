import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The Reply check (.scratch/characters-think-first/spec.md): the Chat's setting that checks each
 * reply before it is shown. On by default, for Chats already played too.
 */
export class CheckReplies1764600000000 implements MigrationInterface {
    name = 'CheckReplies1764600000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "chat" ADD "check_replies" boolean NOT NULL DEFAULT true`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "chat" DROP COLUMN "check_replies"`);
    }
}
