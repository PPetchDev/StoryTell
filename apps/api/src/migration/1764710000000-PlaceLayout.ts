import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Map, step 2a: where the author lays each Place on the Map (x and y from 0 to 100 on its 4:5
 * canvas, both or neither) and the floor of its room. Every Place starts with none: the Map lays
 * it out itself until the author places it.
 */
export class PlaceLayout1764710000000 implements MigrationInterface {
    name = 'PlaceLayout1764710000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story_place" ADD "x" integer`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD "y" integer`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD "floor" text`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD CONSTRAINT "chk_story_place_x" CHECK ("x" BETWEEN 0 AND 100)`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD CONSTRAINT "chk_story_place_y" CHECK ("y" BETWEEN 0 AND 100)`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD CONSTRAINT "chk_story_place_xy" CHECK (("x" IS NULL) = ("y" IS NULL))`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD CONSTRAINT "chk_story_place_floor" CHECK ("floor" IN ('wood', 'stone', 'grass', 'rug'))`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story_place" DROP CONSTRAINT "chk_story_place_floor"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP CONSTRAINT "chk_story_place_xy"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP CONSTRAINT "chk_story_place_y"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP CONSTRAINT "chk_story_place_x"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP COLUMN "floor"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP COLUMN "y"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP COLUMN "x"`);
    }
}
