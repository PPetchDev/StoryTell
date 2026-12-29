import { Injectable, Logger } from '@nestjs/common';
import { NoPictureToCropError } from '../../errors/image.errors.js';
import { randomBytes } from 'node:crypto';
import type { ReadAloudLanguage } from '../../model/story/entities/story.entity.js';
import { StageModelService } from '../../model/stage/stage.service.js';

import {
    CastFullError,
    CharacterNotFoundError,
    DuplicateStartingBondError,
    EmptyStartingBeliefError,
    InvalidBondGateError,
    InvalidCoverChoiceError,
    InvalidOpeningQuestionsError,
    InvalidOrderError,
    InvalidLorePatternError,
    LoreEntryNotFoundError,
    LoreSetLimitError,
    LoreSetNotFoundError,
    NoCoverError,
    EndingLimitError,
    EndingNotFoundError,
    NoReferenceImageError,
    NoReferenceImageForCoverError,
    SceneNotFoundError,
    SelfStartingBondError,
    StartingBondNotFoundError,
    StoryNotFoundError,
    SuddenEventLimitError,
    SuddenEventNotFoundError,
} from '../../errors/story.errors.js';
import { InvalidRoleSectionsError, InvalidStatsError, NoReferenceImageToCutOutError, NoRoleImageToCutOutError } from '../../errors/story.errors.js';
import { statsProblem } from '../chat/roll-offer/roll-offer.js';
import { RoleSection, RoleStat } from '../../model/story/entities/role.entity.js';
import { roleSectionsProblem, tidyRoleSections } from './role-sections.js';
import { cleanPatterns, compileLorePattern } from '../chat/lore/lore-pattern.js';
import { ImageNotFoundError, NotSeeThroughError, SnapshotNotFoundError, UnsupportedImageError } from '../../errors/image.errors.js';
import { ChatModelService } from '../../model/chat/chat.service.js';
import type { ChatEntity } from '../../model/chat/entities/chat.entity.js';
import { DocumentModelService } from '../../model/document/document.service.js';
import { BOND_AXES, BOND_AXIS_NAMES, BondAxis, BondLevels, isBondLevel } from '../../model/ledger/bond-axes.js';
import { LedgerModelService } from '../../model/ledger/ledger.service.js';
import { DetailKind } from '../../model/ledger/entities/detail-change.entity.js';
import { AccountModelService } from '../../model/account/account.service.js';
import { ReplaceRuleModelService } from '../../model/replace-rule/replace-rule.service.js';
import { SnapshotModelService } from '../../model/snapshot/snapshot.service.js';
import { CharacterEntity, PortraitCrop } from '../../model/story/entities/character.entity.js';
import { LoreEntryEntity, LoreTriggers } from '../../model/story/entities/lore-entry.entity.js';
import { LoreSetEntity, loreSetName, MAX_LORE_SETS_PER_STORY } from '../../model/story/entities/lore-set.entity.js';
import { SceneEntity } from '../../model/story/entities/scene.entity.js';
import { StartingBondEntity } from '../../model/story/entities/starting-bond.entity.js';
import { GaugeDirection, MAX_SUDDEN_EVENTS, SUDDEN_EVENT_TURNS, SuddenEventEntity } from '../../model/story/entities/sudden-event.entity.js';
import { EndingEntity, MAX_ENDINGS } from '../../model/story/entities/ending.entity.js';
import {
    Backdrop,
    Balance,
    Company,
    CoverFocus,
    CoverSource,
    Difficulty,
    Pacing,
    Pov,
    ReplyLength,
    OpeningQuestion,
    StoryEntity,
    StoryResponse,
    StorySummary,
    Tense,
} from '../../model/story/entities/story.entity.js';
import { CoverColumns, ExpressionColumns, StoryModelService } from '../../model/story/story.service.js';
import type { ExpressionFrames } from '../../model/story/entities/character-expression.entity.js';
import { YourFaceModelService } from '../../model/your-face/your-face.service.js';
import { ImageData } from '../../service/model-gateway/model-gateway.js';
import { ImageStoreService } from '../../store/image/image-store.service.js';
import { parseReply, ReplyPart, speakerOf } from '../chat/turn/reply-parser.js';
import { storyHook } from '../excerpt.js';
import { stageKey } from '../chat/stage/stage.service.js';
import { ReadAloudManagerService } from '../read-aloud/read-aloud.service.js';
import { VoiceManagerService } from '../voice/voice.service.js';
import { Figure, LastLine, lastSpoken, placePictureNow } from './latest-chat.js';
import { cleanOpeningQuestions, fillPlaceholders } from './opening-questions.js';
import { MAX_CHARACTERS, playableStatus, PlayableStatus } from './playable.js';

/** A Story as the editor and the list read it: its fields plus the derived playable status. */
export type StoryDetail = StoryResponse & PlayableStatus;
/** A Story's most recently played Chat, as Home's Continue row and card sheet open it. */
export interface LatestChat {
    id: number;
    /** The Scene the Chat is on; null means free play. */
    sceneName: string | null;
    /** The last thing a Character said in it; null before any did. */
    lastLine: LastLine | null;
    /** Up to three Characters, who said it first; empty without a last line or a Cut-out of theirs. */
    figures: Figure[];
    /** The picture of the Place it is in; null while there is none. */
    placePicturePath: string | null;
}

/** A Story as Home's cards read it (spec: "Lists and Home"). */
export interface StoryListItem extends StorySummary, PlayableStatus {
    /** When its most recently played Chat was last played; null when it has no Chats. */
    lastPlayedAt: string | null;
    /** That Chat; null when it has no Chats. */
    latestChat: LatestChat | null;
    /**
     * The picture on its card, relative to the image folder: the Cover when one is chosen, else
     * the newest Snapshot; null when there is neither.
     */
    coverImagePath: string | null;
    /** The Cover's focus point; null for the newest Snapshot, or a Cover with none chosen. */
    coverFocus: CoverFocus | null;
    /** The Setting's first sentence, cut to about 120 characters. */
    hook: string;
    /** Its Introduction, so the Story page can open without a second read; empty when there is none. */
    introduction: string;
    /** Whether a new Chat asks Opening questions first, so New Chat goes to their form. */
    asksOpeningQuestions: boolean;
}

/** Where a Cover is picked from: exactly one of the two. */
export interface CoverChoice {
    snapshotId?: number;
    characterId?: number;
}

export interface StoryFields {
    title?: string;
    /** Words for the player on the Story page (.scratch/app-rework/spec.md); no prompt holds them. */
    introduction?: string;
    setting?: string;
    opening?: string;
    pov?: Pov;
    tense?: Tense;
    replyLength?: ReplyLength;
    pacing?: Pacing;
    balance?: Balance;
    difficulty?: Difficulty;
    company?: Company;
    imageStyle?: string;
    /** A voice id from the voice list, or null for the default. */
    narrationVoice?: string | null;
    /** English as written, or a Japanese dub (.scratch/japanese-dub/spec.md). */
    readAloudLanguage?: ReadAloudLanguage;
    /** A Japanese narration voice from the voice list's dub voices, or null for the default. */
    dubNarrationVoice?: string | null;
    backdrop?: Backdrop;
    /** Whether the Judge may offer a Roll (.scratch/judge-rolls/spec.md). */
    rollOffers?: boolean;
    /** The Story's Hard limits (.scratch/hard-limits/spec.md); trimmed when saved, blank means none. */
    hardLimits?: string;
}

export interface RoleFields {
    name?: string;
    description?: string;
    /** The whole list of Stats (.scratch/judge-rolls/spec.md), replacing the one before. */
    stats?: RoleStat[];
    /** The whole list of sections (.scratch/role-sections/spec.md), replacing the one before. */
    sections?: RoleSection[];
    /** Its Signature, by the rules of a Character's (.scratch/ink-look/issues/03-signature-of-the-player-api.md). */
    signatureColour?: number | null;
    signaturePiece?: string | null;
}

export interface CharacterFields {
    name?: string;
    /** A line for the player on the Story page (.scratch/app-rework/spec.md); no prompt holds it. */
    introduction?: string;
    /** Their name on the Story page instead of `name` (.scratch/app-rework/issues/06-introduced-as.md); no prompt holds it. */
    introducedAs?: string;
    /** Their Signature (.scratch/ink-look/spec.md): a colour, 1 to 8, and a piece's key; null for none. No prompt holds it. */
    signatureColour?: number | null;
    signaturePiece?: string | null;
    appearance?: string;
    personality?: string;
    voice?: string;
    exampleLines?: string[];
    background?: string;
    secrets?: string;
    arcDirections?: string;
    /** A voice id from the voice list, or null to be read in the Narration voice. */
    speakingVoice?: string | null;
    /** A Japanese voice from the voice list's dub voices, or null for the default. */
    dubVoice?: string | null;
}

/** Its text and its starting levels on the Bond axes (.scratch/bond-axes/spec.md, "Storage"). */
export interface StartingBondFields extends Partial<BondLevels> {
    label?: string;
    description?: string;
}

const STARTING_BOND_FIELDS: Array<keyof StartingBondFields & keyof StartingBondEntity> = ['label', 'description', ...BOND_AXES];

export interface NewStartingBond extends StartingBondFields {
    fromCharacterId: number;
    /** `null` means toward the Role. */
    toCharacterId: number | null;
}

/** A Lore set as the picker lists it (.scratch/shared-lore/spec.md): what it is, how much it holds and who uses it. */
export interface LoreSetSummary {
    id: number;
    name: string;
    /** How many entries it holds. */
    entries: number;
    /** The Stories that link it, by title. */
    stories: Array<{ id: number; title: string }>;
}

/** Spec: "Lore". Keywords are trimmed and blanks dropped before they are stored. */
export interface LoreEntryFields {
    name?: string;
    keywords?: string[];
    text?: string;
    alwaysOn?: boolean;
}

/**
 * A Lore entry's trigger settings (.scratch/lore-triggers/spec.md), set in the editor and brought
 * in by a Character card's lorebook (.scratch/character-cards ticket 05): the Story assistant and
 * drafting write `LoreEntryFields`, so their entries keep the defaults.
 */
export type LoreTriggerFields = Partial<LoreTriggers>;

export interface SceneFields {
    name?: string;
    situation?: string;
    moveOnCondition?: string;
}

/** A Sudden event's fields (.scratch/sudden-events/spec.md): each is changed only when sent. */
export interface SuddenEventFields {
    name?: string;
    trigger?: string;
    gauge?: string;
    direction?: GaugeDirection;
    turns?: number;
    success?: string;
    failure?: string;
}

/** An Ending's fields (.scratch/endings/spec.md): each is changed only when sent. */
export interface EndingFields {
    name?: string;
    condition?: string;
    epilogue?: string;
}

/** One Bond gate of a Scene (.scratch/bond-axes/spec.md, "Bond gates and the Scene"). */
export interface SceneBondGateFields {
    fromCharacterId: number;
    /** null means toward the user. */
    toCharacterId: number | null;
    axis: BondAxis;
    atLeast: number;
}

/** Copies the fields that were sent, one by one, onto the target. */
function assignSent<T extends object>(target: T, fields: Partial<T>, keys: (keyof T)[]): void {
    for (const key of keys) {
        if (fields[key] !== undefined) target[key] = fields[key] as T[typeof key];
    }
}

/** The sent Sudden event fields onto the event. */
function assignSuddenEvent(event: SuddenEventEntity, fields: SuddenEventFields): void {
    assignSent(event, fields, ['name', 'trigger', 'gauge', 'direction', 'turns', 'success', 'failure']);
}

/** The sent Lore fields onto the entry, keywords and second keywords trimmed with blanks and repeats dropped. */
function assignLore(entry: LoreEntryEntity, fields: LoreEntryFields & LoreTriggerFields): void {
    assignSent(entry, fields, ['name', 'text', 'alwaysOn', 'secondaryMode', 'recursable', 'sticky', 'cooldown', 'delay', 'chance']);
    if (fields.keywords !== undefined) entry.keywords = cleanKeywords(fields.keywords);
    if (fields.secondaryKeywords !== undefined) entry.secondaryKeywords = cleanKeywords(fields.secondaryKeywords);
    if (fields.patterns !== undefined) entry.patterns = validPatterns(fields.patterns);
    if (fields.group !== undefined) entry.group = fields.group.trim();
}

/**
 * Patterns as stored: trimmed, blanks dropped, each one compiling (.scratch/lore-triggers/spec.md:
 * "Matching"). A broken one refuses the whole write before anything is saved.
 */
function validPatterns(patterns: string[]): string[] {
    const cleaned = cleanPatterns(patterns);
    for (const pattern of cleaned) {
        const compiled = compileLorePattern(pattern);
        if (!(compiled instanceof RegExp)) throw new InvalidLorePatternError(pattern, compiled.reason);
    }
    return cleaned;
}

/** Keywords as stored: trimmed, blanks dropped, a repeat (ignoring case) dropped. */
export function cleanKeywords(keywords: string[]): string[] {
    const seen = new Set<string>();
    return keywords
        .map((keyword) => keyword.trim())
        .filter((keyword) => {
            const key = keyword.toLocaleLowerCase();
            if (keyword === '' || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
}

function isPermutation(ids: number[], items: { id: number }[]): boolean {
    const wanted = new Set(items.map((item) => item.id));
    return ids.length === wanted.size && ids.every((id) => wanted.delete(id));
}

/**
 * The Story authoring module (spec: "Story authoring module"). Every write answers with the
 * whole Story and its playable status, so the editor's autosave always shows the truth.
 * Cast and Scene changes reach the Story's existing Chats here (spec: "Cast and Scene
 * changes"); text edits need nothing, since Chats read the Story live.
 */
@Injectable()
export class StoryManagerService {
    private readonly logger = new Logger(StoryManagerService.name);

    constructor(
        private readonly storyModel: StoryModelService,
        private readonly chatModel: ChatModelService,
        private readonly ledger: LedgerModelService,
        private readonly imageStore: ImageStoreService,
        private readonly snapshotModel: SnapshotModelService,
        private readonly documentModel: DocumentModelService,
        private readonly voices: VoiceManagerService,
        private readonly readAloud: ReadAloudManagerService,
        private readonly stageModel: StageModelService,
        private readonly yourFaces: YourFaceModelService,
        private readonly replaceRules: ReplaceRuleModelService,
        private readonly accounts: AccountModelService,
    ) {}

    async listStories(): Promise<StoryListItem[]> {
        const [stories, { newestChats, spoken, details, pictures }, newestSnapshots, appRules] = await Promise.all([
            this.storyModel.findAllFull(),
            this.newestPlayed(),
            this.snapshotModel.findNewestPerStory(),
            this.replaceRules.findByScope(null),
        ]);
        const chatOf = new Map(newestChats.map((chat) => [chat.storyId, chat]));
        const latestChatOf = (story: StoryEntity, chat: ChatEntity): LatestChat => ({
            id: chat.id,
            sceneName: story.scenes.find((scene) => scene.id === chat.currentSceneId)?.name ?? null,
            ...lastSpoken(story, spoken.filter((line) => line.chatId === chat.id), [...appRules, ...story.replaceRules].filter((rule) => rule.onAi)),
            placePicturePath: placePictureNow(chat, details.filter((detail) => detail.chatId === chat.id), pictures),
        });
        const coverOf = new Map(newestSnapshots.map((snapshot) => [snapshot.storyId, snapshot.imagePath]));
        return stories.map((story) => {
            const chat = chatOf.get(story.id);
            const cover = story.cover();
            return {
                ...story.toSummary(),
                ...playableStatus(story),
                lastPlayedAt: chat ? chat.lastPlayedAt.toISOString() : null,
                latestChat: chat ? latestChatOf(story, chat) : null,
                coverImagePath: cover?.imagePath ?? coverOf.get(story.id) ?? null,
                coverFocus: cover?.focus ?? null,
                hook: storyHook(story.setting),
                introduction: story.introduction,
                asksOpeningQuestions: (story.openingQuestions ?? []).length > 0,
            };
        });
    }

    /**
     * Each of the Account's Stories' most recently played Chat, with what Home shows of them: a fixed number
     * of queries however many there are, beside the reading of the Stories themselves.
     */
    private async newestPlayed() {
        const newestChats = await this.chatModel.findNewestPlayedPerStory(this.accounts.currentId());
        const chatIds = newestChats.map((chat) => chat.id);
        const [spoken, { details, pictures }] = await Promise.all([
            this.chatModel.findLastSpoken(chatIds),
            this.ledger.placesNowOf(chatIds).then(async (details) => ({
                details,
                pictures: await this.stageModel.readyPicturesOf(
                    newestChats.map((chat) => chat.storyId),
                    [...new Set(details.filter((detail) => detail.kind === DetailKind.Place).map((place) => stageKey(place.value)))],
                ),
            })),
        ]);
        return { newestChats, spoken, details, pictures };
    }

    async createStory(fields: StoryFields): Promise<StoryDetail> {
        const id = await this.storyModel.createWithRole(fields.title ?? '');
        const story = await this.load(id);
        return this.updateStory(story.id, fields);
    }

    async getStory(storyId: number): Promise<StoryDetail> {
        return this.detail(await this.load(storyId));
    }

    /**
     * The stored Opening split by the same parser a new Chat uses for its first Message, so the
     * editor can preview how every Chat begins. The guard is off: the author wrote the Opening.
     * Its placeholders read the default answers (.scratch/opening-questions/spec.md).
     */
    async openingParts(storyId: number): Promise<ReplyPart[]> {
        const story = await this.load(storyId);
        const fill = (text: string) => fillPlaceholders(text, story.openingQuestions, null);
        return parseReply(fill(story.opening), story.characters, fill(story.role.name), { guard: false }).parts;
    }

    async updateStory(storyId: number, fields: StoryFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.voices.requireKnown(fields.narrationVoice);
        await this.voices.requireKnownDub(fields.dubNarrationVoice, 'narration');
        assignSent(story, fields, [
            'title',
            'introduction',
            'setting',
            'opening',
            'pov',
            'tense',
            'replyLength',
            'pacing',
            'balance',
            'difficulty',
            'company',
            'imageStyle',
            'narrationVoice',
            'readAloudLanguage',
            'dubNarrationVoice',
            'backdrop',
            'rollOffers',
            'hardLimits',
        ]);
        if (fields.hardLimits !== undefined) story.hardLimits = fields.hardLimits.trim();
        await this.storyModel.saveStory(story);
        return this.reload(storyId);
    }

    /**
     * Spec: "Duplicate Story". A new Story, "<title> (copy)", with everything the author wrote:
     * text and style, Role, Characters with their Reference images, Portraits and Expressions, StartingBonds,
     * Scenes, Lore and the Cover. Chats and Snapshots are not copied, so a Cover that is a Snapshot
     * is dropped. Every file is copied to a path of the new Story's own, so deleting either
     * Story never removes the other's files. A failure part-way leaves no copy behind.
     */
    async duplicateStory(storyId: number): Promise<StoryDetail> {
        const source = await this.load(storyId);
        const { storyId: copyId, characterIds } = await this.storyModel.duplicate(source, `${source.title} (copy)`.trim());
        const written: string[] = [];
        /** Copies a file under a new name; null when the source file is gone, which leaves that picture out of the copy. */
        const copyFile = async (from: string, to: (extension: string) => string): Promise<string | null> => {
            let bytes: Buffer;
            try {
                bytes = (await this.imageStore.read(from)).bytes;
            } catch (error) {
                if (!(error instanceof ImageNotFoundError)) throw error;
                this.logger.warn(`Story ${storyId}: ${from} is missing, so the copy goes without it.`);
                return null;
            }
            const relativePath = to(from.slice(from.lastIndexOf('.') + 1));
            written.push(relativePath);
            await this.imageStore.write(relativePath, bytes);
            return relativePath;
        };
        try {
            const images = new Map<number, { path: string; portraitCrop: PortraitCrop | null }>();
            for (const character of source.characters) {
                if (!character.referenceImagePath) continue;
                const id = characterIds.get(character.id)!;
                const token = randomBytes(6).toString('hex');
                const copied = await copyFile(character.referenceImagePath, (ext) => `reference-images/story-${copyId}/character-${id}-${token}.${ext}`);
                if (copied) images.set(id, { path: copied, portraitCrop: character.portraitCrop ? { ...character.portraitCrop } : null });
            }
            await this.storyModel.setReferenceImages(images);

            // Each Expression to a file of the copy's own (.scratch/expressions/spec.md, "Duplicate Story"). One
            // drawn from the source's current Reference image is pointed at the copy's, so it stays current.
            const expressions: ExpressionColumns[] = [];
            for (const character of source.characters) {
                const id = characterIds.get(character.id)!;
                for (const expression of character.expressions) {
                    const token = randomBytes(6).toString('hex');
                    const copied = await copyFile(expression.imagePath, (ext) => `expressions/story-${copyId}/character-${id}-${expression.emotion}-${token}.${ext}`);
                    if (!copied) continue;
                    const current = expression.drawnFrom !== null && expression.drawnFrom === character.referenceImagePath;
                    // Its stage cut-out too (.scratch/stage-pictures/spec.md).
                    const cutout = expression.cutoutPath
                        ? await copyFile(expression.cutoutPath, () => `expressions/story-${copyId}/character-${id}-${expression.emotion}-${token}-cutout.png`)
                        : null;
                    // Its blink and lip frames (.scratch/living-stage/spec.md): each patch to a file of the copy's own.
                    let frames: ExpressionFrames | null = null;
                    if (expression.frames) {
                        const eyesPath = expression.frames.eyesPath
                            ? await copyFile(
                                  expression.frames.eyesPath,
                                  (ext) => `expressions/story-${copyId}/character-${id}-${expression.emotion}-${token}-frames-eyes.${ext}`,
                              )
                            : null;
                        const mouthPath = expression.frames.mouthPath
                            ? await copyFile(
                                  expression.frames.mouthPath,
                                  (ext) => `expressions/story-${copyId}/character-${id}-${expression.emotion}-${token}-frames-mouth.${ext}`,
                              )
                            : null;
                        // Either patch may be missing, never both: keep whichever copied, and no frames if none did.
                        if (eyesPath || mouthPath) frames = { eyesPath, mouthPath, box: { ...expression.frames.box } };
                    }
                    expressions.push({
                        characterId: id,
                        emotion: expression.emotion,
                        imagePath: copied,
                        crop: expression.crop ? { ...expression.crop } : null,
                        drawnFrom: current ? (images.get(id)?.path ?? expression.drawnFrom) : expression.drawnFrom,
                        cutoutPath: cutout,
                        frames,
                    });
                }
            }
            await this.storyModel.insertExpressions(expressions);
            // Wardrobes with their pictures, each in a file of the copy's own (.scratch/outfit-references/spec.md, "Copying").
            const wardrobes = [];
            for (const character of source.characters) {
                const id = characterIds.get(character.id)!;
                for (const wardrobe of character.wardrobes ?? []) {
                    const token = randomBytes(6).toString('hex');
                    const imagePath = wardrobe.imagePath
                        ? await copyFile(wardrobe.imagePath, (ext) => `wardrobes/story-${copyId}/character-${id}-wardrobe-${token}.${ext}`)
                        : null;
                    wardrobes.push({
                        characterId: id,
                        position: wardrobe.position,
                        name: wardrobe.name,
                        words: wardrobe.words,
                        imagePath,
                        drawnFromWords: imagePath ? wardrobe.drawnFromWords : null,
                    });
                }
            }
            await this.storyModel.insertWardrobes(wardrobes);
            // The Reference image's stage cut-out, cut from the copy's Reference image.
            for (const character of source.characters) {
                const id = characterIds.get(character.id)!;
                const reference = images.get(id);
                if (!reference || !character.referenceCutout || character.referenceCutout.cutFrom !== character.referenceImagePath) continue;
                const token = randomBytes(6).toString('hex');
                const cutout = await copyFile(character.referenceCutout.imagePath, (extension) => `reference-images/story-${copyId}/character-${id}-cutout-${token}.${extension}`);
                if (cutout) await this.storyModel.putReferenceCutout(id, cutout, reference.path);
            }

            const cover = source.cover();
            const focus = cover?.focus ?? null;
            if (cover?.source === CoverSource.Upload && source.coverImagePath) {
                const token = randomBytes(6).toString('hex');
                const imagePath = await copyFile(source.coverImagePath, (ext) => `covers/story-${copyId}/cover-${token}.${ext}`);
                if (imagePath) await this.storyModel.setCover(copyId, { snapshotId: null, characterId: null, imagePath, focus });
            } else if (cover?.source === CoverSource.ReferenceImage && cover.characterId !== null && images.has(characterIds.get(cover.characterId)!)) {
                await this.storyModel.setCover(copyId, { snapshotId: null, characterId: characterIds.get(cover.characterId)!, imagePath: null, focus });
            }

            // The Role's picture (.scratch/role-image/spec.md), in a file of the copy's own.
            if (source.role.imagePath) {
                const token = randomBytes(6).toString('hex');
                const imagePath = await copyFile(source.role.imagePath, (ext) => `role-images/story-${copyId}/picture-${token}.${ext}`);
                if (imagePath) {
                    const copy = await this.load(copyId);
                    copy.role.imagePath = imagePath;
                    await this.storyModel.saveRole(copy.role);
                    // Its stage cut-out (.scratch/role-image-cutout/spec.md), cut from the copy's picture.
                    const cutout = source.role.cutout;
                    if (cutout && cutout.cutFrom === source.role.imagePath) {
                        const cutoutPath = await copyFile(cutout.imagePath, (ext) => `role-images/story-${copyId}/picture-cutout-${token}.${ext}`);
                        if (cutoutPath) await this.storyModel.putRoleCutout(copy.role.id, cutoutPath, imagePath);
                    }
                }
            }
            // The Role's Expressions (.scratch/your-faces/spec.md), each in a file of the copy's own; one drawn
            // from the source's current Role image points at the copy's.
            if (source.role.expressions?.length) {
                const copy = await this.load(copyId);
                const rows = [];
                for (const expression of source.role.expressions) {
                    const token = randomBytes(6).toString('hex');
                    const copied = await copyFile(expression.imagePath, (ext) => `expressions/story-${copyId}/role-${expression.emotion}-${token}.${ext}`);
                    if (!copied) continue;
                    const cutout = expression.cutoutPath
                        ? await copyFile(expression.cutoutPath, () => `expressions/story-${copyId}/role-${expression.emotion}-${token}-cutout.png`)
                        : null;
                    const current = expression.drawnFrom !== null && expression.drawnFrom === source.role.imagePath;
                    rows.push({
                        emotion: expression.emotion,
                        imagePath: copied,
                        crop: expression.crop ? { ...expression.crop } : null,
                        drawnFrom: current ? (copy.role.imagePath ?? expression.drawnFrom) : expression.drawnFrom,
                        cutoutPath: cutout,
                    });
                }
                await this.yourFaces.insertMany({ roleId: copy.role.id }, rows);
            }
        } catch (error) {
            await this.storyModel.deleteStory(copyId);
            for (const relativePath of written) await this.removeFile(relativePath);
            throw error;
        }
        return this.reload(copyId);
    }

    /** Removes the Story and everything under it, Reference image, Expression, Gallery and Cover files included (spec: "Delete Story"). */
    async deleteStory(storyId: number): Promise<void> {
        const story = await this.load(storyId);
        // Read before the delete: the Gallery's records go with the Story through CASCADE.
        const galleryFiles = await this.snapshotModel.imagePathsByStory(storyId);
        // Its place pictures and its Chats' outfit pictures (.scratch/dressed-stage/spec.md).
        const stageFiles = await this.stageModel.storyFiles(storyId);
        await this.storyModel.deleteStory(storyId);
        // Its Documents went with it through CASCADE; their passages leave memory too.
        this.documentModel.forget(storyId);
        for (const character of story.characters) {
            await this.removeReferenceImageFile(character);
            await this.removeExpressionFiles(character);
        }
        for (const imagePath of galleryFiles) await this.removeFile(imagePath);
        for (const imagePath of stageFiles) await this.removeFile(imagePath);
        if (story.coverImagePath) await this.removeFile(story.coverImagePath);
        if (story.role.imagePath) await this.removeFile(story.role.imagePath);
        // Its stage cut-out (.scratch/role-image-cutout/spec.md): the row went with the Role.
        if (story.role.cutout) await this.removeFile(story.role.cutout.imagePath);
        // The Role's Expressions (.scratch/your-faces/spec.md): their rows went with the Role.
        for (const expression of story.role.expressions ?? []) {
            await this.removeFile(expression.imagePath);
            if (expression.cutoutPath) await this.removeFile(expression.cutoutPath);
        }
        // Its Messages went with it through CASCADE; their Read aloud audio goes too.
        await this.readAloud.sweep();
    }

    /**
     * Makes a Snapshot of the Story's Gallery, or a Character's Reference image, the Cover. The
     * Cover only points at it: the file stays the Snapshot's or the Character's. A Character's
     * Cover follows their Reference image when it is replaced. The focus starts centred.
     */
    async chooseCover(storyId: number, choice: CoverChoice): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const { snapshotId, characterId } = choice;
        if ((snapshotId === undefined) === (characterId === undefined)) throw new InvalidCoverChoiceError();
        const none: CoverColumns = { snapshotId: null, characterId: null, imagePath: null, focus: null };
        if (snapshotId !== undefined) {
            const snapshot = await this.snapshotModel.findOne(storyId, snapshotId);
            if (!snapshot) throw new SnapshotNotFoundError();
            await this.replaceCover(story, { ...none, snapshotId: snapshot.id });
        } else {
            const character = this.findCharacter(story, characterId!);
            if (!character.referenceImagePath) throw new NoReferenceImageForCoverError();
            await this.replaceCover(story, { ...none, characterId: character.id });
        }
        return this.reload(storyId);
    }

    /**
     * Stores an uploaded picture as the Cover, which owns its file. The type is read from the
     * bytes, not from what the upload claims. The file is written before the Story points at it.
     */
    async uploadCover(storyId: number, bytes: Buffer): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const mimeType = ImageStoreService.sniffMimeType(bytes);
        if (!mimeType) throw new UnsupportedImageError();
        const extension = ImageStoreService.extensionFor(mimeType)!;
        // A fresh name per upload, so a browser never shows the replaced picture from its cache.
        const relativePath = `covers/story-${storyId}/cover-${randomBytes(6).toString('hex')}.${extension}`;
        await this.imageStore.write(relativePath, bytes);
        try {
            await this.replaceCover(story, { snapshotId: null, characterId: null, imagePath: relativePath, focus: null });
        } catch (error) {
            await this.removeFile(relativePath);
            throw error;
        }
        return this.reload(storyId);
    }

    /**
     * Stores an uploaded picture as the Role's (.scratch/role-image/spec.md), which owns its file;
     * the one it replaces is deleted. The type is read from the bytes, as for a Cover.
     */
    async uploadRoleImage(storyId: number, bytes: Buffer): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const mimeType = ImageStoreService.sniffMimeType(bytes);
        if (!mimeType) throw new UnsupportedImageError();
        const extension = ImageStoreService.extensionFor(mimeType)!;
        // A fresh name per upload, so a browser never shows the replaced picture from its cache.
        const relativePath = `role-images/story-${storyId}/picture-${randomBytes(6).toString('hex')}.${extension}`;
        await this.imageStore.write(relativePath, bytes);
        const previous = story.role.imagePath;
        try {
            story.role.imagePath = relativePath;
            // A new picture has its own framing: back to the default face square.
            story.role.imageCrop = null;
            await this.storyModel.saveRole(story.role);
        } catch (error) {
            await this.removeFile(relativePath);
            throw error;
        }
        if (previous) await this.removeFile(previous);
        await this.removeRoleCutout(story.role.id);
        return this.reload(storyId);
    }

    /** The Role without a picture again; its file is deleted. Not an error when there is none. */
    async clearRoleImage(storyId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const previous = story.role.imagePath;
        if (previous) {
            story.role.imagePath = null;
            story.role.imageCrop = null;
            await this.storyModel.saveRole(story.role);
            await this.removeFile(previous);
        }
        await this.removeRoleCutout(story.role.id);
        return this.reload(storyId);
    }

    /**
     * Keeps an uploaded see-through picture as the Role picture's cut-out, the stage picture of a user's
     * line with no face (.scratch/role-image-cutout/spec.md), replacing any there. No model call.
     */
    async uploadRoleCutout(storyId: number, bytes: Buffer): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const cutFrom = story.role.imagePath;
        if (!cutFrom) throw new NoRoleImageToCutOutError();
        if (!ImageStoreService.sniffMimeType(bytes)) throw new UnsupportedImageError();
        const extension = await ImageStoreService.seeThroughExtension(bytes);
        if (!extension) throw new NotSeeThroughError();
        await this.putRoleCutout(storyId, story.role.id, cutFrom, bytes, extension);
        return this.reload(storyId);
    }

    /**
     * Writes `bytes` as the cut-out of the Role picture `cutFrom` and records it, deleting the one it
     * replaces. A fresh name each time, so a browser never shows the replaced cut-out from its cache.
     */
    async putRoleCutout(storyId: number, roleId: number, cutFrom: string, bytes: Buffer, extension: string): Promise<void> {
        const cutoutPath = `role-images/story-${storyId}/picture-cutout-${randomBytes(6).toString('hex')}.${extension}`;
        await this.imageStore.write(cutoutPath, bytes);
        let previous: string | null;
        try {
            previous = await this.storyModel.putRoleCutout(roleId, cutoutPath, cutFrom);
        } catch (error) {
            await this.removeFile(cutoutPath);
            throw error;
        }
        if (previous && previous !== cutoutPath) await this.removeFile(previous);
    }

    /** The stage cut-out of a Role picture that is gone or replaced (.scratch/role-image-cutout/spec.md): its row and file. */
    private async removeRoleCutout(roleId: number): Promise<void> {
        const cutout = await this.storyModel.removeRoleCutout(roleId);
        if (cutout) await this.removeFile(cutout);
    }

    /** Sets or resets the face square of the Role's picture (.scratch/your-faces/spec.md); refused without a picture. */
    async setRoleImageCrop(storyId: number, crop: PortraitCrop | null): Promise<StoryDetail> {
        const story = await this.load(storyId);
        if (!story.role.imagePath) throw new NoPictureToCropError();
        story.role.imageCrop = crop ? { x: crop.x, y: crop.y, size: crop.size } : null;
        await this.storyModel.saveRole(story.role);
        return this.reload(storyId);
    }

    /** Back to no Cover: Home shows the newest Snapshot again, or the Story's gradient. */
    async clearCover(storyId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.replaceCover(story, { snapshotId: null, characterId: null, imagePath: null, focus: null });
        return this.reload(storyId);
    }

    /** Sets or clears the point of the Cover kept in view when a card crops it. */
    async setCoverFocus(storyId: number, focus: CoverFocus | null): Promise<StoryDetail> {
        const story = await this.load(storyId);
        if (!story.cover()) throw new NoCoverError();
        await this.storyModel.setCoverFocus(storyId, focus ? { x: focus.x, y: focus.y } : null);
        return this.reload(storyId);
    }

    /** Points the Story at its new Cover, then deletes the old Cover's file if the Cover owned one. */
    private async replaceCover(story: StoryEntity, cover: CoverColumns): Promise<void> {
        const previous = story.coverImagePath;
        await this.storyModel.setCover(story.id, cover);
        if (previous && previous !== cover.imagePath) await this.removeFile(previous);
    }

    async updateRole(storyId: number, fields: RoleFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        if (fields.stats !== undefined) {
            // Names kept as the author wrote them, without spaces around (.scratch/judge-rolls/spec.md).
            const stats = fields.stats.map((stat) => ({ name: stat.name.trim(), value: stat.value }));
            const problem = statsProblem(stats);
            if (problem) throw new InvalidStatsError(problem);
            story.role.stats = stats;
        }
        if (fields.sections !== undefined) {
            const sections = tidyRoleSections(fields.sections);
            const problem = roleSectionsProblem(sections);
            if (problem) throw new InvalidRoleSectionsError(problem);
            story.role.sections = sections;
        }
        assignSent(story.role, fields, ['name', 'description', 'signatureColour', 'signaturePiece']);
        await this.storyModel.saveRole(story.role);
        return this.saved(storyId);
    }

    async addCharacter(storyId: number, fields: CharacterFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        if (story.characters.length >= MAX_CHARACTERS) throw new CastFullError(MAX_CHARACTERS);
        const character = this.storyModel.createCharacter({
            storyId,
            position: story.characters.length,
        });
        this.assignCharacter(character, fields);
        await this.storyModel.saveCharacter(character);
        await this.joinChats(storyId, character);
        await this.linkEarlierSpeech(storyId, [...story.characters, character]);
        return this.saved(storyId);
    }

    /**
     * .scratch/late-character-link/spec.md: a part's Character link is set when its reply is parsed,
     * so lines spoken before their Character joined the cast, or was named, have none. After a cast
     * save, each such line whose stamped name now finds a Character by `speakerOf` (as the parser
     * reads it, on the whole cast) is linked to it. Lines with a Character are never moved.
     */
    private async linkEarlierSpeech(storyId: number, cast: CharacterEntity[]): Promise<void> {
        const names = await this.chatModel.unlinkedSpeakerNames(storyId);
        const links = names.flatMap((speakerName) => {
            const character = speakerOf(cast, speakerName);
            return character ? [{ speakerName, characterId: character.id }] : [];
        });
        await this.chatModel.linkSpeakers(storyId, links);
    }

    /**
     * Spec: "Add Character". The Character joins every Chat as a stranger: no Bonds are
     * seeded, and only its Arc directions are copied in.
     */
    private async joinChats(storyId: number, character: CharacterEntity): Promise<void> {
        await this.copyArcDirectionIntoChats(storyId, character);
    }

    async updateCharacter(
        storyId: number,
        characterId: number,
        fields: CharacterFields,
    ): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const character = this.findCharacter(story, characterId);
        await this.voices.requireKnown(fields.speakingVoice);
        await this.voices.requireKnownDub(fields.dubVoice, 'speech');
        this.assignCharacter(character, fields);
        await this.storyModel.saveCharacter(character);
        // The editor adds a Character blank and its Arc directions are typed afterwards, so the
        // first non-empty value fills each Chat that holds no copy yet. Chats with a copy keep it.
        if (fields.arcDirections !== undefined) await this.copyArcDirectionIntoChats(storyId, character);
        if (fields.name !== undefined) await this.linkEarlierSpeech(storyId, story.characters);
        return this.saved(storyId);
    }

    /** Copies the Character's Arc directions, when it has any, into each Chat without a copy. */
    private async copyArcDirectionIntoChats(storyId: number, character: CharacterEntity): Promise<void> {
        const text = character.arcDirections ?? '';
        if (text.trim() === '') return;
        const chats = await this.chatModel.findByStory(storyId);
        await this.ledger.copyArcDirectionWhereMissing(
            chats.map((chat) => chat.id),
            { characterId: character.id, text },
        );
    }

    /**
     * Spec: "Remove Character". In every Chat its Bonds both ways with their history, its Arc
     * steps, its copied Arc directions and its Known-by entries go by ON DELETE CASCADE, and
     * speech parts keep its stamped name with their Character link cleared (SET NULL).
     * StartingBonds pointing at it cascade too, and so do its Expressions; its Reference image and
     * Expression files go here.
     */
    async removeCharacter(storyId: number, characterId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const character = this.findCharacter(story, characterId);
        await this.storyModel.removeCharacter(character);
        await this.removeReferenceImageFile(character);
        await this.removeExpressionFiles(character);
        const rest = story.characters.filter((other) => other.id !== characterId);
        await this.storyModel.setCharacterOrder(rest.map((other) => other.id));
        return this.saved(storyId);
    }

    /**
     * Stores `image` as the Character's one Reference image (spec: "A new one replaces the old
     * one, and the old file is deleted"). The new file is written and recorded before the old
     * file goes, so a failure midway never leaves the Character pointing at nothing.
     */
    async replaceReferenceImage(storyId: number, characterId: number, image: ImageData): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const character = this.findCharacter(story, characterId);
        const extension = ImageStoreService.extensionFor(image.mimeType) ?? 'jpg';
        const token = randomBytes(6).toString('hex');
        // A fresh name per pick, so a browser never shows the replaced image from its cache.
        const relativePath = `reference-images/story-${storyId}/character-${characterId}-${token}.${extension}`;
        await this.imageStore.write(relativePath, image.bytes);

        const previous = character.referenceImagePath;
        character.referenceImagePath = relativePath;
        character.portraitCrop = null;
        try {
            await this.storyModel.saveCharacter(character);
        } catch (error) {
            // Not recorded anywhere: the new file would be left behind with nothing pointing at it.
            await this.removeFile(relativePath);
            throw error;
        }
        if (previous) await this.removeFile(previous);
        await this.removeReferenceCutout(characterId);
        return this.saved(storyId);
    }

    async removeReferenceImage(storyId: number, characterId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const character = this.findCharacter(story, characterId);
        const previous = character.referenceImagePath;
        character.referenceImagePath = null;
        character.portraitCrop = null;
        await this.storyModel.saveCharacter(character);
        // A Cover showing this image goes with it, rather than coming back with their next one.
        if (story.coverCharacterId === characterId) {
            await this.replaceCover(story, { snapshotId: null, characterId: null, imagePath: null, focus: null });
        }
        if (previous) await this.removeFile(previous);
        await this.removeReferenceCutout(characterId);
        return this.saved(storyId);
    }

    /**
     * Keeps an uploaded see-through picture as the Reference image's cut-out, the stage's neutral picture
     * (.scratch/stage-pictures/spec.md, "Upload a cut-out"), replacing any there. No model call.
     */
    async uploadReferenceCutout(storyId: number, characterId: number, bytes: Buffer): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const character = this.findCharacter(story, characterId);
        const cutFrom = character.referenceImagePath;
        if (!cutFrom) throw new NoReferenceImageToCutOutError();
        if (!ImageStoreService.sniffMimeType(bytes)) throw new UnsupportedImageError();
        const extension = await ImageStoreService.seeThroughExtension(bytes);
        if (!extension) throw new NotSeeThroughError();
        await this.imageStore.requireSameShape(cutFrom, bytes);
        // A fresh name per upload, so a browser never shows the replaced cut-out from its cache.
        const cutoutPath = `reference-images/story-${storyId}/character-${characterId}-cutout-${randomBytes(6).toString('hex')}.${extension}`;
        await this.imageStore.write(cutoutPath, bytes);
        let previous: string | null;
        try {
            previous = await this.storyModel.putReferenceCutout(characterId, cutoutPath, cutFrom);
        } catch (error) {
            await this.removeFile(cutoutPath);
            throw error;
        }
        if (previous && previous !== cutoutPath) await this.removeFile(previous);
        return this.saved(storyId);
    }

    /** The stage cut-out of a Reference image that is gone (.scratch/stage-pictures/spec.md): its row and file. */
    private async removeReferenceCutout(characterId: number): Promise<void> {
        const cutout = await this.storyModel.removeReferenceCutout(characterId);
        if (cutout) await this.removeFile(cutout);
    }

    /** Sets or clears the square of the Reference image shown beside the Character's lines in a Chat. */
    async setPortraitCrop(storyId: number, characterId: number, crop: PortraitCrop | null): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const character = this.findCharacter(story, characterId);
        if (crop && !character.referenceImagePath) throw new NoReferenceImageError();
        character.portraitCrop = crop ? { x: crop.x, y: crop.y, size: crop.size } : null;
        await this.storyModel.saveCharacter(character);
        return this.saved(storyId);
    }

    private async removeReferenceImageFile(character: CharacterEntity): Promise<void> {
        if (character.referenceImagePath) await this.removeFile(character.referenceImagePath);
        // Its stage cut-out (.scratch/stage-pictures/spec.md); the row goes with the Character.
        if (character.referenceCutout) await this.removeFile(character.referenceCutout.imagePath);
    }

    /** Their rows go with the Character through ON DELETE CASCADE; the files go here, with its Wardrobes' pictures. */
    private async removeExpressionFiles(character: CharacterEntity): Promise<void> {
        for (const expression of character.expressions) {
            await this.removeFile(expression.imagePath);
            if (expression.cutoutPath) await this.removeFile(expression.cutoutPath);
            if (expression.frames) {
                if (expression.frames.eyesPath) await this.removeFile(expression.frames.eyesPath);
                if (expression.frames.mouthPath) await this.removeFile(expression.frames.mouthPath);
            }
        }
        // .scratch/outfit-references/spec.md: a Wardrobe's picture goes with its Character and Story.
        for (const wardrobe of character.wardrobes ?? []) {
            if (wardrobe.imagePath) await this.removeFile(wardrobe.imagePath);
        }
    }

    /** The record is already gone or updated, so a file that can't be deleted is logged, not an error. */
    private async removeFile(relativePath: string): Promise<void> {
        try {
            await this.imageStore.remove(relativePath);
        } catch (error) {
            this.logger.warn(`Could not delete ${relativePath}: ${error instanceof Error ? error.message : error}`);
        }
    }

    async reorderCharacters(storyId: number, characterIds: number[]): Promise<StoryDetail> {
        const story = await this.load(storyId);
        if (!isPermutation(characterIds, story.characters)) throw new InvalidOrderError('Characters');
        await this.storyModel.setCharacterOrder(characterIds);
        return this.saved(storyId);
    }

    async addStartingBond(storyId: number, bond: NewStartingBond): Promise<StoryDetail> {
        const story = await this.load(storyId);
        this.findCharacter(story, bond.fromCharacterId);
        if (bond.toCharacterId !== null) this.findCharacter(story, bond.toCharacterId);
        if (bond.toCharacterId === bond.fromCharacterId) throw new SelfStartingBondError();
        const taken = story.startingBonds.some(
            (other) =>
                other.fromCharacterId === bond.fromCharacterId &&
                other.toCharacterId === bond.toCharacterId,
        );
        if (taken) throw new DuplicateStartingBondError();

        const entity = this.storyModel.createStartingBond({
            storyId,
            fromCharacterId: bond.fromCharacterId,
            toCharacterId: bond.toCharacterId,
        });
        assignSent(entity, bond, STARTING_BOND_FIELDS);
        await this.storyModel.saveStartingBond(entity);
        return this.saved(storyId);
    }

    async updateStartingBond(
        storyId: number,
        bondId: number,
        fields: StartingBondFields,
    ): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const bond = this.findStartingBond(story, bondId);
        assignSent(bond, fields, STARTING_BOND_FIELDS);
        await this.storyModel.saveStartingBond(bond);
        return this.saved(storyId);
    }

    async removeStartingBond(storyId: number, bondId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.storyModel.removeStartingBond(this.findStartingBond(story, bondId));
        return this.saved(storyId);
    }

    /**
     * .scratch/memory-by-meaning/spec.md, "Starting Beliefs": the whole list at once, in order, each
     * held by one of the Story's Characters and with text. A bad item refuses the whole list, and
     * nothing changes. New and reset Chats seed from it; Chats already going keep theirs.
     */
    async setStartingBeliefs(storyId: number, beliefs: Array<{ characterId: number; text: string }>): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const cleaned = beliefs.map((belief) => ({ characterId: belief.characterId, text: belief.text.trim() }));
        for (const belief of cleaned) {
            this.findCharacter(story, belief.characterId);
            if (belief.text === '') throw new EmptyStartingBeliefError();
        }
        await this.storyModel.replaceStartingBeliefs(storyId, cleaned);
        return this.saved(storyId);
    }

    /**
     * .scratch/opening-questions/spec.md: the whole list at once, in order. A list that breaks a
     * rule is refused whole and nothing changes. New Chats ask them; Chats already made keep their
     * answers, and a question they weren't asked reads its default.
     */
    async setOpeningQuestions(storyId: number, questions: OpeningQuestion[]): Promise<StoryDetail> {
        await this.load(storyId);
        const cleaned = cleanOpeningQuestions(questions);
        if (typeof cleaned === 'string') throw new InvalidOpeningQuestionsError(cleaned);
        await this.storyModel.setOpeningQuestions(storyId, cleaned);
        return this.reload(storyId);
    }

    async addScene(storyId: number, fields: SceneFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const scene = this.storyModel.createScene({ storyId, position: story.scenes.length });
        assignSent(scene, fields, ['name', 'situation', 'moveOnCondition']);
        await this.storyModel.saveScene(scene);
        await this.enterAddedScene(story, scene);
        return this.saved(storyId);
    }

    /**
     * Spec: "Add Scenes". A Chat in free play enters the new Scene when it is placed after the
     * last Scene the Chat finished (the one its latest SceneAdvance left). A Chat that never
     * finished a Scene, or whose last finished Scene is gone, enters it too. Chats on a Scene
     * stay there. `story` is as it was before the Scene was added.
     */
    private async enterAddedScene(story: StoryEntity, added: SceneEntity): Promise<void> {
        const entering: number[] = [];
        for (const chat of await this.chatModel.findByStory(story.id)) {
            if (chat.currentSceneId !== null) continue;
            const advance = await this.ledger.lastSceneAdvance(chat.id);
            const finished = story.scenes.find((scene) => scene.id === advance?.fromSceneId);
            if (!finished || finished.position < added.position) entering.push(chat.id);
        }
        await this.chatModel.setScene(entering, added.id);
    }

    async updateScene(storyId: number, sceneId: number, fields: SceneFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const scene = this.findScene(story, sceneId);
        assignSent(scene, fields, ['name', 'situation', 'moveOnCondition']);
        await this.storyModel.saveScene(scene);
        return this.saved(storyId);
    }

    /**
     * A Scene's Bond gates, replaced as a whole list (.scratch/bond-axes/spec.md, "API"). Each names
     * a Character of the cast, toward the user or another Character of the cast, and a level within
     * its axis's range; one Bond's axis is gated at most once. Nothing is saved unless all are.
     */
    async setSceneGates(storyId: number, sceneId: number, gates: SceneBondGateFields[]): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const scene = this.findScene(story, sceneId);
        const inCast = (characterId: number) => story.characters.some((character) => character.id === characterId);
        const seen = new Set<string>();
        for (const gate of gates) {
            if (!inCast(gate.fromCharacterId)) throw new InvalidBondGateError('its Character is not in this Story.');
            if (gate.toCharacterId !== null && !inCast(gate.toCharacterId)) throw new InvalidBondGateError('the Character it is toward is not in this Story.');
            if (gate.toCharacterId === gate.fromCharacterId) throw new InvalidBondGateError('a Character has no Bond toward itself.');
            if (!isBondLevel(gate.axis, gate.atLeast)) throw new InvalidBondGateError(`that level is outside ${BOND_AXIS_NAMES[gate.axis]}'s scale.`);
            const key = `${gate.fromCharacterId}->${gate.toCharacterId ?? 'user'}:${gate.axis}`;
            if (seen.has(key)) throw new InvalidBondGateError(`it sets ${BOND_AXIS_NAMES[gate.axis]} on the same Bond twice.`);
            seen.add(key);
        }
        await this.storyModel.replaceSceneGates(scene.id, gates);
        return this.saved(storyId);
    }

    /**
     * Spec: "Remove Scene". A Chat on it moves to the next Scene by position, or to free play
     * if it was the last; no SceneAdvance is recorded, since the author moved it. SceneAdvances
     * that name the Scene keep their stamped names, their Scene link cleared (SET NULL).
     */
    async removeScene(storyId: number, sceneId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const scene = this.findScene(story, sceneId);
        const next = story.scenes.find((other) => other.position > scene.position);
        await this.chatModel.moveOffScene(scene.id, next?.id ?? null);
        await this.storyModel.removeScene(scene);
        const rest = story.scenes.filter((other) => other.id !== sceneId);
        await this.storyModel.setSceneOrder(rest.map((other) => other.id));
        return this.saved(storyId);
    }

    /**
     * .scratch/sudden-events/spec.md: a new Sudden event at the end of the Story's list. It can
     * start in any Chat, existing ones included, once it has a trigger and a Gauge name.
     */
    async addSuddenEvent(storyId: number, fields: SuddenEventFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const events = story.suddenEvents ?? [];
        if (events.length >= MAX_SUDDEN_EVENTS) throw new SuddenEventLimitError(MAX_SUDDEN_EVENTS);
        const position = Math.max(-1, ...events.map((event) => event.position)) + 1;
        const event = this.storyModel.createSuddenEvent({ storyId, position, turns: SUDDEN_EVENT_TURNS.default });
        assignSuddenEvent(event, fields);
        await this.storyModel.saveSuddenEvent(event);
        return this.saved(storyId);
    }

    /** A Chat in the middle of it plays on with the new words; its Gauge and replies left stay as they are. */
    async updateSuddenEvent(storyId: number, eventId: number, fields: SuddenEventFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const event = this.findSuddenEvent(story, eventId);
        assignSuddenEvent(event, fields);
        await this.storyModel.saveSuddenEvent(event);
        return this.saved(storyId);
    }

    /** Removing one ends it in every Chat where it is under way, and takes it out of their history. */
    async removeSuddenEvent(storyId: number, eventId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.storyModel.removeSuddenEvent(this.findSuddenEvent(story, eventId));
        return this.saved(storyId);
    }

    /**
     * .scratch/ai-events/spec.md: "Let the story make up events". Off stops new proposals; events a
     * Chat already started run on and end as usual.
     */
    async setAiEvents(storyId: number, on: boolean): Promise<StoryDetail> {
        await this.load(storyId);
        await this.storyModel.setAiEvents(storyId, on);
        return this.saved(storyId);
    }

    /**
     * .scratch/endings/spec.md: a new Ending at the end of the Story's list. Any Chat that has
     * reached none, existing ones included, can reach it once it has a condition.
     */
    async addEnding(storyId: number, fields: EndingFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const endings = story.endings ?? [];
        if (endings.length >= MAX_ENDINGS) throw new EndingLimitError(MAX_ENDINGS);
        const position = Math.max(-1, ...endings.map((ending) => ending.position)) + 1;
        const ending = this.storyModel.createEnding({ storyId, position });
        assignSent(ending, fields, ['name', 'condition', 'epilogue']);
        await this.storyModel.saveEnding(ending);
        return this.saved(storyId);
    }

    /** A Chat that reached it keeps it, under its new words. */
    async updateEnding(storyId: number, endingId: number, fields: EndingFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const ending = this.findEnding(story, endingId);
        assignSent(ending, fields, ['name', 'condition', 'epilogue']);
        await this.storyModel.saveEnding(ending);
        return this.saved(storyId);
    }

    /** Removing one takes it from every Chat that reached it: those Chats have then reached none, and can reach another. */
    async removeEnding(storyId: number, endingId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.storyModel.removeEnding(this.findEnding(story, endingId));
        return this.saved(storyId);
    }

    /** Spec: "Reorder Scenes". Each Chat stays on its Scene, which Chats hold by id. */
    async reorderScenes(storyId: number, sceneIds: number[]): Promise<StoryDetail> {
        const story = await this.load(storyId);
        if (!isPermutation(sceneIds, story.scenes)) throw new InvalidOrderError('Scenes');
        await this.storyModel.setSceneOrder(sceneIds);
        return this.saved(storyId);
    }

    /** Spec: "Lore". A new entry goes last; Lore never affects whether the Story can be played. */
    async addLoreEntry(storyId: number, fields: LoreEntryFields & LoreTriggerFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        // After the highest position, not at the count: removals leave gaps, and a new entry always goes last.
        const position = Math.max(-1, ...story.lore.map((other) => other.position)) + 1;
        const entry = this.storyModel.createLoreEntry({ storyId, position, keywords: [] });
        assignLore(entry, fields);
        await this.storyModel.saveLoreEntry(entry);
        return this.saved(storyId);
    }

    async updateLoreEntry(storyId: number, loreId: number, fields: LoreEntryFields & LoreTriggerFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const entry = this.findLoreEntry(story, loreId);
        assignLore(entry, fields);
        await this.storyModel.saveLoreEntry(entry);
        return this.saved(storyId);
    }

    async removeLoreEntry(storyId: number, loreId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.storyModel.removeLoreEntry(this.findLoreEntry(story, loreId));
        return this.saved(storyId);
    }

    /** .scratch/shared-lore/spec.md: the Account's Lore sets, oldest first, for the picker. */
    async listLoreSets(): Promise<LoreSetSummary[]> {
        const sets = await this.storyModel.findLoreSets();
        return sets.map((set) => ({
            id: set.id,
            name: loreSetName(set.name),
            entries: (set.entries ?? []).length,
            stories: (set.links ?? [])
                .flatMap((link) => (link.story ? [{ id: link.story.id, title: link.story.title }] : []))
                .sort((a, b) => a.id - b.id),
        }));
    }

    /**
     * .scratch/shared-lore/spec.md: a new Lore set, linked to this Story last. With `moveLore` the
     * Story's own Lore entries become the set's, so what the Story reads stays the same and other
     * Stories can now link it.
     */
    async createLoreSet(storyId: number, fields: { name?: string; moveLore?: boolean }): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const linked = (story.loreSetLinks ?? []).map((link) => link.loreSetId);
        if (linked.length >= MAX_LORE_SETS_PER_STORY) throw new LoreSetLimitError(MAX_LORE_SETS_PER_STORY);
        const set = await this.storyModel.createLoreSet(fields.name?.trim() ?? '');
        if (fields.moveLore) await this.storyModel.moveLoreToSet(story.id, set.id);
        await this.storyModel.setLoreSetLinks(story.id, [...linked, set.id]);
        return this.saved(storyId);
    }

    /**
     * Replaces the Lore sets the Story links, in the order given: linking one that is the
     * Account's, unlinking one left out. An unlinked set is kept, with its entries, for the
     * Stories that still link it or to be linked again.
     */
    async linkLoreSets(storyId: number, ids: number[]): Promise<StoryDetail> {
        const story = await this.load(storyId);
        // A set named twice is linked once, where it first stands.
        const loreSetIds = [...new Set(ids)];
        if (loreSetIds.length > MAX_LORE_SETS_PER_STORY) throw new LoreSetLimitError(MAX_LORE_SETS_PER_STORY);
        const own = await this.storyModel.ownLoreSetIds(loreSetIds);
        if (loreSetIds.some((id) => !own.has(id))) throw new LoreSetNotFoundError();
        await this.storyModel.setLoreSetLinks(story.id, loreSetIds);
        return this.saved(storyId);
    }

    /** Its new name shows in every Story that links it. */
    async renameLoreSet(storyId: number, setId: number, name: string): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.storyModel.renameLoreSet(this.findLoreSet(story, setId).id, name);
        return this.saved(storyId);
    }

    /** Deletes the set for good: its entries go, and every Story that linked it reads on without them. */
    async deleteLoreSet(storyId: number, setId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.storyModel.removeLoreSet(this.findLoreSet(story, setId).id);
        return this.saved(storyId);
    }

    /** A new entry in a set this Story links; it reaches every Story that links the set. */
    async addLoreSetEntry(storyId: number, setId: number, fields: LoreEntryFields & LoreTriggerFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const set = this.findLoreSet(story, setId);
        const position = Math.max(-1, ...(set.entries ?? []).map((other) => other.position)) + 1;
        const entry = this.storyModel.createLoreEntry({ loreSetId: set.id, storyId: null, position, keywords: [] });
        assignLore(entry, fields);
        await this.storyModel.saveLoreEntry(entry);
        return this.saved(storyId);
    }

    async updateLoreSetEntry(storyId: number, setId: number, entryId: number, fields: LoreEntryFields & LoreTriggerFields): Promise<StoryDetail> {
        const story = await this.load(storyId);
        const entry = this.findLoreSetEntry(this.findLoreSet(story, setId), entryId);
        assignLore(entry, fields);
        await this.storyModel.saveLoreEntry(entry);
        return this.saved(storyId);
    }

    async removeLoreSetEntry(storyId: number, setId: number, entryId: number): Promise<StoryDetail> {
        const story = await this.load(storyId);
        await this.storyModel.removeLoreEntry(this.findLoreSetEntry(this.findLoreSet(story, setId), entryId));
        return this.saved(storyId);
    }

    /** A Lore set this Story links: only through such a Story is a set changed. */
    private findLoreSet(story: StoryEntity, setId: number): LoreSetEntity {
        const set = (story.loreSetLinks ?? []).find((link) => link.loreSetId === setId)?.loreSet;
        if (!set) throw new LoreSetNotFoundError();
        return set;
    }

    private findLoreSetEntry(set: LoreSetEntity, entryId: number): LoreEntryEntity {
        const entry = (set.entries ?? []).find((other) => other.id === entryId);
        if (!entry) throw new LoreEntryNotFoundError();
        return entry;
    }

    private findLoreEntry(story: StoryEntity, loreId: number): LoreEntryEntity {
        const entry = story.lore.find((other) => other.id === loreId);
        if (!entry) throw new LoreEntryNotFoundError();
        return entry;
    }

    private assignCharacter(character: CharacterEntity, fields: CharacterFields): void {
        assignSent(character, fields, [
            'name',
            'introduction',
            'introducedAs',
            'signatureColour',
            'signaturePiece',
            'appearance',
            'personality',
            'voice',
            'exampleLines',
            'background',
            'secrets',
            'arcDirections',
            'speakingVoice',
            'dubVoice',
        ]);
    }

    private async load(storyId: number): Promise<StoryEntity> {
        const story = await this.storyModel.findFull(storyId);
        if (!story) throw new StoryNotFoundError();
        return story;
    }

    /** After a change under the Story: mark the Story saved, then answer with all of it. */
    private async saved(storyId: number): Promise<StoryDetail> {
        await this.storyModel.touch(storyId);
        return this.reload(storyId);
    }

    private async reload(storyId: number): Promise<StoryDetail> {
        return this.detail(await this.load(storyId));
    }

    private detail(story: StoryEntity): StoryDetail {
        return { ...story.toResponse(), ...playableStatus(story) };
    }

    private findCharacter(story: StoryEntity, characterId: number): CharacterEntity {
        const character = story.characters.find((other) => other.id === characterId);
        if (!character) throw new CharacterNotFoundError();
        return character;
    }

    private findStartingBond(story: StoryEntity, bondId: number): StartingBondEntity {
        const bond = story.startingBonds.find((other) => other.id === bondId);
        if (!bond) throw new StartingBondNotFoundError();
        return bond;
    }

    private findEnding(story: StoryEntity, endingId: number): EndingEntity {
        const ending = (story.endings ?? []).find((other) => other.id === endingId);
        if (!ending) throw new EndingNotFoundError();
        return ending;
    }

    private findSuddenEvent(story: StoryEntity, eventId: number): SuddenEventEntity {
        const event = (story.suddenEvents ?? []).find((other) => other.id === eventId);
        if (!event) throw new SuddenEventNotFoundError();
        return event;
    }

    private findScene(story: StoryEntity, sceneId: number): SceneEntity {
        const scene = story.scenes.find((other) => other.id === sceneId);
        if (!scene) throw new SceneNotFoundError();
        return scene;
    }
}
