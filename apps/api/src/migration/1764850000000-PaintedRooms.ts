import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Painted Rooms (.scratch/painted-rooms/spec.md): a Place may name a painted Room by its key, in
 * place of a room laid out on the grid, never both. Spots become half tiles and may lie below 0,
 * as a painted Room is larger than the grid; the API keeps a grid Room's spots on its grid.
 */
export class PaintedRooms1764850000000 implements MigrationInterface {
    name = 'PaintedRooms1764850000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story_place" ADD "painted_room" text`);
        await queryRunner.query(`ALTER TABLE "story_place" ADD CONSTRAINT "chk_story_place_one_room" CHECK ("painted_room" IS NULL OR "room" IS NULL)`);
        for (const { table, column, constraint } of SPOTS) {
            await queryRunner.query(`ALTER TABLE "${table}" DROP CONSTRAINT "${constraint}"`);
            await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE real`);
            await queryRunner.query(
                `ALTER TABLE "${table}" ADD CONSTRAINT "${constraint}" CHECK ("${column}" BETWEEN -100 AND 100 AND "${column}" * 2 = floor("${column}" * 2))`,
            );
        }
    }

    /** Spots in painted Rooms go: the grid has no room for them. */
    async down(queryRunner: QueryRunner): Promise<void> {
        for (const table of ['chat_room_state', 'chat_room_character']) {
            await queryRunner.query(`DELETE FROM "${table}" WHERE "place_id" IN (SELECT "id" FROM "story_place" WHERE "painted_room" IS NOT NULL)`);
        }
        for (const { table, column, constraint, last } of SPOTS) {
            await queryRunner.query(`DELETE FROM "${table}" WHERE "${column}" NOT BETWEEN 0 AND ${last} OR "${column}" <> floor("${column}")`);
            await queryRunner.query(`ALTER TABLE "${table}" DROP CONSTRAINT "${constraint}"`);
            await queryRunner.query(`ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE integer`);
            await queryRunner.query(`ALTER TABLE "${table}" ADD CONSTRAINT "${constraint}" CHECK ("${column}" BETWEEN 0 AND ${last})`);
        }
        await queryRunner.query(`ALTER TABLE "story_place" DROP CONSTRAINT "chk_story_place_one_room"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP COLUMN "painted_room"`);
    }
}

const SPOTS = [
    { table: 'chat_room_state', column: 'owner_col', constraint: 'chk_chat_room_state_col', last: 14 },
    { table: 'chat_room_state', column: 'owner_row', constraint: 'chk_chat_room_state_row', last: 17 },
    { table: 'chat_room_character', column: 'col', constraint: 'chk_chat_room_character_col', last: 14 },
    { table: 'chat_room_character', column: 'row', constraint: 'chk_chat_room_character_row', last: 17 },
];
