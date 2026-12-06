import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { MAX_WARDROBES, WARDROBE_NAME_MAX, WARDROBE_WORDS_MAX, WardrobeResponse } from '../../../model/story/entities/character-wardrobe.entity.js';

/** One Wardrobe of a Character (.scratch/outfit-references/spec.md). */
export class CharacterWardrobeDTO implements WardrobeResponse {
    @ApiProperty()
    id: number;

    @ApiProperty({ example: 'Day to day' })
    name: string;

    @ApiProperty({ description: 'The words for the clothing.' })
    words: string;

    @ApiProperty({ type: String, nullable: true, description: 'Its picture, relative to the image folder; null until one is drawn.' })
    imagePath: string | null;

    @ApiProperty({ description: 'Whether the words changed since the picture was drawn, so it may no longer match; false with no picture.' })
    stale: boolean;
}

/** A new Wardrobe: a name the Character doesn't have yet, and the words for the clothing. */
export class CreateWardrobeRequestBodyDTO {
    @ApiProperty({ maxLength: WARDROBE_NAME_MAX })
    @IsString()
    @MaxLength(WARDROBE_NAME_MAX)
    name: string;

    @ApiPropertyOptional({ maxLength: WARDROBE_WORDS_MAX, default: '' })
    @IsOptional()
    @IsString()
    @MaxLength(WARDROBE_WORDS_MAX)
    words?: string;
}

/** A change to one Wardrobe: the fields sent change. */
export class UpdateWardrobeRequestBodyDTO {
    @ApiPropertyOptional({ maxLength: WARDROBE_NAME_MAX })
    @IsOptional()
    @IsString()
    @MaxLength(WARDROBE_NAME_MAX)
    name?: string;

    @ApiPropertyOptional({ maxLength: WARDROBE_WORDS_MAX })
    @IsOptional()
    @IsString()
    @MaxLength(WARDROBE_WORDS_MAX)
    words?: string;

    @ApiPropertyOptional({ minimum: 0, maximum: MAX_WARDROBES - 1, description: 'Where it moves in the list, 0 first; the others keep their order around it.' })
    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(MAX_WARDROBES - 1)
    position?: number;
}
