import { MigrationInterface, QueryRunner } from 'typeorm';

/** Settings: how far a Snapshot may go, 16+ (fanservice at most unless the story is explicit) or 18+. */
export class PictureRating1764660000000 implements MigrationInterface {
    name = 'PictureRating1764660000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "settings"
                ADD "picture_rating" text NOT NULL DEFAULT '16+' CHECK ("picture_rating" IN ('16+', '18+'))
        `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "settings" DROP COLUMN "picture_rating"`);
    }
}
