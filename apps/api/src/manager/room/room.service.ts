import { Injectable } from '@nestjs/common';

import { NobodyCanStandThereError, PlaceNotOpenError } from '../../errors/chat.errors.js';
import { CharacterNotFoundError, PaintedRoomNotFoundError, PlaceNotFoundError } from '../../errors/story.errors.js';
import type { TimeOfDay } from '../../model/chat/entities/chat.entity.js';
import { RoomModelService } from '../../model/room/room.service.js';
import type { RoomSpot, RoomState } from '../../model/room/room.service.js';
import { paintedRoomOf } from '../../model/stage/painted/index.js';
import { canStand, nearestGround, openlyTold } from '../../model/stage/painted/painted-room.js';
import type { PaintedDoor, PaintedRoom } from '../../model/stage/painted/painted-room.js';
import { placeKey } from '../../model/stage/room-layout.js';
import type { PlaceRoom } from '../../model/stage/room-layout.js';
import type { PlaceFloor, StoryPlaceEntity } from '../../model/stage/stage.entities.js';
import { StageModelService } from '../../model/stage/stage.service.js';
import { ChatManagerService } from '../chat/chat.service.js';
import { PlaceManagerService } from '../place/place.service.js';
import type { MetPlaceView, PlaceView, WorldMapView } from '../place/place.service.js';

export interface RoomPlaceOpenView {
    id: number;
    open: boolean;
}

/** Which of the Story's Places a Chat may enter the room of. */
export interface ChatRoomsView {
    currentPlaceId: number | null;
    places: RoomPlaceOpenView[];
}

/** A Place as a Chat is told of it: whether it was hidden is the author's to know. */
export type ChatPlaceView = Omit<PlaceView, 'hiddenUntilVisited'>;

/** The Story's Places a Chat is told of, and the places of its own it met in play. */
export interface ChatPlacesView {
    places: ChatPlaceView[];
    met: MetPlaceView[];
    /** Only what the Chat is told of; left out for a Story without a painted World Map. */
    worldMap?: WorldMapView;
}

export interface RoomPlaceView {
    id: number;
    name: string;
    floor: PlaceFloor | null;
    x: number | null;
    y: number | null;
}

export interface RoomCharacterView {
    characterId: number;
    name: string;
    col: number | null;
    row: number | null;
}

/** A door of a painted Room, tied to this Story: the Place of that name, or none. */
export interface PaintedDoorView {
    key: string;
    toPlaceId: number | null;
    open: boolean;
    /** All of the door, for one that is not in the Room's own data; only once it is open. */
    door?: Omit<PaintedDoor, 'hidden'>;
}

/** What a painted Room's answer has that a grid Room's does not. */
export interface PaintedRoomInChatView {
    key: string;
    timeOfDay: TimeOfDay | null;
    doors: PaintedDoorView[];
}

export interface ChatRoomView {
    place: RoomPlaceView;
    room: PlaceRoom | null;
    currentPlaceId: number | null;
    owner: RoomSpot | null;
    characters: RoomCharacterView[];
    /** Only for a painted Room (.scratch/painted-rooms/spec.md); a grid Room's answer has neither. */
    kind?: 'painted';
    painted?: PaintedRoomInChatView;
}

/**
 * Rooms of Places in a Chat (Map step 2b, brief section 11). A Place is open to a Chat when it is
 * the Chat's Place now or the Chat has been there: a visit is recorded when the Judge sets the
 * Chat's Place to one of the Story's Places (ledger), and the Places the Chat's records name count
 * too. A bigger Place opens with any Place inside it. A Place hidden until visited is not there at all
 * for a Chat it is not open to, nor is what lies inside it. Only reads the Chat; where people stand in a room is a view and changes nothing in play.
 */
@Injectable()
export class RoomManagerService {
    constructor(
        private readonly chats: ChatManagerService,
        private readonly stage: StageModelService,
        private readonly rooms: RoomModelService,
        private readonly authored: PlaceManagerService,
    ) {}

    async list(storyId: number, chatId: number): Promise<ChatRoomsView> {
        const { places, open, current } = await this.openPlaces(storyId, chatId);
        return { currentPlaceId: current?.id ?? null, places: places.map((place) => ({ id: place.id, open: open.has(place.id) })) };
    }

    /** What the World Map shows a Chat (.scratch/world-map/spec.md): the author's list, less what is hidden from it and what other Chats met. */
    async places(storyId: number, chatId: number): Promise<ChatPlacesView> {
        const { places, named } = await this.openPlaces(storyId, chatId);
        const told = new Set(places.map((place) => place.id));
        const all = await this.authored.list(storyId);
        return {
            places: all.places.filter((place) => told.has(place.id)).map(({ hiddenUntilVisited: _, ...place }) => place),
            met: all.met.filter((place) => named.has(place.key)),
            ...(all.worldMap ? { worldMap: { ...all.worldMap, places: all.worldMap.places.filter((spot) => told.has(spot.placeId)) } } : {}),
        };
    }

    /** 404 for a Chat or Place not in this Story (the Account's) or hidden from the Chat, then 403 for a Place not open. */
    async get(storyId: number, chatId: number, placeId: number): Promise<ChatRoomView> {
        return this.view(chatId, await this.openPlace(storyId, chatId, placeId));
    }

    /** A painted Room's own data, the same for every Story: its ground, things, doors but the hidden ones, things to use and townspeople. */
    painted(key: string): PaintedRoom {
        const room = paintedRoomOf(key);
        if (!room) throw new PaintedRoomNotFoundError();
        return openlyTold(room);
    }

    /** Whether that Place of the Story has a painted Room; false for one that is not there, or hidden from the Chat. */
    async isPainted(storyId: number, chatId: number, placeId: number): Promise<boolean> {
        if (paintedRoomOf((await this.stage.placeOf(storyId, placeId))?.paintedRoom ?? null) === null) return false;
        return (await this.openPlaces(storyId, chatId)).places.some((place) => place.id === placeId);
    }

    /**
     * Saves where the owner and Characters stand in an open Place's room; `owner` undefined keeps
     * the owner's spot, null clears it. A Character outside the Story is CharacterNotFoundError; a
     * spot of a painted Room where nobody can stand is NobodyCanStandThereError. The caller keeps a
     * grid Room's spots on the grid.
     */
    async setState(storyId: number, chatId: number, placeId: number, owner: RoomSpot | null | undefined, characters: RoomState['characters']): Promise<ChatRoomView> {
        const found = await this.openPlace(storyId, chatId, placeId);
        const names = new Map(found.cast.map((character) => [character.id, character.name]));
        if (characters.some((spot) => !names.has(spot.characterId))) throw new CharacterNotFoundError();
        const painted = paintedRoomOf(found.place.paintedRoom);
        // Behind a closed counter stands only whose it is.
        if (painted && ((owner && !canStand(painted, owner)) || characters.some((spot) => !canStand(painted, spot, names.get(spot.characterId))))) throw new NobodyCanStandThereError();
        await this.rooms.saveState(chatId, found.place.id, owner, characters);
        return this.view(chatId, found);
    }

    private async openPlace(storyId: number, chatId: number, placeId: number) {
        const found = await this.openPlaces(storyId, chatId);
        const place = found.places.find((one) => one.id === placeId);
        if (!place) throw new PlaceNotFoundError();
        if (!found.open.has(place.id)) throw new PlaceNotOpenError();
        return { ...found, place };
    }

    private async openPlaces(storyId: number, chatId: number) {
        const where = await this.chats.whereabouts(storyId, chatId);
        const [all, visited] = await Promise.all([this.stage.placesOf(storyId), this.rooms.visitedPlaceIds(chatId)]);
        const byKey = new Map(all.map((place) => [place.placeKey, place]));
        const current = where.place === null ? null : (byKey.get(placeKey(where.place)) ?? null);
        const open = new Set(visited);
        const named = new Set(where.placesNamed.map(placeKey));
        for (const key of named) {
            const place = byKey.get(key);
            if (place) open.add(place.id);
        }
        // Whoever has been inside has been at the bigger Place too, so nobody is locked out of the way to their own scene.
        for (const place of all) if (place.insideId !== null && open.has(place.id)) open.add(place.insideId);
        const shut = new Set(all.filter((place) => place.hiddenUntilVisited && !open.has(place.id)).map((place) => place.id));
        const places = all.filter((place) => !shut.has(place.id) && (place.insideId === null || !shut.has(place.insideId)));
        return { places, named, open, current, here: where.here, cast: where.cast, timeOfDay: where.timeOfDay };
    }

    private async view(chatId: number, found: Awaited<ReturnType<RoomManagerService['openPlace']>>): Promise<ChatRoomView> {
        const { place, places, current, here } = found;
        const told = new Set(places.map((one) => one.id));
        const state = await this.rooms.stateOf(chatId, place.id);
        const painted = paintedRoomOf(place.paintedRoom);
        // A spot saved before the painted Room's ground changed may be inside something now: the nearest ground then.
        const kept = (spot: RoomSpot | null | undefined, name?: string) => (spot && painted ? nearestGround(painted, spot, name) : (spot ?? null));
        const names = new Map(here.map((character) => [character.id, character.name]));
        const spots = new Map(state.characters.map((spot) => [spot.characterId, kept(spot, names.get(spot.characterId))]));
        return {
            place: { id: place.id, name: place.name, floor: place.floor, x: place.x, y: place.y },
            room: place.room && { ...place.room, doors: place.room.doors.filter((door) => told.has(door.toPlaceId)) },
            currentPlaceId: current?.id ?? null,
            owner: kept(state.owner),
            characters:
                current?.id === place.id
                    ? here.map((character) => ({
                          characterId: character.id,
                          name: character.name,
                          col: spots.get(character.id)?.col ?? null,
                          row: spots.get(character.id)?.row ?? null,
                      }))
                    : [],
            ...(painted ? { kind: 'painted' as const, painted: { key: painted.key, timeOfDay: found.timeOfDay, doors: doorsIn(painted, found) } } : {}),
        };
    }
}

/**
 * Each door with the Story's Place of its name, never the Place the door is in; a door with none is painted wall, and
 * so is one to a Place hidden from the Chat. A hidden door is left out until it is open, and then comes whole.
 */
function doorsIn(painted: PaintedRoom, { place, places, open }: { place: StoryPlaceEntity; places: StoryPlaceEntity[]; open: Set<number> }): PaintedDoorView[] {
    return painted.doors.flatMap(({ hidden, ...door }) => {
        const to = places.find((one) => one.placeKey === placeKey(door.place) && one.id !== place.id);
        const isOpen = to !== undefined && open.has(to.id);
        if (hidden && !isOpen) return [];
        return [{ key: door.key, toPlaceId: to?.id ?? null, open: isOpen, ...(hidden ? { door } : {}) }];
    });
}
