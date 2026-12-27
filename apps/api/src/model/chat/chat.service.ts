import type { FaceEmotion } from '../story/emotion.js';
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, MoreThan, Not, Repository } from 'typeorm';

import { ChatSittingOutEntity } from './entities/chat-sitting-out.entity.js';
import { ChatEntity, StorySoFarAuthor } from './entities/chat.entity.js';
import { MessagePartEntity, MessagePartKind } from './entities/message-part.entity.js';
import { BackgroundStatus, DocumentPassagesUsed, MemoriesUsed, MessageEntity, MessageKind } from './entities/message.entity.js';

/**
 * What a turn chose of the Memory, kept on its AI Message (.scratch/memory-by-meaning/spec.md):
 * the Memories and Beliefs it sent, and its search query as a vector, null when it made none.
 */
export interface TurnMemoryRecord {
    used: MemoriesUsed;
    query: { vector: number[]; model: string } | null;
}

/** A turn's Memory record as the Message's columns hold it. */
function memoryColumns(record: TurnMemoryRecord | null): Pick<MessageEntity, 'memoriesUsed' | 'contextQuery' | 'contextQueryModel'> {
    return {
        memoriesUsed: record?.used ?? null,
        contextQuery: record?.query?.vector ?? null,
        contextQueryModel: record?.query?.model ?? null,
    };
}
import { ReplyVersionEntity } from './entities/reply-version.entity.js';
import { ThaiReadingEntity } from './entities/thai-reading.entity.js';
import { MessageThoughtEntity } from './entities/message-thought.entity.js';

/** The worn identity as a User Message records it: the Persona (null for the Role) and the name. */
export interface StampedIdentity {
    personaId: number | null;
    name: string;
}

/** How many of a Chat's last spoken lines are read for Home: who spoke lately, and the last one that says something. */
const SPOKEN_LINES = 30;

/** A line one of the cast said in a Chat. */
export interface SpokenLine {
    chatId: number;
    characterId: number;
    /** The name stamped on it when it was written. */
    speakerName: string;
    text: string;
}

/** A part of an AI Message as the parser produces it, before it is stored. */
export type NewMessagePart =
    | { kind: 'narration'; text: string }
    | { kind: 'speech'; characterId: number | null; speakerName: string; text: string };

function inOrder(chat: ChatEntity): ChatEntity {
    chat.messages = [...chat.messages].sort((a, b) => a.position - b.position);
    for (const message of chat.messages) {
        message.parts = [...(message.parts ?? [])].sort((a, b) => a.position - b.position);
        if (message.versions) message.versions = [...message.versions].sort((a, b) => a.ordinal - b.ordinal);
    }
    return chat;
}

/** Repository wrapper for Chats, their Messages and the parts of AI Messages. No rules here. */
@Injectable()
export class ChatModelService {
    constructor(
        @InjectDataSource() private readonly dataSource: DataSource,
        @InjectRepository(ChatEntity) private readonly chats: Repository<ChatEntity>,
        @InjectRepository(MessageEntity) private readonly messages: Repository<MessageEntity>,
        @InjectRepository(ChatSittingOutEntity) private readonly sittingOut: Repository<ChatSittingOutEntity>,
        @InjectRepository(ThaiReadingEntity) private readonly thaiReadings: Repository<ThaiReadingEntity>,
        @InjectRepository(MessageThoughtEntity) private readonly thoughts: Repository<MessageThoughtEntity>,
    ) {}

    /** A Story's Chats, most recently played first. */
    findByStory(storyId: number): Promise<ChatEntity[]> {
        return this.chats.find({ where: { storyId }, order: { lastPlayedAt: 'DESC', id: 'DESC' } });
    }

    /** Each Story's most recently played Chat that is not archived, one per Story that has any. */
    findNewestPlayedPerStory(userId: number): Promise<ChatEntity[]> {
        return this.chats
            .createQueryBuilder('chat')
            .innerJoin('chat.story', 'story', 'story.user_id = :userId', { userId })
            .where('chat.archived_at IS NULL')
            .distinctOn(['chat.story_id'])
            .orderBy('chat.story_id')
            .addOrderBy('chat.last_played_at', 'DESC')
            .addOrderBy('chat.id', 'DESC')
            .getMany();
    }

    /**
     * The last `SPOKEN_LINES` lines each given Chat's Characters said, newest first, in one query: from
     * the replies as they show now, never a version put away, the user's own or a speaker outside the cast.
     * It walks each Chat back from its newest reply (OFFSET 0 keeps the inner read per reply) and stops there,
     * so neither a long Chat nor the other Chats make it slower.
     */
    findLastSpoken(chatIds: number[]): Promise<SpokenLine[]> {
        if (chatIds.length === 0) return Promise.resolve([]);
        return this.dataSource.query(
            `SELECT c."id" AS "chatId", line."characterId", line."speakerName", line."text"
             FROM unnest($1::int[]) AS c("id") CROSS JOIN LATERAL (
                 SELECT said.*, m."position" AS "at"
                 FROM "message" m CROSS JOIN LATERAL (
                     SELECT p."character_id" AS "characterId", coalesce(p."speaker_name", '') AS "speakerName", p."text", p."position" AS "part"
                     FROM "message_part" p WHERE p."message_id" = m."id" AND p."kind" = 'speech' AND p."character_id" IS NOT NULL OFFSET 0
                 ) said
                 WHERE m."chat_id" = c."id" AND m."kind" = 'ai'
                 ORDER BY m."position" DESC, said."part" DESC LIMIT $2
             ) line ORDER BY c."id", line."at" DESC, line."part" DESC`,
            [chatIds, SPOKEN_LINES],
        );
    }

    /** The newest Message of each given Chat, with its parts in order. */
    async findLatestMessages(chatIds: number[]): Promise<MessageEntity[]> {
        if (chatIds.length === 0) return [];
        const latest = await this.messages
            .createQueryBuilder('message')
            .select(['message.id'])
            .distinctOn(['message.chat_id'])
            .where('message.chat_id IN (:...chatIds)', { chatIds })
            .orderBy('message.chat_id')
            .addOrderBy('message.position', 'DESC')
            .getMany();
        if (latest.length === 0) return [];
        const messages = await this.messages.find({
            where: { id: In(latest.map((message) => message.id)) },
            relations: { parts: true },
        });
        for (const message of messages) message.parts = [...message.parts].sort((a, b) => a.position - b.position);
        return messages;
    }

    async findWithMessages(chatId: number): Promise<ChatEntity | null> {
        const chat = await this.chats.findOne({
            where: { id: chatId },
            relations: { persona: true, messages: { parts: true, versions: true } },
        });
        if (!chat) return null;
        // Read on its own, not joined: a join would repeat every Message row once per Character sitting out.
        chat.sittingOut = await this.sittingOut.find({ where: { chatId } });
        return inOrder(chat);
    }

    /** One Message of a Chat with its parts and its Reply versions in order, or null when the Chat has no such Message. */
    async findMessageWithVersions(chatId: number, messageId: number): Promise<MessageEntity | null> {
        const message = await this.messages.findOne({ where: { id: messageId, chatId }, relations: { parts: true, versions: true } });
        if (!message) return null;
        message.parts = [...message.parts].sort((a, b) => a.position - b.position);
        message.versions = [...(message.versions ?? [])].sort((a, b) => a.ordinal - b.ordinal);
        return message;
    }

    /** Which of these Message ids still exist. */
    async existingMessageIds(ids: number[]): Promise<Set<number>> {
        if (ids.length === 0) return new Set();
        const rows = await this.messages.find({ select: { id: true }, where: { id: In(ids) } });
        return new Set(rows.map((row) => row.id));
    }

    /** The Chat's newest Message, by id, and its newest AI Message with background calls, without a word of either. */
    async newestReply(chatId: number): Promise<{ newestId: number | null; reply: MessageEntity | null }> {
        const [newest, reply] = await Promise.all([
            this.messages.findOne({ select: { id: true }, where: { chatId }, order: { position: 'DESC' } }),
            this.messages.findOne({
                select: { id: true, stateRevision: true, versionOrdinal: true, judgeStatus: true, memoryStatus: true },
                where: [
                    { chatId, judgeStatus: Not(IsNull()) },
                    { chatId, memoryStatus: Not(IsNull()) },
                ],
                order: { position: 'DESC' },
            }),
        ]);
        return { newestId: newest?.id ?? null, reply };
    }

    /** The Chat row alone, without its Messages. */
    findOne(chatId: number): Promise<ChatEntity | null> {
        return this.chats.findOne({ where: { id: chatId } });
    }

    createChat(fields: Partial<ChatEntity>): ChatEntity {
        return this.chats.create(fields);
    }

    saveChat(chat: ChatEntity): Promise<ChatEntity> {
        return this.chats.save(chat);
    }

    /** Moves every Chat on one Scene to another, or to free play when `toSceneId` is null. */
    async moveOffScene(sceneId: number, toSceneId: number | null): Promise<void> {
        await this.chats.update({ currentSceneId: sceneId }, { currentSceneId: toSceneId });
    }

    async setScene(chatIds: number[], sceneId: number): Promise<void> {
        if (chatIds.length === 0) return;
        await this.chats.update({ id: In(chatIds) }, { currentSceneId: sceneId });
    }

    /** One Chat's current Scene; null is free play. */
    async setCurrentScene(chatId: number, sceneId: number | null): Promise<void> {
        await this.chats.update({ id: chatId }, { currentSceneId: sceneId });
    }

    async setTitle(chatId: number, title: string): Promise<void> {
        await this.chats.update({ id: chatId }, { title });
    }

    async touchPlayed(chatId: number): Promise<void> {
        await this.chats.update({ id: chatId }, { lastPlayedAt: () => 'now()' });
    }

    /** Archives the Chat at the database's now, or unarchives it (.scratch/archive-a-chat/spec.md). */
    async setArchived(chatId: number, archived: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { archivedAt: archived ? () => 'now()' : null });
    }

    async deleteChat(chatId: number): Promise<void> {
        // Messages and their parts go through ON DELETE CASCADE.
        await this.chats.delete({ id: chatId });
    }

    /** Stores a User Message with the worn identity as a reference and a stamped name. */
    addUserMessage(
        chatId: number,
        position: number,
        text: string,
        identity: StampedIdentity,
        roll: { value: number; target: number; stat?: { name: string; bonus: number } | null } | null = null,
        face: FaceEmotion | null = null,
    ): Promise<MessageEntity> {
        return this.messages.save(
            this.messages.create({
                chatId,
                position,
                kind: MessageKind.User,
                text,
                identityName: identity.name,
                personaId: identity.personaId,
                roll: roll?.value ?? null,
                rollTarget: roll?.target ?? null,
                rollStat: roll?.stat?.name ?? null,
                rollBonus: roll?.stat?.bonus ?? null,
                // .scratch/your-faces/spec.md: the face the user picked as they sent it.
                face,
                faceBy: face ? 'user' : null,
            }),
        );
    }

    /** The Judge's guess of a User Message's face (.scratch/your-faces/spec.md); never over one the user picked. */
    async setJudgedFace(messageId: number, emotion: FaceEmotion): Promise<void> {
        await this.messages
            .createQueryBuilder()
            .update()
            .set({ face: emotion, faceBy: 'judge' })
            .where('id = :messageId', { messageId })
            .andWhere("(face_by IS NULL OR face_by = 'judge')")
            .execute();
    }

    /** Marks a Roll offer dismissed (.scratch/judge-rolls/spec.md); it still counts for the gap. */
    async dismissRollOffer(message: MessageEntity): Promise<void> {
        if (!message.rollOffer || message.rollOffer.dismissed) return;
        await this.messages.update({ id: message.id }, { rollOffer: { ...message.rollOffer, dismissed: true } });
    }

    /** Swaps the worn identity: a Persona's id, or null for the Story's Role. */
    async setPersona(chatId: number, personaId: number | null): Promise<void> {
        await this.chats.update({ id: chatId }, { personaId });
    }

    async setAutoRead(chatId: number, autoRead: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { autoRead });
    }

    /** Whether the Characters write Diary entries by themselves in this Chat (.scratch/diary/spec.md). */
    /** Whether each Character thinks before a reply in this Chat (.scratch/character-minds/spec.md). */
    async setCharacterThoughts(chatId: number, characterThoughts: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { characterThoughts });
    }

    async setCheckReplies(chatId: number, checkReplies: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { checkReplies });
    }

    /** The Thoughts kept with these Messages, in order. */
    async findThoughts(messageIds: number[]): Promise<MessageThoughtEntity[]> {
        if (messageIds.length === 0) return [];
        return this.thoughts.find({ where: { messageId: In(messageIds) }, order: { messageId: 'ASC', position: 'ASC' } });
    }

    /** Replaces the Thoughts kept with a Message: a reply written again keeps only its own. */
    async setThoughts(messageId: number, thoughts: Array<{ characterId: number; text: string }>): Promise<void> {
        await this.thoughts.delete({ messageId });
        if (thoughts.length > 0) await this.thoughts.insert(thoughts.map((thought, position) => ({ messageId, characterId: thought.characterId, position, text: thought.text })));
    }

    /** Whether Characters away from the moment do things on their own in this Chat (.scratch/meanwhile/spec.md). */
    async setCharactersLive(chatId: number, charactersLive: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { charactersLive });
    }

    async setHideUnmet(chatId: number, hideUnmet: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { hideUnmet });
    }

    async setAutoDiary(chatId: number, autoDiary: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { autoDiary });
    }

    async setDressStage(chatId: number, dressStage: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { dressStage });
    }

    /** Whether the Judge may suggest an Ending in this Chat (.scratch/endings/spec.md). */
    async setEndingSuggestions(chatId: number, endingSuggestions: boolean): Promise<void> {
        await this.chats.update({ id: chatId }, { endingSuggestions });
    }

    async setAuthorsNote(chatId: number, authorsNote: string): Promise<void> {
        await this.chats.update({ id: chatId }, { authorsNote });
    }

    async setNotebook(chatId: number, notebook: string): Promise<void> {
        await this.chats.update({ id: chatId }, { notebook });
    }

    /** Replaces the Characters sitting out of a Chat with `characterIds`, in one transaction. */
    async setSittingOut(chatId: number, characterIds: number[]): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            await manager.delete(ChatSittingOutEntity, { chatId });
            const rows = [...new Set(characterIds)].map((characterId) => manager.create(ChatSittingOutEntity, { chatId, characterId }));
            if (rows.length > 0) await manager.save(rows);
        });
    }

    /**
     * Stores a Story so far covering the Messages through position `through`, and clears any
     * failure. The user's own text is also kept as the corrections every later rewrite gets.
     */
    async setStorySoFar(chatId: number, text: string, through: number, by: StorySoFarAuthor): Promise<void> {
        await this.chats.update(
            { id: chatId },
            {
                storySoFar: text,
                storySoFarThrough: through,
                storySoFarBy: by,
                storySoFarUpdatedAt: () => 'now()',
                storySoFarFailed: null,
                ...(by === 'user' ? { storySoFarCorrections: text } : {}),
            },
        );
    }

    /** Records why an update failed; the Story so far it had stays as it was. */
    async setStorySoFarFailed(chatId: number, reason: string): Promise<void> {
        await this.chats.update({ id: chatId }, { storySoFarFailed: reason });
    }

    /** The Chat has no Story so far again. */
    async clearStorySoFar(chatId: number): Promise<void> {
        await this.chats.update(
            { id: chatId },
            {
                storySoFar: null,
                storySoFarThrough: null,
                storySoFarBy: 'ai',
                storySoFarUpdatedAt: null,
                storySoFarFailed: null,
                storySoFarCorrections: null,
            },
        );
    }

    /**
     * Stores an AI Message with its parts in one transaction, so a partial one never exists.
     * `background` is the status of both background calls: pending for a reply the judge and
     * the extraction will look at, null for the Opening.
     */
    addAiMessage(
        chatId: number,
        position: number,
        model: string,
        parts: NewMessagePart[],
        background: BackgroundStatus | null,
        documentPassages: DocumentPassagesUsed | null = null,
        memory: TurnMemoryRecord | null = null,
        epilogue = false,
        /** .scratch/reach-outs/spec.md: a Character's message of their own while the user was away. */
        reachOut = false,
    ): Promise<MessageEntity> {
        return this.dataSource.transaction(async (manager) => {
            const message = await manager.save(
                manager.create(MessageEntity, {
                    chatId,
                    position,
                    kind: MessageKind.Ai,
                    model,
                    epilogue,
                    reachOut,
                    documentPassages,
                    ...memoryColumns(memory),
                    judgeStatus: background,
                    judgeError: null,
                    memoryStatus: background,
                    memoryError: null,
                }),
            );
            message.parts = await manager.save(partEntities(manager, message.id, parts));
            return message;
        });
    }

    /** The search query a turn recorded on its AI Message, or null when it made none (or no turn wrote it). */
    async contextQueryOf(messageId: number): Promise<{ vector: number[]; model: string } | null> {
        const rows: Array<{ context_query: number[] | null; context_query_model: string | null }> = await this.dataSource.query(
            'SELECT "context_query", "context_query_model" FROM "message" WHERE "id" = $1',
            [messageId],
        );
        const row = rows[0];
        return row?.context_query && row.context_query_model ? { vector: row.context_query, model: row.context_query_model } : null;
    }

    findMessage(messageId: number): Promise<MessageEntity | null> {
        return this.messages.findOne({ where: { id: messageId }, relations: { parts: true } });
    }

    async setJudgeStatus(messageId: number, status: BackgroundStatus, error: string | null = null): Promise<void> {
        await this.messages.update({ id: messageId }, { judgeStatus: status, judgeError: error });
    }

    async setMemoryStatus(messageId: number, status: BackgroundStatus, error: string | null = null): Promise<void> {
        await this.messages.update({ id: messageId }, { memoryStatus: status, memoryError: error });
    }

    /**
     * Overwrites a User Message's text, stamps it with the identity worn now, and deletes
     * every Message after it, in one transaction. Nothing is kept of the old text or the
     * deleted Messages.
     */
    rewriteUserMessage(message: MessageEntity, text: string, identity: StampedIdentity): Promise<void> {
        return this.dataSource.transaction(async (manager) => {
            await deleteAfter(manager, message);
            await manager.update(
                MessageEntity,
                { id: message.id },
                { text, identityName: identity.name, personaId: identity.personaId },
            );
        });
    }

    /**
     * Replaces an AI Message's parts and deletes every Message after it, in one transaction.
     * The Message keeps its id, model and time.
     */
    rewriteAiMessage(message: MessageEntity, parts: NewMessagePart[]): Promise<void> {
        return this.dataSource.transaction(async (manager) => {
            await deleteAfter(manager, message);
            await manager.delete(MessagePartEntity, { messageId: message.id });
            await manager.save(partEntities(manager, message.id, parts));
            await manager.update(MessageEntity, { id: message.id }, { aloneWish: null, presentCharacterIds: null });
        });
    }

    /**
     * Regenerate's new reply, written into the newest AI Message (spec: .scratch/swipe/spec.md).
     * In one transaction: the shown version is kept as a version row, with its Snapshots; the new
     * parts become the last version, with both background calls pending; and past `maxVersions`
     * in all, the oldest version rows go (their Snapshots stay in the Gallery, unlinked).
     */
    replaceReply(
        message: MessageEntity,
        model: string,
        parts: NewMessagePart[],
        maxVersions: number,
        documentPassages: DocumentPassagesUsed | null = null,
        memory: TurnMemoryRecord | null = null,
    ): Promise<void> {
        return this.dataSource.transaction(async (manager) => {
            // The new turn's own search and Memory choice replace the old one's records (.scratch/documents/spec.md).
            await manager.update(MessageEntity, { id: message.id }, { documentPassages, ...memoryColumns(memory) });
            const shown = message.versionOrdinal ?? 1;
            const kept = await manager.find(ReplyVersionEntity, { where: { messageId: message.id }, order: { ordinal: 'ASC' } });
            const putAway = await this.putAway(manager, message, shown);
            const ordinal = Math.max(shown, ...kept.map((version) => version.ordinal)) + 1;
            const over = kept.length + 2 - maxVersions;
            const dropped = [...kept, putAway].sort((a, b) => a.ordinal - b.ordinal).slice(0, Math.max(0, over));
            if (dropped.length > 0) await manager.delete(ReplyVersionEntity, { id: In(dropped.map((version) => version.id)) });
            await this.showParts(manager, message.id, model, parts, ordinal);
        });
    }

    /**
     * Shows another Reply version, in one transaction: the shown one is put away with its
     * Snapshots, and the chosen row's parts and Snapshots come back under the Message, with both
     * background calls pending.
     */
    chooseVersion(message: MessageEntity, chosen: ReplyVersionEntity): Promise<void> {
        return this.dataSource.transaction(async (manager) => {
            await this.putAway(manager, message, message.versionOrdinal ?? 1);
            await manager.query('UPDATE "snapshot" SET "message_id" = $1, "reply_version_id" = NULL WHERE "reply_version_id" = $2', [
                message.id,
                chosen.id,
            ]);
            await manager.delete(ReplyVersionEntity, { id: chosen.id });
            await this.showParts(manager, message.id, chosen.model, chosen.parts, chosen.ordinal);
        });
    }

    /** Drops every Reply version not shown in the Chat; their Snapshots stay in the Gallery, unlinked. */
    async dropReplyVersions(chatId: number): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            const ids = (await manager.find(MessageEntity, { where: { chatId, versionOrdinal: Not(IsNull()) }, select: { id: true } })).map(
                (message) => message.id,
            );
            if (ids.length === 0) return;
            await manager.delete(ReplyVersionEntity, { messageId: In(ids) });
            await manager.update(MessageEntity, { id: In(ids) }, { versionOrdinal: null });
        });
    }

    /** Stores the shown version of `message` as a version row, moving its Snapshots onto that row. */
    private async putAway(manager: EntityManager, message: MessageEntity, ordinal: number): Promise<ReplyVersionEntity> {
        const row = await manager.save(
            manager.create(ReplyVersionEntity, {
                messageId: message.id,
                ordinal,
                model: message.model ?? '',
                parts: [...message.parts].sort((a, b) => a.position - b.position).map((part) => part.toResponse()),
                writtenAt: message.createdAt,
            }),
        );
        await manager.query('UPDATE "snapshot" SET "message_id" = NULL, "reply_version_id" = $1 WHERE "message_id" = $2', [
            row.id,
            message.id,
        ]);
        return row;
    }

    /** Puts `parts` under the Message as its shown version, with both background calls pending. */
    private async showParts(manager: EntityManager, messageId: number, model: string, parts: NewMessagePart[], ordinal: number): Promise<void> {
        await manager.delete(MessagePartEntity, { messageId });
        await manager.save(partEntities(manager, messageId, parts));
        await manager.update(
            MessageEntity,
            { id: messageId },
            {
                model,
                versionOrdinal: ordinal,
                judgeStatus: BackgroundStatus.Pending,
                judgeError: null,
                aloneWish: null,
                presentCharacterIds: null,
                memoryStatus: BackgroundStatus.Pending,
                memoryError: null,
            },
        );
        // A Reach-out is never judged or extracted from (.scratch/reach-outs/spec.md), whichever version shows.
        await manager.query('UPDATE "message" SET "judge_status" = NULL, "memory_status" = NULL WHERE "id" = $1 AND "reach_out"', [messageId]);
    }

    /** The distinct stamped names of the Story's speech parts that have no Character link. */
    async unlinkedSpeakerNames(storyId: number): Promise<string[]> {
        const rows: Array<{ speaker_name: string }> = await this.dataSource.query(
            `SELECT DISTINCT part."speaker_name"
               FROM "message_part" part
               JOIN "message" message ON message."id" = part."message_id"
               JOIN "chat" chat ON chat."id" = message."chat_id"
              WHERE chat."story_id" = $1 AND part."kind" = 'speech' AND part."character_id" IS NULL AND part."speaker_name" IS NOT NULL`,
            [storyId],
        );
        return rows.map((row) => row.speaker_name);
    }

    /**
     * Links the Story's speech parts that have no Character and carry one of the given stamped names
     * to that Character, in one transaction. Parts with a Character, their names and texts are untouched.
     */
    async linkSpeakers(storyId: number, links: Array<{ speakerName: string; characterId: number }>): Promise<void> {
        if (links.length === 0) return;
        await this.dataSource.transaction(async (manager) => {
            for (const link of links) {
                await manager.query(
                    `UPDATE "message_part" part SET "character_id" = $3
                       FROM "message" message, "chat" chat
                      WHERE message."id" = part."message_id" AND chat."id" = message."chat_id" AND chat."story_id" = $1
                        AND part."kind" = 'speech' AND part."character_id" IS NULL AND part."speaker_name" = $2`,
                    [storyId, link.speakerName, link.characterId],
                );
            }
        });
    }

    /** Deletes one Message for good; its parts go through ON DELETE CASCADE. */
    async deleteMessage(messageId: number): Promise<void> {
        await this.messages.delete({ id: messageId });
    }

    /** Deletes every Message of the Chat; their parts go through ON DELETE CASCADE. */
    async clearMessages(chatId: number): Promise<void> {
        await this.messages.delete({ chatId });
    }

    /** Every Thai reading of the given Messages, all fingerprints, in one query. */
    async findThaiReadings(messageIds: number[]): Promise<ThaiReadingEntity[]> {
        if (messageIds.length === 0) return [];
        return this.thaiReadings.find({ where: { messageId: In(messageIds) } });
    }

    /** The reading of one Message's text under `fingerprint`, if one was made. */
    findThaiReading(messageId: number, fingerprint: string): Promise<ThaiReadingEntity | null> {
        return this.thaiReadings.findOne({ where: { messageId, sourceFingerprint: fingerprint } });
    }

    /**
     * Inserts a reading under its fingerprint; one already there for that fingerprint (a double
     * tap) is kept. Answers that Message's readings, newest first, or null when the Message is
     * gone (deleted while its reading was being made).
     */
    async insertThaiReading(messageId: number, fingerprint: string, text: string): Promise<ThaiReadingEntity[] | null> {
        try {
            await this.thaiReadings.createQueryBuilder().insert().into(ThaiReadingEntity).values({ messageId, sourceFingerprint: fingerprint, text }).orIgnore().execute();
        } catch (error) {
            // 23503, foreign_key_violation: the Message went meanwhile, its readings with it.
            const failed = error as { code?: string; driverError?: { code?: string } };
            if ((failed.code ?? failed.driverError?.code) === '23503') return null;
            throw error;
        }
        return this.thaiReadings.find({ where: { messageId }, order: { createdAt: 'DESC', id: 'DESC' } });
    }

    async deleteThaiReadings(ids: number[]): Promise<void> {
        if (ids.length > 0) await this.thaiReadings.delete({ id: In(ids) });
    }
}

function deleteAfter(manager: EntityManager, message: MessageEntity): Promise<unknown> {
    return manager.delete(MessageEntity, { chatId: message.chatId, position: MoreThan(message.position) });
}

function partEntities(manager: EntityManager, messageId: number, parts: NewMessagePart[]): MessagePartEntity[] {
    return parts.map((part, index) =>
        manager.create(MessagePartEntity, {
            messageId,
            position: index,
            kind: part.kind === 'speech' ? MessagePartKind.Speech : MessagePartKind.Narration,
            characterId: part.kind === 'speech' ? part.characterId : null,
            speakerName: part.kind === 'speech' ? part.speakerName : null,
            text: part.text,
        }),
    );
}
