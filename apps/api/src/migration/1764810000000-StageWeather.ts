import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Weather on the stage (.scratch/living-stage/spec.md):
 * - `place_picture` is one per Story, place, light, weather and indoors or not. Every picture there
 *   is the clear one, and stays as it is.
 * - How the place looks now is a detail record of kind `look`. The kind check is rebuilt from the
 *   constraint as it stands, as Loose ends did, so a kind another branch adds is not undone.
 *
 * Undone, the weather pictures and the `look` records are deleted; the pictures' files stay behind.
 */
export class StageWeather1764810000000 implements MigrationInterface {
    name = 'StageWeather1764810000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            `ALTER TABLE "place_picture"
                ADD "weather" text NOT NULL DEFAULT 'clear' CONSTRAINT "chk_place_picture_weather" CHECK ("weather" IN ('clear', 'rain', 'snow', 'fog', 'storm', 'eclipse')),
                ADD "indoors" boolean NOT NULL DEFAULT false,
                ADD CONSTRAINT "chk_place_picture_clear" CHECK ("weather" <> 'clear' OR NOT "indoors"),
                DROP CONSTRAINT "uq_place_picture"`,
        );
        await queryRunner.query(`ALTER TABLE "place_picture" ADD CONSTRAINT "uq_place_picture" UNIQUE ("story_id", "place_key", "light", "weather", "indoors")`);
        const kinds = await currentKinds(queryRunner);
        await setKinds(queryRunner, [...new Set([...kinds, 'look'])]);
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DELETE FROM "detail_change" WHERE "kind" = 'look'`);
        const kinds = await currentKinds(queryRunner);
        await setKinds(queryRunner, kinds.filter((kind) => kind !== 'look'));
        await queryRunner.query(`DELETE FROM "place_picture" WHERE "weather" <> 'clear'`);
        await queryRunner.query(
            `ALTER TABLE "place_picture" DROP CONSTRAINT "uq_place_picture", DROP CONSTRAINT "chk_place_picture_clear", DROP COLUMN "indoors", DROP COLUMN "weather"`,
        );
        await queryRunner.query(`ALTER TABLE "place_picture" ADD CONSTRAINT "uq_place_picture" UNIQUE ("story_id", "place_key", "light")`);
    }
}

/** The kinds the check allows now, read from its definition; the twelve before this one when there is no check. */
async function currentKinds(queryRunner: QueryRunner): Promise<string[]> {
    const rows: Array<{ definition: string }> = await queryRunner.query(
        `SELECT pg_get_constraintdef(c."oid") AS "definition" FROM pg_constraint c
         JOIN pg_class t ON t."oid" = c."conrelid"
         WHERE t."relname" = 'detail_change' AND c."conname" = 'detail_change_kind_check'`,
    );
    const definition = rows[0]?.definition;
    if (!definition) return ['place', 'weather', 'outfit', 'goal', 'fact', 'slip', 'now', 'item', 'person', 'loose_end', 'pressing', 'condition'];
    return [...definition.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

async function setKinds(queryRunner: QueryRunner, kinds: string[]): Promise<void> {
    const list = kinds.map((kind) => `'${kind.replace(/'/g, "''")}'`).join(', ');
    await queryRunner.query(`ALTER TABLE "detail_change" DROP CONSTRAINT IF EXISTS "detail_change_kind_check"`);
    await queryRunner.query(`ALTER TABLE "detail_change" ADD CONSTRAINT "detail_change_kind_check" CHECK ("kind" IN (${list}))`);
}
