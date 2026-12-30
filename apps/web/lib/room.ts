import { apiFetch, jsonWrite } from './api';
import { PlaceFloor } from './places';
import { PaintedRoomInChat } from './painted-room';
import { Dir, RoomPiece, Tile } from './room-walk';

// The Room's data (brief 2026-12-11-story-map-step-2b and its open-places amendment). The API shapes are in apps/api/src/api/room/dto.

export interface RoomDoorData extends Tile {
    w: number;
    h: number;
    toPlaceId: number;
}

/** A Place's layout as the author wrote it. */
export interface RoomData {
    pieces: RoomPiece[];
    doors: RoomDoorData[];
}

export interface RoomCharacterData {
    characterId: number;
    name: string;
    /** Null until a spot is saved; the screen rolls one. */
    col: number | null;
    row: number | null;
}

/** GET /stories/:id/chats/:chatId/rooms/:placeId */
export interface RoomView {
    place: { id: number; name: string; floor: PlaceFloor | null; x: number | null; y: number | null };
    room: RoomData | null;
    currentPlaceId: number | null;
    owner: Tile | null;
    characters: RoomCharacterData[];
    /** Only a painted Room's answer has these two (CONTEXT.md, "Painted Room"). */
    kind?: 'painted';
    painted?: PaintedRoomInChat;
}

/** GET /stories/:id/chats/:chatId/rooms: which Places this Chat can enter. */
export interface RoomsList {
    currentPlaceId: number | null;
    places: Array<{ id: number; open: boolean }>;
}

/** The answer for a Place the Chat has not been at. */
export const ROOM_NOT_OPEN = '403.004.143';

export const roomsPath = (storyId: number | string, chatId: number | string) => `/stories/${storyId}/chats/${chatId}/rooms`;
export const roomPath = (storyId: number | string, chatId: number | string, placeId: number | string) => `${roomsPath(storyId, chatId)}/${placeId}`;

/** The page of a Room; `from` is the Place the owner walked in from, through a door. */
export const roomHref = (storyId: number | string, chatId: number | string, placeId: number | string, from?: number | null) =>
    `/stories/${storyId}/chats/${chatId}/map/room/${placeId}${from ? `?from=${from}` : ''}`;

export const mapHref = (storyId: number | string, chatId: number | string) => `/stories/${storyId}/map?chat=${chatId}`;

export interface RoomStateWrite {
    owner?: Tile | null;
    characters?: Array<{ characterId: number } & Tile>;
}

/** Remembers where the owner and the Characters stand. It never touches the Chat's Place, memory or Turns. */
export function saveRoomState(storyId: number | string, chatId: number | string, placeId: number | string, state: RoomStateWrite, keepalive = false): Promise<RoomView> {
    return apiFetch<RoomView>(`${roomPath(storyId, chatId, placeId)}/state`, { ...jsonWrite('PUT', state), keepalive });
}

export const DIR_LABEL: Record<Dir, string> = { up: 'Walk up', down: 'Walk down', left: 'Walk left', right: 'Walk right' };
