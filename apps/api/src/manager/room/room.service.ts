import { Injectable } from '@nestjs/common';

import { PlaceNotOpenError } from '../../errors/chat.errors.js';
import { CharacterNotFoundError, PlaceNotFoundError } from '../../errors/story.errors.js';
import { RoomModelService } from '../../model/room/room.service.js';
import type { RoomSpot, RoomState } from '../../model/room/room.service.js';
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

export interface ChatRoomView {
    place: RoomPlaceView;
    room: PlaceRoom | null;
    currentPlaceId: number | null;
    owner: RoomSpot | null;
    characters: RoomCharacterView[];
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
        const { place, current, here } = await this.openPlace(storyId, chatId, placeId);
        return this.view(chatId, place, current, here);
    }

    /**
     * Saves where the owner and Characters stand in an open Place's room; `owner` undefined keeps
     * the owner's spot, null clears it. A Character outside the Story is CharacterNotFoundError.
     */
    async setState(storyId: number, chatId: number, placeId: number, owner: RoomSpot | null | undefined, characters: RoomState['characters']): Promise<ChatRoomView> {
        const { place, current, here, cast } = await this.openPlace(storyId, chatId, placeId);
        const ids = new Set(cast.map((character) => character.id));
        if (characters.some((spot) => !ids.has(spot.characterId))) throw new CharacterNotFoundError();
        await this.rooms.saveState(chatId, place.id, owner, characters);
        return this.view(chatId, place, current, here);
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
        return { places, open, current, here: where.here, cast: where.cast };
    }

    private async view(chatId: number, place: StoryPlaceEntity, current: StoryPlaceEntity | null, here: { id: number; name: string }[]): Promise<ChatRoomView> {
        const state = await this.rooms.stateOf(chatId, place.id);
        const spots = new Map(state.characters.map((spot) => [spot.characterId, spot]));
        return {
            place: { id: place.id, name: place.name, floor: place.floor, x: place.x, y: place.y },
            room: place.room,
            currentPlaceId: current?.id ?? null,
            owner: state.owner,
            characters:
                current?.id === place.id
                    ? here.map((character) => ({
                          characterId: character.id,
                          name: character.name,
                          col: spots.get(character.id)?.col ?? null,
                          row: spots.get(character.id)?.row ?? null,
                      }))
                    : [],
        };
    }
}
