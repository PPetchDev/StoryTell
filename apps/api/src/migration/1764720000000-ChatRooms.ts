import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Map, step 2b: a Place's room (furniture and doors, as JSON; null is a bare floor), where the owner
 * and each Character last stood in it per Chat, and the Places each Chat's story has been at, which
 * open their rooms to it. Every Chat starts with the Places its records name already: the Place
 * changes still in its ledger, the current one among them.
 */
export class ChatRooms1764720000000 implements MigrationInterface {
    name = 'ChatRooms1764720000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "story_place" ADD "room" jsonb`);
        await queryRunner.query(
            `CREATE TABLE "chat_room_state" (
                "chat_id" integer NOT NULL REFERENCES "chat"("id") ON DELETE CASCADE,
                "place_id" integer NOT NULL REFERENCES "story_place"("id") ON DELETE CASCADE,
                "owner_col" integer,
                "owner_row" integer,
                "updated_at" timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT "pk_chat_room_state" PRIMARY KEY ("chat_id", "place_id"),
                CONSTRAINT "chk_chat_room_state_owner" CHECK (("owner_col" IS NULL) = ("owner_row" IS NULL)),
                CONSTRAINT "chk_chat_room_state_col" CHECK ("owner_col" BETWEEN 0 AND 14),
                CONSTRAINT "chk_chat_room_state_row" CHECK ("owner_row" BETWEEN 0 AND 17)
            )`,
        );
        await queryRunner.query(`CREATE INDEX "idx_chat_room_state_place" ON "chat_room_state" ("place_id")`);
        await queryRunner.query(
            `CREATE TABLE "chat_room_character" (
                "chat_id" integer NOT NULL REFERENCES "chat"("id") ON DELETE CASCADE,
                "place_id" integer NOT NULL REFERENCES "story_place"("id") ON DELETE CASCADE,
                "character_id" integer NOT NULL REFERENCES "character"("id") ON DELETE CASCADE,
                "col" integer NOT NULL,
                "row" integer NOT NULL,
                CONSTRAINT "pk_chat_room_character" PRIMARY KEY ("chat_id", "place_id", "character_id"),
                CONSTRAINT "chk_chat_room_character_col" CHECK ("col" BETWEEN 0 AND 14),
                CONSTRAINT "chk_chat_room_character_row" CHECK ("row" BETWEEN 0 AND 17)
            )`,
        );
        await queryRunner.query(`CREATE INDEX "idx_chat_room_character_place" ON "chat_room_character" ("place_id")`);
        await queryRunner.query(`CREATE INDEX "idx_chat_room_character_character" ON "chat_room_character" ("character_id")`);
        await queryRunner.query(
            `CREATE TABLE "chat_visited_place" (
                "chat_id" integer NOT NULL REFERENCES "chat"("id") ON DELETE CASCADE,
                "place_id" integer NOT NULL REFERENCES "story_place"("id") ON DELETE CASCADE,
                "created_at" timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT "pk_chat_visited_place" PRIMARY KEY ("chat_id", "place_id")
            )`,
        );
        await queryRunner.query(`CREATE INDEX "idx_chat_visited_place_place" ON "chat_visited_place" ("place_id")`);
        // Back-fill: every Place of the Story a Chat's Place records name (its key as the stage writes it).
        await queryRunner.query(
            `INSERT INTO "chat_visited_place" ("chat_id", "place_id")
             SELECT DISTINCT c."id", p."id"
             FROM "detail_change" d
             JOIN "chat" c ON c."id" = d."chat_id"
             JOIN "story_place" p ON p."story_id" = c."story_id"
                AND p."place_key" = left(btrim(regexp_replace(lower(d."value"), '\\s+', ' ', 'g')), 200)
             WHERE d."kind" = 'place'
             ON CONFLICT DO NOTHING`,
        );
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "chat_visited_place"`);
        await queryRunner.query(`DROP TABLE "chat_room_character"`);
        await queryRunner.query(`DROP TABLE "chat_room_state"`);
        await queryRunner.query(`ALTER TABLE "story_place" DROP COLUMN "room"`);
    }
}
