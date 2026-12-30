import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

import { InvalidPlaceError, InvalidRoomError, NoDayPlacePictureError, PaintedMapNotFoundError, PaintedRoomNotFoundError, PlaceBeingDrawnError, PlaceHasOtherRoomError, PlaceNotFoundError } from '../../errors/story.errors.js';
import { UnsupportedImageError } from '../../errors/image.errors.js';
import { OutOfCreditError } from '../../errors/model-gateway.errors.js';
import { paintedMapOf } from '../../model/stage/painted-map/index.js';
import type { PaintedMapLook, PaintedMapPoint } from '../../model/stage/painted-map/painted-map.js';
import { paintedRoomOf } from '../../model/stage/painted/index.js';
import { roomProblems } from '../../model/stage/room-layout.js';
import type { PlaceRoom } from '../../model/stage/room-layout.js';
import type { PlaceFloor, PlacePictureEntity, StageLight, StoryPaintedMapEntity, StoryPlaceEntity } from '../../model/stage/stage.entities.js';
import { SettingsModelService } from '../../model/settings/settings.service.js';
import { StageModelService } from '../../model/stage/stage.service.js';
import type { PlaceArrangement } from '../../model/stage/stage.service.js';
import { ModelGateway } from '../../service/model-gateway/model-gateway.js';
import { drawsOnVenice, venicePoolUsedUp } from '../../service/model-gateway/venice-pool.js';
import { ImageStoreService } from '../../store/image/image-store.service.js';
import { placePrompt, relightPrompt, stageKey } from '../chat/stage/stage.service.js';
import { StoryManagerService } from '../story/story.service.js';

/** At most this many Places on one Story (.scratch/places-ahead/spec.md). */
export const MAX_PLACES = 30;
export const PLACE_NAME_MAX = 120;
export const PLACE_LOOKS_MAX = 600;

const LIGHTS: readonly StageLight[] = ['day', 'evening', 'night'];

export interface PlacePictureView {
    status: 'drawing' | 'ready' | 'failed';
    /** Relative to the image folder; null until drawn. */
    imagePath: string | null;
}

export type PlacePictures = Record<StageLight, PlacePictureView | null>;

export interface PlaceView {
    id: number;
    name: string;
    looks: string;
    /** On the Map, 0 to 100 across and down; both null until the author places it. */
    x: number | null;
    y: number | null;
    floor: PlaceFloor | null;
    /** The bigger Place it lies inside; null for one that lies inside none. */
    insideId: number | null;
    /** A Chat that has not been there is told nothing of it. */
    hiddenUntilVisited: boolean;
    pictures: PlacePictures;
}

/** A place a Chat drew in play that is not one of the Story's Places, by the Judge's words. */
export interface MetPlaceView {
    key: string;
    pictures: PlacePictures;
}

/** A Place's room layout (Map step 2b); null while the author has not laid one out. */
export interface PlaceRoomView {
    placeId: number;
    room: PlaceRoom | null;
    /** The key of its painted Room; left out for a grid Room. */
    paintedRoom?: string;
}

/** Where one of the Story's Places lies on its painted World Map, and how it looks there. */
export interface WorldMapPlaceView extends PaintedMapLook {
    placeId: number;
}

/** A Story's painted World Map (.scratch/world-map/spec.md), in px of the painting. */
export interface WorldMapView {
    key: string;
    width: number;
    height: number;
    chimneys: PaintedMapPoint[];
    places: WorldMapPlaceView[];
}

export interface PlacesView {
    places: PlaceView[];
    met: MetPlaceView[];
    /** Left out for a Story without a painted World Map. */
    worldMap?: WorldMapView;
}

/**
 * Places drawn ahead (.scratch/places-ahead/spec.md): the author names and describes a Story's
 * places before play and draws them, day first, evening and night as edits of day. A Place's key is
 * the key play uses for the place's pictures, so the Judge naming the Place finds them drawn.
 */
@Injectable()
export class PlaceManagerService {
    private readonly logger = new Logger(PlaceManagerService.name);

    constructor(
        private readonly storyManager: StoryManagerService,
        private readonly stage: StageModelService,
        private readonly imageStore: ImageStoreService,
        private readonly gateway: ModelGateway,
        private readonly settings: SettingsModelService,
    ) {}

    async list(storyId: number): Promise<PlacesView> {
        await this.storyManager.getStory(storyId);
        return this.view(storyId);
    }

    /** The Place names, for the Judge to answer with. */
    async names(storyId: number): Promise<string[]> {
        return (await this.stage.placesOf(storyId)).map((place) => place.name);
    }

    async add(storyId: number, fields: { name: string; looks?: string }): Promise<PlacesView> {
        await this.storyManager.getStory(storyId);
        const places = await this.stage.placesOf(storyId);
        if (places.length >= MAX_PLACES) throw new InvalidPlaceError(`A Story has at most ${MAX_PLACES} Places.`);
        const checked = this.checked(places, fields.name, fields.looks ?? '', null);
        await this.stage.addPlace(storyId, checked);
        return this.view(storyId);
    }

    /**
     * Changes what the fields name. `insideId` is the bigger Place it lies inside (.scratch/world-map/spec.md),
     * null for none: one step deep only, so the bigger one lies inside none, and a Place with others inside it stays out.
     */
    async change(storyId: number, placeId: number, fields: { name?: string; looks?: string; insideId?: number | null; hiddenUntilVisited?: boolean }): Promise<PlacesView> {
        await this.storyManager.getStory(storyId);
        const place = await this.found(storyId, placeId);
        const places = await this.stage.placesOf(storyId);
        const checked = this.checked(places, fields.name ?? place.name, fields.looks ?? place.looks, place.id);
        if (fields.insideId != null) {
            const bigger = places.find((one) => one.id === fields.insideId);
            if (!bigger) throw new PlaceNotFoundError();
            if (bigger.id === place.id) throw new InvalidPlaceError('A Place cannot lie inside itself.');
            if (bigger.insideId !== null) throw new InvalidPlaceError(`"${bigger.name}" lies inside another Place, so nothing can lie inside it.`);
            if (places.some((one) => one.insideId === place.id)) throw new InvalidPlaceError(`Places lie inside "${place.name}", so it cannot lie inside another.`);
        }
        await this.stage.changePlace(place, {
            ...checked,
            insideId: fields.insideId === undefined ? place.insideId : fields.insideId,
            hiddenUntilVisited: fields.hiddenUntilVisited ?? place.hiddenUntilVisited,
        });
        return this.view(storyId);
    }

    /**
     * Lays several Places out on the Map at once (Map, step 2a): each row changes only the fields
     * it names, null clears, and x and y go together. All or none: a row for a Place this Story does
     * not have, a Place named twice, or half a position saves nothing. Places met in play have no id,
     * so they are never laid out.
     */
    async arrange(storyId: number, rows: PlaceArrangement[]): Promise<PlacesView> {
        await this.storyManager.getStory(storyId);
        const ids = new Set((await this.stage.placesOf(storyId)).map((place) => place.id));
        const seen = new Set<number>();
        for (const row of rows) {
            if (!ids.has(row.id)) throw new PlaceNotFoundError();
            if (seen.has(row.id)) throw new InvalidPlaceError('A Place is laid out once per request.');
            seen.add(row.id);
            if ((row.x === undefined) !== (row.y === undefined) || (row.x === null) !== (row.y === null)) {
                throw new InvalidPlaceError("A Place's x and y are set together, or cleared together.");
            }
        }
        await this.stage.arrangePlaces(rows.map(({ id, x, y, floor }) => ({ id, x, y, floor })));
        return this.view(storyId);
    }

    /** A Place's room layout, as the author laid it out (Map step 2b). */
    async room(storyId: number, placeId: number): Promise<PlaceRoomView> {
        await this.storyManager.getStory(storyId);
        const place = await this.found(storyId, placeId);
        return { placeId: place.id, room: place.room, ...(place.paintedRoom === null ? {} : { paintedRoom: place.paintedRoom }) };
    }

    /**
     * Lays out a Place's room (Map step 2b), or clears it with null. All or none: a door to a Place
     * outside the Story is PlaceNotFoundError; a door to its own Place, two doors to one Place, or a
     * broken layout rule (roomProblems) is InvalidRoomError, first problem first. A Place with a
     * painted Room takes no layout (PlaceHasOtherRoomError).
     */
    async setRoom(storyId: number, placeId: number, room: PlaceRoom | null): Promise<PlaceRoomView> {
        await this.storyManager.getStory(storyId);
        const place = await this.found(storyId, placeId);
        if (place.paintedRoom !== null) {
            if (room !== null) throw new PlaceHasOtherRoomError('painted');
            return { placeId: place.id, room: null, paintedRoom: place.paintedRoom };
        }
        if (room !== null) {
            const ids = new Set((await this.stage.placesOf(storyId)).map((one) => one.id));
            const targets = new Set<number>();
            for (const door of room.doors) {
                if (!ids.has(door.toPlaceId)) throw new PlaceNotFoundError();
                if (door.toPlaceId === place.id) throw new InvalidRoomError('a door leads to its own Place.');
                if (targets.has(door.toPlaceId)) throw new InvalidRoomError('two doors lead to the same Place; a room has one door per linked Place.');
                targets.add(door.toPlaceId);
            }
            const problems = roomProblems(room);
            if (problems.length > 0) throw new InvalidRoomError(problems[0].message);
        }
        const stored: PlaceRoom | null =
            room === null
                ? null
                : {
                      pieces: room.pieces.map(({ piece, col, row, w, h }) => ({ piece, col, row, w, h })),
                      doors: room.doors.map(({ col, row, w, h, toPlaceId }) => ({ col, row, w, h, toPlaceId })),
                  };
        await this.stage.setPlaceRoom(place.id, stored);
        return { placeId: place.id, room: stored };
    }

    /**
     * Gives a Place the painted Room with that key (.scratch/painted-rooms/spec.md), or a grid Room
     * again with null. A key not on the list is PaintedRoomNotFoundError; a Place with a room laid
     * out is PlaceHasOtherRoomError, so no layout is lost. A change clears where people stood, but for
     * another layout of the same town (the same name).
     */
    async setPaintedRoom(storyId: number, placeId: number, key: string | null): Promise<PlaceRoomView> {
        await this.storyManager.getStory(storyId);
        const place = await this.found(storyId, placeId);
        if (key !== null) {
            if (paintedRoomOf(key) === null) throw new PaintedRoomNotFoundError();
            if (place.room !== null) throw new PlaceHasOtherRoomError('grid');
        }
        const sameTown = key !== null && paintedRoomOf(key)?.name === paintedRoomOf(place.paintedRoom)?.name;
        if (key !== place.paintedRoom) await this.stage.setPaintedRoom(place.id, key, sameTown);
        return { placeId: place.id, room: place.room, ...(key === null ? {} : { paintedRoom: key }) };
    }

    /**
     * Gives the Story the painted World Map with that key (.scratch/world-map/spec.md), or none with null.
     * Each spot is tied to the Story's Place of its name; the same map given again leaves a spot with the
     * Place it has while that is there, whatever it is called now. A key not on the list is
     * PaintedMapNotFoundError; a Story with none of the Places on it is InvalidPlaceError.
     */
    async setPaintedMap(storyId: number, key: string | null): Promise<PlacesView> {
        await this.storyManager.getStory(storyId);
        if (key === null) {
            await this.stage.setPaintedMap(storyId, null);
            return this.view(storyId);
        }
        const map = paintedMapOf(key);
        if (!map) throw new PaintedMapNotFoundError();
        const [places, now] = await Promise.all([this.stage.placesOf(storyId), this.stage.paintedMapOf(storyId)]);
        const ids = new Set(places.map((place) => place.id));
        const kept = now?.key === key ? now.places : {};
        const spots: Record<string, number> = {};
        for (const spot of map.spots) {
            const id = ids.has(kept[spot.key]) ? kept[spot.key] : places.find((place) => place.placeKey === stageKey(spot.place))?.id;
            if (id !== undefined && !Object.values(spots).includes(id)) spots[spot.key] = id;
        }
        if (Object.keys(spots).length === 0) throw new InvalidPlaceError('The Story has none of the Places on that World Map.');
        await this.stage.setPaintedMap(storyId, { key, places: spots });
        return this.view(storyId);
    }

    /** Removes the Place and its pictures, files included; doors to it in other rooms go too. */
    async remove(storyId: number, placeId: number): Promise<PlacesView> {
        await this.storyManager.getStory(storyId);
        const place = await this.found(storyId, placeId);
        await this.stage.removePlace(place.id);
        // A door to a Place that is gone leads nowhere. Taking a door out never breaks a rule: its tiles become free, next to its free doorstep.
        for (const other of await this.stage.placesOf(storyId)) {
            if (other.room && other.room.doors.some((door) => door.toPlaceId === place.id)) {
                await this.stage.setPlaceRoom(other.id, { pieces: other.room.pieces, doors: other.room.doors.filter((door) => door.toPlaceId !== place.id) });
            }
        }
        await this.removeFiles(await this.stage.removePlacePictures(storyId, place.placeKey));
        return this.view(storyId);
    }

    /** Removes the pictures of a place met in play, by its key; a Place's key is left alone. */
    async removeMet(storyId: number, key: string): Promise<PlacesView> {
        await this.storyManager.getStory(storyId);
        const placeKey = stageKey(key);
        if (!(await this.stage.placesOf(storyId)).some((place) => place.placeKey === placeKey)) {
            await this.removeFiles(await this.stage.removePlacePictures(storyId, placeKey));
        }
        return this.view(storyId);
    }

    /**
     * Draws the Place in a light now, replacing any picture there: day from its name and looks with
     * the Story's Setting, evening and night as edits of the day picture. Its weather pictures in that
     * light go with the picture it replaces. Refused before any call where Places are drawn on Venice
     * and its pool is used up, with no day picture for another light, or while it draws. Drawn on a
     * host that costs nothing, a failure is the error: no paid host draws it instead (.scratch/living-stage/spec.md).
     */
    async draw(storyId: number, placeId: number, light: StageLight): Promise<PlacesView> {
        const story = await this.storyManager.getStory(storyId);
        const place = await this.found(storyId, placeId);
        const paid = await drawsOnVenice(this.gateway, 'place_picture', light === 'day' ? 0 : 1, await this.settings.get());
        if (paid && (await venicePoolUsedUp(this.gateway))) throw new OutOfCreditError('image');
        const day = light === 'day' ? null : await this.stage.readyPlace(storyId, place.placeKey, 'day');
        if (light !== 'day' && day === null) throw new NoDayPlacePictureError();
        const claim = await this.stage.claimPlaceDrawing(storyId, place.placeKey, light);
        if (claim === null) throw new PlaceBeingDrawnError();
        try {
            const result =
                day === null
                    ? await this.gateway.generateImage({ kind: 'place_picture', prompt: placePrompt(story.setting, described(place), 'day'), servedFor: { storyId } })
                    : await this.gateway.generateImage({
                          kind: 'place_picture',
                          prompt: relightPrompt(light),
                          referenceImages: [await this.imageStore.read(day)],
                          servedFor: { storyId },
                      });
            const ext = ImageStoreService.extensionFor(result.image.mimeType) ?? 'jpg';
            const imagePath = `stage/story-${storyId}/place-${randomBytes(6).toString('hex')}.${ext}`;
            await this.imageStore.write(imagePath, result.image.bytes);
            const { kept, dropped } = await this.stage.finishPlace(claim.id, imagePath);
            await this.removeFiles([...(claim.replaces ? [claim.replaces] : []), ...(kept ? dropped : [imagePath])]);
            this.logger.log(`Story ${storyId}: drew the Place "${place.placeKey}" (${light}) ahead`);
        } catch (error) {
            await this.stage.undoPlaceDrawing(claim.id, claim.replaces);
            throw error;
        }
        return this.view(storyId);
    }

    /**
     * Stores an uploaded picture as the Place in a light, replacing any there. Any light can be
     * uploaded, with or without a day picture; the type is read from the bytes. The weather pictures
     * in that light go with the one it replaces. Refused while that light is being drawn.
     */
    async upload(storyId: number, placeId: number, light: StageLight, bytes: Buffer): Promise<PlacesView> {
        await this.storyManager.getStory(storyId);
        const place = await this.found(storyId, placeId);
        const mimeType = ImageStoreService.sniffMimeType(bytes);
        if (!mimeType) throw new UnsupportedImageError();
        const claim = await this.stage.claimPlaceDrawing(storyId, place.placeKey, light);
        if (claim === null) throw new PlaceBeingDrawnError();
        const imagePath = `stage/story-${storyId}/place-${randomBytes(6).toString('hex')}.${ImageStoreService.extensionFor(mimeType)!}`;
        let finished: { kept: boolean; dropped: string[] };
        try {
            await this.imageStore.write(imagePath, bytes);
            finished = await this.stage.finishPlace(claim.id, imagePath);
        } catch (error) {
            await this.stage.undoPlaceDrawing(claim.id, claim.replaces);
            await this.removeFiles([imagePath]);
            throw error;
        }
        await this.removeFiles([...(claim.replaces ? [claim.replaces] : []), ...(finished.kept ? finished.dropped : [imagePath])]);
        this.logger.log(`Story ${storyId}: took an uploaded picture of the Place "${place.placeKey}" (${light})`);
        return this.view(storyId);
    }

    private async found(storyId: number, placeId: number): Promise<StoryPlaceEntity> {
        const place = await this.stage.placeOf(storyId, placeId);
        if (!place) throw new PlaceNotFoundError();
        return place;
    }

    private checked(places: StoryPlaceEntity[], rawName: string, rawLooks: string, self: number | null): { name: string; placeKey: string; looks: string } {
        const name = rawName.replace(/\s+/g, ' ').trim();
        const looks = rawLooks.trim();
        if (name === '') throw new InvalidPlaceError('A Place needs a name.');
        if (name.length > PLACE_NAME_MAX) throw new InvalidPlaceError(`A Place's name is at most ${PLACE_NAME_MAX} characters.`);
        if (looks.length > PLACE_LOOKS_MAX) throw new InvalidPlaceError(`How a Place looks is at most ${PLACE_LOOKS_MAX} characters.`);
        const placeKey = stageKey(name);
        if (places.some((other) => other.id !== self && other.placeKey === placeKey)) throw new InvalidPlaceError(`The Story has a Place called "${name}" already.`);
        return { name, placeKey, looks };
    }

    private async view(storyId: number): Promise<PlacesView> {
        const places = await this.stage.placesOf(storyId);
        const [pictures, painted] = await Promise.all([this.stage.picturesOf(storyId), this.stage.paintedMapOf(storyId)]);
        const byKey = new Map<string, PlacePictureEntity[]>();
        for (const picture of pictures) byKey.set(picture.placeKey, [...(byKey.get(picture.placeKey) ?? []), picture]);
        const named = new Set(places.map((place) => place.placeKey));
        return {
            places: places.map((place) => ({
                id: place.id,
                name: place.name,
                looks: place.looks,
                x: place.x,
                y: place.y,
                floor: place.floor,
                insideId: place.insideId,
                hiddenUntilVisited: place.hiddenUntilVisited,
                pictures: inLights(byKey.get(place.placeKey) ?? []),
            })),
            met: [...byKey.entries()]
                .filter(([key, rows]) => !named.has(key) && rows.some((row) => row.status === 'ready'))
                .map(([key, rows]) => ({ key, pictures: inLights(rows) })),
            ...worldMapOf(painted, places),
        };
    }

    private async removeFiles(files: string[]): Promise<void> {
        for (const file of files) {
            await this.imageStore.remove(file).catch((error: unknown) => this.logger.warn(`Could not remove ${file}: ${error instanceof Error ? error.message : String(error)}`));
        }
    }
}

/** The Story's painted World Map with the Places it has now; nothing for a Story without one. */
function worldMapOf(painted: StoryPaintedMapEntity | null, places: StoryPlaceEntity[]): { worldMap?: WorldMapView } {
    const map = paintedMapOf(painted?.key ?? null);
    if (!map || !painted) return {};
    const { key, width, height, chimneys } = map;
    const spots = map.spots.flatMap(({ key: spot, place: _, ...look }) => (places.some((place) => place.id === painted.places[spot]) ? [{ placeId: painted.places[spot], ...look }] : []));
    return { worldMap: { key, width, height, chimneys, places: spots } };
}

/** What the picture is drawn from: the name, and how it looks when the author said. */
function described(place: StoryPlaceEntity): string {
    return place.looks.trim() === '' ? place.name : `${place.name}: ${place.looks.trim()}`;
}

function inLights(rows: PlacePictureEntity[]): PlacePictures {
    const pictures: PlacePictures = { day: null, evening: null, night: null };
    for (const light of LIGHTS) {
        const row = rows.find((one) => one.light === light);
        if (row) pictures[light] = { status: row.status, imagePath: row.imagePath };
    }
    return pictures;
}
