import { Injectable } from '@nestjs/common';

import { NobodyCanStandThereError, PlaceNotOpenError } from '../../errors/chat.errors.js';
import { CharacterNotFoundError, PaintedRoomNotFoundError, PlaceNotFoundError } from '../../errors/story.errors.js';
import type { TimeOfDay } from '../../model/chat/entities/chat.entity.js';
import { RoomModelService } from '../../model/room/room.service.js';
import type { RoomSpot, RoomState } from '../../model/room/room.service.js';
import { paintedRoomOf } from '../../model/stage/painted/index.js';
import { canStand, nearestGround } from '../../model/stage/painted/painted-room.js';
import type { PaintedRoom } from '../../model/stage/painted/painted-room.js';
import { placeKey } from '../../model/stage/room-layout.js';
import type { PlaceRoom } from '../../model/stage/room-layout.js';
import type { PlaceFloor, StoryPlaceEntity } from '../../model/stage/stage.entities.js';
import { StageModelService } from '../../model/stage/stage.service.js';
import { ChatManagerService } from '../chat/chat.service.js';

export interface RoomPlaceOpenView {
    id: number;
    open: boolean;
}

/** Which of the Story's Places a Chat may enter the room of. */
export interface ChatRoomsView {
    currentPlaceId: number | null;
    places: RoomPlaceOpenView[];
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
 * too. Only reads the Chat; where people stand in a room is a view and changes nothing in play.
 */
@Injectable()
export class RoomManagerService {
    constructor(
        private readonly chats: ChatManagerService,
        private readonly stage: StageModelService,
        private readonly rooms: RoomModelService,
    ) {}

    async list(storyId: number, chatId: number): Promise<ChatRoomsView> {
        const { places, open, current } = await this.openPlaces(storyId, chatId);
        return { currentPlaceId: current?.id ?? null, places: places.map((place) => ({ id: place.id, open: open.has(place.id) })) };
    }

    /** 404 for a Chat or Place not in this Story (the Account's), then 403 for a Place not open. */
    async get(storyId: number, chatId: number, placeId: number): Promise<ChatRoomView> {
        return this.view(chatId, await this.openPlace(storyId, chatId, placeId));
    }

    /** A painted Room's own data, the same for every Story: its ground, things, doors, things to use and townspeople. */
    painted(key: string): PaintedRoom {
        const room = paintedRoomOf(key);
        if (!room) throw new PaintedRoomNotFoundError();
        return room;
    }

    /** Whether that Place of the Story has a painted Room; false for one that is not there. */
    async isPainted(storyId: number, placeId: number): Promise<boolean> {
        return paintedRoomOf((await this.stage.placeOf(storyId, placeId))?.paintedRoom ?? null) !== null;
    }

    /**
     * Saves where the owner and Characters stand in an open Place's room; `owner` undefined keeps
     * the owner's spot, null clears it. A Character outside the Story is CharacterNotFoundError; a
     * spot of a painted Room where nobody can stand is NobodyCanStandThereError. The caller keeps a
     * grid Room's spots on the grid.
     */
    async setState(storyId: number, chatId: number, placeId: number, owner: RoomSpot | null | undefined, characters: RoomState['characters']): Promise<ChatRoomView> {
        const found = await this.openPlace(storyId, chatId, placeId);
        const ids = new Set(found.cast.map((character) => character.id));
        if (characters.some((spot) => !ids.has(spot.characterId))) throw new CharacterNotFoundError();
        const painted = paintedRoomOf(found.place.paintedRoom);
        if (painted && [...(owner ? [owner] : []), ...characters].some((spot) => !canStand(painted, spot))) throw new NobodyCanStandThereError();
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
        const [places, visited] = await Promise.all([this.stage.placesOf(storyId), this.rooms.visitedPlaceIds(chatId)]);
        const byKey = new Map(places.map((place) => [place.placeKey, place]));
        const current = where.place === null ? null : (byKey.get(placeKey(where.place)) ?? null);
        const open = new Set(visited);
        for (const name of where.placesNamed) {
            const place = byKey.get(placeKey(name));
            if (place) open.add(place.id);
        }
        return { places, open, current, here: where.here, cast: where.cast, timeOfDay: where.timeOfDay };
    }

    private async view(chatId: number, found: Awaited<ReturnType<RoomManagerService['openPlace']>>): Promise<ChatRoomView> {
        const { place, current, here } = found;
        const state = await this.rooms.stateOf(chatId, place.id);
        const painted = paintedRoomOf(place.paintedRoom);
        // A spot saved before the painted Room's ground changed may be inside something now: the nearest ground then.
        const kept = (spot: RoomSpot | null | undefined) => (spot && painted ? nearestGround(painted, spot) : (spot ?? null));
        const spots = new Map(state.characters.map((spot) => [spot.characterId, kept(spot)]));
        return {
            place: { id: place.id, name: place.name, floor: place.floor, x: place.x, y: place.y },
            room: place.room,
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

/** Each door with the Story's Place of its name, never the Place the door is in; a door with none is painted wall. */
function doorsIn(painted: PaintedRoom, { place, places, open }: { place: StoryPlaceEntity; places: StoryPlaceEntity[]; open: Set<number> }): PaintedDoorView[] {
    return painted.doors.map((door) => {
        const to = places.find((one) => one.placeKey === placeKey(door.place) && one.id !== place.id);
        return { key: door.key, toPlaceId: to?.id ?? null, open: to !== undefined && open.has(to.id) };
    });
}
