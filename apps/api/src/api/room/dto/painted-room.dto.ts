import { ApiExtraModels, ApiProperty, ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import { IsString, MaxLength, ValidateIf } from 'class-validator';

import type { PaintedDoorView, PaintedRoomInChatView } from '../../../manager/room/room.service.js';
import { TIMES_OF_DAY } from '../../../model/chat/entities/chat.entity.js';
import type { TimeOfDay } from '../../../model/chat/entities/chat.entity.js';
import { PAINTED_ROOM_KEYS } from '../../../model/stage/painted/index.js';
import { PAINTED_FACES } from '../../../model/stage/painted/painted-room.js';
import type {
    PaintedArt,
    PaintedBubbles,
    PaintedByLook,
    PaintedColour,
    PaintedDoor,
    PaintedFace,
    PaintedFire,
    PaintedGround,
    PaintedIndoors,
    PaintedFireflies,
    PaintedLantern,
    PaintedLook,
    PaintedMist,
    PaintedMistBank,
    PaintedPerson,
    PaintedPool,
    PaintedRipples,
    PaintedRoom,
    PaintedRound,
    PaintedRounds,
    PaintedSeat,
    PaintedSeconds,
    PaintedShoal,
    PaintedSpot,
    PaintedStand,
    PaintedStandingServed,
    PaintedSteam,
    PaintedStop,
    PaintedSwarm,
    PaintedSways,
    PaintedTable,
    PaintedThing,
    PaintedTownspeople,
    PaintedUnderwater,
    PaintedUse,
    PaintedWalker,
    PaintedWeed,
    PaintedWell,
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

    @ApiPropertyOptional({
        type: () => PaintedDoorDTO,
        description: "Only for a door that is not in the painted Room's data: add it to the doors there. Before the Chat has been behind it, it is in no answer at all.",
    })
    door?: PaintedDoorView['door'];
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

export class PaintedStandingDTO extends PaintedStandDTO implements PaintedStandingServed {
    @ApiPropertyOptional({ description: 'The name of the one Character it is for, as the Story gives it; nobody else is put there.' })
    for?: string;

    @ApiPropertyOptional({
        type: [String],
        description:
            "Only for a spot `for` somebody behind a closed counter: the half tiles they can walk to from there, as `ground.rows`. None of them is in `ground`: nobody else gets there, and only that Character's spot is saved on them.",
    })
    rows?: string[];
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

    @ApiProperty({ type: [String], description: "A string a row, a character a column: '1' where feet may stand. A spot is saved only on one of these, or on the `rows` of a Character's own `standing`." })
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

export class PaintedSwaysDTO implements PaintedSways {
    @ApiProperty({ description: 'How far its lowest edge goes to each side, in px of the drawing.' })
    most: number;

    @ApiProperty({ description: 'For once to and fro.' })
    seconds: number;

    @ApiProperty({ description: 'How far right after the owner used it.' })
    pushed: number;

    @ApiProperty({ description: 'In how many seconds it is back at `most`.' })
    dies: number;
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

    @ApiPropertyOptional({ type: PaintedSwaysDTO, description: 'It hangs from the top edge of its picture and swings.' })
    sways?: PaintedSwaysDTO;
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

    @ApiPropertyOptional({ description: "A table's key: take a free seat there instead, and stand at the stop only when there is none." })
    sit?: string;

    @ApiPropertyOptional({ description: 'What they do once when they have come there, such as `bow`: the name of the act in their pictures.' })
    act?: string;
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

    @ApiPropertyOptional({ description: 'Whose pictures they have, when not their own.' })
    look?: string;

    @ApiProperty({ description: 'Tiles a second.' })
    speed: number;

    @ApiProperty({ type: PaintedRoundsDTO, description: 'What they do at each Time of day, in order, then from the start again.' })
    rounds: PaintedRoundsDTO;
}

export class PaintedCircleDTO {
    @ApiProperty()
    tiles: number;

    @ApiProperty()
    seconds: number;
}

export class PaintedSeatDTO extends PaintedStandDTO implements PaintedSeat {
    @ApiPropertyOptional({ description: 'The bench or stool under it, by its place in `things`, from 0. Without it this is the post of somebody who stands.' })
    on?: number;

    @ApiPropertyOptional({ description: 'Somebody who is always here, by the name of their pictures; with the same key in `people` they can be talked to. Without it the seat is free for who comes by.' })
    who?: string;

    @ApiPropertyOptional({ description: 'Whose pictures they have, when not their own.' })
    look?: string;

    @ApiPropertyOptional({ type: PaintedCircleDTO, description: 'Who dances goes round this spot, so many tiles from it and in so many seconds.' })
    circle?: PaintedCircleDTO;
}

export class PaintedTableDTO implements PaintedTable {
    @ApiProperty()
    key: string;

    @ApiPropertyOptional({ description: 'The key of the thing to use that a tap on somebody without words of their own is.' })
    use?: string;

    @ApiProperty({ type: [PaintedSeatDTO], description: '`face` is the way they look, to the table.' })
    seats: PaintedSeatDTO[];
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

    @ApiPropertyOptional({ type: PaintedSecondsDTO, description: 'How long who comes by stays on a seat. Only a Room with `tables` has it.' })
    sit?: PaintedSecondsDTO;

    @ApiPropertyOptional({ type: [PaintedTableDTO], description: 'The seats and posts of the Room, by company. The web draws nobody there without pictures of them.' })
    tables?: PaintedTableDTO[];

    @ApiPropertyOptional({
        type: 'object',
        additionalProperties: { type: 'string' },
        example: { sword: 'sword-1' },
        description: "Who here has a picture of their own, by `look`: the name of its files, /room/people/<name>.webp and .json, the same for every Room. The Room's own picture is not used for them. Left out when nobody has one.",
    })
    sheets?: Record<string, string>;
}

const COLOUR = { type: 'array' as const, items: { type: 'number' as const }, minItems: 3, maxItems: 3 };

export class PaintedSunDTO {
    @ApiProperty({ description: "Its picture's name: the light on the floor, in its colours, on black." })
    picture: string;

    @ApiProperty({ description: "How much light the picture's white is." })
    strength: number;
}

export class PaintedLookDTO implements PaintedLook {
    @ApiProperty({ ...COLOUR, description: 'The picture is multiplied with it: red, green, blue.' })
    colour: PaintedColour;

    @ApiProperty({ ...COLOUR, description: 'The window glass, the white of the picture `glass`, is multiplied with it instead.' })
    glass: PaintedColour;

    @ApiPropertyOptional({ description: 'What is painted bright in the glass (red over .72, green over .45) is multiplied with it instead.' })
    glimmer?: number;

    @ApiProperty({ type: PaintedSunDTO, nullable: true })
    sun: PaintedSunDTO | null;
}

export class PaintedLooksDTO implements PaintedByLook<PaintedLook> {
    @ApiProperty({ type: PaintedLookDTO })
    day: PaintedLookDTO;

    @ApiProperty({ type: PaintedLookDTO })
    evening: PaintedLookDTO;

    @ApiProperty({ type: PaintedLookDTO })
    night: PaintedLookDTO;
}

export class PaintedBurnsDTO implements PaintedByLook<number> {
    @ApiProperty()
    day: number;

    @ApiProperty()
    evening: number;

    @ApiProperty()
    night: number;
}

export class PaintedPoolDTO extends PaintedLightDTO implements PaintedPool {
    @ApiProperty({ description: 'From its middle to its edge, px of the drawing.' })
    across: number;

    @ApiProperty()
    down: number;

    @ApiPropertyOptional({ description: 'True: a shine in the air, added. Else light on what is drawn there: added times the picture.' })
    halo?: boolean;

    @ApiProperty(COLOUR)
    colour: PaintedColour;

    @ApiProperty({ type: PaintedBurnsDTO, description: 'How much of it burns, 0 to 1.' })
    burns: PaintedBurnsDTO;
}

export class PaintedFireDTO extends PaintedLightDTO implements PaintedFire {
    @ApiProperty({ description: "Its picture's name, on black; x, y is its middle." })
    picture: string;

    @ApiProperty()
    width: number;

    @ApiProperty()
    height: number;

    @ApiProperty({ type: PaintedBurnsDTO })
    burns: PaintedBurnsDTO;
}

export class PaintedLanternDTO extends PaintedFireDTO implements PaintedLantern {
    @ApiPropertyOptional({ description: 'What it hangs or stands on: that place in `things`, from 0; drawn right after it. Left out: on the ground, under everybody.' })
    on?: number;
}

export class PaintedMistBankDTO extends PaintedLightDTO implements PaintedMistBank {
    @ApiProperty()
    width: number;

    @ApiProperty()
    height: number;

    @ApiProperty({ description: 'Where in its round it starts, 0 to 1.' })
    phase: number;
}

export class PaintedMistDTO implements PaintedMist {
    @ApiProperty(COLOUR)
    colour: PaintedColour;

    @ApiProperty({ type: PaintedBurnsDTO, description: 'How thick a bank is in its middle, 0 to 1.' })
    alpha: PaintedBurnsDTO;

    @ApiProperty({ description: 'How far each bank goes to either side, in px of the drawing.' })
    drift: number;

    @ApiProperty({ description: 'For once to and fro.' })
    seconds: number;

    @ApiProperty({ description: 'How much of it comes and goes, 0 to 1.' })
    breathes: number;

    @ApiProperty({ type: [PaintedMistBankDTO] })
    banks: PaintedMistBankDTO[];
}

export class PaintedSteamDTO extends PaintedLightDTO implements PaintedSteam {
    @ApiProperty(COLOUR)
    colour: PaintedColour;

    @ApiProperty({ type: PaintedBurnsDTO })
    alpha: PaintedBurnsDTO;

    @ApiProperty({ description: 'How many are in the air at once.' })
    puffs: number;

    @ApiProperty({ description: 'How long each lasts.' })
    seconds: number;

    @ApiProperty({ description: 'How far each rises, in px of the drawing.' })
    rise: number;

    @ApiProperty({ description: 'How far to either side of x they begin.' })
    spread: number;

    @ApiProperty({ description: 'How wide a puff is when it begins.' })
    from: number;

    @ApiProperty({ description: 'And when it is gone.' })
    to: number;
}

export class PaintedSwarmDTO extends PaintedLightDTO implements PaintedSwarm {
    @ApiProperty({ description: 'How far they go to either side of x, in px of the drawing.' })
    across: number;

    @ApiProperty({ description: 'And up and down from y.' })
    down: number;

    @ApiProperty({ description: 'How many fly here.' })
    count: number;
}

export class PaintedFirefliesDTO implements PaintedFireflies {
    @ApiProperty({ ...COLOUR, description: 'Added as it is, whatever the hour.' })
    colour: PaintedColour;

    @ApiProperty({ type: PaintedBurnsDTO, description: 'How brightly they shine at most, 0 to 1.' })
    alpha: PaintedBurnsDTO;

    @ApiProperty({ description: 'How wide the dot is, in px of the drawing.' })
    size: number;

    @ApiProperty({ description: 'And the halo round it.' })
    halo: number;

    @ApiProperty({ type: [PaintedSwarmDTO] })
    swarms: PaintedSwarmDTO[];
}

export class PaintedFootprintDTO {
    @ApiProperty()
    fromCol: number;

    @ApiProperty()
    fromRow: number;

    @ApiProperty()
    toCol: number;

    @ApiProperty()
    toRow: number;
}

export class PaintedFromToDTO {
    @ApiProperty()
    from: number;

    @ApiProperty()
    to: number;
}

export class PaintedRipplesDTO implements PaintedRipples {
    @ApiProperty(COLOUR)
    colour: PaintedColour;

    @ApiProperty({ type: PaintedBurnsDTO, description: 'How much brighter the floor is where the light lies.' })
    strength: PaintedBurnsDTO;

    @ApiProperty({ description: 'Until the pattern is as it was.' })
    seconds: number;

    @ApiPropertyOptional({ type: [PaintedFootprintDTO], maxItems: 4, description: 'The walls that stand in the room, by their footprints: no light on them.' })
    walls?: PaintedFootprintDTO[];
}

export class PaintedWellDTO extends PaintedSpotDTO implements PaintedWell {
    @ApiProperty({ description: 'How high over the floor they begin, in px of the drawing.' })
    up: number;

    @ApiProperty({ description: 'How far they rise from there, in px of the drawing.' })
    rise: number;

    @ApiProperty({ description: 'How many at most at once.' })
    count: number;

    @ApiProperty({ description: 'How long each lasts, about.' })
    seconds: number;

    @ApiProperty({ description: 'How far to each side they begin, in px of the drawing.' })
    across: number;
}

export class PaintedBubblesDTO implements PaintedBubbles {
    @ApiProperty({ type: PaintedFromToDTO, description: 'How wide, in px of the drawing.' })
    size: PaintedFromToDTO;

    @ApiProperty({ type: PaintedBurnsDTO })
    alpha: PaintedBurnsDTO;

    @ApiProperty({ type: [PaintedWellDTO], description: 'Where they come from. One on the footprint of a thing belongs to that thing.' })
    wells: PaintedWellDTO[];
}

export class PaintedFishDTO {
    @ApiProperty()
    count: number;

    @ApiProperty(COLOUR)
    back: PaintedColour;

    @ApiProperty(COLOUR)
    belly: PaintedColour;
}

export class PaintedShoalDTO extends PaintedSpotDTO implements PaintedShoal {
    @ApiProperty({ description: 'How far the round goes to each side of its middle along the columns, in tiles.' })
    cols: number;

    @ApiProperty({ description: 'And along the rows.' })
    rows: number;

    @ApiProperty({ description: 'For one round.' })
    seconds: number;

    @ApiProperty({ description: 'How far a fish may be from that way, in tiles.' })
    spread: number;

    @ApiProperty({ type: PaintedFromToDTO, description: 'How high over the floor, in px of the drawing.' })
    up: PaintedFromToDTO;

    @ApiProperty({ description: 'How long a fish is, in px of the drawing.' })
    length: number;

    @ApiProperty({ type: [PaintedFishDTO] })
    fish: PaintedFishDTO[];
}

export class PaintedWeedDTO implements PaintedWeed {
    @ApiProperty({ type: [String], description: 'The pictures of the things that sway.' })
    pictures: string[];

    @ApiProperty({ maximum: 7, description: 'How far the tip goes to each side, in px of the drawing.' })
    most: number;

    @ApiProperty()
    seconds: number;
}

export class PaintedUnderwaterDTO implements PaintedUnderwater {
    @ApiPropertyOptional({ type: PaintedRipplesDTO, description: 'Light that wanders over the floor. Indoors only.' })
    ripples?: PaintedRipplesDTO;

    @ApiPropertyOptional({ type: PaintedBubblesDTO })
    bubbles?: PaintedBubblesDTO;

    @ApiPropertyOptional({ type: [PaintedShoalDTO], description: 'Fish that go round together and give way to people.' })
    shoals?: PaintedShoalDTO[];

    @ApiPropertyOptional({ type: PaintedWeedDTO, description: 'Plants that sway. Indoors only.' })
    weed?: PaintedWeedDTO;
}

export class PaintedWallsDTO {
    @ApiProperty({ description: 'How far the back wall runs along the columns, from the corner at 0, 0.' })
    cols: number;

    @ApiProperty({ description: 'And the other along the rows.' })
    rows: number;

    @ApiProperty({ description: 'Px of the drawing.' })
    height: number;
}

export class PaintedIndoorsDTO implements PaintedIndoors {
    @ApiProperty({ type: PaintedWallsDTO })
    walls: PaintedWallsDTO;

    @ApiProperty({ type: PaintedLooksDTO })
    looks: PaintedLooksDTO;

    @ApiProperty({ type: [PaintedPoolDTO], description: "Every light of the Room, those on loose things too: the things' own `lights` are not drawn as well." })
    lights: PaintedPoolDTO[];

    @ApiPropertyOptional({ type: PaintedFireDTO })
    fire?: PaintedFireDTO;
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

    @ApiPropertyOptional({ type: [PaintedStandingDTO], description: 'Where a Character without a saved spot stands, the best first. Left out: near the owner.' })
    standing?: PaintedStandingDTO[];

    @ApiPropertyOptional({ type: PaintedIndoorsDTO, description: 'Only for a Room indoors: its walls and its light.' })
    indoors?: PaintedIndoorsDTO;

    @ApiPropertyOptional({ type: [PaintedPoolDTO], description: "Outdoors: every light of the Room, as `indoors.lights`; the things' own `lights` are then not drawn. Left out: the things' own are." })
    lights?: PaintedPoolDTO[];

    @ApiPropertyOptional({ type: [PaintedLanternDTO], description: 'Pictures on black, laid over what is there as a fire is. They stand still.' })
    lanterns?: PaintedLanternDTO[];

    @ApiPropertyOptional({ type: PaintedFireDTO, description: 'A fire outdoors.' })
    fire?: PaintedFireDTO;

    @ApiPropertyOptional({ type: PaintedMistDTO, description: 'Over the water, under people and things.' })
    mist?: PaintedMistDTO;

    @ApiPropertyOptional({ type: [PaintedSteamDTO] })
    steam?: PaintedSteamDTO[];

    @ApiPropertyOptional({ type: PaintedFirefliesDTO, description: 'Small lights that wander and glow by turns, over everybody.' })
    fireflies?: PaintedFirefliesDTO;

    @ApiPropertyOptional({ type: PaintedUnderwaterDTO, description: 'What moves in a Room under water; drawn without a picture.' })
    underwater?: PaintedUnderwaterDTO;

    @ApiPropertyOptional({ enum: PAINTED_FACES, description: "Which way its river or stream runs on the screen: 'se' is 2 px across to 1 down. Left out without water, and when it is still." })
    flow?: PaintedFace;

    @ApiProperty({ type: [PaintedLightDTO], description: 'Where smoke leaves the roofs, in px of the drawing, as art.left and art.top are.' })
    chimneys: PaintedLightDTO[];

    @ApiProperty({ type: [PaintedThingDTO] })
    things: PaintedThingDTO[];
}
