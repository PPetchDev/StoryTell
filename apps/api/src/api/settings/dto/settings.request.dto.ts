import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

import {
    PLAY_MODELS,
    SAMPLER_RANGES,
    SNAPSHOT_MODELS,
    SNAPSHOT_SIZES,
} from '../../../service/model-gateway/model-gateway.js';

import type { PlayModel, SnapshotModel, SnapshotSize } from '../../../service/model-gateway/model-gateway.js';
import { PICTURE_RATINGS } from '../../../model/settings/entities/settings.entity.js';
import { PLAY_PROVIDERS } from '../../../service/model-gateway/play-providers.js';
import type { PlayProviderId } from '../../../service/model-gateway/play-providers.js';
import type { PictureRating } from '../../../model/settings/entities/settings.entity.js';
import { IMAGE_PROVIDERS } from '../../../service/model-gateway/image-routes.js';
import type { ImageProviderId } from '../../../service/model-gateway/image-routes.js';

/** One provider and model for one image task. */
export class ImageRouteDTO {
    @ApiProperty({ description: 'Who draws it.', enum: IMAGE_PROVIDERS })
    @IsIn(IMAGE_PROVIDERS)
    provider: ImageProviderId;

    @ApiProperty({ description: "A model id from that provider's `models` in GET /settings `imageProviders` (on ModelScope any `owner/name` id).", example: 'Qwen/Qwen-Image-2.1' })
    @IsString()
    @MinLength(1)
    @MaxLength(200)
    model: string;
}

/** A slot sent as a route sets it; null makes it "Same as Snapshot"; absent leaves it. */
function RouteSlot(description: string, nullable = true): PropertyDecorator {
    return (target, key) => {
        ApiPropertyOptional({ description, type: ImageRouteDTO, nullable })(target, key);
        ValidateIf((_, value) => value !== undefined && (nullable ? value !== null : true))(target, key);
        IsObject()(target, key);
        ValidateNested()(target, key);
        Type(() => ImageRouteDTO)(target, key);
    };
}

/** The image slots that change; the others stay as saved. */
export class ImageRoutesPatchDTO {
    @RouteSlot('Snapshots. Never null.', false)
    snapshot?: ImageRouteDTO;

    @RouteSlot('Expressions: edits the Character Reference, so only a model that takes a picture.')
    expression?: ImageRouteDTO | null;

    @RouteSlot('Place pictures.')
    place?: ImageRouteDTO | null;

    @RouteSlot("Outfit sprites: edits the Character's picture, so only a model that takes a picture.")
    outfit_sprite?: ImageRouteDTO | null;

    @RouteSlot('Wardrobe pictures: edits the Reference, so only a model that takes a picture. Has no Venice fallback.')
    wardrobe?: ImageRouteDTO | null;
}

/** Every field is optional; only the ones sent change. */
export class UpdateSettingsRequestBodyDTO {
    @ApiPropertyOptional({
        description: 'The model that plays turns and writes Stories. Changing it can cause Drift.',
        enum: PLAY_MODELS,
    })
    @IsOptional()
    @IsIn(PLAY_MODELS)
    playModel?: PlayModel;

    @ApiPropertyOptional({
        description: 'Where the play model is chosen from: `builtin` plays `playModel`; `nanogpt` plays `nanoGptPlayModel` (one must be chosen or sent with it). Changing it can cause Drift.',
        enum: PLAY_PROVIDERS,
    })
    @IsOptional()
    @IsIn(PLAY_PROVIDERS)
    playProvider?: PlayProviderId;

    @ApiPropertyOptional({
        description: 'An id from GET /settings/nanogpt-play-models whose `fitsTurns` is true; null clears it (not while `playProvider` is `nanogpt`).',
        nullable: true,
        type: String,
        example: 'z-ai/glm-5.3',
    })
    @ValidateIf((_, value) => value !== undefined && value !== null)
    @IsString()
    @MinLength(1)
    @MaxLength(200)
    nanoGptPlayModel?: string | null;

    @ApiPropertyOptional({ description: 'The model that draws Snapshots: on Venice, or Qwen Image 3 Pro on the Alibaba plan.', enum: SNAPSHOT_MODELS })
    @IsOptional()
    @IsIn(SNAPSHOT_MODELS)
    imageModel?: SnapshotModel;

    @ApiPropertyOptional({
        description: 'Which provider and model draws each image task. Only the slots sent change; null is "Same as Snapshot". Takes the place of `imageModel`, which stays for one release.',
        type: ImageRoutesPatchDTO,
    })
    @IsOptional()
    @IsObject()
    @ValidateNested()
    @Type(() => ImageRoutesPatchDTO)
    imageRoutes?: ImageRoutesPatchDTO;

    @ApiPropertyOptional({
        description: 'How large Snapshots are drawn. 2K only for an image model that lists it in its sizes.',
        enum: SNAPSHOT_SIZES,
    })
    @IsOptional()
    @IsIn(SNAPSHOT_SIZES)
    snapshotSize?: SnapshotSize;

    @ApiPropertyOptional({
        description: 'How far a Snapshot may go: at 16+ fanservice at most unless the story at that moment is nude or sexual; at 18+ nothing holds it back.',
        enum: PICTURE_RATINGS,
    })
    @IsOptional()
    @IsIn(PICTURE_RATINGS)
    pictureRating?: PictureRating;

    @ApiPropertyOptional({
        description: 'Warn when remaining text credit is at or below this percent of the text cap.',
        minimum: 0,
        maximum: 100,
        example: 20,
    })
    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(100)
    textLowCreditPercent?: number;

    @ApiPropertyOptional({
        description: 'Warn when remaining image credit is at or below this percent of the image cap.',
        minimum: 0,
        maximum: 100,
        example: 20,
    })
    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(100)
    imageLowCreditPercent?: number;

    @ApiPropertyOptional({
        description: 'What the text pool holds when topped up, in USD.',
        minimum: 0,
        example: 22,
    })
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    textCreditCapUsd?: number;

    @ApiPropertyOptional({
        description: 'What the image pool holds when topped up, in USD.',
        minimum: 0,
        example: 8,
    })
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    imageCreditCapUsd?: number;
}

export class SamplersPathDTO {
    @ApiProperty({
        description: 'The play model whose Sampling changes: a built-in one, or the NanoGPT model chosen by its id, URL-encoded (`z-ai%2Fglm-5.3`).',
        example: 'glm-5.3',
    })
    @IsString()
    @MinLength(1)
    @MaxLength(200)
    playModel: string;
}

/**
 * One sampler value: a number sets it, null resets it to default (not sent), absent leaves it.
 * Inclusive range, at most two decimal places.
 */
function SamplerValue(param: keyof typeof SAMPLER_RANGES, description: string): PropertyDecorator {
    const { min, max } = SAMPLER_RANGES[param];
    return (target, key) => {
        ApiPropertyOptional({ description: `${description} ${min}–${max}; null resets it.`, minimum: min, maximum: max, nullable: true, type: Number })(target, key);
        ValidateIf((_, value) => value !== undefined && value !== null)(target, key);
        IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })(target, key);
        Min(min)(target, key);
        Max(max)(target, key);
    };
}

/** Only the fields sent change. */
export class UpdateSamplersRequestBodyDTO {
    @SamplerValue('temperature', 'Higher is more surprising, lower more predictable.')
    temperature?: number | null;

    @SamplerValue('minP', 'Trims unlikely word choices; higher trims more.')
    minP?: number | null;

    @SamplerValue('topP', 'Keeps only the likeliest words; lower is narrower.')
    topP?: number | null;

    @SamplerValue('repetitionPenalty', 'Above 1 pushes back on repeated words and details.')
    repetitionPenalty?: number | null;
}
