import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Settings: where the play model is chosen from (.scratch/task-model-routes/spec.md, "Text"). Every
 * row keeps the built-in list it played from before; no NanoGPT model is chosen yet.
 */
export class PlayProvider1764700000000 implements MigrationInterface {
    name = 'PlayProvider1764700000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "settings" ADD "play_provider" text NOT NULL DEFAULT 'builtin'`);
        await queryRunner.query(`ALTER TABLE "settings" ADD "nanogpt_play_model" text`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "settings" DROP COLUMN "nanogpt_play_model"`);
        await queryRunner.query(`ALTER TABLE "settings" DROP COLUMN "play_provider"`);
    }
}
