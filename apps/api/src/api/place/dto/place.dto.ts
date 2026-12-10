import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

import type { MetPlaceView, PlacePictures, PlacesView, PlaceView } from '../../../manager/place/place.service.js';
import { MAX_PLACES, PLACE_LOOKS_MAX, PLACE_NAME_MAX } from '../../../manager/place/place.service.js';
import { MAP_MAX, PLACE_FLOORS } from '../../../model/stage/stage.entities.js';
import type { PlaceFloor, StageLight } from '../../../model/stage/stage.entities.js';

export class AddPlaceRequestBodyDTO {
    @ApiProperty({ description: 'What the story calls it; the Judge answers with this name when the story is there.' })
    @IsString()
    @MaxLength(PLACE_NAME_MAX)
    name: string;

    @ApiPropertyOptional({ description: 'How it looks, in a few words; what its picture is drawn from with its name.' })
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

    @ApiProperty({ type: PlacePicturesDTO })
    pictures: PlacePicturesDTO;
}

export class MetPlaceDTO implements MetPlaceView {
    @ApiProperty({ description: 'The place as play wrote it, lowercased.' })
    key: string;

    @ApiProperty({ type: PlacePicturesDTO })
    pictures: PlacePicturesDTO;
}

export class PlacesResponseBodyDTO implements PlacesView {
    @ApiProperty({ type: [PlaceDTO], description: "The Story's Places, in order." })
    places: PlaceDTO[];

    @ApiProperty({ type: [MetPlaceDTO], description: 'Places Chats drew in play that are not Places, with at least one picture drawn.' })
    met: MetPlaceDTO[];
}
