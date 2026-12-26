import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { PortraitCrop } from '../../story/entities/character.entity.js';
import type { Relation } from 'typeorm';

import { FACE_EMOTIONS } from '../../story/emotion.js';
import type { ExpressionResponse } from '../../story/entities/character-expression.entity.js';
import type { IdentityExpressionEntity } from '../../your-face/entities/identity-expression.entity.js';

export interface PersonaResponse {
    id: number;
    name: string;
    description: string;
    /** Its picture, as a path under `/api/images/` (.scratch/persona-image/spec.md); null without one. */
    imagePath: string | null;
    /** Its picture's face square (.scratch/your-faces/spec.md); null uses the default. */
    imageCrop: PortraitCrop | null;
    /** Its Expressions (.scratch/your-faces/spec.md), in the order of the emotions; empty without. */
    expressions: ExpressionResponse[];
    /** Its Signature (.scratch/ink-look/spec.md): a colour, 1 to 8, and a piece's key; null for none. No prompt holds it. */
    signatureColour: number | null;
    signaturePiece: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * The user's own reusable self-description (spec: "Personas"), app-level: a Name, a
 * Description and, when the user gives it one, a picture. A Chat can wear one in place of its
 * Story's Role.
 */
@Entity('persona')
export class PersonaEntity {
    @PrimaryGeneratedColumn()
    id: number;

    /** The Account it belongs to (.scratch/accounts/spec.md: "Ownership"). */
    @Column({ name: 'user_id', type: 'integer' })
    userId: number;

    @Column({ type: 'text' })
    name: string;

    @Column({ type: 'text', default: '' })
    description: string;

    /** The picture it owns, uploaded by the user (.scratch/persona-image/spec.md); NULL without one. The file goes with the Persona. */
    @Column({ name: 'image_path', type: 'text', nullable: true })
    imagePath: string | null;

    /** The face square of its picture, in fractions of its width (.scratch/your-faces/spec.md); null uses the default. */
    @Column({ name: 'image_crop', type: 'jsonb', nullable: true })
    imageCrop: PortraitCrop | null;

    /** Its Signature (.scratch/ink-look/spec.md), how the web draws the player's words and never for the model: no prompt may hold it. Null means none. */
    @Column({ name: 'signature_colour', type: 'smallint', nullable: true })
    signatureColour: number | null;

    @Column({ name: 'signature_piece', type: 'text', nullable: true })
    signaturePiece: string | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt: Date;

    /** Its Expressions (.scratch/your-faces/spec.md); loaded with it. */
    @OneToMany('IdentityExpressionEntity', 'persona')
    expressions: Relation<IdentityExpressionEntity[]>;

    toResponse(): PersonaResponse {
        return {
            id: this.id,
            name: this.name,
            description: this.description,
            imagePath: this.imagePath ?? null,
            imageCrop: this.imageCrop ? { x: this.imageCrop.x, y: this.imageCrop.y, size: this.imageCrop.size } : null,
            expressions: [...(this.expressions ?? [])]
                .sort((a, b) => FACE_EMOTIONS.indexOf(a.emotion) - FACE_EMOTIONS.indexOf(b.emotion))
                .map((expression) => expression.toResponse(this.imagePath ?? null)),
            signatureColour: this.signatureColour ?? null,
            signaturePiece: this.signaturePiece ?? null,
            createdAt: this.createdAt.toISOString(),
            updatedAt: this.updatedAt.toISOString(),
        };
    }
}
