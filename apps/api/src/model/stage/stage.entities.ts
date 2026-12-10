import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

import type { PlaceRoom } from './room-layout.js';

/** How a place is lit (.scratch/dressed-stage/spec.md): the Chat's time of day, in three. */
export type StageLight = 'day' | 'evening' | 'night';

export type StageDrawingStatus = 'drawing' | 'ready' | 'failed';

/** What a Place's room is floored with on the Map (Map, step 2a): one of four sets every Story shares. */
export const PLACE_FLOORS = ['wood', 'stone', 'grass', 'rug'] as const;
export type PlaceFloor = (typeof PLACE_FLOORS)[number];

/** A Place's x and y on the Map run from 0 to 100, across and down its 4:5 canvas. */
export const MAP_MAX = 100;

/** A place drawn with no one in it, for one Story, place and light; its Chats share it. */
@Entity('place_picture')
@Unique('uq_place_picture', ['storyId', 'placeKey', 'light'])
export class PlacePictureEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ name: 'story_id', type: 'integer' })
    storyId: number;

    /** The place as the Judge wrote it, lowercased with its spaces tidied. */
    @Column({ name: 'place_key', type: 'text' })
    placeKey: string;

    @Column({ type: 'text' })
    light: StageLight;

    @Column({ type: 'text' })
    status: StageDrawingStatus;

    @Column({ name: 'image_path', type: 'text', nullable: true })
    imagePath: string | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;
}

/**
 * A Character's stage picture in the outfit one Chat has them in, for one emotion (`neutral` for
 * the plain one every emotion is drawn from).
 */
@Entity('outfit_sprite')
@Unique('uq_outfit_sprite', ['chatId', 'characterId', 'outfitKey', 'emotion'])
export class OutfitSpriteEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ name: 'chat_id', type: 'integer' })
    chatId: number;

    @Column({ name: 'character_id', type: 'integer' })
    characterId: number;

    /** The outfit as the Judge wrote it, lowercased with its spaces tidied. */
    @Column({ name: 'outfit_key', type: 'text' })
    outfitKey: string;

    @Column({ type: 'text' })
    emotion: string;

    @Column({ type: 'text' })
    status: StageDrawingStatus;

    /** The drawing as it came, with its background: what the emotions are drawn from. */
    @Column({ name: 'source_path', type: 'text', nullable: true })
    sourcePath: string | null;

    /** What the stage shows: the cut-out, or the drawing itself when the cut-out failed. */
    @Column({ name: 'image_path', type: 'text', nullable: true })
    imagePath: string | null;

    @Column({ name: 'cut_out', type: 'boolean', default: false })
    cutOut: boolean;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;
}

/**
 * A place the author names and describes ahead of play (.scratch/places-ahead/spec.md). Its key is
 * the place key its `place_picture` rows use, so play finds the pictures drawn ahead.
 */
@Entity('story_place')
@Unique('uq_story_place', ['storyId', 'placeKey'])
export class StoryPlaceEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ name: 'story_id', type: 'integer' })
    storyId: number;

    @Column({ type: 'text' })
    name: string;

    /** `stageKey(name)`. */
    @Column({ name: 'place_key', type: 'text' })
    placeKey: string;

    /** How it looks, in a few words; empty draws it from its name alone. */
    @Column({ type: 'text', default: '' })
    looks: string;

    @Column({ type: 'integer' })
    position: number;

    /** Where it sits on the Map, 0 to `MAP_MAX` across; set with `y` or not at all. Null: the Map lays it out itself. */
    @Column({ type: 'integer', nullable: true })
    x: number | null;

    /** Where it sits on the Map, 0 to `MAP_MAX` down; set with `x` or not at all. */
    @Column({ type: 'integer', nullable: true })
    y: number | null;

    @Column({ type: 'text', nullable: true })
    floor: PlaceFloor | null;

    /** Its room on the Map (Map, step 2b): furniture and doors. Null: a bare floor with no doors. */
    @Column({ type: 'jsonb', nullable: true })
    room: PlaceRoom | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;
}
