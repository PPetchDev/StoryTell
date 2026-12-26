import {
    Column,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    OneToMany,
    OneToOne,
    PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';

import { EXPRESSION_EMOTIONS } from '../emotion.js';
import type { CharacterExpressionEntity, ExpressionResponse } from './character-expression.entity.js';
import type { CharacterSecretEntity, CharacterSecretResponse } from './character-secret.entity.js';
import type { CharacterWardrobeEntity, WardrobeResponse } from './character-wardrobe.entity.js';
import type { ReferenceCutoutEntity } from './reference-cutout.entity.js';
import type { StoryEntity } from './story.entity.js';

/** The longest Introduction of a Character, one line (.scratch/app-rework/spec.md). */
export const CHARACTER_INTRODUCTION_MAX = 140;

/** The longest name a Character is introduced as (.scratch/app-rework/issues/06-introduced-as.md). */
export const INTRODUCED_AS_MAX = 80;

/** A Signature's colour is 1 to this (.scratch/ink-look/spec.md): the web's Character colours, in order. */
export const SIGNATURE_COLOURS = 8;

/** A Signature's piece is a short key of the web's drawings, such as `witch-hat`; which ones there are, only the web knows. */
export const SIGNATURE_PIECE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SIGNATURE_PIECE_MAX = 40;

/** A square of the Reference image, in fractions of the image's width: left edge, top edge, side. */
export interface PortraitCrop {
    x: number;
    y: number;
    size: number;
}

export interface CharacterResponse {
    id: number;
    name: string;
    /** Who they are, in a line for the player on the Story page (.scratch/app-rework/spec.md); no prompt holds it. */
    introduction: string;
    /** Their name on the Story page, where the card's own gives something away; empty means the card's. No prompt holds it. */
    introducedAs: string;
    /** Their Signature's colour, 1 to 8 (.scratch/ink-look/spec.md); null for the one by their place in the cast. No prompt holds it. */
    signatureColour: number | null;
    /** Their Signature's piece, a key of the web's drawings; null for the colour alone. No prompt holds it. */
    signaturePiece: string | null;
    appearance: string;
    personality: string;
    voice: string;
    exampleLines: string[];
    background: string;
    secrets: string;
    arcDirections: string;
    /** Path of the Reference image relative to the image folder; null while there is none. */
    referenceImagePath: string | null;
    /** The square of the Reference image shown beside their lines in a Chat; null while none is chosen. */
    portraitCrop: PortraitCrop | null;
    /** The Kokoro voice their lines are read aloud in; null reads them in the Narration voice. Apart from `voice`, how they talk on the page. */
    speakingVoice: string | null;
    /** The Qwen 3 voice their lines are read in when the Story is dubbed in Japanese; null for the default (.scratch/japanese-dub/spec.md). */
    dubVoice: string | null;
    /** The Reference image with its background taken away, for the Visual novel stage; null until cut out, or once the Reference image changed (.scratch/stage-pictures/spec.md). */
    referenceCutoutPath: string | null;
    /** Their pictures per emotion, in the fixed order of the emotions (.scratch/expressions/spec.md). */
    expressions: ExpressionResponse[];
    /** Their Secrets one by one, in order, each with the Bond level it needs or none (.scratch/secret-reveals/spec.md). */
    secretList: CharacterSecretResponse[];
    /** Their Wardrobes in order, at most four, each with its picture or none (.scratch/outfit-references/spec.md). */
    wardrobes: WardrobeResponse[];
}

/** An AI-played figure in one Story's cast. Ordered by `position` within the Story. */
@Entity('character')
export class CharacterEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Index()
    @Column({ name: 'story_id', type: 'integer' })
    storyId: number;

    @ManyToOne('StoryEntity', 'characters', { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'story_id' })
    story: Relation<StoryEntity>;

    @Column({ type: 'integer' })
    position: number;

    @Column({ type: 'text', default: '' })
    name: string;

    /** Words for the player, never the model: no prompt may hold it (.scratch/app-rework/spec.md). Empty means none. */
    @Column({ type: 'text', default: '' })
    introduction: string;

    /** Their name on the Story page, never for the model: no prompt may hold it (.scratch/app-rework/issues/06-introduced-as.md). Empty means the card's name. */
    @Column({ name: 'introduced_as', type: 'text', default: '' })
    introducedAs: string;

    /** Their Signature (.scratch/ink-look/spec.md), how the web draws their words and never for the model: no prompt may hold it. Null means none. */
    @Column({ name: 'signature_colour', type: 'smallint', nullable: true })
    signatureColour: number | null;

    @Column({ name: 'signature_piece', type: 'text', nullable: true })
    signaturePiece: string | null;

    @Column({ type: 'text', default: '' })
    appearance: string;

    @Column({ type: 'text', default: '' })
    personality: string;

    @Column({ type: 'text', default: '' })
    voice: string;

    @Column({ name: 'example_lines', type: 'jsonb', default: () => "'[]'" })
    exampleLines: string[];

    @Column({ type: 'text', default: '' })
    background: string;

    @Column({ type: 'text', default: '' })
    secrets: string;

    @Column({ name: 'arc_directions', type: 'text', default: '' })
    arcDirections: string;

    // Shown on the Character page and, as the Portrait, beside their lines in a Chat. The file is
    // written and deleted by the Reference image module and by Story and Character deletion.
    @Column({ name: 'reference_image_path', type: 'text', nullable: true })
    referenceImagePath: string | null;

    // Cleared whenever the Reference image changes, since it frames that image.
    @Column({ name: 'portrait_crop', type: 'jsonb', nullable: true })
    portraitCrop: PortraitCrop | null;

    /** A Kokoro voice id; null means "read in the Narration voice". */
    @Column({ name: 'speaking_voice', type: 'text', nullable: true })
    speakingVoice: string | null;

    /** A Qwen 3 voice id for a Japanese dub; null means DEFAULT_DUB_VOICE. */
    @Column({ name: 'dub_voice', type: 'text', nullable: true })
    dubVoice: string | null;

    // Loaded only through StoryModelService.findFull(). A save of the Character never touches them
    // (orphanedRowAction 'disable' on the other side), so an autosave holding an older read is safe.
    @OneToMany('CharacterExpressionEntity', 'character')
    expressions: Relation<CharacterExpressionEntity[]>;

    // Loaded only through StoryModelService.findFull(); saved only by the Expression module, never by a Character save.
    @OneToOne('ReferenceCutoutEntity', 'character')
    referenceCutout: Relation<ReferenceCutoutEntity> | null;

    // Loaded only through StoryModelService.findFull(), in order; saved only through its own routes.
    @OneToMany('CharacterSecretEntity', 'character')
    secretList: Relation<CharacterSecretEntity[]>;

    // Loaded only through StoryModelService.findFull(), in order; saved only through its own routes.
    @OneToMany('CharacterWardrobeEntity', 'character')
    wardrobes: Relation<CharacterWardrobeEntity[]>;

    toResponse(): CharacterResponse {
        return {
            id: this.id,
            name: this.name,
            introduction: this.introduction,
            introducedAs: this.introducedAs,
            signatureColour: this.signatureColour ?? null,
            signaturePiece: this.signaturePiece ?? null,
            appearance: this.appearance,
            personality: this.personality,
            voice: this.voice,
            exampleLines: [...this.exampleLines],
            background: this.background,
            secrets: this.secrets,
            arcDirections: this.arcDirections,
            referenceImagePath: this.referenceImagePath,
            portraitCrop: this.portraitCrop ? { ...this.portraitCrop } : null,
            speakingVoice: this.speakingVoice,
            dubVoice: this.dubVoice ?? null,
            referenceCutoutPath: this.referenceCutout && this.referenceCutout.cutFrom === this.referenceImagePath ? this.referenceCutout.imagePath : null,
            expressions: [...(this.expressions ?? [])]
                .sort((a, b) => EXPRESSION_EMOTIONS.indexOf(a.emotion) - EXPRESSION_EMOTIONS.indexOf(b.emotion))
                .map((expression) => expression.toResponse(this.referenceImagePath)),
            secretList: [...(this.secretList ?? [])].sort((a, b) => a.position - b.position || a.id - b.id).map((secret) => secret.toResponse()),
            wardrobes: [...(this.wardrobes ?? [])].sort((a, b) => a.position - b.position || a.id - b.id).map((wardrobe) => wardrobe.toResponse()),
        };
    }
}
