import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A revision on each Message, bumped whenever a reply is taken back or replaced, so a late
 * background result (the Bond stretch look) can check and write in one transaction and drop
 * itself when its reply was regenerated, edited, switched to another version or rolled back.
 */
export class MessageRevision1764790000000 implements MigrationInterface {
    name = 'MessageRevision1764790000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "message" ADD "state_revision" integer NOT NULL DEFAULT 0`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "message" DROP COLUMN "state_revision"`);
    }
}
