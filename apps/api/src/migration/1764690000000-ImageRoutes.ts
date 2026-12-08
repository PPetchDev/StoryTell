import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Settings: each image slot's provider and model (.scratch/task-model-routes/spec.md). The Snapshot
 * model of before becomes Snapshot's route; Wardrobe keeps the Alibaba plan it drew on; the other
 * slots stay empty, "Same as Snapshot", which is how they drew before.
 */
export class ImageRoutes1764690000000 implements MigrationInterface {
    name = 'ImageRoutes1764690000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "settings" ADD "image_routes" jsonb NOT NULL DEFAULT '{}'`);
        await queryRunner.query(`
            UPDATE "settings" SET "image_routes" = jsonb_build_object(
                'snapshot', jsonb_build_object(
                    'provider', CASE WHEN "image_model" = 'qwen-image-3.0-pro' THEN 'alibaba' ELSE 'venice' END,
                    'model', "image_model"
                ),
                'expression', NULL,
                'place', NULL,
                'outfit_sprite', NULL,
                'wardrobe', jsonb_build_object('provider', 'alibaba', 'model', 'qwen-image-3.0-pro')
            )
        `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "settings" DROP COLUMN "image_routes"`);
    }
}
