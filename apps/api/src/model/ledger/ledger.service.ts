import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, MoreThanOrEqual, Repository } from 'typeorm';

import { ChatEntity, TimeOfDay } from '../chat/entities/chat.entity.js';
import { BackgroundStatus, MessageEntity } from '../chat/entities/message.entity.js';
import type { AloneWish } from '../chat/entities/message.entity.js';
import { BeliefAuthor, BeliefEntity, BeliefSnapshot } from '../memory/entities/belief.entity.js';
import { MemoryKnownByEntity } from '../memory/entities/memory-known-by.entity.js';
import { MemoryAuthor, MemoryEntity, MemorySnapshot } from '../memory/entities/memory.entity.js';
import { createMemory, setKnownBy } from '../memory/memory.service.js';
import type { Emotion, FaceEmotion } from '../story/emotion.js';
import { EventProposal, GaugeDirection, SuddenEventEntity } from '../story/entities/sudden-event.entity.js';
import { BondLevels } from './bond-axes.js';
import { ArcStepEntity } from './entities/arc-step.entity.js';
import { BeliefChangeEntity, BeliefChangeKind } from './entities/belief-change.entity.js';
import { BondChangeEntity } from './entities/bond-change.entity.js';
import { BondStretchEntity } from './entities/bond-stretch.entity.js';
import { ChatArcDirectionEntity } from './entities/chat-arc-direction.entity.js';
import { MemoryChangeEntity, MemoryChangeKind } from './entities/memory-change.entity.js';
import { SceneAdvanceEntity } from './entities/scene-advance.entity.js';
import { SuddenEventStepEntity, SuddenEventStepKind } from './entities/sudden-event-step.entity.js';
import { DetailChangeEntity, DetailKind } from './entities/detail-change.entity.js';
import { DiaryEntryEntity } from './entities/diary-entry.entity.js';
import { MeanwhileEntity } from './entities/meanwhile.entity.js';
import { EndingReachedEntity } from './entities/ending-reached.entity.js';
import { SecretRevealEntity } from './entities/secret-reveal.entity.js';
import { TimeChangeEntity } from './entities/time-change.entity.js';
import { ChatVisitedPlaceEntity } from '../room/room.entities.js';
import { placeKey } from '../stage/room-layout.js';

/** A StartingBond as it is seeded into a Chat: no event, no causing Message. */
export interface BondSeed {
    fromCharacterId: number;
    toCharacterId: number | null;
    label: string;
    description: string;
    /** Its starting levels on the Bond axes (.scratch/bond-axes/spec.md, "Storage"). */
    levels: BondLevels;
}

/** A Starting Belief as it is seeded into a Chat: the author's, with no causing Message. */
export interface BeliefSeed {
    characterId: number;
    text: string;
}

export interface ArcDirectionSeed {
    characterId: number;
    text: string;
}

export interface NewBondChange {
    fromCharacterId: number;
    toCharacterId: number | null;
    label: string;
    description: string;
    /** Its levels after the change; null while the Bond has none yet. */
    levels: BondLevels | null;
    before: { label: string; description: string } | null;
    event: string;
}

export interface NewArcStep {
    characterId: number;
    step: string;
    event: string;
}

export interface NewSceneAdvance {
    /** Null only for a user's Move on from free play (.scratch/scene-chapters/spec.md). */
    fromSceneId: number | null;
    fromSceneName: string;
    toSceneId: number | null;
    toSceneName: string | null;
    event: string;
}

export interface NewTimeChange {
    fromTime: TimeOfDay | null;
    toTime: TimeOfDay;
}

/** A Place, the Weather or one Character's Outfit as a judged reply set it (.scratch/info-box/spec.md), after the apply rules. */
export interface NewDetailChange {
    kind: DetailKind;
    /** The Character an Outfit is of; null for the Place and the Weather. */
    characterId: number | null;
    value: string;
}

/** What a judged reply did to a Sudden event (.scratch/sudden-events/spec.md), after the apply rules. */
export interface NewSuddenEventStep {
    suddenEventId: number;
    kind: SuddenEventStepKind;
    gauge: number;
    turnsLeft: number;
    reason: string;
}

/** A Sudden event the Judge proposed in one Chat (.scratch/ai-events/spec.md), after the apply rules. */
export interface NewChatEvent {
    name: string;
    trigger: string;
    gauge: string;
    direction: GaugeDirection;
    turns: number;
    success: string;
    failure: string;
    reason: string;
}

/** The emotion the judge tagged one speech part of the judged Message with (.scratch/expressions/spec.md). */
export interface PartEmotion {
    partId: number;
    emotion: Emotion;
}

/** A Chat reaching an Ending, as a judged reply showed it (.scratch/endings/spec.md), after the apply rules. */
export interface NewEndingReached {
    /** The author's Ending; null for one the Judge suggested. */
    endingId: number | null;
    /** A suggested Ending's name; null for the author's. */
    name: string | null;
    reason: string;
}

/** What one judgement changed, recorded together against the AI Message that caused it. */
export interface MessageChanges {
    bonds: NewBondChange[];
    arcs: NewArcStep[];
    scene: NewSceneAdvance | null;
    /** The Time of day moving on; null or left out when it stayed. */
    time?: NewTimeChange | null;
    /** The Sudden event step this reply made; null or left out when it made none. */
    suddenEvent?: NewSuddenEventStep | null;
    /** The Place, the Weather and the Outfits this reply set; left out or empty when it set none. */
    details?: NewDetailChange[];
    /** The Ending this reply reached; null or left out when it reached none. */
    ending?: NewEndingReached | null;
    /** A Sudden event this reply's judgement proposed (.scratch/ai-events/spec.md); null or left out when none. */
    newEvent?: NewChatEvent | null;
    /**
     * The emotion of each tagged speech part of the Message; every other part of it is cleared. Not
     * ledger rows: nothing rolls them back, since whatever undoes a judgement replaces the parts.
     * Left out, the parts are not touched.
     */
    emotions?: PartEmotion[];
    /**
     * The Judge's guess of the face on the User Message the reply answers (.scratch/your-faces/spec.md).
     * Never over one the user picked; left out, that Message keeps what it has.
     */
    userFace?: { messageId: number; emotion: FaceEmotion };
    /**
     * The Roll offer the judgement made (.scratch/judge-rolls/spec.md), written on the Message: null
     * for none, which clears an earlier one. Left out, the Message keeps what it has.
     */
    rollOffer?: { stakes: string; stat: string | null } | null;
    /** The Secrets this reply revealed, by id (.scratch/secret-reveals/spec.md); left out or empty when none. */
    secretReveals?: number[];
    /** What the Judge read in the user's line in a Quiet Story; left out, the Message keeps what it has. */
    alone?: AloneWish | null;
    /** Characters actually there in a Quiet Story; left out, the Message keeps what it has. */
    presentCharacterIds?: number[];
}

/**
 * One operation an extraction asks for, after the apply rules (spec: "Memory extraction").
 * A merge arrives as its deletes plus its add, all with the same event. Applied in order.
 */
export type NewMemoryChange =
    | { kind: 'add'; text: string; knownBy: number[]; event: string }
    | { kind: 'update'; memoryId: number; text: string; event: string }
    | { kind: 'delete'; memoryId: number; event: string }
    | { kind: 'archive'; memoryId: number; event: string }
    | { kind: 'known_by'; memoryId: number; add: number[]; event: string };

/**
 * What an extraction does to the Beliefs, after the apply rules (.scratch/memory-by-meaning/spec.md,
 * "Beliefs"): a Belief made, or an active one given up. Applied in order, after the Memory changes.
 */
export type NewBeliefChange =
    | { kind: 'add'; characterId: number; text: string; contradictsMemoryId: number | null; event: string }
    | { kind: 'give_up'; beliefId: number; event: string };

/** Everything the ledger holds for a Chat, oldest first. */
export interface LedgerState {
    bondChanges: BondChangeEntity[];
    arcSteps: ArcStepEntity[];
    sceneAdvances: SceneAdvanceEntity[];
    arcDirections: ChatArcDirectionEntity[];
    /** Every Sudden event step of the Chat (.scratch/sudden-events/spec.md): its event state is read from them. */
    suddenEventSteps: SuddenEventStepEntity[];
    /** Every Place, Weather and Outfit record of the Chat (.scratch/info-box/spec.md): the newest of each is current. */
    detailChanges: DetailChangeEntity[];
    /** The Chat's record of reaching an Ending (.scratch/endings/spec.md); at most one in practice. */
    endingsReached: EndingReachedEntity[];
    /** The Sudden events the Chat made up (.scratch/ai-events/spec.md), every proposal, oldest first. */
    chatSuddenEvents: SuddenEventEntity[];
    /** The Secrets the Chat has revealed (.scratch/secret-reveals/spec.md), in the order they came out. */
    secretReveals: SecretRevealEntity[];
}

/** Counts by kind for the rollback notice (spec: "3 Memories rolled back"). */
export interface RollbackCounts {
    memoryChanges: number;
    bondChanges: number;
    arcSteps: number;
    sceneAdvances: number;
}

/**
 * The change ledger (spec: "Change ledger and rollback"): every AI-made change to Memory,
 * Bonds, Arcs, the Scene and the Time of day as a record against its causing AI Message, so a
 * rewind can undo them. Small interface: seed, record for a Message (the judge's changes, or
 * the extraction's), roll back from a Message, clear. Rollback undoes newest first and returns
 * counts by kind.
 */
@Injectable()
export class LedgerModelService {
    constructor(
        @InjectDataSource() private readonly dataSource: DataSource,
        @InjectRepository(BondChangeEntity) private readonly bondChanges: Repository<BondChangeEntity>,
        @InjectRepository(BondStretchEntity) private readonly bondStretches: Repository<BondStretchEntity>,
        @InjectRepository(ArcStepEntity) private readonly arcSteps: Repository<ArcStepEntity>,
        @InjectRepository(SceneAdvanceEntity) private readonly sceneAdvances: Repository<SceneAdvanceEntity>,
        @InjectRepository(ChatArcDirectionEntity) private readonly arcDirections: Repository<ChatArcDirectionEntity>,
        @InjectRepository(SuddenEventStepEntity) private readonly suddenEventSteps: Repository<SuddenEventStepEntity>,
        @InjectRepository(DetailChangeEntity) private readonly detailChanges: Repository<DetailChangeEntity>,
        @InjectRepository(DiaryEntryEntity) private readonly diaryEntries: Repository<DiaryEntryEntity>,
        @InjectRepository(MeanwhileEntity) private readonly meanwhiles: Repository<MeanwhileEntity>,
        @InjectRepository(EndingReachedEntity) private readonly endingsReached: Repository<EndingReachedEntity>,
    ) {}

    /**
     * Seeds a Chat's first BondChanges from StartingBonds, copies the Arc directions in, and writes one
     * Belief per Starting Belief (.scratch/memory-by-meaning/spec.md), the author's, tied to no Message.
     */
    seed(chatId: number, bonds: BondSeed[], directions: ArcDirectionSeed[], beliefs: BeliefSeed[] = []): Promise<void> {
        return this.dataSource.transaction(async (manager) => {
            await manager.save(
                bonds.map((bond) =>
                    manager.create(BondChangeEntity, {
                        chatId,
                        fromCharacterId: bond.fromCharacterId,
                        toCharacterId: bond.toCharacterId,
                        label: bond.label,
                        description: bond.description,
                        beforeLabel: null,
                        beforeDescription: null,
                        ...levelColumns(bond.levels),
                        event: null,
                        messageId: null,
                    }),
                ),
            );
            await manager.save(
                directions.map((direction) =>
                    manager.create(ChatArcDirectionEntity, {
                        chatId,
                        characterId: direction.characterId,
                        text: direction.text,
                    }),
                ),
            );
            for (const belief of beliefs) {
                await manager.save(
                    manager.create(BeliefEntity, {
                        chatId,
                        characterId: belief.characterId,
                        text: belief.text,
                        contradictsMemoryId: null,
                        writtenBy: BeliefAuthor.User,
                        messageId: null,
                        givenUpMessageId: null,
                    }),
                );
            }
        });
    }

    /**
     * Copies a Character's Arc direction into each of `chatIds` that holds no copy for it yet
     * (spec: "Add Character … its Arc directions are copied in"). A Chat that already holds one
     * keeps it, since the author's later edits reach only new or reset Chats.
     */
    async copyArcDirectionWhereMissing(chatIds: number[], direction: ArcDirectionSeed): Promise<void> {
        if (chatIds.length === 0) return;
        const held = await this.arcDirections.find({
            where: { chatId: In(chatIds), characterId: direction.characterId },
            select: { chatId: true },
        });
        const holding = new Set(held.map((row) => row.chatId));
        const missing = chatIds.filter((chatId) => !holding.has(chatId));
        await this.arcDirections.save(
            missing.map((chatId) =>
                this.arcDirections.create({ chatId, characterId: direction.characterId, text: direction.text }),
            ),
        );
    }

    async state(chatId: number): Promise<LedgerState> {
        const [bondChanges, arcSteps, sceneAdvances, arcDirections, suddenEventSteps, detailChanges, endingsReached, chatSuddenEvents, secretReveals] = await Promise.all([
            this.bondChanges.find({ where: { chatId }, order: { id: 'ASC' } }),
            this.arcSteps.find({ where: { chatId }, order: { id: 'ASC' } }),
            this.sceneAdvances.find({ where: { chatId }, order: { id: 'ASC' } }),
            this.arcDirections.find({ where: { chatId }, order: { id: 'ASC' } }),
            this.suddenEventStepsOf(chatId),
            this.detailChangesOf(chatId),
            this.endingsReachedOf([chatId]),
            this.chatSuddenEventsOf(chatId),
            this.secretRevealsOf(chatId),
        ]);
        return { bondChanges, arcSteps, sceneAdvances, arcDirections, suddenEventSteps, detailChanges, endingsReached, chatSuddenEvents, secretReveals };
    }

    /** The Secrets the Chat has revealed (.scratch/secret-reveals/spec.md), in the order they came out. */
    secretRevealsOf(chatId: number): Promise<SecretRevealEntity[]> {
        return this.dataSource.getRepository(SecretRevealEntity).find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /** The records of these Chats reaching an Ending (.scratch/endings/spec.md), oldest first. */
    endingsReachedOf(chatIds: number[]): Promise<EndingReachedEntity[]> {
        if (chatIds.length === 0) return Promise.resolve([]);
        return this.endingsReached.find({ where: { chatId: In(chatIds) }, order: { id: 'ASC' } });
    }

    /**
     * Waves away the Chat's suggested Ending (.scratch/endings/spec.md): its record goes, and the
     * Judge suggests no more in this Chat. Answers false when the Chat has none.
     */
    dismissSuggestedEnding(chatId: number): Promise<boolean> {
        return this.dataSource.transaction(async (manager) => {
            const result = await manager.delete(EndingReachedEntity, { chatId, endingId: IsNull() });
            if ((result.affected ?? 0) === 0) return false;
            await manager.update(ChatEntity, { id: chatId }, { endingSuggestions: false });
            return true;
        });
    }

    /** The Chat's Diary entries (.scratch/diary/spec.md), every Character's, oldest first. */
    diaryEntriesOf(chatId: number): Promise<DiaryEntryEntity[]> {
        return this.diaryEntries.find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /**
     * Keeps an entry a Character wrote, against the AI Message the story stood at. With `expected`
     * (an entry the Character writes by themselves), the check and the write are one transaction:
     * the entry is kept only while that Message is still the same AI Message at the same revision
     * and position. A newer Message is no reason to drop it. Returns null when the reply was taken
     * back or replaced meanwhile.
     */
    addDiaryEntry(
        entry: { chatId: number; characterId: number; messageId: number; moment: string | null; text: string; innerLife: string | null },
        expected?: { revision: number; position: number },
    ): Promise<DiaryEntryEntity | null> {
        if (!expected) return this.diaryEntries.save(this.diaryEntries.create(entry));
        return this.dataSource.transaction(async (manager) => {
            if (!(await this.replyAtRevision(manager, entry.chatId, entry.messageId, expected))) return null;
            return manager.save(manager.create(DiaryEntryEntity, entry));
        });
    }

    /** Deletes one entry of the Chat; false when the Chat has none with that id. */
    async deleteDiaryEntry(chatId: number, entryId: number): Promise<boolean> {
        const result = await this.diaryEntries.delete({ id: entryId, chatId });
        return (result.affected ?? 0) > 0;
    }

    /** The Chat's Meanwhiles (.scratch/meanwhile/spec.md), every Character's, oldest first. */
    meanwhilesOf(chatId: number): Promise<MeanwhileEntity[]> {
        return this.meanwhiles.find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /** The newest Diary entry, Meanwhile and Bond change of a Chat by id, 0 for none: what the work after a reply writes last. */
    async newestLaterRecords(chatId: number): Promise<{ diaryId: number; meanwhileId: number; bondChangeId: number }> {
        const [diaryId, meanwhileId, bondChangeId] = await Promise.all([
            this.diaryEntries.maximum('id', { chatId }),
            this.meanwhiles.maximum('id', { chatId }),
            this.bondChanges.maximum('id', { chatId }),
        ]);
        return { diaryId: diaryId ?? 0, meanwhileId: meanwhileId ?? 0, bondChangeId: bondChangeId ?? 0 };
    }

    /**
     * Keeps what Characters away from the moment did, all against the AI Message they came after,
     * in one transaction: for each, a Memory only they know (recorded as an addition, so a rewind
     * takes it), their Goal changed when it moved (a Goal detail record), and the Meanwhile itself.
     * Returns the ids of the Memories added, which are then embedded; an empty list when the reply
     * changed since the run began and nothing was written.
     *
     * The check and the write are one transaction, the same as recordBondStretch: lock the target
     * Message, confirm it is still the same revision and still the newest Message, and only then
     * write. A late result from a reply that was regenerated, switched to another version, edited,
     * deleted or rolled back returns an empty list and writes nothing.
     */
    recordMeanwhile(
        chatId: number,
        messageId: number,
        entries: Array<{ characterId: number; text: string; goal: string | null }>,
        expected: { revision: number; position: number },
    ): Promise<number[]> {
        return this.dataSource.transaction(async (manager) => {
            if (!(await this.replyStillCurrent(manager, chatId, messageId, expected))) return [];
            const added: number[] = [];
            for (const entry of entries) {
                const memory = await createMemory(manager, {
                    chatId,
                    text: entry.text,
                    knownBy: [entry.characterId],
                    writtenBy: MemoryAuthor.Ai,
                    locked: false,
                    archived: false,
                    messageId,
                });
                await manager.save(
                    manager.create(MemoryChangeEntity, { chatId, memoryId: memory.id, kind: MemoryChangeKind.Add, before: null, after: memory.snapshot(), event: 'Meanwhile', messageId }),
                );
                if (entry.goal !== null) {
                    await manager.save(manager.create(DetailChangeEntity, { chatId, messageId, kind: DetailKind.Goal, characterId: entry.characterId, value: entry.goal }));
                }
                await manager.save(manager.create(MeanwhileEntity, { chatId, messageId, characterId: entry.characterId, text: entry.text, memoryId: memory.id }));
                added.push(memory.id);
            }
            return added;
        });
    }

    /**
     * Inside a transaction: locks the target AI Message and confirms it is still the same AI
     * Message at the expected revision and position. Rollback bumps state_revision in the same
     * transaction that locks the Messages it undoes, so a late writer either sees the new revision
     * or runs before the rollback and is undone with it.
     */
    private async replyAtRevision(
        manager: EntityManager,
        chatId: number,
        messageId: number,
        expected: { revision: number; position: number },
    ): Promise<boolean> {
        const locked: Array<{ id: number; kind: string; position: number; state_revision: number }> = await manager.query(
            `SELECT "id", "kind", "position", "state_revision" FROM "message" WHERE "id" = $1 AND "chat_id" = $2 FOR UPDATE`,
            [messageId, chatId],
        );
        return locked.length === 1 && locked[0].kind === 'ai' && locked[0].state_revision === expected.revision && locked[0].position === expected.position;
    }

    /**
     * Inside a transaction: the target AI Message is still at the expected revision and position,
     * and has no newer Message in the Chat. Used by writers whose result belongs to the newest reply
     * only (Meanwhile, Bond stretch).
     */
    private async replyStillCurrent(
        manager: EntityManager,
        chatId: number,
        messageId: number,
        expected: { revision: number; position: number },
    ): Promise<boolean> {
        if (!(await this.replyAtRevision(manager, chatId, messageId, expected))) return false;
        const newer: Array<{ id: number }> = await manager.query(
            `SELECT "id" FROM "message" WHERE "chat_id" = $1 AND "position" > $2 ORDER BY "position" DESC LIMIT 1`,
            [chatId, expected.position],
        );
        return newer.length === 0;
    }

    /** The Chat's Place, Weather and Outfit records alone, oldest first: the newest of each is current. */
    detailChangesOf(chatId: number): Promise<DetailChangeEntity[]> {
        return this.detailChanges.find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /** The newest Place and look of each given Chat, in one query (.scratch/ink-look/issues/01-signature-and-last-line-api.md). */
    placesNowOf(chatIds: number[]): Promise<Array<{ chatId: number; kind: DetailKind.Place | DetailKind.Look; value: string }>> {
        if (chatIds.length === 0) return Promise.resolve([]);
        return this.dataSource.query(
            `SELECT DISTINCT ON ("chat_id", "kind") "chat_id" AS "chatId", "kind", "value" FROM "detail_change"
             WHERE "chat_id" = ANY($1) AND "kind" IN ('place', 'look') ORDER BY "chat_id", "kind", "id" DESC`,
            [chatIds],
        );
    }

    /**
     * The user's own Now note for one Character (.scratch/growing-cards/spec.md): a detail record tied
     * to no Message, so no rewind takes it away; "" clears the note. It is the newest record, so it is
     * current until a later judgement changes the note.
     */
    async setUserNowNote(chatId: number, characterId: number, value: string): Promise<void> {
        await this.detailChanges.save(this.detailChanges.create({ chatId, kind: DetailKind.Now, characterId, value, messageId: null }));
    }

    /**
     * The user's own Condition for themselves (`characterId` null) or one Character
     * (.scratch/scene-state/spec.md): tied to no Message, like a Now note; "" clears it.
     */
    async setUserCondition(chatId: number, characterId: number | null, value: string): Promise<void> {
        await this.detailChanges.save(this.detailChanges.create({ chatId, kind: DetailKind.Condition, characterId, value, messageId: null }));
    }

    /**
     * The user's own Established fact (.scratch/facts-panel/spec.md), `topic: fact`, or `topic: ` to
     * delete it: a detail record tied to no Message, like the user's Now note, so no rewind takes it away.
     */
    async setUserFact(chatId: number, value: string): Promise<void> {
        await this.detailChanges.save(this.detailChanges.create({ chatId, kind: DetailKind.Fact, characterId: null, value, messageId: null }));
    }

    /**
     * The user's own Item (.scratch/story-items/spec.md), its JSON value, or a removal: a detail record
     * tied to no Message, like the user's fact, so no rewind takes it away.
     */
    async setUserItem(chatId: number, value: string): Promise<void> {
        await this.detailChanges.save(this.detailChanges.create({ chatId, kind: DetailKind.Item, characterId: null, value, messageId: null }));
    }

    /**
     * The user's own person met (.scratch/people-met/spec.md), its JSON value, or a removal: a detail
     * record tied to no Message, like the user's fact, so no rewind takes it away.
     */
    async setUserPerson(chatId: number, value: string): Promise<void> {
        await this.detailChanges.save(this.detailChanges.create({ chatId, kind: DetailKind.Person, characterId: null, value, messageId: null }));
    }

    /**
     * The user's own loose end (.scratch/open-threads/spec.md), its JSON value, or a removal: a
     * detail record tied to no Message, like the user's fact, so no rewind takes it away.
     */
    async setUserLoose(chatId: number, value: string): Promise<void> {
        await this.detailChanges.save(this.detailChanges.create({ chatId, kind: DetailKind.LooseEnd, characterId: null, value, messageId: null }));
    }

    /** The Sudden events the Chat made up (.scratch/ai-events/spec.md), every proposal, oldest first. */
    chatSuddenEventsOf(chatId: number): Promise<SuddenEventEntity[]> {
        return this.dataSource.getRepository(SuddenEventEntity).find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /**
     * Starts a proposed event (.scratch/ai-events/spec.md): it is accepted, and its start step is
     * recorded against the Message that proposed it, at its direction's start with all its replies.
     * Answers false when the Chat has no such proposal still offered.
     */
    acceptEventProposal(chatId: number, eventId: number, start: { gauge: number }): Promise<boolean> {
        return this.dataSource.transaction(async (manager) => {
            const event = await manager.findOne(SuddenEventEntity, { where: { id: eventId, chatId, proposal: EventProposal.Offered } });
            if (!event || event.messageId === null) return false;
            await manager.update(SuddenEventEntity, { id: event.id }, { proposal: EventProposal.Accepted });
            await manager.save(
                manager.create(SuddenEventStepEntity, {
                    chatId,
                    suddenEventId: event.id,
                    kind: SuddenEventStepKind.Start,
                    gauge: start.gauge,
                    turnsLeft: event.turns,
                    reason: event.reason,
                    messageId: event.messageId,
                }),
            );
            return true;
        });
    }

    /** Declines a proposed event: it never shows again. False when the Chat has no such proposal still offered. */
    async declineEventProposal(chatId: number, eventId: number): Promise<boolean> {
        const result = await this.dataSource
            .getRepository(SuddenEventEntity)
            .update({ id: eventId, chatId, proposal: EventProposal.Offered }, { proposal: EventProposal.Declined });
        return (result.affected ?? 0) > 0;
    }

    /** The Chat's Sudden event steps alone, oldest first: what its event state is read from. */
    suddenEventStepsOf(chatId: number): Promise<SuddenEventStepEntity[]> {
        return this.suddenEventSteps.find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /** The Chat's BondChanges alone, oldest first: what the current Bonds are read from. */
    bondChangesOf(chatId: number): Promise<BondChangeEntity[]> {
        return this.bondChanges.find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /** The Chat's stretch looks over Bonds, oldest first (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md). */
    bondStretchesOf(chatId: number): Promise<BondStretchEntity[]> {
        return this.bondStretches.find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /** The Chat's Time of day changes, oldest first: a day turning between two looks is read from them. */
    timeChangesOf(chatId: number): Promise<TimeChangeEntity[]> {
        return this.dataSource.getRepository(TimeChangeEntity).find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /**
     * Keeps one stretch look over Bonds: the changes the majority agreed on as BondChanges against
     * the AI Message the run came after, and the look itself so the next stretch begins after it.
     * Both go when that Message is taken back.
     *
     * The check and the write are one transaction: lock the target Message, confirm it is still
     * the same revision and still the newest Message, and only then write. A late result from a
     * reply that was regenerated, switched to another version, edited, deleted or rolled back
     * returns false and writes nothing. Returns true when the look was recorded.
     */
    recordBondStretch(
        chatId: number,
        messageId: number,
        changes: NewBondChange[],
        expected: { revision: number; position: number },
    ): Promise<boolean> {
        return this.dataSource.transaction(async (manager) => {
            if (!(await this.replyStillCurrent(manager, chatId, messageId, expected))) return false;
            if (changes.length > 0) {
                await manager.save(
                    changes.map((bond) =>
                        manager.create(BondChangeEntity, {
                            chatId,
                            fromCharacterId: bond.fromCharacterId,
                            toCharacterId: bond.toCharacterId,
                            label: bond.label,
                            description: bond.description,
                            beforeLabel: bond.before?.label ?? null,
                            beforeDescription: bond.before?.description ?? null,
                            ...levelColumns(bond.levels),
                            event: bond.event,
                            messageId,
                        }),
                    ),
                );
            }
            await manager.save(manager.create(BondStretchEntity, { chatId, messageId }));
            return true;
        });
    }

    /** The Chat's latest SceneAdvance, or null while it has never moved on from a Scene. */
    lastSceneAdvance(chatId: number): Promise<SceneAdvanceEntity | null> {
        return this.sceneAdvances.findOne({ where: { chatId }, order: { id: 'DESC' } });
    }

    /**
     * The user's Move on (.scratch/scene-chapters/spec.md): a Scene advance against the Chat's newest AI
     * Message, as the Judge's are, so taking that Message back takes it back. It touches nothing else of
     * the Message: its Judge stays as it was.
     */
    moveScene(chatId: number, messageId: number, advance: NewSceneAdvance): Promise<SceneAdvanceEntity> {
        return this.dataSource.transaction(async (manager) => {
            const saved = await manager.save(manager.create(SceneAdvanceEntity, { chatId, messageId, ...advance, movedBy: 'user' }));
            await manager.update(ChatEntity, { id: chatId }, { currentSceneId: advance.toSceneId });
            return saved;
        });
    }

    /** The Chat's Scene advances, oldest first: each ends a Chapter (.scratch/scene-chapters/spec.md). */
    sceneAdvancesOf(chatId: number): Promise<SceneAdvanceEntity[]> {
        return this.sceneAdvances.find({ where: { chatId }, order: { id: 'ASC' } });
    }

    /**
     * The AI's summary of a Chapter. It lands only while the Chapter has none and the user has not
     * written their own: an advance rolled back meanwhile, or the user's save, makes it a no-op.
     * Answers whether it landed.
     */
    async writeChapter(advanceId: number, text: string): Promise<boolean> {
        const result = await this.sceneAdvances.update(
            { id: advanceId, chapterBy: 'ai', chapterSummary: IsNull() },
            { chapterSummary: text, chapterFailed: null, chapterUpdatedAt: new Date() },
        );
        return (result.affected ?? 0) > 0;
    }

    /** Records why the AI's summary failed, unless the Chapter got a summary meanwhile. */
    async failChapter(advanceId: number, reason: string): Promise<void> {
        await this.sceneAdvances.update({ id: advanceId, chapterSummary: IsNull() }, { chapterFailed: reason });
    }

    /** The user's own summary of a Chapter: the AI never writes over it. False when the Chat has no such Chapter. */
    async saveUserChapter(chatId: number, advanceId: number, text: string): Promise<boolean> {
        const result = await this.sceneAdvances.update(
            { id: advanceId, chatId },
            { chapterSummary: text, chapterBy: 'user', chapterFailed: null, chapterUpdatedAt: new Date() },
        );
        return (result.affected ?? 0) > 0;
    }

    /**
     * Records what a judgement changed against the AI Message that caused it, moves the Chat
     * to the advanced Scene, writes its parts' emotions and the face guessed for the user's Message,
     * and marks the Message's judge done, all in one transaction: the judge is done exactly when its
     * tags and the face are there, and a failure writes nothing, so a retry records each change once.
     */
    record(chatId: number, messageId: number, changes: MessageChanges): Promise<void> {
        return this.dataSource.transaction(async (manager) => {
            await manager.save(
                changes.bonds.map((bond) =>
                    manager.create(BondChangeEntity, {
                        chatId,
                        fromCharacterId: bond.fromCharacterId,
                        toCharacterId: bond.toCharacterId,
                        label: bond.label,
                        description: bond.description,
                        beforeLabel: bond.before?.label ?? null,
                        beforeDescription: bond.before?.description ?? null,
                        ...levelColumns(bond.levels),
                        event: bond.event,
                        messageId,
                    }),
                ),
            );
            await manager.save(
                changes.arcs.map((arc) =>
                    manager.create(ArcStepEntity, { chatId, messageId, ...arc }),
                ),
            );
            if (changes.scene) {
                await manager.save(manager.create(SceneAdvanceEntity, { chatId, messageId, ...changes.scene }));
                await manager.update(ChatEntity, { id: chatId }, { currentSceneId: changes.scene.toSceneId });
            }
            if (changes.time) {
                await manager.save(manager.create(TimeChangeEntity, { chatId, messageId, ...changes.time }));
                await manager.update(ChatEntity, { id: chatId }, { timeOfDay: changes.time.toTime });
            }
            if (changes.suddenEvent) {
                await manager.save(manager.create(SuddenEventStepEntity, { chatId, messageId, ...changes.suddenEvent }));
            }
            if (changes.ending) {
                await manager.save(manager.create(EndingReachedEntity, { chatId, messageId, ...changes.ending }));
            }
            if (changes.newEvent) {
                // A made-up event belongs to its Chat and the Message that proposed it, never to the Story (.scratch/ai-events/spec.md).
                await manager.save(
                    manager.create(SuddenEventEntity, { ...changes.newEvent, storyId: null, chatId, messageId, proposal: EventProposal.Offered, position: 0 }),
                );
            }
            if (changes.secretReveals && changes.secretReveals.length > 0) {
                // Once per Secret per Chat: a Secret already revealed keeps its first record.
                await manager
                    .createQueryBuilder()
                    .insert()
                    .into(SecretRevealEntity)
                    .values(changes.secretReveals.map((secretId) => ({ chatId, secretId, messageId })))
                    .orIgnore()
                    .execute();
            }
            if (changes.details && changes.details.length > 0) {
                await manager.save(changes.details.map((detail) => manager.create(DetailChangeEntity, { chatId, messageId, ...detail })));
                // Map step 2b: a Place of the Story the Chat is now at counts as visited, so its room opens.
                // The visit stays when the Message is taken back; a name that matches no Place opens nothing.
                const placeKeys = changes.details.filter((detail) => detail.kind === DetailKind.Place).map((detail) => placeKey(detail.value));
                if (placeKeys.length > 0) {
                    await manager.query(
                        `INSERT INTO "chat_visited_place" ("chat_id", "place_id")
                         SELECT c."id", p."id" FROM "chat" c JOIN "story_place" p ON p."story_id" = c."story_id"
                         WHERE c."id" = $1 AND p."place_key" = ANY($2)
                         ON CONFLICT DO NOTHING`,
                        [chatId, placeKeys],
                    );
                }
            }
            if (changes.emotions) {
                // One statement: each tagged part gets its emotion, every other part of the Message none.
                await manager.query(
                    `UPDATE "message_part" p SET "emotion" = t."emotion"
                     FROM "message_part" q LEFT JOIN unnest($2::int[], $3::text[]) AS t("id", "emotion") ON t."id" = q."id"
                     WHERE p."id" = q."id" AND p."message_id" = $1`,
                    [messageId, changes.emotions.map((tag) => tag.partId), changes.emotions.map((tag) => tag.emotion)],
                );
            }
            if (changes.userFace) {
                await manager
                    .createQueryBuilder()
                    .update(MessageEntity)
                    .set({ face: changes.userFace.emotion, faceBy: 'judge' })
                    .where('id = :userMessageId AND chat_id = :chatId', { userMessageId: changes.userFace.messageId, chatId })
                    .andWhere("(face_by IS NULL OR face_by = 'judge')")
                    .execute();
            }
            await manager.update(
                MessageEntity,
                { id: messageId },
                {
                    judgeStatus: BackgroundStatus.Done,
                    judgeError: null,
                    ...(changes.alone !== undefined ? { aloneWish: changes.alone } : {}),
                    ...(changes.presentCharacterIds !== undefined ? { presentCharacterIds: changes.presentCharacterIds } : {}),
                    ...(changes.rollOffer !== undefined ? { rollOffer: changes.rollOffer ? { ...changes.rollOffer, dismissed: false } : null } : {}),
                },
            );
        });
    }

    /**
     * Applies what an extraction asked for to the Memories, records each change with the
     * fields before and after, and marks the Message's extraction done, all in one
     * transaction. The Memories are re-read here, not trusted from the call's input: the
     * user may have locked or deleted one while the extraction ran, and a locked Memory takes
     * nothing but Known-by additions (spec: "Backend rules"). Returns the ids of the Memories
     * added and of those whose text it changed, which are then embedded
     * (.scratch/memory-by-meaning/spec.md, "Embedding Memories").
     */
    recordMemories(
        chatId: number,
        messageId: number,
        changes: NewMemoryChange[],
        beliefChanges: NewBeliefChange[] = [],
    ): Promise<{ added: number[]; reworded: number[] }> {
        return this.dataSource.transaction(async (manager) => {
            const added: number[] = [];
            const reworded: number[] = [];
            const load = (memoryId: number) =>
                manager.findOne(MemoryEntity, { where: { id: memoryId, chatId }, relations: { knownBy: true } });
            const note = (memoryId: number, kind: MemoryChangeKind, before: MemorySnapshot | null, after: MemorySnapshot | null, event: string) =>
                manager.save(manager.create(MemoryChangeEntity, { chatId, memoryId, kind, before, after, event, messageId }));

            for (const change of changes) {
                if (change.kind === 'add') {
                    const memory = await createMemory(manager, {
                        chatId,
                        text: change.text,
                        knownBy: change.knownBy,
                        writtenBy: MemoryAuthor.Ai,
                        locked: false,
                        archived: false,
                        messageId,
                    });
                    await note(memory.id, MemoryChangeKind.Add, null, memory.snapshot(), change.event);
                    added.push(memory.id);
                    continue;
                }
                const memory = await load(change.memoryId);
                if (!memory || memory.archived) continue;
                const before = memory.snapshot();
                if (change.kind === 'known_by') {
                    const knownBy = [...new Set([...before.knownBy, ...change.add])];
                    if (knownBy.length === before.knownBy.length) continue;
                    await setKnownBy(manager, memory.id, knownBy);
                    await note(memory.id, MemoryChangeKind.KnownBy, before, { ...before, knownBy }, change.event);
                    continue;
                }
                if (memory.locked) continue;
                if (change.kind === 'update') {
                    // New text drops the old text's vector until it is embedded again.
                    await manager.update(MemoryEntity, { id: memory.id }, { text: change.text, embedding: null, embeddingModel: null });
                    await note(memory.id, MemoryChangeKind.Update, before, { ...before, text: change.text }, change.event);
                    if (!reworded.includes(memory.id)) reworded.push(memory.id);
                } else if (change.kind === 'archive') {
                    await manager.update(MemoryEntity, { id: memory.id }, { archived: true });
                    await note(memory.id, MemoryChangeKind.Archive, before, { ...before, archived: true }, change.event);
                } else {
                    await manager.delete(MemoryEntity, { id: memory.id });
                    await note(memory.id, MemoryChangeKind.Delete, before, null, change.event);
                }
            }
            await recordBeliefChanges(manager, chatId, messageId, beliefChanges);
            await manager.update(
                MessageEntity,
                { id: messageId },
                { memoryStatus: BackgroundStatus.Done, memoryError: null },
            );
            return { added, reworded };
        });
    }

    /**
     * Undoes every record caused by the Messages at `fromPosition` and after, newest first,
     * in one transaction. A SceneAdvance puts the Chat back on the Scene it left (the Scene
     * may be gone since: free play then). A MemoryChange puts the Memory's fields back as
     * they were: an added Memory goes, even if the user edited it since; a deleted one comes
     * back under its old id. Returns the counts by kind. Given a caller's `outer` manager it
     * runs inside that transaction (a Branch's copy); without one it opens its own.
     */
    rollbackFrom(chatId: number, fromPosition: number, outer?: EntityManager): Promise<RollbackCounts> {
        const work = async (manager: EntityManager): Promise<RollbackCounts> => {
            const messages = await manager.find(MessageEntity, {
                where: { chatId, position: MoreThanOrEqual(fromPosition) },
                select: { id: true, position: true },
            });
            const counts: RollbackCounts = { memoryChanges: 0, bondChanges: 0, arcSteps: 0, sceneAdvances: 0 };
            if (messages.length === 0) return counts;
            const ids = messages.map((message) => message.id);
            const positionOf = new Map(messages.map((message) => [message.id, message.position]));
            // First, and in this transaction: bump the revision and lock each Message at or after the
            // rewind, so a late background writer cannot check the old reply and write after the undo.
            await manager.query(`UPDATE "message" SET "state_revision" = "state_revision" + 1, "roll_offer" = NULL WHERE "id" = ANY($1::int[])`, [ids]);
            const newestFirst = <T extends { id: number; messageId: number | null }>(records: T[]): T[] =>
                [...records].sort(
                    (a, b) =>
                        (positionOf.get(b.messageId ?? -1) ?? -1) - (positionOf.get(a.messageId ?? -1) ?? -1) ||
                        b.id - a.id,
                );

            // Beliefs first: a Belief made or given up there goes back before the Memories do (not counted, as a Time change isn't).
            const beliefChanges = newestFirst(await manager.find(BeliefChangeEntity, { where: { messageId: In(ids) } }));
            for (const change of beliefChanges) {
                await undoBeliefChange(manager, chatId, change);
                await manager.delete(BeliefChangeEntity, { id: change.id });
            }
            const memoryChanges = newestFirst(await manager.find(MemoryChangeEntity, { where: { messageId: In(ids) } }));
            for (const change of memoryChanges) {
                await undoMemoryChange(manager, chatId, change);
                await manager.delete(MemoryChangeEntity, { id: change.id });
                counts.memoryChanges++;
            }
            const advances = newestFirst(await manager.find(SceneAdvanceEntity, { where: { messageId: In(ids) } }));
            for (const advance of advances) {
                await manager.update(ChatEntity, { id: chatId }, { currentSceneId: advance.fromSceneId });
                await manager.delete(SceneAdvanceEntity, { id: advance.id });
                counts.sceneAdvances++;
            }
            // Not counted: the rollback notice leaves the Time of day out (spec: "Story clock").
            const times = newestFirst(await manager.find(TimeChangeEntity, { where: { messageId: In(ids) } }));
            for (const time of times) {
                await manager.update(ChatEntity, { id: chatId }, { timeOfDay: time.fromTime });
                await manager.delete(TimeChangeEntity, { id: time.id });
            }
            // Not counted either: a Sudden event's steps hold their own state, so taking them away is the whole undo.
            await manager.delete(SuddenEventStepEntity, { messageId: In(ids) });
            // An event the story made up goes with the Message that proposed it, its steps with it (.scratch/ai-events/spec.md).
            await manager.delete(SuddenEventEntity, { chatId, messageId: In(ids) });
            // The same for the Place, the Weather and the Outfits: the record before each is current again.
            await manager.delete(DetailChangeEntity, { messageId: In(ids) });
            // An Ending reached there is no longer reached (.scratch/endings/spec.md). Not counted.
            await manager.delete(EndingReachedEntity, { messageId: In(ids) });
            // A Secret revealed there is a Secret again (.scratch/secret-reveals/spec.md). Not counted.
            await manager.delete(SecretRevealEntity, { messageId: In(ids) });
            // A Diary entry tells the story up to its Message: it goes with it (.scratch/diary/spec.md). Not counted.
            await manager.delete(DiaryEntryEntity, { messageId: In(ids) });
            // A Meanwhile goes with the reply it came after (.scratch/meanwhile/spec.md); its Memory and Goal go as ledger records above. Not counted.
            await manager.delete(MeanwhileEntity, { messageId: In(ids) });
            // A stretch look over Bonds goes with the reply it came after; its BondChanges go above. Not counted.
            await manager.delete(BondStretchEntity, { messageId: In(ids) });
            const arcs = newestFirst(await manager.find(ArcStepEntity, { where: { messageId: In(ids) } }));
            for (const arc of arcs) {
                await manager.delete(ArcStepEntity, { id: arc.id });
                counts.arcSteps++;
            }
            const bonds = newestFirst(await manager.find(BondChangeEntity, { where: { messageId: In(ids) } }));
            for (const bond of bonds) {
                await manager.delete(BondChangeEntity, { id: bond.id });
                counts.bondChanges++;
            }
            return counts;
        };
        return outer ? work(outer) : this.dataSource.transaction(work);
    }

    /**
     * Spec: "Reset Chat". All Memory (user-written included), Bond history, Arc steps, Scene
     * advances, Time of day changes and copied Arc directions go, and the Chat has no time of day.
     */
    clear(chatId: number): Promise<void> {
        return this.dataSource.transaction(async (manager: EntityManager) => {
            await manager.delete(TimeChangeEntity, { chatId });
            // A fresh start: the Judge may suggest an Ending again (.scratch/endings/spec.md).
            await manager.update(ChatEntity, { id: chatId }, { timeOfDay: null, endingSuggestions: true });
            await manager.delete(SuddenEventStepEntity, { chatId });
            await manager.delete(SuddenEventEntity, { chatId });
            await manager.delete(DetailChangeEntity, { chatId });
            // A fresh start has been nowhere yet: rooms close until the story goes there again (Map step 2b).
            await manager.delete(ChatVisitedPlaceEntity, { chatId });
            await manager.delete(DiaryEntryEntity, { chatId });
            await manager.delete(MeanwhileEntity, { chatId });
            await manager.delete(BondStretchEntity, { chatId });
            await manager.delete(EndingReachedEntity, { chatId });
            await manager.delete(SecretRevealEntity, { chatId });
            await manager.delete(BeliefChangeEntity, { chatId });
            await manager.delete(BeliefEntity, { chatId });
            await manager.delete(MemoryChangeEntity, { chatId });
            await manager.delete(MemoryEntity, { chatId });
            await manager.delete(SceneAdvanceEntity, { chatId });
            await manager.delete(ArcStepEntity, { chatId });
            await manager.delete(BondChangeEntity, { chatId });
            await manager.delete(ChatArcDirectionEntity, { chatId });
        });
    }
}

/**
 * Writes what an extraction does to the Beliefs, each with its record. Re-read here: a Belief the
 * user deleted or a give-up already recorded is skipped, and a Memory gone since (a merge in
 * the same extraction) is no longer linked.
 */
async function recordBeliefChanges(manager: EntityManager, chatId: number, messageId: number, changes: NewBeliefChange[]): Promise<void> {
    const note = (beliefId: number, kind: BeliefChangeKind, before: BeliefSnapshot | null, after: BeliefSnapshot | null, event: string) =>
        manager.save(manager.create(BeliefChangeEntity, { chatId, beliefId, kind, before, after, event, messageId }));
    for (const change of changes) {
        if (change.kind === 'add') {
            const contradicts =
                change.contradictsMemoryId !== null && (await manager.exists(MemoryEntity, { where: { id: change.contradictsMemoryId, chatId } }))
                    ? change.contradictsMemoryId
                    : null;
            const belief = await manager.save(
                manager.create(BeliefEntity, {
                    chatId,
                    characterId: change.characterId,
                    text: change.text,
                    contradictsMemoryId: contradicts,
                    writtenBy: BeliefAuthor.Ai,
                    messageId,
                    givenUpMessageId: null,
                }),
            );
            await note(belief.id, BeliefChangeKind.Add, null, belief.snapshot(), change.event);
            continue;
        }
        const belief = await manager.findOne(BeliefEntity, { where: { id: change.beliefId, chatId } });
        if (!belief || belief.givenUpMessageId !== null) continue;
        const before = belief.snapshot();
        await manager.update(BeliefEntity, { id: belief.id }, { givenUpMessageId: messageId });
        await note(belief.id, BeliefChangeKind.GiveUp, before, { ...before, givenUpMessageId: messageId }, change.event);
    }
}

/**
 * Puts a Belief back as it was before one change. An add is undone by deleting the Belief, whatever
 * the user did to it since; a give-up by holding it again; an update by its old text; a delete by
 * re-inserting it under its old id, linked only to what this Chat still holds.
 */
async function undoBeliefChange(manager: EntityManager, chatId: number, change: BeliefChangeEntity): Promise<void> {
    if (change.kind === BeliefChangeKind.Add) {
        await manager.delete(BeliefEntity, { id: change.beliefId, chatId });
        return;
    }
    const before = change.before;
    if (!before) return;
    if (change.kind === BeliefChangeKind.Delete) {
        if (await manager.exists(BeliefEntity, { where: { id: change.beliefId } })) return;
        const memoryHeld = before.contradictsMemoryId !== null && (await manager.exists(MemoryEntity, { where: { id: before.contradictsMemoryId, chatId } }));
        const messageHeld = before.givenUpMessageId !== null && (await manager.exists(MessageEntity, { where: { id: before.givenUpMessageId, chatId } }));
        await manager.query(
            `INSERT INTO "belief" ("id", "chat_id", "character_id", "text", "contradicts_memory_id", "written_by", "message_id", "given_up_message_id")
             VALUES ($1, $2, $3, $4, $5, $6, NULL, $7)`,
            [change.beliefId, chatId, before.characterId, before.text, memoryHeld ? before.contradictsMemoryId : null, before.writtenBy, messageHeld ? before.givenUpMessageId : null],
        );
        return;
    }
    if (change.kind === BeliefChangeKind.GiveUp) {
        await manager.update(BeliefEntity, { id: change.beliefId, chatId }, { givenUpMessageId: null });
    } else {
        await manager.update(BeliefEntity, { id: change.beliefId, chatId }, { text: before.text });
    }
}

/** A Bond change's level columns: all four null while the Bond has no levels yet. */
function levelColumns(levels: BondLevels | null): Pick<BondChangeEntity, 'trust' | 'affection' | 'desire' | 'tension'> {
    return {
        trust: levels?.trust ?? null,
        affection: levels?.affection ?? null,
        desire: levels?.desire ?? null,
        tension: levels?.tension ?? null,
    };
}

/**
 * Puts a Memory back as it was before one change. An add is undone by deleting the Memory
 * whatever the user did to it since (spec: story 93). A delete is undone by re-inserting the
 * Memory under its old id. An update, archive or Known-by addition puts back only the fields
 * it touched, so a user edit since (which locks the Memory) keeps its text.
 */
async function undoMemoryChange(manager: EntityManager, chatId: number, change: MemoryChangeEntity): Promise<void> {
    if (change.kind === MemoryChangeKind.Add) {
        await manager.delete(MemoryEntity, { id: change.memoryId, chatId });
        return;
    }
    const before = change.before;
    if (!before) return;
    if (change.kind === MemoryChangeKind.Delete) {
        const exists = await manager.exists(MemoryEntity, { where: { id: change.memoryId } });
        if (exists) return;
        await createMemory(manager, {
            id: change.memoryId,
            chatId,
            text: before.text,
            knownBy: before.knownBy,
            writtenBy: before.writtenBy,
            locked: before.locked,
            archived: before.archived,
            messageId: await causingMessageOf(manager, chatId, change.memoryId),
        });
        return;
    }
    const memory = await manager.findOne(MemoryEntity, { where: { id: change.memoryId, chatId }, relations: { knownBy: true } });
    if (!memory) return;
    if (change.kind === MemoryChangeKind.Update) {
        // The text goes back, so the vector of the undone text goes; the next extraction embeds it again.
        if (!memory.locked) await manager.update(MemoryEntity, { id: memory.id }, { text: before.text, embedding: null, embeddingModel: null });
    } else if (change.kind === MemoryChangeKind.Archive) {
        await manager.update(MemoryEntity, { id: memory.id }, { archived: before.archived });
    } else {
        const added = (change.after?.knownBy ?? []).filter((id) => !before.knownBy.includes(id));
        if (added.length > 0) await manager.delete(MemoryKnownByEntity, { memoryId: memory.id, characterId: In(added) });
    }
}

/** The Message that added a Memory the AI wrote, from its add record; null for a user-written one. */
async function causingMessageOf(manager: EntityManager, chatId: number, memoryId: number): Promise<number | null> {
    const add = await manager.findOne(MemoryChangeEntity, { where: { chatId, memoryId, kind: MemoryChangeKind.Add } });
    return add?.messageId ?? null;
}
