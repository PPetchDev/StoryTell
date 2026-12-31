import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

import type { MetPlaceView, PlacePictures, PlacesView, PlaceView, WorldMapPlaceView, WorldMapView } from '../../../manager/place/place.service.js';
import type { ChatPlacesView, ChatPlaceView } from '../../../manager/room/room.service.js';
import { MAX_PLACES, PLACE_LOOKS_MAX, PLACE_NAME_MAX } from '../../../manager/place/place.service.js';
import { PAINTED_MAP_KEYS } from '../../../model/stage/painted-map/index.js';
import type { PaintedMapArea, PaintedMapCloud, PaintedMapPoint, PaintedMapVeil } from '../../../model/stage/painted-map/painted-map.js';
import { MAP_MAX, PLACE_FLOORS } from '../../../model/stage/stage.entities.js';
import type { PlaceFloor, StageLight } from '../../../model/stage/stage.entities.js';

export class AddPlaceRequestBodyDTO {
    @ApiProperty({ description: 'What the story calls it; the Judge answers with this name when the story is there.' })
    @IsString()
    @MaxLength(PLACE_NAME_MAX)
    name: string;

    @ApiPropertyOptional({ description: 'How it looks, in a few words; what its picture is drawn from with its name, and what the Narrator is told of it while the story is there.' })
    @IsOptional()
    @IsString()
    @MaxLength(PLACE_LOOKS_MAX)
    looks?: string;
}

export class ChangePlaceRequestBodyDTO {
    @ApiPropertyOptional()
    @IsOptional()
    @IsString()
    @MaxLength(PLACE_NAME_MAX)
    name?: string;

    @ApiPropertyOptional()
    @IsOptional()
    @IsString()
    @MaxLength(PLACE_LOOKS_MAX)
    looks?: string;

    @ApiPropertyOptional({
        type: Number,
        nullable: true,
        description: 'The id of the bigger Place of this Story it lies inside, null for none. The bigger one lies inside none, and a Place with others inside it cannot lie inside another (422.003.161).',
    })
    @IsOptional()
    @IsInt()
    insideId?: number | null;

    @ApiPropertyOptional({ description: 'True: a Chat that has not been there gets no name, door or count of it.' })
    @ValidateIf((_, value) => value !== undefined)
    @IsBoolean()
    hiddenUntilVisited?: boolean;
}

export class DrawPlaceRequestBodyDTO {
    @ApiProperty({ enum: ['day', 'evening', 'night'], description: 'Day is drawn from words; evening and night are edits of the day picture.' })
    @IsIn(['day', 'evening', 'night'])
    light: StageLight;
}

/** Swagger's picture of the multipart upload. */
export class UploadPlaceRequestBodyDTO {
    @ApiProperty({ type: 'string', format: 'binary', description: 'A PNG, JPEG or WebP picture, at most 15 MB.' })
    image: unknown;
}

/** One Place's spot and floor on the Map. A field left out stays as it is; null clears it. */
export class PlaceLayoutRowDTO {
    @ApiProperty({ description: "The Place's id; it must be one of this Story's Places." })
    @IsInt()
    id: number;

    @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, maximum: MAP_MAX, description: 'Across the 4:5 Map, 0 to 100. Sent with y, or left out with y.' })
    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(MAP_MAX)
    x?: number | null;

    @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0, maximum: MAP_MAX, description: 'Down the 4:5 Map, 0 to 100. Null with x null: the Map lays it out itself.' })
    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(MAP_MAX)
    y?: number | null;

    @ApiPropertyOptional({ enum: PLACE_FLOORS, nullable: true })
    @IsOptional()
    @IsIn(PLACE_FLOORS)
    floor?: PlaceFloor | null;
}

export class PlaceLayoutRequestBodyDTO {
    @ApiProperty({ type: [PlaceLayoutRowDTO], description: `Places to lay out, at most ${MAX_PLACES}; Places not listed keep theirs.` })
    @IsArray()
    @ArrayMaxSize(MAX_PLACES)
    @ValidateNested({ each: true })
    @Type(() => PlaceLayoutRowDTO)
    places: PlaceLayoutRowDTO[];
}

export class RemoveMetPlaceRequestBodyDTO {
    @ApiProperty({ description: 'The place as play wrote it (its key).' })
    @IsString()
    @MaxLength(200)
    key: string;
}

export class PlacePictureDTO {
    @ApiProperty({ enum: ['drawing', 'ready', 'failed'] })
    status: 'drawing' | 'ready' | 'failed';

    @ApiProperty({ type: String, nullable: true, description: 'Relative to the image folder.' })
    imagePath: string | null;
}

export class PlacePicturesDTO implements PlacePictures {
    @ApiProperty({ type: PlacePictureDTO, nullable: true })
    day: PlacePictureDTO | null;

    @ApiProperty({ type: PlacePictureDTO, nullable: true })
    evening: PlacePictureDTO | null;

    @ApiProperty({ type: PlacePictureDTO, nullable: true })
    night: PlacePictureDTO | null;
}

export class PlaceDTO implements PlaceView {
    @ApiProperty()
    id: number;

    @ApiProperty()
    name: string;

    @ApiProperty()
    looks: string;

    @ApiProperty({ type: Number, nullable: true, description: 'Across the Map, 0 to 100; null (with y) until the author places it.' })
    x: number | null;

    @ApiProperty({ type: Number, nullable: true, description: 'Down the Map, 0 to 100; null (with x) until the author places it.' })
    y: number | null;

    @ApiProperty({ enum: PLACE_FLOORS, nullable: true })
    floor: PlaceFloor | null;

    @ApiProperty({ type: Number, nullable: true, description: 'The bigger Place it lies inside; null for one that lies inside none, which is what the World Map shows.' })
    insideId: number | null;

    @ApiProperty({ description: 'A Chat that has not been there gets no name, door or count of it. This list is for whoever makes the Story and has every Place.' })
    hiddenUntilVisited: boolean;

    @ApiProperty({ type: PlacePicturesDTO })
    pictures: PlacePicturesDTO;
}

export class MetPlaceDTO implements MetPlaceView {
    @ApiProperty({ description: 'The place as play wrote it, lowercased.' })
    key: string;

    @ApiProperty({ type: PlacePicturesDTO })
    pictures: PlacePicturesDTO;
}

export class SetPaintedMapRequestBodyDTO {
    @ApiProperty({ type: String, nullable: true, enum: PAINTED_MAP_KEYS, description: 'The painted World Map; null takes it off. The key is required.' })
    @ValidateIf((_, value) => value !== null)
    @IsString()
    @MaxLength(100)
    key: string | null;
}

export class MapPointDTO implements PaintedMapPoint {
    @ApiProperty()
    x: number;

    @ApiProperty()
    y: number;
}

export class MapAreaDTO implements PaintedMapArea {
    @ApiProperty()
    left: number;

    @ApiProperty()
    top: number;

    @ApiProperty()
    right: number;

    @ApiProperty()
    bottom: number;
}

export class MapVeilDTO extends MapPointDTO implements PaintedMapVeil {
    @ApiProperty({ description: 'From its middle to its edge.' })
    across: number;

    @ApiProperty()
    down: number;
}

export class MapCloudDTO extends MapPointDTO implements PaintedMapCloud {
    @ApiProperty({ description: "The cloud's picture, by its name; x, y is its middle." })
    picture: string;

    @ApiProperty()
    width: number;

    @ApiProperty({ description: '0 to 1.' })
    strength: number;
}

export class WorldMapPlaceDTO implements WorldMapPlaceView {
    @ApiProperty()
    placeId: number;

    @ApiProperty({ type: MapAreaDTO, description: 'The ground that answers a tap.' })
    touch: MapAreaDTO;

    @ApiProperty({ type: MapPointDTO, description: "The middle of the name's plate." })
    nameAt: MapPointDTO;

    @ApiProperty({ type: MapPointDTO, description: 'Where the pin stands when the story is there, or at a Place inside it.' })
    pin: MapPointDTO;

    @ApiProperty({ type: MapPointDTO, description: 'The middle of the ring round it.' })
    ring: MapPointDTO;

    @ApiProperty({ type: MapVeilDTO, description: 'With `mist`, what lies over it while the Chat has not been there.' })
    veil: MapVeilDTO;

    @ApiProperty({ type: [MapCloudDTO] })
    mist: MapCloudDTO[];

    @ApiProperty({ type: [MapPointDTO], description: 'These smoke only once the Chat has been there.' })
    chimneys: MapPointDTO[];
}

export class WorldMapDTO implements WorldMapView {
    @ApiProperty({ description: 'The folder of its pictures.' })
    key: string;

    @ApiProperty({ description: 'Of the painting, in px, as every number here.' })
    width: number;

    @ApiProperty()
    height: number;

    @ApiProperty({ type: [MapPointDTO], description: 'These always smoke.' })
    chimneys: MapPointDTO[];

    @ApiProperty({ type: [WorldMapPlaceDTO], description: "The Story's Places on it; one that is gone, or hidden from the Chat, is left out." })
    places: WorldMapPlaceDTO[];
}

export class PlacesResponseBodyDTO implements PlacesView {
    @ApiProperty({ type: [PlaceDTO], description: "The Story's Places, in order." })
    places: PlaceDTO[];

    @ApiProperty({ type: [MetPlaceDTO], description: 'Places Chats drew in play that are not Places, with at least one picture drawn.' })
    met: MetPlaceDTO[];

    @ApiPropertyOptional({ type: WorldMapDTO, description: 'Left out for a Story without a painted World Map.' })
    worldMap?: WorldMapDTO;
}

/** A Place as a Chat is told of it. */
export class ChatPlaceDTO extends OmitType(PlaceDTO, ['hiddenUntilVisited'] as const) implements ChatPlaceView {}

export class ChatPlacesResponseBodyDTO implements ChatPlacesView {
    @ApiProperty({ type: [ChatPlaceDTO], description: "The Story's Places, in order, without one that is hidden from this Chat." })
    places: ChatPlaceDTO[];

    @ApiProperty({ type: [MetPlaceDTO], description: 'Places this Chat has been at that are not Places of the Story, with at least one picture drawn.' })
    met: MetPlaceDTO[];

    @ApiPropertyOptional({ type: WorldMapDTO, description: 'Left out for a Story without a painted World Map.' })
    worldMap?: WorldMapDTO;
}
