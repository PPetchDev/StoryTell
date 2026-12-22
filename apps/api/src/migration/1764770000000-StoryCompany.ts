import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Company (.scratch/lives-of-their-own/issues/04-company-and-quiet.md): a Story style control
 * beside Pacing. `natural` is the default and adds nothing to the prompt, so Stories written
 * before this play as they did; `quiet` limits company and honours the wish to be alone.
 */
export class StoryCompany1764770000000 implements MigrationInterface {
    name = 'StoryCompany1764770000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "story_company_enum" AS ENUM ('quiet', 'natural')`);
        await queryRunner.query(`ALTER TABLE "story" ADD "company" "story_company_enum" NOT NULL DEFAULT 'natural'`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story" DROP COLUMN "company"`);
        await queryRunner.query(`DROP TYPE "story_company_enum"`);
    }
}
