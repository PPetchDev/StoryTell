import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';

import type { PlaceRoom } from './room-layout.js';
import { OutfitSpriteEntity, PlaceFloor, PlaceLook, PlacePictureEntity, StageLight, StoryPaintedMapEntity, StoryPlaceEntity } from './stage.entities.js';

/** One Place's new spot and floor on the Map; undefined leaves that field as it is, null clears it. */
export interface PlaceArrangement {
    id: number;
    x?: number | null;
    y?: number | null;
    floor?: PlaceFloor | null;
}

/** A failed drawing is tried again after this long (.scratch/dressed-stage/spec.md). */
export const STAGE_RETRY_AFTER_MS = 30 * 60_000;

/** The call kinds a dressed stage spends on, counted against its daily cap. */
export const STAGE_CALL_KINDS = ['place_picture', 'outfit_sprite', 'image_cutout'] as const;

/** Those of them that draw a picture, counted against its daily number of pictures; a cut-out is not one. */
export const STAGE_PICTURE_KINDS = ['place_picture', 'outfit_sprite'] as const;

/** The place itself, in no weather: the one every other is edited from, and the only stand-in. */
const CLEAR: PlaceLook = { weather: 'clear', indoors: false };

/** Place pictures and outfit sprites (.scratch/dressed-stage/spec.md). */
@Injectable()
export class StageModelService {
    constructor(
        @InjectRepository(PlacePictureEntity) private readonly places: Repository<PlacePictureEntity>,
        @InjectRepository(OutfitSpriteEntity) private readonly sprites: Repository<OutfitSpriteEntity>,
        @InjectRepository(StoryPlaceEntity) private readonly storyPlaces: Repository<StoryPlaceEntity>,
        @InjectRepository(StoryPaintedMapEntity) private readonly paintedMaps: Repository<StoryPaintedMapEntity>,
        @InjectDataSource() private readonly dataSource: DataSource,
    ) {}

    /**
     * Takes the drawing of a place in a light, clear or in a look: a new row marked drawing, or a
     * failed one old enough to try again. Null when it is drawn, being drawn, or failed lately.
     */
    async claimPlace(storyId: number, placeKey: string, light: StageLight, look: PlaceLook = CLEAR, now = new Date()): Promise<number | null> {
        const inserted = await this.dataSource.query(
            `INSERT INTO "place_picture" ("story_id", "place_key", "light", "weather", "indoors", "status") VALUES ($1, $2, $3, $4, $5, 'drawing')
             ON CONFLICT ("story_id", "place_key", "light", "weather", "indoors") DO UPDATE SET "status" = 'drawing', "created_at" = now()
             WHERE "place_picture"."status" = 'failed' AND "place_picture"."created_at" < $6
             RETURNING "id"`,
            [storyId, placeKey, light, look.weather, look.indoors, new Date(now.getTime() - STAGE_RETRY_AFTER_MS)],
        );
        return (inserted as { id: number }[])[0]?.id ?? null;
    }

    /** The place's drawn clear pictures, in any light: never one in a weather, which is no base and no stand-in. */
    readyPlaces(storyId: number, placeKey: string): Promise<PlacePictureEntity[]> {
        return this.places.find({ where: { storyId, placeKey, weather: 'clear', status: 'ready' }, order: { id: 'ASC' } });
    }

    /** The drawn pictures of these places in these Stories, in every light and weather, oldest first. */
    async readyPicturesOf(storyIds: number[], placeKeys: string[]): Promise<PlacePictureEntity[]> {
        if (storyIds.length === 0 || placeKeys.length === 0) return [];
        return this.places.find({ where: { storyId: In(storyIds), placeKey: In(placeKeys), status: 'ready' }, order: { id: 'ASC' } });
    }

    /** The place's drawn picture in a light, clear unless a look is given. */
    async readyPlace(storyId: number, placeKey: string, light: StageLight, look: PlaceLook = CLEAR): Promise<string | null> {
        return (await this.places.findOneBy({ storyId, placeKey, light, ...look, status: 'ready' }))?.imagePath ?? null;
    }

    /**
     * A clear picture is there now, drawn or uploaded. The weather pictures in its light were edited
     * from the one before it, so they go with it: answers their files, for deleting. `kept` is false
     * when the row went meanwhile (its Place was removed), and the picture belongs to nothing.
     */
    finishPlace(id: number, imagePath: string): Promise<{ kept: boolean; dropped: string[] }> {
        return this.dataSource.transaction(async (manager) => {
            const [rows]: [{ story_id: number; place_key: string; light: StageLight }[], number] = await manager.query(
                `UPDATE "place_picture" SET "status" = 'ready', "image_path" = $2 WHERE "id" = $1 RETURNING "story_id", "place_key", "light"`,
                [id, imagePath],
            );
            if (rows.length === 0) return { kept: false, dropped: [] };
            const [dropped]: [{ image_path: string | null }[], number] = await manager.query(
                `DELETE FROM "place_picture" WHERE "story_id" = $1 AND "place_key" = $2 AND "light" = $3 AND "weather" <> 'clear' RETURNING "image_path"`,
                [rows[0].story_id, rows[0].place_key, rows[0].light],
            );
            return { kept: true, dropped: dropped.map((row) => row.image_path).filter((file): file is string => file !== null) };
        });
    }

    /**
     * A weather picture is there now, if the clear one it was edited from still is. False when that
     * one was replaced or removed while this was drawn: the row is gone, and the file belongs to nothing.
     */
    async finishWeather(id: number, imagePath: string, editedFrom: string): Promise<boolean> {
        const [rows]: [{ id: number }[], number] = await this.dataSource.query(
            `UPDATE "place_picture" p SET "status" = 'ready', "image_path" = $2
             WHERE p."id" = $1 AND EXISTS (
                 SELECT 1 FROM "place_picture" c WHERE c."story_id" = p."story_id" AND c."place_key" = p."place_key" AND c."light" = p."light"
                 AND c."weather" = 'clear' AND c."image_path" = $3)
             RETURNING p."id"`,
            [id, imagePath, editedFrom],
        );
        if (rows.length > 0) return true;
        await this.places.delete({ id });
        return false;
    }

    async failPlace(id: number): Promise<void> {
        await this.places.update({ id }, { status: 'failed', createdAt: new Date() });
    }

    /** As `claimPlace`, for one Character's outfit and emotion in a Chat. */
    async claimSprite(chatId: number, characterId: number, outfitKey: string, emotion: string, now = new Date()): Promise<number | null> {
        const inserted = await this.dataSource.query(
            `INSERT INTO "outfit_sprite" ("chat_id", "character_id", "outfit_key", "emotion", "status") VALUES ($1, $2, $3, $4, 'drawing')
             ON CONFLICT ("chat_id", "character_id", "outfit_key", "emotion") DO UPDATE SET "status" = 'drawing', "created_at" = now()
             WHERE "outfit_sprite"."status" = 'failed' AND "outfit_sprite"."created_at" < $5
             RETURNING "id"`,
            [chatId, characterId, outfitKey, emotion, new Date(now.getTime() - STAGE_RETRY_AFTER_MS)],
        );
        return (inserted as { id: number }[])[0]?.id ?? null;
    }

    /** The outfits a Character has a plain drawing of in a Chat, or one being made, newest first. */
    async outfitKeys(chatId: number, characterId: number): Promise<string[]> {
        const rows = await this.sprites.find({ where: { chatId, characterId, emotion: 'neutral' }, order: { id: 'DESC' } });
        return rows.filter((row) => row.status !== 'failed').map((row) => row.outfitKey);
    }

    /** The drawn sprites of one Character's outfit in a Chat. */
    readySprites(chatId: number, characterId: number, outfitKey: string): Promise<OutfitSpriteEntity[]> {
        return this.sprites.find({ where: { chatId, characterId, outfitKey, status: 'ready' }, order: { id: 'ASC' } });
    }

    async finishSprite(id: number, files: { sourcePath: string; imagePath: string; cutOut: boolean }): Promise<void> {
        await this.sprites.update({ id }, { status: 'ready', ...files });
    }

    async failSprite(id: number): Promise<void> {
        await this.sprites.update({ id }, { status: 'failed', createdAt: new Date() });
    }

    /** How many of the Chat's sprites, and its Story's places, are being drawn now. */
    async drawingFor(storyId: number, chatId: number): Promise<number> {
        const [places, sprites] = await Promise.all([
            this.places.countBy({ storyId, status: 'drawing' }),
            this.sprites.countBy({ chatId, status: 'drawing' }),
        ]);
        return places + sprites;
    }

    /** After a restart nothing is drawing: those rows failed, and are tried again later. */
    async failInterrupted(): Promise<void> {
        await this.places.update({ status: 'drawing' }, { status: 'failed', createdAt: new Date() });
        await this.sprites.update({ status: 'drawing' }, { status: 'failed', createdAt: new Date() });
    }

    /** What the Chat's dressed stage spent in the last day, in USD. */
    async spentToday(chatId: number, now = new Date()): Promise<number> {
        const rows: { usd: string | null }[] = await this.dataSource.query(
            `SELECT sum("cost_usd") AS "usd" FROM "usage_record" WHERE "chat_id" = $1 AND "kind" = ANY($2) AND "created_at" > $3`,
            [chatId, [...STAGE_CALL_KINDS], new Date(now.getTime() - 24 * 60 * 60_000)],
        );
        return Number(rows[0]?.usd ?? 0);
    }

    /** How many pictures the Chat's dressed stage drew in the last day; one a host refused was never drawn, so it is not counted. */
    async drawnToday(chatId: number, now = new Date()): Promise<number> {
        const rows: { drawn: string }[] = await this.dataSource.query(
            `SELECT count(*) AS "drawn" FROM "usage_record" WHERE "chat_id" = $1 AND "kind" = ANY($2) AND "created_at" > $3`,
            [chatId, [...STAGE_PICTURE_KINDS], new Date(now.getTime() - 24 * 60 * 60_000)],
        );
        return Number(rows[0]?.drawn ?? 0);
    }

    /** The files of a Chat's sprites, for deleting with it. */
    async chatFiles(chatId: number): Promise<string[]> {
        const rows = await this.sprites.findBy({ chatId });
        return rows.flatMap((row) => [row.sourcePath, row.imagePath].filter((file): file is string => file !== null));
    }

    /** The files of a Story's places and its Chats' sprites, for deleting with it. */
    async storyFiles(storyId: number): Promise<string[]> {
        const places = await this.places.findBy({ storyId });
        const sprites: { source_path: string | null; image_path: string | null }[] = await this.dataSource.query(
            `SELECT s."source_path", s."image_path" FROM "outfit_sprite" s JOIN "chat" c ON c."id" = s."chat_id" WHERE c."story_id" = $1`,
            [storyId],
        );
        return [
            ...places.map((row) => row.imagePath),
            ...sprites.flatMap((row) => [row.source_path, row.image_path]),
        ].filter((file): file is string => file !== null);
    }

    /** The Story's Places, in their order (.scratch/places-ahead/spec.md). */
    placesOf(storyId: number): Promise<StoryPlaceEntity[]> {
        return this.storyPlaces.find({ where: { storyId }, order: { position: 'ASC', id: 'ASC' } });
    }

    /** How the Story says the Place with this key looks; null when it has no such Place or says nothing of it. */
    async looksOf(storyId: number, placeKey: string): Promise<string | null> {
        return (await this.storyPlaces.findOneBy({ storyId, placeKey }))?.looks.trim() || null;
    }

    placeOf(storyId: number, id: number): Promise<StoryPlaceEntity | null> {
        return this.storyPlaces.findOneBy({ storyId, id });
    }

    /** The Story's painted World Map (.scratch/world-map/spec.md), or null. */
    paintedMapOf(storyId: number): Promise<StoryPaintedMapEntity | null> {
        return this.paintedMaps.findOneBy({ storyId });
    }

    /** Gives a Story that painted World Map in place of any it has; null takes it off. Checked by the caller. */
    async setPaintedMap(storyId: number, map: { key: string; places: Record<string, number> } | null): Promise<void> {
        if (map === null) await this.paintedMaps.delete({ storyId });
        else await this.paintedMaps.upsert({ storyId, ...map }, ['storyId']);
    }

    async addPlace(storyId: number, place: { name: string; placeKey: string; looks: string }): Promise<StoryPlaceEntity> {
        const last = await this.storyPlaces.findOne({ where: { storyId }, order: { position: 'DESC' } });
        return this.storyPlaces.save(this.storyPlaces.create({ storyId, ...place, position: (last?.position ?? -1) + 1 }));
    }

    /** Changes a Place; a new name takes its pictures along, unless the new key has pictures of its own. */
    async changePlace(place: StoryPlaceEntity, change: { name: string; placeKey: string; looks: string; insideId: number | null; hiddenUntilVisited: boolean }): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            if (change.placeKey !== place.placeKey) {
                await manager.query(
                    `UPDATE "place_picture" SET "place_key" = $3 WHERE "story_id" = $1 AND "place_key" = $2
                     AND NOT EXISTS (SELECT 1 FROM "place_picture" WHERE "story_id" = $1 AND "place_key" = $3)`,
                    [place.storyId, place.placeKey, change.placeKey],
                );
            }
            await manager.update(StoryPlaceEntity, { id: place.id }, change);
        });
    }

    /** Lays several Places out on the Map at once, all or none; a field left undefined stays as it is. */
    async arrangePlaces(changes: PlaceArrangement[]): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            for (const { id, ...fields } of changes) {
                const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
                if (Object.keys(set).length > 0) await manager.update(StoryPlaceEntity, { id }, set);
            }
        });
    }

    /** Sets a Place's room layout (Map step 2b); null clears it. Checked by the caller. */
    async setPlaceRoom(id: number, room: PlaceRoom | null): Promise<void> {
        await this.storyPlaces.update({ id }, { room });
    }

    /**
     * Makes a Place's Room a painted one (.scratch/painted-rooms/spec.md); null makes it a grid Room
     * again. Checked by the caller. Where people stood goes, as the spots of one Room mean nothing in
     * another, unless `keepSpots`.
     */
    async setPaintedRoom(id: number, paintedRoom: string | null, keepSpots: boolean): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            await manager.update(StoryPlaceEntity, { id }, { paintedRoom });
            if (keepSpots) return;
            await manager.query(`DELETE FROM "chat_room_state" WHERE "place_id" = $1`, [id]);
            await manager.query(`DELETE FROM "chat_room_character" WHERE "place_id" = $1`, [id]);
        });
    }

    async removePlace(id: number): Promise<void> {
        await this.storyPlaces.delete({ id });
    }

    /** Every clear place picture of a Story, drawn ahead or in play, in any status: what the Story editor and the Map show. */
    picturesOf(storyId: number): Promise<PlacePictureEntity[]> {
        return this.places.find({ where: { storyId, weather: 'clear' }, order: { id: 'ASC' } });
    }

    /**
     * Takes a clear picture of a place to draw now, drawn before or not: marked drawing, with the file it
     * replaces. Null while it is being drawn already.
     */
    async claimPlaceDrawing(storyId: number, placeKey: string, light: StageLight): Promise<{ id: number; replaces: string | null } | null> {
        const rows: { id: number; image_path: string | null }[] = await this.dataSource.query(
            `INSERT INTO "place_picture" ("story_id", "place_key", "light", "status") VALUES ($1, $2, $3, 'drawing')
             ON CONFLICT ("story_id", "place_key", "light", "weather", "indoors") DO UPDATE SET "status" = 'drawing', "created_at" = now()
             WHERE "place_picture"."status" <> 'drawing'
             RETURNING "id", "image_path"`,
            [storyId, placeKey, light],
        );
        return rows[0] ? { id: rows[0].id, replaces: rows[0].image_path } : null;
    }

    /** A drawing that failed and replaced nothing goes; one that replaced a picture keeps it, ready. */
    async undoPlaceDrawing(id: number, kept: string | null): Promise<void> {
        if (kept === null) await this.places.delete({ id });
        else await this.places.update({ id }, { status: 'ready', imagePath: kept });
    }

    /** Removes a place's pictures in every light and weather; answers their files, for deleting. */
    async removePlacePictures(storyId: number, placeKey: string): Promise<string[]> {
        const rows = await this.places.findBy({ storyId, placeKey });
        await this.places.delete({ storyId, placeKey });
        return rows.map((row) => row.imagePath).filter((file): file is string => file !== null);
    }
}
