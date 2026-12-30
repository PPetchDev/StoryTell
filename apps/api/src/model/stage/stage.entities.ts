import { Column, CreateDateColumn, Entity, PrimaryColumn, PrimaryGeneratedColumn, Unique } from 'typeorm';

import type { PlaceRoom } from './room-layout.js';

/** How a place is lit (.scratch/dressed-stage/spec.md): the Chat's time of day, in three. */
export type StageLight = 'day' | 'evening' | 'night';

/** The weather a place is drawn in (.scratch/living-stage/spec.md); any other sky is `clear`. */
export const STAGE_WEATHERS = ['rain', 'snow', 'fog', 'storm', 'eclipse'] as const;
export type StageWeather = (typeof STAGE_WEATHERS)[number];

/** What the Judge answers of a place's weather: one it is drawn in, or `clear`. */
export const PLACE_WEATHERS = ['clear', ...STAGE_WEATHERS] as const;
export type PlaceWeather = (typeof PLACE_WEATHERS)[number];

/** How a place should look now: its weather, and whether it is indoors, where only the light and the windows show it. */
export interface PlaceLook {
    weather: PlaceWeather;
    indoors: boolean;
}

export type StageDrawingStatus = 'drawing' | 'ready' | 'failed';

/** What a Place's room is floored with on the Map (Map, step 2a): one of four sets every Story shares. */
export const PLACE_FLOORS = ['wood', 'stone', 'grass', 'rug'] as const;
export type PlaceFloor = (typeof PLACE_FLOORS)[number];

/** A Place's x and y on the Map run from 0 to 100, across and down its 4:5 canvas. */
export const MAP_MAX = 100;

/**
 * A place drawn with no one in it, for one Story, place, light and look; its Chats share it. The
 * clear one is the place itself, indoors or not (`indoors` is then false). One in a weather is
 * edited from the clear one in its light and goes when that one is replaced.
 */
@Entity('place_picture')
@Unique('uq_place_picture', ['storyId', 'placeKey', 'light', 'weather', 'indoors'])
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

    @Column({ type: 'text', default: 'clear' })
    weather: PlaceWeather;

    @Column({ type: 'boolean', default: false })
    indoors: boolean;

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

    /** The key of its painted Room (.scratch/painted-rooms/spec.md), in place of `room`; null for a grid Room. */
    @Column({ name: 'painted_room', type: 'text', nullable: true })
    paintedRoom: string | null;

    /** The bigger Place of the Story it lies inside, which lies inside none itself; null for one of its own on the World Map. */
    @Column({ name: 'inside_id', type: 'integer', nullable: true })
    insideId: number | null;

    /** A Chat that has not been there is told nothing of it (.scratch/world-map/spec.md). */
    @Column({ name: 'hidden_until_visited', type: 'boolean', default: false })
    hiddenUntilVisited: boolean;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;
}

/** A Story's painted World Map (.scratch/world-map/spec.md); a Story without a row has none. */
@Entity('story_painted_map')
export class StoryPaintedMapEntity {
    @PrimaryColumn({ name: 'story_id', type: 'integer' })
    storyId: number;

    /** One of the list in painted-map/index.ts. */
    @Column({ type: 'text' })
    key: string;

    /** The id of the Story's Place at each spot, by the spot's key; one that is gone counts for nothing. */
    @Column({ type: 'jsonb' })
    places: Record<string, number>;
}
