import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The Signature of a Character (.scratch/ink-look/issues/01-signature-and-last-line-api.md), and of the
 * player: a Role and a Persona (03-signature-of-the-player-api.md). A colour, 1 to 8, and a piece, a key
 * of the web's drawings. NULL for none, so nobody has one yet, and code from before it still saves.
 *
 * Undone, the Signatures written in it are lost.
 */
export class Signature1764840000000 implements MigrationInterface {
    name = 'Signature1764840000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        for (const table of ['character', 'role', 'persona']) {
            await queryRunner.query(
                `ALTER TABLE "${table}" ADD COLUMN "signature_colour" smallint, ADD COLUMN "signature_piece" text,
                 ADD CONSTRAINT "ck_${table}_signature_colour" CHECK ("signature_colour" BETWEEN 1 AND 8)`,
            );
        }
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        for (const table of ['persona', 'role', 'character']) {
            await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN "signature_piece", DROP COLUMN "signature_colour"`);
        }
    }
}
