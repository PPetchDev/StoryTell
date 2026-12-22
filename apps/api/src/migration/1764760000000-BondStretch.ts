import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bonds over a stretch (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md): each
 * stretch look against the AI Message it came after, so rollback and Reset take it back.
 */
export class BondStretch1764760000000 implements MigrationInterface {
    name = 'BondStretch1764760000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "bond_stretch" (
                "id" SERIAL PRIMARY KEY,
                "chat_id" integer NOT NULL REFERENCES "chat"("id") ON DELETE CASCADE,
                "message_id" integer NOT NULL REFERENCES "message"("id") ON DELETE CASCADE,
                "created_at" timestamptz NOT NULL DEFAULT now()
            )
        `);
        await queryRunner.query(`CREATE INDEX "idx_bond_stretch_chat" ON "bond_stretch" ("chat_id")`);
        await queryRunner.query(`CREATE INDEX "idx_bond_stretch_message" ON "bond_stretch" ("message_id")`);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "bond_stretch"`);
    }
}
