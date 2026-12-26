import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';

import { copyDocuments } from '../document/document.service.js';
import { ReplaceRuleEntity } from '../replace-rule/entities/replace-rule.entity.js';
import { SavedReplyEntity } from '../saved-reply/entities/saved-reply.entity.js';
import { ExpressionEmotion } from './emotion.js';
import { ReferenceCutoutEntity } from './entities/reference-cutout.entity.js';
import { CharacterExpressionEntity, ExpressionFrames } from './entities/character-expression.entity.js';
import { CharacterSecretEntity } from './entities/character-secret.entity.js';
import { CharacterWardrobeEntity } from './entities/character-wardrobe.entity.js';
import { CharacterEntity, PortraitCrop } from './entities/character.entity.js';
import { LoreEntryEntity } from './entities/lore-entry.entity.js';
import { RoleCutoutEntity } from './entities/role-cutout.entity.js';
import { RoleEntity } from './entities/role.entity.js';
import { SceneBondGateEntity } from './entities/scene-bond-gate.entity.js';
import { SceneEntity } from './entities/scene.entity.js';
import { SuddenEventEntity } from './entities/sudden-event.entity.js';
import { EndingEntity } from './entities/ending.entity.js';
import { LoreSetEntity, StoryLoreSetEntity } from './entities/lore-set.entity.js';
import { StartingBeliefEntity } from './entities/starting-belief.entity.js';
import { StartingBondEntity } from './entities/starting-bond.entity.js';
import { CoverFocus, OpeningQuestion, StoryEntity } from './entities/story.entity.js';
import { AccountModelService } from '../account/account.service.js';

// Relations are opted into here only; nothing on the entities auto-loads.
/**
 * Everything a Story holds. Read with `relationLoadStrategy: 'query'`, one query per relation: joined in
 * one query they multiplied (Characters × Expressions × Scenes × Lore …), about 25,700 rows for one
 * real Story, and every page that read a Story waited seconds (docs/ui-audit-2026-11-13.md, H1).
 */
const FULL_RELATIONS = {
    role: { expressions: true, cutout: true },
    characters: { expressions: true, secretList: true, referenceCutout: true, wardrobes: true },
    startingBonds: true,
    startingBeliefs: true,
    scenes: { gates: true },
    suddenEvents: true,
    endings: true,
    lore: true,
    // Each linked Lore set with its entries, and its links for "used by" (.scratch/shared-lore/spec.md).
    loreSetLinks: { loreSet: { entries: true, links: true } },
    documents: true,
    savedReplies: true,
    replaceRules: true,
    coverSnapshot: true,
};

/** What one Expression row holds besides its id (.scratch/expressions/spec.md, "Storage"). */
export interface ExpressionColumns {
    characterId: number;
    emotion: ExpressionEmotion;
    imagePath: string;
    crop: PortraitCrop | null;
    drawnFrom: string | null;
    /** Its cut-out (.scratch/stage-pictures/spec.md); left out or null for none. */
    cutoutPath?: string | null;
    /** Its blink and lip frames over the cut-out (.scratch/living-stage/spec.md); null or left out for none. */
    frames?: ExpressionFrames | null;
}

/** A Story's Cover columns: at most one of the three pointers set, and where to look. */
export interface CoverColumns {
    snapshotId: number | null;
    characterId: number | null;
    imagePath: string | null;
    focus: CoverFocus | null;
}

function byPosition<T extends { position: number; id: number }>(items: T[]): T[] {
    return [...items].sort((a, b) => a.position - b.position || a.id - b.id);
}

/** Puts a loaded Story's lists in their authored order. */
function sorted(story: StoryEntity): StoryEntity {
    story.characters = byPosition(story.characters);
    for (const character of story.characters) {
        character.secretList = byPosition(character.secretList ?? []);
        character.wardrobes = byPosition(character.wardrobes ?? []);
    }
    story.scenes = byPosition(story.scenes);
    for (const scene of story.scenes) scene.gates = [...(scene.gates ?? [])].sort((a, b) => a.id - b.id);
    story.suddenEvents = byPosition(story.suddenEvents ?? []);
    story.endings = byPosition(story.endings ?? []);
    story.lore = byPosition(story.lore);
    story.loreSetLinks = byPosition(story.loreSetLinks ?? []);
    for (const link of story.loreSetLinks) {
        if (link.loreSet) link.loreSet.entries = byPosition(link.loreSet.entries ?? []);
    }
    story.documents = byPosition(story.documents);
    story.savedReplies = byPosition(story.savedReplies);
    story.replaceRules = byPosition(story.replaceRules);
    story.startingBonds = [...story.startingBonds].sort((a, b) => a.id - b.id);
    story.startingBeliefs = [...(story.startingBeliefs ?? [])].sort((a, b) => a.id - b.id);
    return story;
}

/** Repository wrapper for a Story and everything under it. No business rules live here. */
@Injectable()
export class StoryModelService {
    constructor(
        @InjectDataSource() private readonly dataSource: DataSource,
        @InjectRepository(StoryEntity) private readonly stories: Repository<StoryEntity>,
        @InjectRepository(RoleEntity) private readonly roles: Repository<RoleEntity>,
        @InjectRepository(CharacterEntity) private readonly characters: Repository<CharacterEntity>,
        @InjectRepository(StartingBondEntity) private readonly bonds: Repository<StartingBondEntity>,
        @InjectRepository(SceneEntity) private readonly scenes: Repository<SceneEntity>,
        @InjectRepository(SuddenEventEntity) private readonly suddenEvents: Repository<SuddenEventEntity>,
        @InjectRepository(EndingEntity) private readonly endings: Repository<EndingEntity>,
        @InjectRepository(LoreEntryEntity) private readonly lore: Repository<LoreEntryEntity>,
        @InjectRepository(LoreSetEntity) private readonly loreSets: Repository<LoreSetEntity>,
        @InjectRepository(StoryLoreSetEntity) private readonly loreSetLinks: Repository<StoryLoreSetEntity>,
        @InjectRepository(CharacterExpressionEntity) private readonly expressions: Repository<CharacterExpressionEntity>,
        private readonly accounts: AccountModelService,
    ) {}

    /** Every Story of the current Account with its relations, most recently saved first. */
    async findAllFull(): Promise<StoryEntity[]> {
        const stories = await this.stories.find({
            where: { userId: this.accounts.currentId() },
            relations: FULL_RELATIONS,
            relationLoadStrategy: 'query',
            order: { updatedAt: 'DESC', id: 'DESC' },
        });
        return stories.map(sorted);
    }

    /**
     * Whether the Story exists for the current Account. Another Account's Story doesn't, so its id
     * answers exactly as a missing one would.
     */
    exists(id: number): Promise<boolean> {
        return this.stories.existsBy({ id, userId: this.accounts.currentId() });
    }

    /** The Story with its relations, when it is the current Account's. */
    async findFull(id: number): Promise<StoryEntity | null> {
        const story = await this.stories.findOne({ where: { id, userId: this.accounts.currentId() }, relations: FULL_RELATIONS, relationLoadStrategy: 'query' });
        return story && sorted(story);
    }

    /** A Story is born with its Role, so "exactly one Role" holds from the first read. */
    async createWithRole(title: string): Promise<number> {
        return this.dataSource.transaction(async (manager) => {
            const story = await manager.save(manager.create(StoryEntity, { title, userId: this.accounts.currentId() }));
            await manager.save(manager.create(RoleEntity, { storyId: story.id }));
            return story.id;
        });
    }

    /**
     * A new Story holding a copy of everything authored under `source` (loaded by `findFull`):
     * its text and style, Role, Characters, StartingBonds, Starting Beliefs, Scenes, Lore, Documents, Saved replies and Replace rules, in one transaction. Reference
     * images (with their Portrait crops) and the Cover are left empty for the caller, who copies the files. Answers the new
     * Story's id and each source Character's id mapped to its copy's.
     */
    async duplicate(source: StoryEntity, title: string): Promise<{ storyId: number; characterIds: Map<number, number> }> {
        return this.dataSource.transaction(async (manager) => {
            const { introduction, setting, opening, openingQuestions, pov, tense, replyLength, pacing, balance, difficulty, company, imageStyle, narrationVoice, backdrop, readAloudLanguage, dubNarrationVoice, hardLimits } = source;
            const story = await manager.save(
                manager.create(StoryEntity, {
                    title,
                    introduction,
                    setting,
                    opening,
                    openingQuestions: (openingQuestions ?? []).map((question) => ({ ...question })),
                    pov,
                    tense,
                    replyLength,
                    pacing,
                    balance,
                    difficulty,
                    company,
                    imageStyle,
                    narrationVoice,
                    readAloudLanguage,
                    dubNarrationVoice,
                    backdrop,
                    // The switch for Roll offers (.scratch/judge-rolls/spec.md).
                    rollOffers: source.rollOffers ?? true,
                    // The author's switch (.scratch/ai-events/spec.md); the events a Chat made up stay with that Chat.
                    aiEvents: source.aiEvents,
                    // The Story's Hard limits (.scratch/hard-limits/spec.md); the Account's already hold in the copy.
                    hardLimits: hardLimits ?? '',
                    userId: this.accounts.currentId(),
                }),
            );
            await manager.save(
                manager.create(RoleEntity, {
                    storyId: story.id,
                    name: source.role.name,
                    description: source.role.description,
                    stats: source.role.stats ?? [],
                    sections: source.role.sections ?? [],
                    signatureColour: source.role.signatureColour,
                    signaturePiece: source.role.signaturePiece,
                }),
            );
            const characterIds = new Map<number, number>();
            for (const character of source.characters) {
                const { name, introduction, introducedAs, signatureColour, signaturePiece, appearance, personality, voice, exampleLines, background, secrets, arcDirections, speakingVoice, dubVoice } = character;
                const copy = await manager.save(
                    manager.create(CharacterEntity, {
                        storyId: story.id,
                        position: character.position,
                        name,
                        introduction,
                        introducedAs,
                        signatureColour,
                        signaturePiece,
                        appearance,
                        personality,
                        voice,
                        exampleLines: [...exampleLines],
                        background,
                        secrets,
                        arcDirections,
                        speakingVoice,
                        dubVoice,
                        referenceImagePath: null,
                        portraitCrop: null,
                    }),
                );
                characterIds.set(character.id, copy.id);
                // Their Secrets one by one, with their levels, in order (.scratch/secret-reveals/spec.md).
                for (const secret of character.secretList ?? []) {
                    const { position, text, axis, atLeast } = secret;
                    await manager.save(manager.create(CharacterSecretEntity, { characterId: copy.id, position, text, axis, atLeast }));
                }
            }
            for (const bond of source.startingBonds) {
                await manager.save(
                    manager.create(StartingBondEntity, {
                        storyId: story.id,
                        fromCharacterId: characterIds.get(bond.fromCharacterId)!,
                        toCharacterId: bond.toCharacterId === null ? null : characterIds.get(bond.toCharacterId)!,
                        label: bond.label,
                        description: bond.description,
                        // Its starting levels too (.scratch/bond-axes/spec.md, "Copying").
                        ...bond.levels(),
                    }),
                );
            }
            // Onto the copy's Characters, in the same order (.scratch/memory-by-meaning/spec.md: "Duplicate copies Starting Beliefs").
            for (const belief of source.startingBeliefs ?? []) {
                await manager.save(
                    manager.create(StartingBeliefEntity, { storyId: story.id, characterId: characterIds.get(belief.characterId)!, text: belief.text }),
                );
            }
            for (const scene of source.scenes) {
                const { position, name, situation, moveOnCondition } = scene;
                const copy = await manager.save(manager.create(SceneEntity, { storyId: story.id, position, name, situation, moveOnCondition }));
                // Its Bond gates, onto the copy's Scene and Characters (.scratch/bond-axes/spec.md, "Copying").
                for (const gate of scene.gates ?? []) {
                    await manager.save(
                        manager.create(SceneBondGateEntity, {
                            sceneId: copy.id,
                            fromCharacterId: characterIds.get(gate.fromCharacterId)!,
                            toCharacterId: gate.toCharacterId === null ? null : characterIds.get(gate.toCharacterId)!,
                            axis: gate.axis,
                            atLeast: gate.atLeast,
                        }),
                    );
                }
            }
            // Sudden events (.scratch/sudden-events/spec.md): everything the author wrote of each, in order.
            for (const event of source.suddenEvents ?? []) {
                const { id: _id, ...fields } = event.toResponse();
                await manager.save(manager.create(SuddenEventEntity, { ...fields, storyId: story.id, position: event.position }));
            }
            // Endings (.scratch/endings/spec.md): what the author wrote of each, in order. No Chat's reaching comes along.
            for (const ending of source.endings ?? []) {
                const { id: _id, ...fields } = ending.toResponse();
                await manager.save(manager.create(EndingEntity, { ...fields, storyId: story.id, position: ending.position }));
            }
            for (const entry of source.lore) {
                // Every field the entry answers with, its trigger settings included (.scratch/lore-triggers/spec.md).
                const { id: _id, ...fields } = entry.toResponse();
                await manager.save(manager.create(LoreEntryEntity, { ...fields, storyId: story.id, position: entry.position }));
            }
            // The Lore sets it links are shared, not copied: the copy links the same ones (.scratch/shared-lore/spec.md).
            for (const link of source.loreSetLinks ?? []) {
                await manager.save(manager.create(StoryLoreSetEntity, { storyId: story.id, loreSetId: link.loreSetId, position: link.position }));
            }
            // With their passages and vectors, so the copy is complete and costs nothing (.scratch/documents/spec.md).
            await copyDocuments(manager, source.id, story.id);
            // Saved replies go with the Story (.scratch/saved-replies-and-replace-rules/spec.md).
            for (const line of source.savedReplies) {
                await manager.save(manager.create(SavedReplyEntity, { storyId: story.id, text: line.text, position: line.position, userId: story.userId }));
            }
            // So do its Replace rules, so the copy reads the same.
            for (const rule of source.replaceRules) {
                const { id: _id, ...fields } = rule.toResponse();
                await manager.save(manager.create(ReplaceRuleEntity, { ...fields, storyId: story.id, position: rule.position, userId: story.userId }));
            }
            return { storyId: story.id, characterIds };
        });
    }

    /** Points Characters at their Reference image files, each with its Portrait crop, without marking the Story saved. */
    async setReferenceImages(images: Map<number, { path: string; portraitCrop: PortraitCrop | null }>): Promise<void> {
        for (const [id, image] of images) {
            await this.characters.update({ id }, { referenceImagePath: image.path, portraitCrop: image.portraitCrop });
        }
    }

    /**
     * Writes the Story's authored fields and marks it saved. Only these: the Cover has its own
     * writer, and a whole-entity save from an older read would put an older Cover back.
     */
    async saveStory(story: StoryEntity): Promise<void> {
        const { title, introduction, setting, opening, pov, tense, replyLength, pacing, balance, difficulty, company, imageStyle, narrationVoice, backdrop, rollOffers, readAloudLanguage, dubNarrationVoice, hardLimits } = story;
        await this.stories.update(
            { id: story.id },
            { title, introduction, setting, opening, pov, tense, replyLength, pacing, balance, difficulty, company, imageStyle, narrationVoice, backdrop, rollOffers, readAloudLanguage, dubNarrationVoice, hardLimits, updatedAt: () => 'now()' },
        );
    }

    /** Replaces the Opening questions (.scratch/opening-questions/spec.md) and marks the Story saved. */
    async setOpeningQuestions(storyId: number, questions: OpeningQuestion[]): Promise<void> {
        await this.stories.update({ id: storyId }, { openingQuestions: questions, updatedAt: () => 'now()' });
    }

    /** Bumps `updated_at`, so a change anywhere under the Story counts as saving it. */
    async touch(storyId: number): Promise<void> {
        await this.stories.update({ id: storyId }, { updatedAt: () => 'now()' });
    }

    /** Writes all four Cover columns at once and marks the Story saved. */
    async setCover(storyId: number, cover: CoverColumns): Promise<void> {
        await this.stories.update(
            { id: storyId },
            {
                coverSnapshotId: cover.snapshotId,
                coverCharacterId: cover.characterId,
                coverImagePath: cover.imagePath,
                coverFocus: cover.focus,
                updatedAt: () => 'now()',
            },
        );
    }

    /** Moves the focus point only; the picture stays as it is. */
    async setCoverFocus(storyId: number, focus: CoverFocus | null): Promise<void> {
        await this.stories.update({ id: storyId }, { coverFocus: focus, updatedAt: () => 'now()' });
    }

    async deleteStory(id: number): Promise<void> {
        // Role, Characters, StartingBonds, Scenes and Lore go with it through ON DELETE CASCADE.
        await this.stories.delete({ id });
    }

    saveRole(role: RoleEntity): Promise<RoleEntity> {
        return this.roles.save(role);
    }

    createCharacter(fields: Partial<CharacterEntity>): CharacterEntity {
        return this.characters.create(fields);
    }

    saveCharacter(character: CharacterEntity): Promise<CharacterEntity> {
        return this.characters.save(character);
    }

    async removeCharacter(character: CharacterEntity): Promise<void> {
        // StartingBonds from and toward it go through ON DELETE CASCADE.
        await this.characters.delete({ id: character.id });
    }

    /** Writes positions 0..n-1 in the given order, in one transaction. */
    async setCharacterOrder(ids: number[]): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            for (const [position, id] of ids.entries()) {
                await manager.update(CharacterEntity, { id }, { position });
            }
        });
    }

    /**
     * Inserts the Character's Expression for that emotion, or replaces the one there (a new row id
     * either way). `crop: 'keep'` keeps the replaced row's square (a drawing again). Answers the
     * replaced row's columns, so the caller can delete its file; null when there was none.
     */
    async putExpression(columns: Omit<ExpressionColumns, 'crop' | 'frames'> & { crop: PortraitCrop | null | 'keep' }): Promise<ExpressionColumns | null> {
        return this.dataSource.transaction(async (manager) => {
            const previous = await manager.findOne(CharacterExpressionEntity, {
                where: { characterId: columns.characterId, emotion: columns.emotion },
                lock: { mode: 'pessimistic_write' },
            });
            if (previous) await manager.delete(CharacterExpressionEntity, { id: previous.id });
            const crop = columns.crop === 'keep' ? (previous?.crop ?? null) : columns.crop;
            await manager.insert(CharacterExpressionEntity, { ...columns, crop, cutoutPath: columns.cutoutPath ?? null, frames: null });
            return previous
                ? {
                      characterId: previous.characterId,
                      emotion: previous.emotion,
                      imagePath: previous.imagePath,
                      crop: previous.crop,
                      drawnFrom: previous.drawnFrom,
                      cutoutPath: previous.cutoutPath,
                      frames: previous.frames ?? null,
                  }
                : null;
        });
    }

    /** Copies Expressions onto other Characters (Duplicate Story), each with its file already written. */
    async insertExpressions(rows: ExpressionColumns[]): Promise<void> {
        if (rows.length > 0) {
            await this.expressions.insert(rows.map((row) => ({ ...row, cutoutPath: row.cutoutPath ?? null, frames: row.frames ?? null })));
        }
    }

    /** Sets or clears its own square; answers whether the Expression was there. */
    async setExpressionCrop(characterId: number, emotion: ExpressionEmotion, crop: PortraitCrop | null): Promise<boolean> {
        const result = await this.expressions.update({ characterId, emotion }, { crop });
        return (result.affected ?? 0) > 0;
    }

    /** Deletes the row; answers its file paths (the picture, cut-out and frames if any), or null when there was none. */
    async removeExpression(
        characterId: number,
        emotion: ExpressionEmotion,
    ): Promise<{ imagePath: string; cutoutPath: string | null; frames: ExpressionFrames | null } | null> {
        const expression = await this.expressions.findOneBy({ characterId, emotion });
        if (!expression) return null;
        await this.expressions.delete({ id: expression.id });
        return { imagePath: expression.imagePath, cutoutPath: expression.cutoutPath, frames: expression.frames ?? null };
    }

    /**
     * Sets the cut-out of the Expression showing `imagePath` (.scratch/stage-pictures/spec.md). Answers
     * the cut-out and frames it replaced (or nulls), or false when that picture is no longer the
     * Expression, so a cut-out that finishes after a redraw or a removal is not kept. A new cut-out
     * drops the frames that sat on the old one (.scratch/living-stage/spec.md).
     */
    async setExpressionCutout(
        characterId: number,
        emotion: ExpressionEmotion,
        imagePath: string,
        cutoutPath: string,
    ): Promise<{ cutoutPath: string | null; frames: ExpressionFrames | null } | false> {
        return this.dataSource.transaction(async (manager) => {
            const expression = await manager.findOne(CharacterExpressionEntity, { where: { characterId, emotion, imagePath }, lock: { mode: 'pessimistic_write' } });
            if (!expression) return false;
            await manager.update(CharacterExpressionEntity, { id: expression.id }, { cutoutPath, frames: null });
            return { cutoutPath: expression.cutoutPath ?? null, frames: expression.frames ?? null };
        });
    }

    /**
     * Sets the frames of the Expression still showing `cutoutPath`; false when that cut-out is no
     * longer the Expression's. Answers the frames it replaced, or null when there were none.
     */
    async setExpressionFrames(
        characterId: number,
        emotion: ExpressionEmotion,
        cutoutPath: string,
        frames: ExpressionFrames,
    ): Promise<ExpressionFrames | null | false> {
        return this.dataSource.transaction(async (manager) => {
            const expression = await manager.findOne(CharacterExpressionEntity, { where: { characterId, emotion, cutoutPath }, lock: { mode: 'pessimistic_write' } });
            if (!expression) return false;
            await manager.update(CharacterExpressionEntity, { id: expression.id }, { frames });
            return expression.frames ?? null;
        });
    }

    /** Clears the Expression's frames; answers the frames removed (or null), or false when the Expression is gone. */
    async clearExpressionFrames(characterId: number, emotion: ExpressionEmotion): Promise<ExpressionFrames | null | false> {
        return this.dataSource.transaction(async (manager) => {
            const expression = await manager.findOne(CharacterExpressionEntity, { where: { characterId, emotion }, lock: { mode: 'pessimistic_write' } });
            if (!expression) return false;
            if (!expression.frames) return null;
            await manager.update(CharacterExpressionEntity, { id: expression.id }, { frames: null });
            return expression.frames;
        });
    }

    /** Sets the Reference image's cut-out, cut from `cutFrom`; answers the cut-out file it replaced, or null. */
    async putReferenceCutout(characterId: number, imagePath: string, cutFrom: string): Promise<string | null> {
        return this.dataSource.transaction(async (manager) => {
            const previous = await manager.findOne(ReferenceCutoutEntity, { where: { characterId }, lock: { mode: 'pessimistic_write' } });
            if (previous) await manager.delete(ReferenceCutoutEntity, { characterId });
            await manager.insert(ReferenceCutoutEntity, { characterId, imagePath, cutFrom });
            return previous?.imagePath ?? null;
        });
    }

    /** Deletes the Reference image's cut-out row; answers its file, or null when there was none. */
    async removeReferenceCutout(characterId: number): Promise<string | null> {
        const cutout = await this.dataSource.getRepository(ReferenceCutoutEntity).findOneBy({ characterId });
        if (!cutout) return null;
        await this.dataSource.getRepository(ReferenceCutoutEntity).delete({ characterId });
        return cutout.imagePath;
    }

    /** Sets the Role picture's cut-out (.scratch/role-image-cutout/spec.md), cut from `cutFrom`; answers the cut-out file it replaced, or null. */
    async putRoleCutout(roleId: number, imagePath: string, cutFrom: string): Promise<string | null> {
        return this.dataSource.transaction(async (manager) => {
            const previous = await manager.findOne(RoleCutoutEntity, { where: { roleId }, lock: { mode: 'pessimistic_write' } });
            if (previous) await manager.delete(RoleCutoutEntity, { roleId });
            await manager.insert(RoleCutoutEntity, { roleId, imagePath, cutFrom });
            return previous?.imagePath ?? null;
        });
    }

    /** Deletes the Role picture's cut-out row; answers its file, or null when there was none. */
    async removeRoleCutout(roleId: number): Promise<string | null> {
        const cutout = await this.dataSource.getRepository(RoleCutoutEntity).findOneBy({ roleId });
        if (!cutout) return null;
        await this.dataSource.getRepository(RoleCutoutEntity).delete({ roleId });
        return cutout.imagePath;
    }

    createStartingBond(fields: Partial<StartingBondEntity>): StartingBondEntity {
        return this.bonds.create(fields);
    }

    saveStartingBond(bond: StartingBondEntity): Promise<StartingBondEntity> {
        return this.bonds.save(bond);
    }

    async removeStartingBond(bond: StartingBondEntity): Promise<void> {
        await this.bonds.delete({ id: bond.id });
    }

    /** Makes the Story's Starting Beliefs exactly `beliefs`, in that order, in one transaction. */
    replaceStartingBeliefs(storyId: number, beliefs: Array<{ characterId: number; text: string }>): Promise<void> {
        return this.dataSource.transaction(async (manager) => {
            await manager.delete(StartingBeliefEntity, { storyId });
            for (const belief of beliefs) {
                await manager.save(manager.create(StartingBeliefEntity, { storyId, characterId: belief.characterId, text: belief.text }));
            }
        });
    }

    createScene(fields: Partial<SceneEntity>): SceneEntity {
        return this.scenes.create(fields);
    }

    saveScene(scene: SceneEntity): Promise<SceneEntity> {
        return this.scenes.save(scene);
    }

    async removeScene(scene: SceneEntity): Promise<void> {
        await this.scenes.delete({ id: scene.id });
    }

    /** A new Secret at the end of the Character's list (.scratch/secret-reveals/spec.md). */
    async addSecret(characterId: number, position: number): Promise<CharacterSecretEntity> {
        const secrets = this.dataSource.getRepository(CharacterSecretEntity);
        return secrets.save(secrets.create({ characterId, position, text: '', axis: null, atLeast: null }));
    }

    async saveSecret(secret: CharacterSecretEntity): Promise<void> {
        const { id, text, axis, atLeast } = secret;
        await this.dataSource.getRepository(CharacterSecretEntity).update({ id }, { text, axis, atLeast });
    }

    /** Removes the Secret; its reveals in Chats go with it (ON DELETE CASCADE). */
    async removeSecret(secretId: number): Promise<void> {
        await this.dataSource.getRepository(CharacterSecretEntity).delete({ id: secretId });
    }

    /** A new Wardrobe with no picture at `position` of the Character's list (.scratch/outfit-references/spec.md). */
    async addWardrobe(characterId: number, position: number, name: string, words: string): Promise<void> {
        await this.dataSource.getRepository(CharacterWardrobeEntity).insert({ characterId, position, name, words, imagePath: null, drawnFromWords: null });
    }

    /** Writes a Wardrobe's name and words only: its picture has its own writer. */
    async saveWardrobe(wardrobe: CharacterWardrobeEntity): Promise<void> {
        const { id, name, words } = wardrobe;
        await this.dataSource.getRepository(CharacterWardrobeEntity).update({ id }, { name, words });
    }

    /** Writes positions 0..n-1 in the given order, in one transaction (the position constraint is checked at its end). */
    async setWardrobeOrder(ids: number[]): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            for (const [position, id] of ids.entries()) await manager.update(CharacterWardrobeEntity, { id }, { position });
        });
    }

    /** Deletes the Wardrobe and numbers the rest 0..n-1 in the given order, in one transaction. */
    async removeWardrobe(wardrobeId: number, restIds: number[]): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            await manager.delete(CharacterWardrobeEntity, { id: wardrobeId });
            for (const [position, id] of restIds.entries()) await manager.update(CharacterWardrobeEntity, { id }, { position });
        });
    }

    /**
     * Sets or clears a Wardrobe's picture with the words it was drawn from. Answers the picture file it
     * replaced (or null), or false when the Wardrobe is gone, so a draw that ends after a delete is not kept.
     */
    async setWardrobePicture(wardrobeId: number, imagePath: string | null, drawnFromWords: string | null): Promise<string | null | false> {
        return this.dataSource.transaction(async (manager) => {
            const wardrobe = await manager.findOne(CharacterWardrobeEntity, { where: { id: wardrobeId }, lock: { mode: 'pessimistic_write' } });
            if (!wardrobe) return false;
            await manager.update(CharacterWardrobeEntity, { id: wardrobeId }, { imagePath, drawnFromWords });
            return wardrobe.imagePath;
        });
    }

    /** Copies Wardrobes onto other Characters (Duplicate Story), each picture file already written. */
    async insertWardrobes(rows: Array<Pick<CharacterWardrobeEntity, 'characterId' | 'position' | 'name' | 'words' | 'imagePath' | 'drawnFromWords'>>): Promise<void> {
        if (rows.length > 0) await this.dataSource.getRepository(CharacterWardrobeEntity).insert(rows);
    }

    /** Replaces a Scene's Bond gates with these, in one transaction, keeping their order. */
    async replaceSceneGates(sceneId: number, gates: Array<Pick<SceneBondGateEntity, 'fromCharacterId' | 'toCharacterId' | 'axis' | 'atLeast'>>): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            await manager.delete(SceneBondGateEntity, { sceneId });
            for (const gate of gates) {
                const { fromCharacterId, toCharacterId, axis, atLeast } = gate;
                await manager.save(manager.create(SceneBondGateEntity, { sceneId, fromCharacterId, toCharacterId, axis, atLeast }));
            }
        });
    }

    async setSceneOrder(ids: number[]): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            for (const [position, id] of ids.entries()) {
                await manager.update(SceneEntity, { id }, { position });
            }
        });
    }

    createSuddenEvent(fields: Partial<SuddenEventEntity>): SuddenEventEntity {
        return this.suddenEvents.create(fields);
    }

    saveSuddenEvent(event: SuddenEventEntity): Promise<SuddenEventEntity> {
        return this.suddenEvents.save(event);
    }

    /** "Let the story make up events" (.scratch/ai-events/spec.md), on or off. */
    async setAiEvents(storyId: number, on: boolean): Promise<void> {
        await this.stories.update({ id: storyId }, { aiEvents: on });
    }

    /** Its steps in every Chat go with it (ON DELETE CASCADE), so one under way simply ends. */
    async removeSuddenEvent(event: SuddenEventEntity): Promise<void> {
        await this.suddenEvents.delete({ id: event.id });
    }

    createEnding(fields: Partial<EndingEntity>): EndingEntity {
        return this.endings.create(fields);
    }

    saveEnding(ending: EndingEntity): Promise<EndingEntity> {
        return this.endings.save(ending);
    }

    /** Every Chat's record of reaching it goes with it (ON DELETE CASCADE): those Chats have then reached none. */
    async removeEnding(ending: EndingEntity): Promise<void> {
        await this.endings.delete({ id: ending.id });
    }

    createLoreEntry(fields: Partial<LoreEntryEntity>): LoreEntryEntity {
        return this.lore.create(fields);
    }

    saveLoreEntry(entry: LoreEntryEntity): Promise<LoreEntryEntity> {
        return this.lore.save(entry);
    }

    async removeLoreEntry(entry: LoreEntryEntity): Promise<void> {
        await this.lore.delete({ id: entry.id });
    }

    /** The current Account's Lore sets, oldest first, each with its entries and the Stories that link it. */
    findLoreSets(): Promise<LoreSetEntity[]> {
        return this.loreSets.find({
            where: { userId: this.accounts.currentId() },
            relations: { entries: true, links: { story: true } },
            relationLoadStrategy: 'query',
            order: { id: 'ASC' },
        });
    }

    /** The ids among `ids` that are Lore sets of the current Account; another Account's answers as missing. */
    async ownLoreSetIds(ids: number[]): Promise<Set<number>> {
        if (ids.length === 0) return new Set();
        const found = await this.loreSets.find({ where: { id: In(ids), userId: this.accounts.currentId() }, select: { id: true } });
        return new Set(found.map((set) => set.id));
    }

    createLoreSet(name: string): Promise<LoreSetEntity> {
        return this.loreSets.save(this.loreSets.create({ name, userId: this.accounts.currentId() }));
    }

    async renameLoreSet(setId: number, name: string): Promise<void> {
        await this.loreSets.update({ id: setId }, { name });
    }

    /** Its entries and its links in every Story go with it (ON DELETE CASCADE). */
    async removeLoreSet(setId: number): Promise<void> {
        await this.loreSets.delete({ id: setId, userId: this.accounts.currentId() });
    }

    /** Replaces the Story's links to Lore sets, in the order given. */
    setLoreSetLinks(storyId: number, loreSetIds: number[]): Promise<void> {
        return this.dataSource.transaction(async (manager) => {
            await manager.delete(StoryLoreSetEntity, { storyId });
            await manager.save(loreSetIds.map((loreSetId, position) => manager.create(StoryLoreSetEntity, { storyId, loreSetId, position })));
        });
    }

    /** Hands every Lore entry of the Story's own over to a Lore set, after the set's own entries and in the same order. */
    async moveLoreToSet(storyId: number, setId: number): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            const [{ last }]: Array<{ last: number | null }> = await manager.query('SELECT max("position") AS "last" FROM "lore_entry" WHERE "lore_set_id" = $1', [setId]);
            await manager.query(
                `UPDATE "lore_entry" SET "lore_set_id" = $1, "story_id" = NULL, "position" = "position" + $3 WHERE "story_id" = $2`,
                [setId, storyId, (last ?? -1) + 1],
            );
        });
    }
}
