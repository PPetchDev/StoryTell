import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Role image cut-out (.scratch/role-image-cutout/spec.md): the Role's picture with its background
 * taken away, for the Visual novel stage. In a table of its own, as a Reference image's cut-out is,
 * so a Role autosave never touches it; current only while `cut_from` is the Role's picture.
 */
export class RoleCutout1764590000000 implements MigrationInterface {
    name = 'RoleCutout1764590000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "role_cutout" (
                "role_id" integer PRIMARY KEY REFERENCES "role"("id") ON DELETE CASCADE,
                "image_path" text NOT NULL,
                "cut_from" text NOT NULL,
                "created_at" timestamptz NOT NULL DEFAULT now()
            )
        `);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "role_cutout"`);
    }
}
