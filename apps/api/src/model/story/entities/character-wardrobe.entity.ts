import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { Relation } from 'typeorm';

import type { CharacterEntity } from './character.entity.js';

/** The most Wardrobes one Character holds (.scratch/outfit-references/spec.md), so the scene writer's list stays short. */
export const MAX_WARDROBES = 4;
/** The longest a Wardrobe's name and words may be. */
export const WARDROBE_NAME_MAX = 80;
export const WARDROBE_WORDS_MAX = 1500;

/** One of a Character's Wardrobes as the Story editor answers it (.scratch/outfit-references/spec.md). */
export interface WardrobeResponse {
    id: number;
    name: string;
    /** The words for the clothing. */
    words: string;
    /** Path of its picture relative to the image folder; null until one is drawn. */
    imagePath: string | null;
    /** Whether the words changed since the picture was drawn, so it may no longer match; false with no picture. */
    stale: boolean;
}

/**
 * One Wardrobe of a Character, in the author's order (positions 0 to 3): a name, the words for the
 * clothing, and a picture drawn from the Reference image on the author's press, with the words it was
 * drawn from. Unique per Character by position and by name in any case. Goes with its Character; its
 * picture file goes with it in the Story authoring module. Not an Outfit: an Outfit (CONTEXT.md) is
 * what a Character wears in one Chat, tracked by the Judge; a Wardrobe is written by the author.
 */
@Entity('character_wardrobe')
export class CharacterWardrobeEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Index()
    @Column({ name: 'character_id', type: 'integer' })
    characterId: number;

    @ManyToOne('CharacterEntity', 'wardrobes', { onDelete: 'CASCADE', orphanedRowAction: 'disable' })
    @JoinColumn({ name: 'character_id' })
    character: Relation<CharacterEntity>;

    @Column({ type: 'smallint' })
    position: number;

    @Column({ type: 'text' })
    name: string;

    @Column({ type: 'text', default: '' })
    words: string;

    @Column({ name: 'image_path', type: 'text', nullable: true })
    imagePath: string | null;

    /** The words the picture was drawn from; null with no picture. */
    @Column({ name: 'drawn_from_words', type: 'text', nullable: true })
    drawnFromWords: string | null;

    toResponse(): WardrobeResponse {
        return {
            id: this.id,
            name: this.name,
            words: this.words,
            imagePath: this.imagePath,
            stale: this.imagePath !== null && this.drawnFromWords !== this.words,
        };
    }
}
