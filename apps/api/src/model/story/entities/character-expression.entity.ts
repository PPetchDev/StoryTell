import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import type { Relation } from 'typeorm';

import type { ExpressionEmotion, FaceEmotion } from '../emotion.js';
import type { CharacterEntity, PortraitCrop } from './character.entity.js';

/** Where the two see-through patches sit on an Expression's cut-out, in fractions of its width and height. */
export interface ExpressionFramesBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * The frames of an Expression (.scratch/living-stage/spec.md): see-through patches laid over its
 * cut-out. Either patch may be missing, never both; `mouth` is the other mouth, shown in turn with
 * the picture's own.
 */
export interface ExpressionFrames {
    eyesPath: string | null;
    mouthPath: string | null;
    box: ExpressionFramesBox;
}

/** An Expression as a Character answers it (.scratch/expressions/spec.md, "Storage"). */
export interface ExpressionResponse {
    emotion: FaceEmotion;
    /** Relative to the image folder; served by `GET /api/images/{path}`. */
    imagePath: string;
    /** Its own square; null uses the Portrait's. */
    crop: PortraitCrop | null;
    /** Drawn from a Reference image the Character no longer has (or from one when they have none now). */
    outdated: boolean;
    /** The picture with its background taken away, a PNG for the Visual novel stage; null until cut out (.scratch/stage-pictures/spec.md). */
    cutoutPath: string | null;
    /** Blink and lip patches over the cut-out (.scratch/living-stage/spec.md); null until uploaded, and dropped with a new Expression or cut-out. */
    frames: ExpressionFrames | null;
}

/**
 * A Character's picture for one emotion (CONTEXT.md: "Expression"), drawn from their Reference
 * image or uploaded. At most one per emotion. The file is written and deleted by the Story
 * authoring module; the row goes with the Character (ON DELETE CASCADE).
 */
@Entity('character_expression')
@Unique('uq_character_expression_emotion', ['characterId', 'emotion'])
export class CharacterExpressionEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ name: 'character_id', type: 'integer' })
    characterId: number;

    @ManyToOne('CharacterEntity', 'expressions', { onDelete: 'CASCADE', orphanedRowAction: 'disable' })
    @JoinColumn({ name: 'character_id' })
    character: Relation<CharacterEntity>;

    @Column({ type: 'text' })
    emotion: ExpressionEmotion;

    @Column({ name: 'image_path', type: 'text' })
    imagePath: string;

    @Column({ type: 'jsonb', nullable: true })
    crop: PortraitCrop | null;

    /** The Reference image path it was drawn from; null for an upload. */
    @Column({ name: 'drawn_from', type: 'text', nullable: true })
    drawnFrom: string | null;

    /** This picture with its background taken away (.scratch/stage-pictures/spec.md); null until cut out. */
    @Column({ name: 'cutout_path', type: 'text', nullable: true })
    cutoutPath: string | null;

    /** Blink and lip patches over the cut-out (.scratch/living-stage/spec.md); null until uploaded. */
    @Column({ type: 'jsonb', nullable: true })
    frames: ExpressionFrames | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;

    /** `referenceImagePath` is the Character's current one, which `outdated` is read against. */
    toResponse(referenceImagePath: string | null): ExpressionResponse {
        return {
            emotion: this.emotion,
            imagePath: this.imagePath,
            crop: this.crop ? { x: this.crop.x, y: this.crop.y, size: this.crop.size } : null,
            outdated: this.drawnFrom !== null && this.drawnFrom !== referenceImagePath,
            cutoutPath: this.cutoutPath ?? null,
            frames: this.frames
                ? {
                      eyesPath: this.frames.eyesPath ?? null,
                      mouthPath: this.frames.mouthPath ?? null,
                      box: { x: this.frames.box.x, y: this.frames.box.y, w: this.frames.box.w, h: this.frames.box.h },
                  }
                : null,
        };
    }
}
