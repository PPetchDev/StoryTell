import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hard limits (.scratch/hard-limits/spec.md): things the user forbids the Narrator to write, set
 * once for the Account and optionally for one Story. Account and Story state, not Chat state;
 * empty means none.
 */
export class HardLimits1764650000000 implements MigrationInterface {
    name = 'HardLimits1764650000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "app_user" ADD COLUMN "hard_limits" text NOT NULL DEFAULT ''`);
        await queryRunner.query(`ALTER TABLE "story" ADD COLUMN "hard_limits" text NOT NULL DEFAULT ''`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story" DROP COLUMN "hard_limits"`);
        await queryRunner.query(`ALTER TABLE "app_user" DROP COLUMN "hard_limits"`);
    }
}
