import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Settings: the Alibaba Snapshot model is Qwen Image 3 Pro now, not Wan 2.7 (.scratch/alibaba-snapshots/spec.md),
 * so a saved Wan choice moves to it. Snapshots already drawn keep the model that drew them.
 */
export class QwenImageOnAlibaba1764680000000 implements MigrationInterface {
    name = 'QwenImageOnAlibaba1764680000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`UPDATE "settings" SET "image_model" = 'qwen-image-3.0-pro' WHERE "image_model" = 'wan2.7-image'`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`UPDATE "settings" SET "image_model" = 'wan2.7-image' WHERE "image_model" = 'qwen-image-3.0-pro'`);
    }
}
