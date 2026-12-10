import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsObject, IsOptional, Max, Min, ValidateIf, ValidateNested } from 'class-validator';

import type { PlaceRoomView } from '../../../manager/place/place.service.js';
import type { ChatRoomsView, ChatRoomView, RoomCharacterView, RoomPlaceOpenView, RoomPlaceView } from '../../../manager/room/room.service.js';
import type { PlaceRoom, RoomDoor, RoomPiece } from '../../../model/stage/room-layout.js';
import { ROOM_COLS, ROOM_MAX_DOORS, ROOM_MAX_PIECES, ROOM_PIECE_NAMES, ROOM_ROWS } from '../../../model/stage/room-layout.js';
import { PLACE_FLOORS } from '../../../model/stage/stage.entities.js';
import type { PlaceFloor } from '../../../model/stage/stage.entities.js';

const LAST_COL = ROOM_COLS - 1;
const LAST_ROW = ROOM_ROWS - 1;

/** One piece of the central set, at its top-left tile. */
export class RoomPieceDTO implements RoomPiece {
    @ApiProperty({ enum: ROOM_PIECE_NAMES, description: 'A piece of the central set.' })
    @IsIn(ROOM_PIECE_NAMES)
    piece: string;

    @ApiProperty({ minimum: 0, maximum: LAST_COL, description: 'Its top-left column.' })
    @IsInt()
    @Min(0)
    @Max(LAST_COL)
    col: number;

    @ApiProperty({ minimum: 0, maximum: LAST_ROW, description: 'Its top-left row.' })
    @IsInt()
    @Min(0)
    @Max(LAST_ROW)
    row: number;

    @ApiProperty({ minimum: 1, maximum: 4, description: "Tiles across; must be the piece's own size." })
    @IsInt()
    @Min(1)
    @Max(4)
    w: number;

    @ApiProperty({ minimum: 1, maximum: 4, description: "Tiles down; must be the piece's own size." })
    @IsInt()
    @Min(1)
    @Max(4)
    h: number;
}

/** A door on the room's edge: 2x1 on the top or bottom, 1x2 on the left or right, leading to another Place. */
export class RoomDoorDTO implements RoomDoor {
    @ApiProperty({ minimum: 0, maximum: LAST_COL })
    @IsInt()
    @Min(0)
    @Max(LAST_COL)
    col: number;

    @ApiProperty({ minimum: 0, maximum: LAST_ROW })
    @IsInt()
    @Min(0)
    @Max(LAST_ROW)
    row: number;

    @ApiProperty({ enum: [1, 2] })
    @IsIn([1, 2])
    w: number;

    @ApiProperty({ enum: [1, 2] })
    @IsIn([1, 2])
    h: number;

    @ApiProperty({ description: "The id of the Story's Place it leads to." })
    @IsInt()
    toPlaceId: number;
}

/** A Place's room: 15 columns by 18 rows. */
export class RoomDTO implements PlaceRoom {
    @ApiProperty({ type: [RoomPieceDTO], description: `At most ${ROOM_MAX_PIECES}.` })
    @IsArray()
    @ArrayMaxSize(ROOM_MAX_PIECES)
    @ValidateNested({ each: true })
    @Type(() => RoomPieceDTO)
    pieces: RoomPieceDTO[];

    @ApiProperty({ type: [RoomDoorDTO], description: `At most ${ROOM_MAX_DOORS}, one per linked Place.` })
    @IsArray()
    @ArrayMaxSize(ROOM_MAX_DOORS)
    @ValidateNested({ each: true })
    @Type(() => RoomDoorDTO)
    doors: RoomDoorDTO[];
}

export class SetPlaceRoomRequestBodyDTO {
    @ApiProperty({ type: RoomDTO, nullable: true, description: 'The room; null clears it (the Place opens a bare floor with no doors). The key is required.' })
    @ValidateIf((_, value) => value !== null)
    @IsObject()
    @ValidateNested()
    @Type(() => RoomDTO)
    room: RoomDTO | null;
}

export class PlaceRoomResponseBodyDTO implements PlaceRoomView {
    @ApiProperty()
    placeId: number;

    @ApiProperty({ type: RoomDTO, nullable: true, description: 'Null while the author has not laid one out.' })
    room: RoomDTO | null;
}

export class RoomPlaceOpenDTO implements RoomPlaceOpenView {
    @ApiProperty()
    id: number;

    @ApiProperty({ description: "True when the Chat is at this Place now or has been there: its room can be entered." })
    open: boolean;
}

export class ChatRoomsResponseBodyDTO implements ChatRoomsView {
    @ApiProperty({ type: Number, nullable: true, description: "The Story's Place the Chat is at now; null when it is at none of them." })
    currentPlaceId: number | null;

    @ApiProperty({ type: [RoomPlaceOpenDTO], description: "Every Place of the Story, in order." })
    places: RoomPlaceOpenDTO[];
}

export class RoomSpotDTO {
    @ApiProperty({ minimum: 0, maximum: LAST_COL })
    @IsInt()
    @Min(0)
    @Max(LAST_COL)
    col: number;

    @ApiProperty({ minimum: 0, maximum: LAST_ROW })
    @IsInt()
    @Min(0)
    @Max(LAST_ROW)
    row: number;
}

export class RoomCharacterSpotDTO extends RoomSpotDTO {
    @ApiProperty()
    @IsInt()
    characterId: number;
}

export class SetRoomStateRequestBodyDTO {
    @ApiPropertyOptional({ type: RoomSpotDTO, nullable: true, description: "Where the owner stands; left out keeps it, null clears it." })
    @IsOptional()
    @IsObject()
    @ValidateNested()
    @Type(() => RoomSpotDTO)
    owner?: RoomSpotDTO | null;

    @ApiPropertyOptional({ type: [RoomCharacterSpotDTO], description: 'Characters to place, each once; unlisted ones keep their spot.' })
    @IsOptional()
    @IsArray()
    @ArrayMaxSize(ROOM_MAX_PIECES)
    @ArrayUnique((spot: RoomCharacterSpotDTO) => spot?.characterId)
    @ValidateNested({ each: true })
    @Type(() => RoomCharacterSpotDTO)
    characters?: RoomCharacterSpotDTO[];
}

export class RoomPlaceDTO implements RoomPlaceView {
    @ApiProperty()
    id: number;

    @ApiProperty()
    name: string;

    @ApiProperty({ enum: PLACE_FLOORS, nullable: true })
    floor: PlaceFloor | null;

    @ApiProperty({ type: Number, nullable: true })
    x: number | null;

    @ApiProperty({ type: Number, nullable: true })
    y: number | null;
}

export class RoomCharacterDTO implements RoomCharacterView {
    @ApiProperty()
    characterId: number;

    @ApiProperty()
    name: string;

    @ApiProperty({ type: Number, nullable: true, description: 'Where they last stood here; null (with row) until placed.' })
    col: number | null;

    @ApiProperty({ type: Number, nullable: true })
    row: number | null;
}

export class ChatRoomResponseBodyDTO implements ChatRoomView {
    @ApiProperty({ type: RoomPlaceDTO })
    place: RoomPlaceDTO;

    @ApiProperty({ type: RoomDTO, nullable: true, description: 'Null: a bare floor with no doors.' })
    room: RoomDTO | null;

    @ApiProperty({ type: Number, nullable: true, description: "The Story's Place the Chat is at now." })
    currentPlaceId: number | null;

    @ApiProperty({ type: RoomSpotDTO, nullable: true, description: 'Where the owner last stood here; null until they have.' })
    owner: RoomSpotDTO | null;

    @ApiProperty({
        type: [RoomCharacterDTO],
        description: "Who is here: when this Place is the Chat's Place now, the Characters on the Map's here-list (met, when the Story hides unmet ones, and not sitting out), with their last spots; else empty.",
    })
    characters: RoomCharacterDTO[];
}
