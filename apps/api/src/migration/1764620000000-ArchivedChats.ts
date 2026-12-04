import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Archive a Chat (.scratch/archive-a-chat/spec.md): when a Chat was put away, null while it is not.
 * An archived Chat leaves the Chat list and the Continue row and sends no Reach-outs, with everything
 * in it kept.
 */
export class ArchivedChats1764620000000 implements MigrationInterface {
    name = 'ArchivedChats1764620000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "chat" ADD "archived_at" timestamptz`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "chat" DROP COLUMN "archived_at"`);
    }
}
