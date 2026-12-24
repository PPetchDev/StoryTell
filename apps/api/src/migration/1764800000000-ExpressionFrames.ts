import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Frames on an Expression (.scratch/living-stage/spec.md): two small see-through patches (eyes and
 * the other mouth) laid over its cut-out, either one possibly missing, with the box they fill, as
 * JSON `{ eyesPath, mouthPath, box: { x, y, w, h } }`. Null until frames are uploaded.
 */
export class ExpressionFrames1764800000000 implements MigrationInterface {
    name = 'ExpressionFrames1764800000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "character_expression" ADD "frames" jsonb`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "character_expression" DROP COLUMN "frames"`);
    }
}
