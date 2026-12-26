import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, MoreThan } from 'typeorm';

import { ChatEntity } from '../chat/entities/chat.entity.js';
import { MessageEntity } from '../chat/entities/message.entity.js';
import { LedgerModelService } from '../ledger/ledger.service.js';

/** An old id → new id map, from the source Chat's rows to the Branch's. */
export type IdMap = Map<number, number>;

/**
 * What every copy step gets: the transaction's manager, the source and new Chat, the position
 * of the last Message the Branch keeps, and the id maps filled so far (Messages first, then
 * Memories, then Beliefs). A step reads the source and writes only rows of the new Chat.
 */
export interface CopyContext {
    manager: EntityManager;
    sourceChatId: number;
    chatId: number;
    /** The position of Message N, the last one the Branch keeps. */
    through: number;
    messageIds: IdMap;
    memoryIds: IdMap;
    beliefIds: IdMap;
    /** The Sudden events the source Chat made up (.scratch/ai-events/spec.md), to the Branch's own. */
    chatEventIds: IdMap;
}

export type CopyStep = (context: CopyContext) => Promise<void>;

/** The new Chat's own fields; everything else comes from the source. */
export interface BranchFields {
    title: string;
    /** The Message the user tapped, for the link back: a User Message itself when branched from one. */
    branchedFromMessageId: number;
}

/**
 * Branch's copy (.scratch/branch/spec.md, "How the copy reaches the state at Message N"): the
 * one place a Chat is copied. In one REPEATABLE READ transaction, so every read of the source
 * sees one snapshot, it makes the new Chat, copies everything the source owns in source id order
 * (so new ids keep the old relative order), rolls the copy back from N + 1 with the ledger's own
 * rollback, then deletes the copy's Messages after N. The Branch then holds exactly what an edit
 * of Message N + 1 would leave. A feature that adds per-Chat or per-Message data adds its own
 * step to `COPY_STEPS`, copying per-Message rows only for Messages at or before `through`.
 */
@Injectable()
export class BranchModelService {
    constructor(
        @InjectDataSource() private readonly dataSource: DataSource,
        private readonly ledger: LedgerModelService,
    ) {}

    /**
     * Copies Chat `sourceChatId` as it stood at the Message at position `through`. Answers the
     * new Chat's id, and the old → new ids of the Messages it kept, for copies made outside the
     * database once the transaction has committed (Read aloud's audio).
     */
    copy(sourceChatId: number, through: number, fields: BranchFields): Promise<{ chatId: number; messageIds: IdMap }> {
        return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
            const chatId = await copyChat(manager, sourceChatId, through, fields);
            const context: CopyContext = { manager, sourceChatId, chatId, through, messageIds: new Map(), memoryIds: new Map(), beliefIds: new Map(), chatEventIds: new Map() };
            for (const step of COPY_STEPS) await step(context);
            // The ledger's step ends here: undo every change the Messages after N caused.
            await this.ledger.rollbackFrom(chatId, through + 1, manager);
            await manager.delete(MessageEntity, { chatId, position: MoreThan(through) });
            const kept: Array<{ id: number }> = await manager.query('SELECT "id" FROM "message" WHERE "chat_id" = $1', [chatId]);
            const keptIds = new Set(kept.map((row) => row.id));
            return { chatId, messageIds: new Map([...context.messageIds].filter(([, copied]) => keptIds.has(copied))) };
        });
    }
}

/**
 * The Chat row: its Story, Scene, Time of day, worn identity and Author's note, and the Story so far only when
 * it covers nothing past N (the same test a rewind from N + 1 uses), with the link back to the
 * source. The new Chat gets its own `created_at` and `last_played_at`, so it heads the Chat list.
 */
async function copyChat(manager: EntityManager, sourceChatId: number, through: number, fields: BranchFields): Promise<number> {
    const source = await manager.findOneOrFail(ChatEntity, { where: { id: sourceChatId } });
    const keepStorySoFar = source.storySoFarThrough !== null && source.storySoFarThrough <= through;
    const inserted = await manager.insert(ChatEntity, {
        storyId: source.storyId,
        title: fields.title,
        branchedFromChatId: source.id,
        branchedFromMessageId: fields.branchedFromMessageId,
        currentSceneId: source.currentSceneId,
        timeOfDay: source.timeOfDay,
        personaId: source.personaId,
        // The user's own direction, not story state: copied as it stands now (.scratch/authors-note/spec.md).
        authorsNote: source.authorsNote,
        // The user's private notes, copied as they stand now (.scratch/players-notebook/spec.md).
        notebook: source.notebook,
        // A setting, not story state: copied as it stands (.scratch/read-aloud/spec.md, "Auto-read").
        autoRead: source.autoRead,
        // Whether the user waved suggested Endings away (.scratch/endings/spec.md): the Branch keeps their choice.
        endingSuggestions: source.endingSuggestions,
        autoDiary: source.autoDiary,
        dressStage: source.dressStage,
        characterThoughts: source.characterThoughts,
        checkReplies: source.checkReplies,
        charactersLive: source.charactersLive,
        hideUnmet: source.hideUnmet,
        // What the user answered when the Chat began (.scratch/opening-questions/spec.md).
        openingAnswers: source.openingAnswers,
        ...(keepStorySoFar
            ? {
                  storySoFar: source.storySoFar,
                  storySoFarThrough: source.storySoFarThrough,
                  storySoFarBy: source.storySoFarBy,
                  storySoFarUpdatedAt: source.storySoFarUpdatedAt,
                  storySoFarFailed: source.storySoFarFailed,
                  storySoFarCorrections: source.storySoFarCorrections,
              }
            : {}),
    });
    return inserted.identifiers[0].id as number;
}

/**
 * Every Message row, later ones included: the rollback finds its records through Messages at or
 * after the rewind position. They get fresh ids in source id order.
 */
const copyMessages: CopyStep = async ({ manager, sourceChatId, chatId, through, messageIds }) => {
    const rows: Array<{ id: number }> = await manager.query('SELECT "id" FROM "message" WHERE "chat_id" = $1 ORDER BY "id"', [sourceChatId]);
    mapInOrder(messageIds, rows.map((row) => row.id), await reserveIds(manager, 'message', rows.length));
    const [olds, news] = oldAndNewIds(messageIds);
    // Reply versions come along only from the newest Message (spec: "Reply versions").
    const newest: Array<{ position: number | null }> = await manager.query('SELECT max("position") AS "position" FROM "message" WHERE "chat_id" = $1', [sourceChatId]);
    const keepVersions = newest[0]?.position === through;
    await manager.query(
        `INSERT INTO "message" ("id", "chat_id", "position", "kind", "text", "identity_name", "persona_id", "model",
                "judge_status", "judge_error", "state_revision", "alone_wish", "present_character_ids", "memory_status", "memory_error", "version_ordinal", "document_passages",
                "memories_used", "context_query", "context_query_model", "roll", "roll_target", "roll_stat", "roll_bonus", "roll_offer", "face", "face_by", "epilogue", "reach_out", "created_at")
         SELECT m."new_id", $1, s."position", s."kind", s."text", s."identity_name", s."persona_id", s."model",
                s."judge_status", s."judge_error", s."state_revision", s."alone_wish", s."present_character_ids", s."memory_status", s."memory_error",
                s."version_ordinal", s."document_passages", s."memories_used", s."context_query", s."context_query_model",
                s."roll", s."roll_target", s."roll_stat", s."roll_bonus", s."roll_offer", s."face", s."face_by", s."epilogue", s."reach_out", s."created_at"
         FROM "message" s JOIN unnest($3::int[], $4::int[]) AS m("old_id", "new_id") ON m."old_id" = s."id"
         WHERE s."chat_id" = $2 ORDER BY s."id"`,
        [chatId, sourceChatId, olds, news],
    );
    if (!keepVersions) return;
    await manager.query(
        `INSERT INTO "reply_version" ("message_id", "ordinal", "model", "parts", "written_at")
         SELECT m."new_id", r."ordinal", r."model", r."parts", r."written_at"
         FROM "reply_version" r JOIN "message" s ON s."id" = r."message_id"
         JOIN unnest($2::int[], $3::int[]) AS m("old_id", "new_id") ON m."old_id" = r."message_id"
         WHERE s."chat_id" = $1 AND s."position" = $4 ORDER BY r."id"`,
        [sourceChatId, olds, news, through],
    );
};

/** The parts of the Messages the Branch keeps, with their emotions; later Messages need only their rows. */
const copyMessageParts: CopyStep = async ({ manager, sourceChatId, through, messageIds }) => {
    const [olds, news] = oldAndNewIds(messageIds);
    await manager.query(
        `INSERT INTO "message_part" ("message_id", "position", "kind", "character_id", "speaker_name", "text", "emotion")
         SELECT m."new_id", p."position", p."kind", p."character_id", p."speaker_name", p."text", p."emotion"
         FROM "message_part" p JOIN "message" s ON s."id" = p."message_id"
         JOIN unnest($2::int[], $3::int[]) AS m("old_id", "new_id") ON m."old_id" = p."message_id"
         WHERE s."chat_id" = $1 AND s."position" <= $4 ORDER BY p."id"`,
        [sourceChatId, olds, news, through],
    );
};

/**
 * Memories with their Known by, and every MemoryChange. A rolled-back delete puts a Memory back
 * under its recorded id, and that id is checked across Chats, so the Branch never shares one
 * with its source: every id the source mentions (live Memories, and deleted ones through their
 * MemoryChanges) gets a fresh id from the sequence, in ascending order.
 */
const copyMemories: CopyStep = async ({ manager, sourceChatId, chatId, messageIds, memoryIds }) => {
    const rows: Array<{ id: number }> = await manager.query(
        `SELECT "id" FROM "memory" WHERE "chat_id" = $1
         UNION SELECT "memory_id" FROM "memory_change" WHERE "chat_id" = $1
         ORDER BY 1`,
        [sourceChatId],
    );
    mapInOrder(memoryIds, rows.map((row) => row.id), await reserveIds(manager, 'memory', rows.length));
    const [messageOlds, messageNews] = oldAndNewIds(messageIds);
    const [memoryOlds, memoryNews] = oldAndNewIds(memoryIds);
    await manager.query(
        `INSERT INTO "memory" ("id", "chat_id", "text", "written_by", "locked", "archived", "message_id", "embedding", "embedding_model", "created_at")
         SELECT mm."new_id", $1, s."text", s."written_by", s."locked", s."archived", msg."new_id", s."embedding", s."embedding_model", s."created_at"
         FROM "memory" s JOIN unnest($3::int[], $4::int[]) AS mm("old_id", "new_id") ON mm."old_id" = s."id"
         LEFT JOIN unnest($5::int[], $6::int[]) AS msg("old_id", "new_id") ON msg."old_id" = s."message_id"
         WHERE s."chat_id" = $2 ORDER BY s."id"`,
        [chatId, sourceChatId, memoryOlds, memoryNews, messageOlds, messageNews],
    );
    await manager.query(
        `INSERT INTO "memory_known_by" ("memory_id", "character_id")
         SELECT mm."new_id", k."character_id"
         FROM "memory_known_by" k JOIN "memory" s ON s."id" = k."memory_id"
         JOIN unnest($2::int[], $3::int[]) AS mm("old_id", "new_id") ON mm."old_id" = k."memory_id"
         WHERE s."chat_id" = $1`,
        [sourceChatId, memoryOlds, memoryNews],
    );
    await manager.query(
        `INSERT INTO "memory_change" ("chat_id", "memory_id", "kind", "before", "after", "event", "message_id", "created_at")
         SELECT $1, mm."new_id", c."kind", c."before", c."after", c."event", msg."new_id", c."created_at"
         FROM "memory_change" c JOIN unnest($3::int[], $4::int[]) AS mm("old_id", "new_id") ON mm."old_id" = c."memory_id"
         JOIN unnest($5::int[], $6::int[]) AS msg("old_id", "new_id") ON msg."old_id" = c."message_id"
         WHERE c."chat_id" = $2 ORDER BY c."id"`,
        [chatId, sourceChatId, memoryOlds, memoryNews, messageOlds, messageNews],
    );
};

/**
 * The rest of the ledger: BondChanges (StartingBond seeds, with no Message, included), Arc steps,
 * Scene advances and Time changes with their Messages remapped, and the copied Arc directions
 * the source holds (not the Story's current ones).
 */
const copyLedger: CopyStep = async ({ manager, sourceChatId, chatId, messageIds, chatEventIds }) => {
    const [olds, news] = oldAndNewIds(messageIds);
    const params = [chatId, sourceChatId, olds, news];
    const remap = `unnest($3::int[], $4::int[]) AS msg("old_id", "new_id") ON msg."old_id" = s."message_id"`;
    await manager.query(
        `INSERT INTO "bond_change" ("chat_id", "from_character_id", "to_character_id", "label", "description",
                "before_label", "before_description", "trust", "affection", "desire", "tension", "event", "message_id", "created_at")
         SELECT $1, s."from_character_id", s."to_character_id", s."label", s."description",
                s."before_label", s."before_description", s."trust", s."affection", s."desire", s."tension", s."event", msg."new_id", s."created_at"
         FROM "bond_change" s LEFT JOIN ${remap} WHERE s."chat_id" = $2 ORDER BY s."id"`,
        params,
    );
    await manager.query(
        `INSERT INTO "arc_step" ("chat_id", "character_id", "step", "event", "message_id", "created_at")
         SELECT $1, s."character_id", s."step", s."event", msg."new_id", s."created_at"
         FROM "arc_step" s JOIN ${remap} WHERE s."chat_id" = $2 ORDER BY s."id"`,
        params,
    );
    await manager.query(
        // With who moved it and its Chapter (.scratch/scene-chapters/spec.md): the rollback drops those after N.
        `INSERT INTO "scene_advance" ("chat_id", "from_scene_id", "from_scene_name", "to_scene_id", "to_scene_name", "event", "message_id", "created_at",
                "moved_by", "chapter_summary", "chapter_by", "chapter_failed", "chapter_updated_at")
         SELECT $1, s."from_scene_id", s."from_scene_name", s."to_scene_id", s."to_scene_name", s."event", msg."new_id", s."created_at",
                s."moved_by", s."chapter_summary", s."chapter_by", s."chapter_failed", s."chapter_updated_at"
         FROM "scene_advance" s JOIN ${remap} WHERE s."chat_id" = $2 ORDER BY s."id"`,
        params,
    );
    await manager.query(
        `INSERT INTO "time_change" ("chat_id", "from_time", "to_time", "message_id", "created_at")
         SELECT $1, s."from_time", s."to_time", msg."new_id", s."created_at"
         FROM "time_change" s JOIN ${remap} WHERE s."chat_id" = $2 ORDER BY s."id"`,
        params,
    );
    // Stretch looks over Bonds (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md): the rollback then drops those after N.
    await manager.query(
        `INSERT INTO "bond_stretch" ("chat_id", "message_id", "created_at")
         SELECT $1, msg."new_id", s."created_at"
         FROM "bond_stretch" s JOIN ${remap} WHERE s."chat_id" = $2 ORDER BY s."id"`,
        params,
    );
    // Sudden event steps (.scratch/sudden-events/spec.md): the rollback then drops those of the Messages after N.
    // A step of an event the Chat made up points at the Branch's copy of it (.scratch/ai-events/spec.md).
    const [eventOlds, eventNews] = oldAndNewIds(chatEventIds);
    await manager.query(
        `INSERT INTO "sudden_event_step" ("chat_id", "sudden_event_id", "kind", "gauge", "turns_left", "reason", "message_id", "created_at")
         SELECT $1, COALESCE(ev."new_id", s."sudden_event_id"), s."kind", s."gauge", s."turns_left", s."reason", msg."new_id", s."created_at"
         FROM "sudden_event_step" s JOIN ${remap}
         LEFT JOIN unnest($5::int[], $6::int[]) AS ev("old_id", "new_id") ON ev."old_id" = s."sudden_event_id"
         WHERE s."chat_id" = $2 ORDER BY s."id"`,
        [...params, eventOlds, eventNews],
    );
    // The Place, the Weather and the Outfits (.scratch/info-box/spec.md): the rollback drops those the Messages after N set.
    // The user's own Now notes (.scratch/growing-cards/spec.md) have no Message, and come along as a Starting Bond does.
    await manager.query(
        `INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value", "message_id", "created_at")
         SELECT $1, s."kind", s."character_id", s."value", msg."new_id", s."created_at"
         FROM "detail_change" s LEFT JOIN ${remap} WHERE s."chat_id" = $2 AND (s."message_id" IS NULL OR msg."new_id" IS NOT NULL) ORDER BY s."id"`,
        params,
    );
    // The Ending reached (.scratch/endings/spec.md): the rollback drops it when a Message after N reached it.
    await manager.query(
        `INSERT INTO "ending_reached" ("chat_id", "ending_id", "name", "reason", "message_id", "created_at")
         SELECT $1, s."ending_id", s."name", s."reason", msg."new_id", s."created_at"
         FROM "ending_reached" s JOIN ${remap} WHERE s."chat_id" = $2 ORDER BY s."id"`,
        params,
    );
    // Secret reveals (.scratch/secret-reveals/spec.md): the Secrets are the Story's, so only the Message is remapped.
    await manager.query(
        `INSERT INTO "secret_reveal" ("chat_id", "secret_id", "message_id", "created_at")
         SELECT $1, s."secret_id", msg."new_id", s."created_at"
         FROM "secret_reveal" s JOIN ${remap} WHERE s."chat_id" = $2 ORDER BY s."id"`,
        params,
    );
    // Diary entries (.scratch/diary/spec.md): the rollback drops those written after N.
    await manager.query(
        `INSERT INTO "diary_entry" ("chat_id", "character_id", "message_id", "moment", "text", "inner_life", "created_at")
         SELECT $1, s."character_id", msg."new_id", s."moment", s."text", s."inner_life", s."created_at"
         FROM "diary_entry" s JOIN ${remap} WHERE s."chat_id" = $2 ORDER BY s."id"`,
        params,
    );
    await manager.query(
        `INSERT INTO "chat_arc_direction" ("chat_id", "character_id", "text")
         SELECT $1, s."character_id", s."text" FROM "chat_arc_direction" s WHERE s."chat_id" = $2 ORDER BY s."id"`,
        [chatId, sourceChatId],
    );
};

/**
 * The Sudden events the source Chat made up (.scratch/ai-events/spec.md), every proposal, with fresh
 * ids and their Messages remapped, before the steps that point at them. The rollback then drops
 * those proposed after N, their steps with them.
 */
const copyChatEvents: CopyStep = async ({ manager, sourceChatId, chatId, messageIds, chatEventIds }) => {
    const rows: Array<{ id: number }> = await manager.query('SELECT "id" FROM "sudden_event" WHERE "chat_id" = $1 ORDER BY "id"', [sourceChatId]);
    mapInOrder(chatEventIds, rows.map((row) => row.id), await reserveIds(manager, 'sudden_event', rows.length));
    const [eventOlds, eventNews] = oldAndNewIds(chatEventIds);
    const [messageOlds, messageNews] = oldAndNewIds(messageIds);
    await manager.query(
        `INSERT INTO "sudden_event" ("id", "story_id", "chat_id", "message_id", "proposal", "reason", "position", "name", "trigger", "gauge", "direction", "turns", "success", "failure")
         SELECT ev."new_id", NULL, $1, msg."new_id", s."proposal", s."reason", s."position", s."name", s."trigger", s."gauge", s."direction", s."turns", s."success", s."failure"
         FROM "sudden_event" s JOIN unnest($3::int[], $4::int[]) AS ev("old_id", "new_id") ON ev."old_id" = s."id"
         JOIN unnest($5::int[], $6::int[]) AS msg("old_id", "new_id") ON msg."old_id" = s."message_id"
         WHERE s."chat_id" = $2 ORDER BY s."id"`,
        [chatId, sourceChatId, eventOlds, eventNews, messageOlds, messageNews],
    );
};

/**
 * Who is sitting out (.scratch/speaker-controls/spec.md): the user's choice, not story state, so
 * the Branch starts with the same people in play, as the source has them now.
 */
/**
 * Meanwhiles (.scratch/meanwhile/spec.md): copied to the Branch's Messages and to the copies of
 * their Memories; the rollback then drops those after N, as for the Diary.
 */
const copyMeanwhiles: CopyStep = async ({ manager, sourceChatId, chatId, messageIds, memoryIds }) => {
    const [messageOlds, messageNews] = oldAndNewIds(messageIds);
    const [memoryOlds, memoryNews] = oldAndNewIds(memoryIds);
    await manager.query(
        `INSERT INTO "meanwhile" ("chat_id", "character_id", "message_id", "text", "memory_id", "created_at")
         SELECT $1, s."character_id", msg."new_id", s."text", mm."new_id", s."created_at"
         FROM "meanwhile" s JOIN unnest($3::int[], $4::int[]) AS msg("old_id", "new_id") ON msg."old_id" = s."message_id"
         LEFT JOIN unnest($5::int[], $6::int[]) AS mm("old_id", "new_id") ON mm."old_id" = s."memory_id"
         WHERE s."chat_id" = $2 ORDER BY s."id"`,
        [chatId, sourceChatId, messageOlds, messageNews, memoryOlds, memoryNews],
    );
};

const copySittingOut: CopyStep = async ({ manager, sourceChatId, chatId }) => {
    await manager.query(
        `INSERT INTO "chat_sitting_out" ("chat_id", "character_id")
         SELECT $1, s."character_id" FROM "chat_sitting_out" s WHERE s."chat_id" = $2`,
        [chatId, sourceChatId],
    );
};


/**
 * Thai readings (.scratch/write-for-me/spec.md): copied with the Messages the Branch keeps, to
 * their new ids, fingerprints unchanged, since the copied Messages hold the same stored text.
 */
const copyThaiReadings: CopyStep = async ({ manager, sourceChatId, through, messageIds }) => {
    const [olds, news] = oldAndNewIds(messageIds);
    await manager.query(
        `INSERT INTO "thai_reading" ("message_id", "source_fingerprint", "text", "created_at")
         SELECT m."new_id", r."source_fingerprint", r."text", r."created_at"
         FROM "thai_reading" r JOIN "message" s ON s."id" = r."message_id"
         JOIN unnest($2::int[], $3::int[]) AS m("old_id", "new_id") ON m."old_id" = r."message_id"
         WHERE s."chat_id" = $1 AND s."position" <= $4 ORDER BY r."id"`,
        [sourceChatId, olds, news, through],
    );
};
/**
 * Bookmarks (.scratch/chat-search/spec.md): those of the Messages the Branch keeps, to their new
 * ids. After the copy the two Chats' Bookmarks are their own.
 */
const copyBookmarks: CopyStep = async ({ manager, sourceChatId, through, messageIds }) => {
    const [olds, news] = oldAndNewIds(messageIds);
    await manager.query(
        `INSERT INTO "message_bookmark" ("message_id", "created_at")
         SELECT m."new_id", b."created_at"
         FROM "message_bookmark" b JOIN "message" s ON s."id" = b."message_id"
         JOIN unnest($2::int[], $3::int[]) AS m("old_id", "new_id") ON m."old_id" = b."message_id"
         WHERE s."chat_id" = $1 AND s."position" <= $4 ORDER BY b."id"`,
        [sourceChatId, olds, news, through],
    );
};
/** Character Thoughts (.scratch/character-minds/spec.md): copied with the Messages the Branch keeps, to their new ids. */
const copyThoughts: CopyStep = async ({ manager, sourceChatId, through, messageIds }) => {
    const [olds, news] = oldAndNewIds(messageIds);
    await manager.query(
        `INSERT INTO "message_thought" ("message_id", "character_id", "position", "text")
         SELECT m."new_id", t."character_id", t."position", t."text"
         FROM "message_thought" t JOIN "message" s ON s."id" = t."message_id"
         JOIN unnest($2::int[], $3::int[]) AS m("old_id", "new_id") ON m."old_id" = t."message_id"
         WHERE s."chat_id" = $1 AND s."position" <= $4 ORDER BY t."id"`,
        [sourceChatId, olds, news, through],
    );
};
/**
 * Beliefs and every BeliefChange (.scratch/memory-by-meaning/spec.md: "Branch copies Beliefs and
 * their changes with remapped ids"), as Memories are copied: every Belief id the source mentions
 * gets a fresh one in ascending order, and the Messages and the contradicted Memory move to the
 * Branch's own. The ledger's rollback then undoes what the Messages after N made or gave up.
 */
const copyBeliefs: CopyStep = async ({ manager, sourceChatId, chatId, messageIds, memoryIds, beliefIds }) => {
    const rows: Array<{ id: number }> = await manager.query(
        `SELECT "id" FROM "belief" WHERE "chat_id" = $1
         UNION SELECT "belief_id" FROM "belief_change" WHERE "chat_id" = $1
         ORDER BY 1`,
        [sourceChatId],
    );
    mapInOrder(beliefIds, rows.map((row) => row.id), await reserveIds(manager, 'belief', rows.length));
    const [messageOlds, messageNews] = oldAndNewIds(messageIds);
    const [memoryOlds, memoryNews] = oldAndNewIds(memoryIds);
    const [beliefOlds, beliefNews] = oldAndNewIds(beliefIds);
    await manager.query(
        `INSERT INTO "belief" ("id", "chat_id", "character_id", "text", "contradicts_memory_id", "written_by", "message_id", "given_up_message_id", "created_at")
         SELECT b."new_id", $1, s."character_id", s."text", mem."new_id", s."written_by", msg."new_id", gone."new_id", s."created_at"
         FROM "belief" s JOIN unnest($3::int[], $4::int[]) AS b("old_id", "new_id") ON b."old_id" = s."id"
         LEFT JOIN unnest($5::int[], $6::int[]) AS msg("old_id", "new_id") ON msg."old_id" = s."message_id"
         LEFT JOIN unnest($5::int[], $6::int[]) AS gone("old_id", "new_id") ON gone."old_id" = s."given_up_message_id"
         LEFT JOIN unnest($7::int[], $8::int[]) AS mem("old_id", "new_id") ON mem."old_id" = s."contradicts_memory_id"
         WHERE s."chat_id" = $2 ORDER BY s."id"`,
        [chatId, sourceChatId, beliefOlds, beliefNews, messageOlds, messageNews, memoryOlds, memoryNews],
    );
    // The snapshots in the records name the source's Memories and Messages: moved to the Branch's own, so an undo puts back the right ones.
    const changes: Array<{ id: number; belief_id: number; kind: string; before: Snapshot | null; after: Snapshot | null; event: string; message_id: number; created_at: Date }> =
        await manager.query(`SELECT * FROM "belief_change" WHERE "chat_id" = $1 ORDER BY "id"`, [sourceChatId]);
    for (const change of changes) {
        const messageId = messageIds.get(change.message_id);
        if (messageId === undefined) continue;
        await manager.query(
            `INSERT INTO "belief_change" ("chat_id", "belief_id", "kind", "before", "after", "event", "message_id", "created_at")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
                chatId,
                beliefIds.get(change.belief_id),
                change.kind,
                remapSnapshot(change.before, messageIds, memoryIds),
                remapSnapshot(change.after, messageIds, memoryIds),
                change.event,
                messageId,
                change.created_at,
            ],
        );
    }
};

type Snapshot = { contradictsMemoryId: number | null; givenUpMessageId: number | null } & Record<string, unknown>;

/** A Belief snapshot with its Memory and Message moved to the Branch's own, or null where the Branch holds none. */
function remapSnapshot(snapshot: Snapshot | null, messageIds: IdMap, memoryIds: IdMap): string | null {
    if (!snapshot) return null;
    return JSON.stringify({
        ...snapshot,
        contradictsMemoryId: snapshot.contradictsMemoryId === null ? null : (memoryIds.get(snapshot.contradictsMemoryId) ?? null),
        givenUpMessageId: snapshot.givenUpMessageId === null ? null : (messageIds.get(snapshot.givenUpMessageId) ?? null),
    });
}

/**
 * What each copied turn's Memory choice sent (.scratch/memory-by-meaning/spec.md: "Used last
 * turn"), with its Memory and Belief ids moved to the Branch's own; an id the copy doesn't hold is dropped.
 */
const remapMemoriesUsed: CopyStep = async ({ manager, chatId, memoryIds, beliefIds }) => {
    const rows: Array<{ id: number; memories_used: { memoryIds: number[]; beliefIds: number[]; pickedIds?: number[] } }> = await manager.query(
        'SELECT "id", "memories_used" FROM "message" WHERE "chat_id" = $1 AND "memories_used" IS NOT NULL',
        [chatId],
    );
    const remap = (ids: number[]) => ids.flatMap((id) => (memoryIds.has(id) ? [memoryIds.get(id)!] : []));
    for (const row of rows) {
        const used = {
            memoryIds: remap(row.memories_used.memoryIds),
            beliefIds: row.memories_used.beliefIds.flatMap((id) => (beliefIds.has(id) ? [beliefIds.get(id)!] : [])),
            // What the Settled Memories are read off (.scratch/prompt-cache/spec.md), so the Branch settles the same ones.
            ...(row.memories_used.pickedIds ? { pickedIds: remap(row.memories_used.pickedIds) } : {}),
        };
        await manager.query('UPDATE "message" SET "memories_used" = $2 WHERE "id" = $1', [row.id, JSON.stringify(used)]);
    }
};

/** In order: Messages before anything that points at them, Memories before their changes and the Beliefs that contradict them. */
const COPY_STEPS: CopyStep[] = [copyMessages, copyMessageParts, copyThaiReadings, copyBookmarks, copyThoughts, copyMemories, copyBeliefs, remapMemoriesUsed, copyChatEvents, copyLedger, copyMeanwhiles, copySittingOut];

/** `count` fresh ids from `table`'s id sequence, ascending. */
async function reserveIds(manager: EntityManager, table: string, count: number): Promise<number[]> {
    if (count === 0) return [];
    const rows: Array<{ id: number }> = await manager.query(
        `SELECT nextval(pg_get_serial_sequence($1, 'id'))::int AS "id" FROM generate_series(1, $2) ORDER BY 1`,
        [table, count],
    );
    return rows.map((row) => row.id);
}

/** Pairs ascending old ids with ascending new ids, so the new ones keep the old order. */
function mapInOrder(map: IdMap, olds: number[], news: number[]): void {
    olds.forEach((old, index) => map.set(old, news[index]));
}

function oldAndNewIds(map: IdMap): [number[], number[]] {
    return [[...map.keys()], [...map.values()]];
}
