import {
    Column,
    CreateDateColumn,
    Entity,
    JoinColumn,
    ManyToOne,
    OneToMany,
    OneToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';

import type { DocumentEntity, DocumentSummary } from '../../document/entities/document.entity.js';
import type { ReplaceRuleEntity, ReplaceRuleResponse } from '../../replace-rule/entities/replace-rule.entity.js';
import type { SavedReplyEntity, SavedReplyResponse } from '../../saved-reply/entities/saved-reply.entity.js';
import type { SnapshotEntity } from '../../snapshot/entities/snapshot.entity.js';
import type { CharacterEntity, CharacterResponse } from './character.entity.js';
import type { LoreEntryEntity, LoreEntryResponse } from './lore-entry.entity.js';
import type { LoreSetResponse, StoryLoreSetEntity } from './lore-set.entity.js';
import type { RoleEntity, RoleResponse } from './role.entity.js';
import type { SceneEntity, SceneResponse } from './scene.entity.js';
import type { SuddenEventEntity, SuddenEventResponse } from './sudden-event.entity.js';
import type { EndingEntity, EndingResponse } from './ending.entity.js';
import type { StartingBeliefEntity, StartingBeliefResponse } from './starting-belief.entity.js';
import type { StartingBondEntity, StartingBondResponse } from './starting-bond.entity.js';

/** The longest Introduction of a Story (.scratch/app-rework/spec.md). */
export const STORY_INTRODUCTION_MAX = 600;

export enum Pov {
    First = 'first',
    Second = 'second',
    Third = 'third',
}

export enum Tense {
    Past = 'past',
    Present = 'present',
}

export enum ReplyLength {
    Short = 'short',
    Medium = 'medium',
    Long = 'long',
}

/** How fast the story moves (.scratch/style-controls/spec.md). `natural` adds nothing to the prompt. */
export enum Pacing {
    Fast = 'fast',
    Natural = 'natural',
    Slow = 'slow',
}

/** Whether replies lean on what Characters say or on what happens. `balanced` adds nothing to the prompt. */
export enum Balance {
    Dialogue = 'dialogue',
    Balanced = 'balanced',
    Action = 'action',
}

/** Who keeps the user company on an ordinary day (.scratch/lives-of-their-own/issues/04-company-and-quiet.md). `natural` adds nothing to the prompt. */
export enum Company {
    Quiet = 'quiet',
    Natural = 'natural',
}

/** How readily the world lets the user's attempts succeed. `normal` adds nothing to the prompt. */
export enum Difficulty {
    Easy = 'easy',
    Normal = 'normal',
    Hard = 'hard',
}

/** What sits behind a Story's Chats (.scratch/chat-looks/spec.md, "Backdrop"). */
/** The language Read aloud speaks (.scratch/japanese-dub/spec.md). */
export const READ_ALOUD_LANGUAGES = ['english', 'japanese'] as const;
export type ReadAloudLanguage = (typeof READ_ALOUD_LANGUAGES)[number];

export enum Backdrop {
    None = 'none',
    Cover = 'cover',
    Snapshot = 'snapshot',
    /** The place the Chat is in, drawn with no one in it (.scratch/dressed-stage/spec.md); the Cover until it is drawn. */
    Place = 'place',
}

/** The point of a Cover kept in view when it is cropped, in fractions of the picture's width and height. */
export interface CoverFocus {
    x: number;
    y: number;
}

/** Where a Cover's picture comes from. Only an upload's file belongs to the Cover. */
export enum CoverSource {
    Snapshot = 'snapshot',
    ReferenceImage = 'reference_image',
    Upload = 'upload',
}

/** The picture the author chose for the Story. */
export interface StoryCover {
    source: CoverSource;
    /** Relative to the image folder; served by `GET /api/images/{path}`. */
    imagePath: string;
    /** Null while none is chosen: the picture is centred. */
    focus: CoverFocus | null;
    /** The Snapshot it shows, when `source` is `snapshot`. */
    snapshotId: number | null;
    /** The Character whose Reference image it shows, when `source` is `reference_image`. */
    characterId: number | null;
}

/**
 * One Opening question (.scratch/opening-questions/spec.md): asked when a Chat starts; its answer
 * fills `{key}` in the Opening and the Role.
 */
export interface OpeningQuestion {
    /** The placeholder's name: `name` is written `{name}`. */
    key: string;
    question: string;
    /** Used when the user skips the question or leaves it blank. */
    defaultAnswer: string;
}

export interface StorySummary {
    id: number;
    title: string;
    createdAt: string;
    updatedAt: string;
}

/** The whole Story as the editor reads it, without the derived playable status. */
export interface StoryResponse extends StorySummary {
    /** What it is about, for the player on the Story page (.scratch/app-rework/spec.md); no prompt holds it. */
    introduction: string;
    setting: string;
    opening: string;
    /** Asked when a Chat starts (.scratch/opening-questions/spec.md), in the author's order. */
    openingQuestions: OpeningQuestion[];
    style: { pov: Pov; tense: Tense; replyLength: ReplyLength; pacing: Pacing; balance: Balance; difficulty: Difficulty; company: Company; imageStyle: string };
    role: RoleResponse;
    characters: CharacterResponse[];
    startingBonds: StartingBondResponse[];
    /** What Characters believe when a Chat starts (.scratch/memory-by-meaning/spec.md), in the author's order. */
    startingBeliefs: StartingBeliefResponse[];
    scenes: SceneResponse[];
    /** Its Sudden events (.scratch/sudden-events/spec.md), in the author's order. */
    suddenEvents: SuddenEventResponse[];
    /** Whether the story may make up Sudden events of its own in its Chats (.scratch/ai-events/spec.md). */
    aiEvents: boolean;
    /** Its Endings (.scratch/endings/spec.md), in the author's order. */
    endings: EndingResponse[];
    /** In add order. */
    lore: LoreEntryResponse[];
    /** The Lore sets it links (.scratch/shared-lore/spec.md), in the order they were linked, each with its entries. */
    loreSets: LoreSetResponse[];
    /** In add order, without text or vectors (.scratch/documents/spec.md). */
    documents: DocumentSummary[];
    /** The Story's own Saved replies, in add order (.scratch/saved-replies-and-replace-rules/spec.md). */
    savedReplies: SavedReplyResponse[];
    /** The Story's own Replace rules, in apply order (after the app-wide ones). */
    replaceRules: ReplaceRuleResponse[];
    /** Null while the author has chosen none. */
    cover: StoryCover | null;
    /** The Kokoro voice narration is read aloud in; null for the default (.scratch/read-aloud/spec.md). */
    narrationVoice: string | null;
    /** The language Read aloud speaks: English as written, or a Japanese dub (.scratch/japanese-dub/spec.md). */
    readAloudLanguage: ReadAloudLanguage;
    /** The Kokoro Japanese voice a dub's narration is read in; null for the default. */
    dubNarrationVoice: string | null;
    /** What sits behind its Chats' Messages (.scratch/chat-looks/spec.md, "Backdrop"). */
    backdrop: Backdrop;
    /** Whether the Judge may offer a Roll at a key moment (.scratch/judge-rolls/spec.md). */
    rollOffers: boolean;
    /** Its Hard limits (.scratch/hard-limits/spec.md); empty when none. */
    hardLimits: string;
}

@Entity('story')
export class StoryEntity {
    @PrimaryGeneratedColumn()
    id: number;

    /** The Account it belongs to (.scratch/accounts/spec.md: "Ownership"). */
    @Column({ name: 'user_id', type: 'integer' })
    userId: number;

    @Column({ type: 'text' })
    title: string;

    /** Words for the player, never the model: no prompt may hold it (.scratch/app-rework/spec.md). Empty means none. */
    @Column({ type: 'text', default: '' })
    introduction: string;

    @Column({ type: 'text', default: '' })
    setting: string;

    @Column({ type: 'text', default: '' })
    opening: string;

    /** In the author's order; written whole by StoryModelService.setOpeningQuestions(). */
    @Column({ name: 'opening_questions', type: 'jsonb', default: () => "'[]'" })
    openingQuestions: OpeningQuestion[];

    @Column({ type: 'enum', enum: Pov, enumName: 'story_pov_enum', default: Pov.Second })
    pov: Pov;

    @Column({ type: 'enum', enum: Tense, enumName: 'story_tense_enum', default: Tense.Past })
    tense: Tense;

    @Column({
        name: 'reply_length',
        type: 'enum',
        enum: ReplyLength,
        enumName: 'story_reply_length_enum',
        default: ReplyLength.Medium,
    })
    replyLength: ReplyLength;

    @Column({ type: 'enum', enum: Pacing, enumName: 'story_pacing_enum', default: Pacing.Natural })
    pacing: Pacing;

    @Column({ type: 'enum', enum: Balance, enumName: 'story_balance_enum', default: Balance.Balanced })
    balance: Balance;

    @Column({ type: 'enum', enum: Difficulty, enumName: 'story_difficulty_enum', default: Difficulty.Normal })
    difficulty: Difficulty;

    /** Quiet limits company and honours the wish to be alone; natural adds nothing to the prompt. */
    @Column({ type: 'enum', enum: Company, enumName: 'story_company_enum', default: Company.Natural })
    company: Company;

    /** "Let the story make up events" (.scratch/ai-events/spec.md): the Judge may propose Sudden events in its Chats. */
    @Column({ name: 'ai_events', type: 'boolean', default: false })
    aiEvents: boolean;

    @Column({ name: 'image_style', type: 'text', default: '' })
    imageStyle: string;

    /** A Kokoro voice id; null means DEFAULT_NARRATION_VOICE. */
    @Column({ name: 'narration_voice', type: 'text', nullable: true })
    narrationVoice: string | null;

    /** English as written, or a Japanese dub (.scratch/japanese-dub/spec.md). */
    @Column({ name: 'read_aloud_language', type: 'text', default: 'english' })
    readAloudLanguage: ReadAloudLanguage;

    /** A Kokoro Japanese voice id; null means DEFAULT_DUB_NARRATION_VOICE. */
    @Column({ name: 'dub_narration_voice', type: 'text', nullable: true })
    dubNarrationVoice: string | null;

    @Column({ type: 'enum', enum: Backdrop, enumName: 'story_backdrop_enum', default: Backdrop.None })
    backdrop: Backdrop;

    /** Whether the Judge may offer a Roll at a key moment (.scratch/judge-rolls/spec.md); on by default. */
    @Column({ name: 'roll_offers', type: 'boolean', default: true })
    rollOffers: boolean;

    /**
     * The Story's Hard limits (.scratch/hard-limits/spec.md): read in every turn of its Chats, on top
     * of the Account's; trimmed when saved, empty means none.
     */
    @Column({ name: 'hard_limits', type: 'text', default: '' })
    hardLimits: string;

    // The Cover is at most one of the next three (CHECK chk_story_one_cover); see cover().
    // Written only by StoryModelService.setCover(); saveStory() writes the authored fields alone,
    // so an editor save holding an older copy of the Story never puts back an older Cover.
    @Column({ name: 'cover_snapshot_id', type: 'integer', nullable: true })
    coverSnapshotId: number | null;

    /** ON DELETE SET NULL to `character`; read against the loaded `characters`. */
    @Column({ name: 'cover_character_id', type: 'integer', nullable: true })
    coverCharacterId: number | null;

    /** An uploaded Cover's own file, relative to the image folder. */
    @Column({ name: 'cover_image_path', type: 'text', nullable: true })
    coverImagePath: string | null;

    @Column({ name: 'cover_focus', type: 'jsonb', nullable: true })
    coverFocus: CoverFocus | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt: Date;

    // Loaded only through StoryModelService.findFull(); never auto-loaded.
    @OneToOne('RoleEntity', 'story')
    role: Relation<RoleEntity>;

    @OneToMany('CharacterEntity', 'story')
    characters: Relation<CharacterEntity[]>;

    @OneToMany('StartingBondEntity', 'story')
    startingBonds: Relation<StartingBondEntity[]>;

    @OneToMany('StartingBeliefEntity', 'story')
    startingBeliefs: Relation<StartingBeliefEntity[]>;

    @OneToMany('SceneEntity', 'story')
    scenes: Relation<SceneEntity[]>;

    @OneToMany('SuddenEventEntity', 'story')
    suddenEvents: Relation<SuddenEventEntity[]>;

    @OneToMany('EndingEntity', 'story')
    endings: Relation<EndingEntity[]>;

    @OneToMany('LoreEntryEntity', 'story')
    lore: Relation<LoreEntryEntity[]>;

    /** Its links to Lore sets (.scratch/shared-lore/spec.md), each with the set and the set's entries when loaded. */
    @OneToMany('StoryLoreSetEntity', 'story')
    loreSetLinks: Relation<StoryLoreSetEntity[]>;

    /** Loaded without text; passages are never loaded with the Story. */
    @OneToMany('DocumentEntity', 'story')
    documents: Relation<DocumentEntity[]>;

    /** The Story's own Saved replies; app-wide ones have no Story. */
    @OneToMany('SavedReplyEntity', 'story')
    savedReplies: Relation<SavedReplyEntity[]>;

    /** The Story's own Replace rules; app-wide ones have no Story. */
    @OneToMany('ReplaceRuleEntity', 'story')
    replaceRules: Relation<ReplaceRuleEntity[]>;

    /** ON DELETE SET NULL: a deleted Snapshot leaves the Story without a Cover. */
    @ManyToOne('SnapshotEntity', { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'cover_snapshot_id' })
    coverSnapshot: Relation<SnapshotEntity> | null;

    toSummary(): StorySummary {
        return {
            id: this.id,
            title: this.title,
            createdAt: this.createdAt.toISOString(),
            updatedAt: this.updatedAt.toISOString(),
        };
    }

    /** Needs the relations loaded (StoryModelService.findFull). */
    /**
     * Every Lore entry the Story's prompts can carry: its own, then those of the Lore sets it links,
     * set by set in link order (.scratch/shared-lore/spec.md). Needs `lore` and `loreSetLinks` loaded.
     */
    allLore(): LoreEntryEntity[] {
        return [...this.lore, ...(this.loreSetLinks ?? []).flatMap((link) => link.loreSet?.entries ?? [])];
    }

    toResponse(): StoryResponse {
        return {
            ...this.toSummary(),
            introduction: this.introduction,
            setting: this.setting,
            opening: this.opening,
            openingQuestions: (this.openingQuestions ?? []).map((question) => ({ ...question })),
            style: {
                pov: this.pov,
                tense: this.tense,
                replyLength: this.replyLength,
                pacing: this.pacing,
                balance: this.balance,
                difficulty: this.difficulty,
                company: this.company,
                imageStyle: this.imageStyle,
            },
            role: this.role.toResponse(),
            characters: this.characters.map((character) => character.toResponse()),
            startingBonds: this.startingBonds.map((bond) => bond.toResponse()),
            startingBeliefs: (this.startingBeliefs ?? []).map((belief) => belief.toResponse()),
            scenes: this.scenes.map((scene) => scene.toResponse()),
            suddenEvents: (this.suddenEvents ?? []).map((event) => event.toResponse()),
            aiEvents: this.aiEvents ?? false,
            endings: (this.endings ?? []).map((ending) => ending.toResponse()),
            lore: this.lore.map((entry) => entry.toResponse()),
            loreSets: (this.loreSetLinks ?? []).flatMap((link) => (link.loreSet ? [link.loreSet.toResponse()] : [])),
            documents: this.documents.map((document) => document.toSummary()),
            savedReplies: this.savedReplies.map((line) => line.toResponse()),
            replaceRules: this.replaceRules.map((rule) => rule.toResponse()),
            cover: this.cover(),
            narrationVoice: this.narrationVoice,
            readAloudLanguage: this.readAloudLanguage ?? 'english',
            dubNarrationVoice: this.dubNarrationVoice ?? null,
            backdrop: this.backdrop,
            rollOffers: this.rollOffers ?? true,
            hardLimits: this.hardLimits ?? '',
        };
    }

    /**
     * The Cover as it stands, or null when none is chosen. A Character's Cover follows their
     * Reference image, so it shows their newest one. Needs `characters` and `coverSnapshot`
     * loaded (StoryModelService.findFull).
     */
    cover(): StoryCover | null {
        const focus = this.coverFocus ? { x: this.coverFocus.x, y: this.coverFocus.y } : null;
        const base = { focus, snapshotId: null, characterId: null };
        if (this.coverSnapshot) {
            return { ...base, source: CoverSource.Snapshot, imagePath: this.coverSnapshot.imagePath, snapshotId: this.coverSnapshot.id };
        }
        const character = this.characters.find((candidate) => candidate.id === this.coverCharacterId);
        if (character?.referenceImagePath) {
            return {
                ...base,
                source: CoverSource.ReferenceImage,
                imagePath: character.referenceImagePath,
                characterId: character.id,
            };
        }
        if (this.coverImagePath) return { ...base, source: CoverSource.Upload, imagePath: this.coverImagePath };
        return null;
    }
}
