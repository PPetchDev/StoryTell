import { ApiExtraModels, ApiProperty, ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import { IsString, MaxLength, ValidateIf } from 'class-validator';

import type { PaintedDoorView, PaintedRoomInChatView } from '../../../manager/room/room.service.js';
import { TIMES_OF_DAY } from '../../../model/chat/entities/chat.entity.js';
import type { TimeOfDay } from '../../../model/chat/entities/chat.entity.js';
import { PAINTED_ROOM_KEYS } from '../../../model/stage/painted/index.js';
import { PAINTED_FACES } from '../../../model/stage/painted/painted-room.js';
import type {
    PaintedArt,
    PaintedDoor,
    PaintedFace,
    PaintedGround,
    PaintedPerson,
    PaintedRoom,
    PaintedRound,
    PaintedRounds,
    PaintedSeconds,
    PaintedSpot,
    PaintedStand,
    PaintedStop,
    PaintedThing,
    PaintedTownspeople,
    PaintedUse,
    PaintedWalker,
} from '../../../model/stage/painted/painted-room.js';

export class SetPaintedRoomRequestBodyDTO {
    @ApiProperty({ type: String, nullable: true, enum: PAINTED_ROOM_KEYS, description: 'The painted Room; null makes it a grid Room again. The key is required.' })
    @ValidateIf((_, value) => value !== null)
    @IsString()
    @MaxLength(100)
    key: string | null;
}

export class PaintedDoorInChatDTO implements PaintedDoorView {
    @ApiProperty({ description: "The door's key in the painted Room's data." })
    key: string;

    @ApiProperty({ type: Number, nullable: true, description: "The Story's Place of the door's name; null when the Story has none: then it is no door, only painted wall." })
    toPlaceId: number | null;

    @ApiProperty({ description: 'True when that Place is open to this Chat, as in the list of rooms.' })
    open: boolean;
}

export class PaintedRoomInChatDTO implements PaintedRoomInChatView {
    @ApiProperty({ enum: PAINTED_ROOM_KEYS, description: 'Its data is at GET /api/painted-rooms/:key.' })
    key: string;

    @ApiProperty({ enum: TIMES_OF_DAY, nullable: true, description: "The Chat's Time of day; null until the story makes one clear." })
    timeOfDay: TimeOfDay | null;

    @ApiProperty({ type: [PaintedDoorInChatDTO], description: "Every door of the painted Room, in its data's order." })
    doors: PaintedDoorInChatDTO[];
}

export class PaintedSpotDTO implements PaintedSpot {
    @ApiProperty()
    col: number;

    @ApiProperty()
    row: number;
}

export class PaintedStandDTO extends PaintedSpotDTO implements PaintedStand {
    @ApiProperty({ enum: PAINTED_FACES, description: "On the screen: along a column is 'se' or 'nw', along a row 'sw' or 'ne', straight down 's'." })
    face: PaintedFace;
}

export class PaintedArtDTO implements PaintedArt {
    @ApiProperty({ description: "The background's own px across." })
    width: number;

    @ApiProperty()
    height: number;

    @ApiProperty({ description: 'Its px to one px of the drawing, where a tile is 48 x 24.' })
    scale: number;

    @ApiProperty({ description: 'Where its left edge lies in the drawing: x = (col - row) * 24.' })
    left: number;

    @ApiProperty({ description: 'Where its top edge lies in the drawing: y = (col + row) * 12.' })
    top: number;
}

export class PaintedGroundDTO implements PaintedGround {
    @ApiProperty()
    fromCol: number;

    @ApiProperty()
    fromRow: number;

    @ApiProperty({ description: 'Tiles between two characters or two strings: 0.5.' })
    step: number;

    @ApiProperty({ type: [String], description: "A string a row, a character a column: '1' where feet may stand. A spot is saved only on one of these." })
    rows: string[];

    @ApiProperty({ type: [String], description: "The same half tiles: '1' in the shadow of a house." })
    shade: string[];
}

/** Px of the drawing. */
export class PaintedLightDTO {
    @ApiProperty()
    x: number;

    @ApiProperty()
    y: number;
}

export class PaintedThingDTO extends PaintedSpotDTO implements PaintedThing {
    @ApiProperty({ description: "Its picture's name." })
    picture: string;

    @ApiProperty({ description: 'Its footprint in tiles, around col, row.' })
    w: number;

    @ApiProperty()
    h: number;

    @ApiPropertyOptional()
    mirrored?: boolean;

    @ApiPropertyOptional()
    tall?: boolean;

    @ApiPropertyOptional({ type: [PaintedLightDTO], description: 'Lamps on it, px of the drawing right of and up from its foot.' })
    lights?: PaintedLightDTO[];

    @ApiPropertyOptional({ description: 'The key of the thing to use it is.' })
    use?: string;
}

export class PaintedDoorDTO extends PaintedSpotDTO implements PaintedDoor {
    @ApiProperty()
    key: string;

    @ApiProperty({ description: 'The Place it leads to, as the Story names it.' })
    place: string;

    @ApiProperty()
    label: string;

    @ApiProperty({ type: String, nullable: true, description: 'Said when the Place is not open to the Chat.' })
    closedLine: string | null;

    @ApiProperty({ description: 'From how many tiles away it can be used.' })
    reach: number;

    @ApiProperty()
    tapHeight: number;

    @ApiProperty({ type: PaintedStandDTO, description: 'Where the owner stands after coming back through it.' })
    step: PaintedStandDTO;
}

export class PaintedUseDTO extends PaintedSpotDTO implements PaintedUse {
    @ApiProperty()
    key: string;

    @ApiProperty()
    name: string;

    @ApiProperty()
    label: string;

    @ApiProperty()
    line: string;

    @ApiProperty()
    reach: number;

    @ApiProperty()
    labelHeight: number;

    @ApiPropertyOptional({ description: 'Set for a shop door in the painted wall, which no loose thing marks.' })
    tapHeight?: number;

    @ApiPropertyOptional({ description: 'Said from the second time on; {n} is how many times.' })
    againLine?: string;

    @ApiPropertyOptional({ enum: ['splash', 'hearts'] })
    effect?: 'splash' | 'hearts';

    @ApiPropertyOptional({ enum: ['rose'] })
    gives?: 'rose';
}

export class PaintedPersonDTO implements PaintedPerson {
    @ApiProperty()
    key: string;

    @ApiProperty()
    name: string;

    @ApiProperty({ description: 'The name inside a sentence: "Talk to a courier".' })
    called: string;

    @ApiProperty()
    line: string;
}

export class PaintedStopDTO extends PaintedStandDTO implements PaintedStop {
    @ApiProperty()
    key: string;
}

export class PaintedSecondsDTO implements PaintedSeconds {
    @ApiProperty()
    from: number;

    @ApiProperty()
    to: number;
}

export class PaintedAtStopDTO {
    @ApiProperty({ description: "A stop's key: stand there, facing its way." })
    stop: string;
}

export class PaintedInDoorDTO {
    @ApiProperty({ description: "A door's key, of `townspeople.doors`: go in there, and come out again." })
    door: string;
}

const ROUND = { type: 'array' as const, items: { oneOf: [{ $ref: getSchemaPath(PaintedAtStopDTO) }, { $ref: getSchemaPath(PaintedInDoorDTO) }] } };

@ApiExtraModels(PaintedAtStopDTO, PaintedInDoorDTO)
export class PaintedRoundsDTO implements PaintedRounds {
    @ApiProperty(ROUND)
    dawn: PaintedRound;

    @ApiProperty(ROUND)
    morning: PaintedRound;

    @ApiProperty(ROUND)
    noon: PaintedRound;

    @ApiProperty(ROUND)
    afternoon: PaintedRound;

    @ApiProperty(ROUND)
    evening: PaintedRound;

    @ApiProperty(ROUND)
    night: PaintedRound;

    @ApiProperty({ ...ROUND, description: 'For a Chat with no Time of day yet.' })
    none: PaintedRound;
}

export class PaintedWalkerDTO implements PaintedWalker {
    @ApiProperty({ description: "A person's key." })
    person: string;

    @ApiProperty({ description: 'Tiles a second.' })
    speed: number;

    @ApiProperty({ type: PaintedRoundsDTO, description: 'What they do at each Time of day, in order, then from the start again.' })
    rounds: PaintedRoundsDTO;
}

export class PaintedTownspeopleDTO implements PaintedTownspeople {
    @ApiProperty({ description: 'What anyone answers when given the rose.' })
    roseLine: string;

    @ApiProperty()
    reach: number;

    @ApiProperty()
    labelHeight: number;

    @ApiProperty({ type: [PaintedPersonDTO] })
    people: PaintedPersonDTO[];

    @ApiProperty({ type: [PaintedWalkerDTO], description: 'Who walks the town.' })
    walkers: PaintedWalkerDTO[];

    @ApiProperty({ type: [PaintedStopDTO], description: 'Where the rounds stop.' })
    stops: PaintedStopDTO[];

    @ApiProperty({ type: [PaintedStopDTO], description: 'The steps of the doors they go in at; `face` is the way in. Scenery: these open nothing for the owner.' })
    doors: PaintedStopDTO[];

    @ApiProperty({ type: PaintedSecondsDTO, description: 'How long they stand at a stop.' })
    stand: PaintedSecondsDTO;

    @ApiProperty({ type: PaintedSecondsDTO, description: 'How long they stay inside.' })
    inside: PaintedSecondsDTO;
}

export class PaintedRoomResponseBodyDTO implements PaintedRoom {
    @ApiProperty({ enum: PAINTED_ROOM_KEYS })
    key: string;

    @ApiProperty()
    name: string;

    @ApiProperty({ type: PaintedArtDTO })
    art: PaintedArtDTO;

    @ApiProperty({ type: PaintedStandDTO, description: 'Where the owner stands the first time.' })
    start: PaintedStandDTO;

    @ApiProperty({ type: PaintedGroundDTO })
    ground: PaintedGroundDTO;

    @ApiProperty({ type: [PaintedDoorDTO] })
    doors: PaintedDoorDTO[];

    @ApiProperty({ type: [PaintedUseDTO] })
    uses: PaintedUseDTO[];

    @ApiProperty({ type: PaintedTownspeopleDTO })
    townspeople: PaintedTownspeopleDTO;

    @ApiProperty({ type: [PaintedLightDTO], description: 'Where smoke leaves the roofs, in px of the drawing, as art.left and art.top are.' })
    chimneys: PaintedLightDTO[];

    @ApiProperty({ type: [PaintedThingDTO] })
    things: PaintedThingDTO[];
}
