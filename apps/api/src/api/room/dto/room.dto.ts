import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsInt, IsObject, IsOptional, Max, Min, ValidateBy, ValidateIf, ValidateNested } from 'class-validator';

import type { PlaceRoomView } from '../../../manager/place/place.service.js';
import type { ChatRoomsView, ChatRoomView, RoomCharacterView, RoomPlaceOpenView, RoomPlaceView } from '../../../manager/room/room.service.js';
import { PAINTED_ROOM_KEYS } from '../../../model/stage/painted/index.js';
import { PAINTED_SPOT_MAX } from '../../../model/stage/painted/painted-room.js';
import type { PlaceRoom, RoomDoor, RoomPiece } from '../../../model/stage/room-layout.js';
import { ROOM_COLS, ROOM_MAX_DOORS, ROOM_MAX_PIECES, ROOM_PIECE_NAMES, ROOM_ROWS } from '../../../model/stage/room-layout.js';
import { PLACE_FLOORS } from '../../../model/stage/stage.entities.js';
import type { PlaceFloor } from '../../../model/stage/stage.entities.js';
import { PaintedRoomInChatDTO } from './painted-room.dto.js';

const LAST_COL = ROOM_COLS - 1;
const LAST_ROW = ROOM_ROWS - 1;

/** A column or row of a spot in any Room: whole or half, as far out as a painted Room may go. */
const IsHalfTile = () =>
    ValidateBy({
        name: 'isHalfTile',
        validator: {
            validate: (value: unknown) => typeof value === 'number' && Number.isInteger(value * 2) && Math.abs(value) <= PAINTED_SPOT_MAX,
            defaultMessage: () => `$property must be a whole or half tile from -${PAINTED_SPOT_MAX} to ${PAINTED_SPOT_MAX}`,
        },
    });
const SPOT = { minimum: -PAINTED_SPOT_MAX, maximum: PAINTED_SPOT_MAX, multipleOf: 0.5 };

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

    @ApiProperty({ type: RoomDTO, nullable: true, description: 'Null while the author has not laid one out, and for a painted Room.' })
    room: RoomDTO | null;

    @ApiPropertyOptional({ enum: PAINTED_ROOM_KEYS, description: 'The key of its painted Room; left out for a grid Room.' })
    paintedRoom?: string;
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

/** Whole tiles on a grid Room's 15 by 18, half tiles of the ground in a painted Room. */
export class RoomSpotDTO {
    @ApiProperty({ ...SPOT, description: `In a grid Room, a whole tile from 0 to ${LAST_COL}.` })
    @IsHalfTile()
    col: number;

    @ApiProperty({ ...SPOT, description: `In a grid Room, a whole tile from 0 to ${LAST_ROW}.` })
    @IsHalfTile()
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

/** What a grid Room refuses of a request's spots: any off its grid or between its tiles. */
export function offTheGrid(body: SetRoomStateRequestBodyDTO): string[] {
    const onGrid = (value: number, last: number) => Number.isInteger(value) && value >= 0 && value <= last;
    return [...(body.owner ? [body.owner] : []), ...(body.characters ?? [])]
        .filter(({ col, row }) => !onGrid(col, LAST_COL) || !onGrid(row, LAST_ROW))
        .map(({ col, row }) => `${col},${row} is not a tile of a grid Room`);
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

    @ApiPropertyOptional({ enum: ['painted'], description: 'Set for a painted Room; a grid Room answers without it.' })
    kind?: 'painted';

    @ApiPropertyOptional({ type: PaintedRoomInChatDTO, description: 'With `kind`; `room` is null then.' })
    painted?: PaintedRoomInChatDTO;
}
