import { ApiProperty } from '@nestjs/swagger';

import { PLAY_MODELS, SAMPLER_PARAMS, SNAPSHOT_MODELS, SNAPSHOT_SIZES } from '../../../service/model-gateway/model-gateway.js';

import { PICTURE_RATINGS } from '../../../model/settings/entities/settings.entity.js';
import { IMAGE_PROVIDERS, IMAGE_SLOTS } from '../../../service/model-gateway/image-routes.js';
import { NANOGPT_EFFORTS, PLAY_PROVIDERS } from '../../../service/model-gateway/play-providers.js';
import type { NanoGptEffort, NanoGptPlayModel, PlayProviderId, PlayProviderOffer } from '../../../service/model-gateway/play-providers.js';
import type {
    ImageModelOffer,
    ImageProviderId,
    ImageProviderOffer,
    ImageProviderStatus,
    ImageRoute,
    ImageRoutes,
    ImageSlot,
} from '../../../service/model-gateway/image-routes.js';
import type { PictureRating, SettingsResponse } from '../../../model/settings/entities/settings.entity.js';
import type {
    PlayModel,
    PlaySamplers,
    SamplerParam,
    SnapshotModel,
    SnapshotSize,
} from '../../../service/model-gateway/model-gateway.js';

export class ImageRouteResponseDTO implements ImageRoute {
    @ApiProperty({ description: 'Who draws it.', enum: IMAGE_PROVIDERS })
    provider: ImageProviderId;

    @ApiProperty({ description: 'The model id at that provider.', example: 'Qwen/Qwen-Image-2.1' })
    model: string;
}

export class ImageRoutesDTO implements ImageRoutes {
    @ApiProperty({ description: 'Snapshots. Never null.', type: ImageRouteResponseDTO })
    snapshot: ImageRouteResponseDTO;

    @ApiProperty({ description: 'Expressions; null is "Same as Snapshot".', type: ImageRouteResponseDTO, nullable: true })
    expression: ImageRouteResponseDTO | null;

    @ApiProperty({ description: 'Place pictures; null is "Same as Snapshot".', type: ImageRouteResponseDTO, nullable: true })
    place: ImageRouteResponseDTO | null;

    @ApiProperty({ description: 'Outfit sprites; null is "Same as Snapshot".', type: ImageRouteResponseDTO, nullable: true })
    outfit_sprite: ImageRouteResponseDTO | null;

    @ApiProperty({ description: 'Wardrobe pictures; null is "Same as Snapshot".', type: ImageRouteResponseDTO, nullable: true })
    wardrobe: ImageRouteResponseDTO | null;
}

export class SettingsDTO implements SettingsResponse {
    @ApiProperty({ description: 'The model that plays turns and writes Stories.', enum: PLAY_MODELS })
    playModel: PlayModel;

    @ApiProperty({ description: 'Where the play model is chosen from: `builtin` plays `playModel`, `nanogpt` plays `nanoGptPlayModel`.', enum: PLAY_PROVIDERS })
    playProvider: PlayProviderId;

    @ApiProperty({
        description:
            "The NanoGPT subscription model chosen, by its id; null when none was. Kept when the provider goes back to `builtin`. One that has left NanoGPT's list plays as the default model until another is chosen.",
        type: String,
        nullable: true,
        example: 'z-ai/glm-5.3',
    })
    nanoGptPlayModel: string | null;

    @ApiProperty({ description: 'The model that draws Snapshots: on Venice, or Qwen Image 3 Pro on the Alibaba plan.', enum: SNAPSHOT_MODELS })
    imageModel: SnapshotModel;

    @ApiProperty({ description: 'How large Snapshots are drawn.', enum: SNAPSHOT_SIZES })
    snapshotSize: SnapshotSize;

    @ApiProperty({ description: 'Which provider and model draws each image task. `imageModel` stays for one release and follows the Snapshot route.', type: ImageRoutesDTO })
    imageRoutes: ImageRoutesDTO;

    @ApiProperty({ description: 'How far a Snapshot may go: 16+ (fanservice at most unless the story is explicit) or 18+.', enum: PICTURE_RATINGS })
    pictureRating: PictureRating;

    @ApiProperty({ description: 'Low-credit threshold for the text pool, percent of its cap.' })
    textLowCreditPercent: number;

    @ApiProperty({ description: 'Low-credit threshold for the image pool, percent of its cap.' })
    imageLowCreditPercent: number;

    @ApiProperty({ description: 'What the text pool holds when topped up, in USD.' })
    textCreditCapUsd: number;

    @ApiProperty({ description: 'What the image pool holds when topped up, in USD.' })
    imageCreditCapUsd: number;

    @ApiProperty({
        description:
            'Sampling per play model, as stored: only the values that are set ({ temperature?, minP?, topP?, repetitionPenalty? }); a model with none has no key. A NanoGPT model is keyed by its id and has temperature and topP only.',
        example: { 'glm-5.3': { temperature: 0.8 } },
    })
    samplers: PlaySamplers;

    @ApiProperty({ description: 'When Settings were last saved (ISO 8601).' })
    updatedAt: string;
}

export class ModelOptionDTO {
    @ApiProperty({ description: 'The value to send back in Settings.' })
    id: string;

    @ApiProperty({ description: 'Name to show, with the host that serves it.' })
    label: string;
}

export class SnapshotSizeOptionDTO {
    @ApiProperty({ description: 'The size, as sent back in Settings.', enum: SNAPSHOT_SIZES })
    size: SnapshotSize;

    @ApiProperty({ description: 'The list price of one Snapshot at this size, in USD.' })
    priceUsd: number;
}

export class ImageModelOptionDTO extends ModelOptionDTO {
    @ApiProperty({ description: 'The sizes this model draws at, smallest first, each with its price.', type: [SnapshotSizeOptionDTO] })
    sizes: SnapshotSizeOptionDTO[];
}

export class PriceDTO {
    @ApiProperty({ description: 'USD per million input tokens, uncached.' })
    input: number;

    @ApiProperty({ description: 'USD per million output tokens.' })
    output: number;

    @ApiProperty({ description: 'USD per million cached input tokens.' })
    cachedInput: number;
}

export class SamplerOptionDTO {
    @ApiProperty({ description: 'The parameter, as sent to PUT /settings/samplers/:playModel.', enum: SAMPLER_PARAMS })
    param: SamplerParam;

    @ApiProperty({ description: 'The smallest value taken.' })
    min: number;

    @ApiProperty({ description: 'The largest value taken.' })
    max: number;

    @ApiProperty({ description: 'How far the field moves per step.' })
    step: number;

    @ApiProperty({ description: "The maker's suggested value, or null when the maker gives none.", nullable: true, type: Number })
    suggested: number | null;
}

export class PlayModelOptionDTO extends ModelOptionDTO {
    @ApiProperty({
        description: 'The sampler parameters this model is offered, in Settings order, with their ranges.',
        type: [SamplerOptionDTO],
    })
    samplers: SamplerOptionDTO[];

    @ApiProperty({ description: 'List price per million tokens, for display only.', type: PriceDTO })
    priceUsdPerMillion: PriceDTO;

    @ApiProperty({ description: 'Roughly what a long turn costs on this model, in USD, to the cent (at least 0.01).' })
    longTurnUsd: number;
}

export class ImageModelOfferDTO implements ImageModelOffer {
    @ApiProperty({ description: 'The value to send back as `model`.' })
    id: string;

    @ApiProperty({ description: 'Name to show.' })
    label: string;

    @ApiProperty({ description: 'Whether it edits from pictures; one that does not draws from text alone and cannot be chosen for Expressions, outfit sprites or Wardrobe.' })
    takesReference: boolean;

    @ApiProperty({ description: 'How many pictures it takes at most; 0 for text alone.' })
    maxReferences: number;

    @ApiProperty({ description: 'What one picture costs, in words, for display only.', example: '$0.05 a picture' })
    priceNote: string;

    @ApiProperty({ description: 'Whether its pictures record $0 in Usage (subscription, plan Credits or free daily quota).' })
    free: boolean;

    @ApiProperty({ description: 'The only slots it may be chosen for; null for any its pictures allow.', enum: IMAGE_SLOTS, isArray: true, nullable: true })
    onlyOn: ImageSlot[] | null;
}

export class ImageProviderStatusDTO implements ImageProviderStatus {
    @ApiProperty({ description: 'When its model list was last read (ISO 8601); null for a fixed list or a failed read.', type: String, nullable: true })
    listFetchedAt: string | null;

    @ApiProperty({ description: 'Whether the last read failed, so the fixed list is shown.' })
    listFailed: boolean;
}

export class ImageProviderOfferDTO implements ImageProviderOffer {
    @ApiProperty({ enum: IMAGE_PROVIDERS })
    id: ImageProviderId;

    @ApiProperty({ description: 'Name to show.' })
    label: string;

    @ApiProperty({ description: 'Whether its key is set on this server, so it can be chosen.' })
    available: boolean;

    @ApiProperty({ description: 'Whether a model id not in `models` may be typed in (ModelScope: any `owner/name`, LoRAs too).' })
    anyModelId: boolean;

    @ApiProperty({ type: [ImageModelOfferDTO] })
    models: ImageModelOfferDTO[];

    @ApiProperty({ type: ImageProviderStatusDTO })
    status: ImageProviderStatusDTO;
}

export class PlayProviderOfferDTO implements PlayProviderOffer {
    @ApiProperty({ enum: PLAY_PROVIDERS })
    id: PlayProviderId;

    @ApiProperty({ description: 'Name to show.', example: 'NanoGPT subscription' })
    label: string;

    @ApiProperty({ description: 'Whether it can be chosen here: NanoGPT needs its key and `nanogpt` in TEXT_HOSTS on this server.' })
    available: boolean;
}

export class NanoGptPriceDTO {
    @ApiProperty({ description: 'USD per million input tokens.' })
    input: number;

    @ApiProperty({ description: 'USD per million output tokens.' })
    output: number;
}

export class NanoGptPlayModelDTO implements NanoGptPlayModel {
    @ApiProperty({ description: 'The value to send back as `nanoGptPlayModel`.', example: 'z-ai/glm-5.3' })
    id: string;

    @ApiProperty({ description: 'Name to show.', example: 'GLM 5.3' })
    name: string;

    @ApiProperty({ description: 'How many tokens it reads at most.', example: 1048576 })
    contextLength: number;

    @ApiProperty({ description: "NanoGPT's list price, for display only: the subscription pays it while the Weekly allowance lasts.", type: NanoGptPriceDTO })
    priceUsdPerMillion: NanoGptPriceDTO;

    @ApiProperty({ description: 'Whether it thinks before it answers.' })
    reasoning: boolean;

    @ApiProperty({ description: 'The reasoning effort it is sent: the least it lists.', enum: NANOGPT_EFFORTS })
    reasoningEffort: NanoGptEffort;

    @ApiProperty({ description: 'Whether it keeps to a JSON answer; when it does not, a play job that needs JSON (story drafts, rewrites) is written by GLM 5.3.' })
    structuredOutput: boolean;

    @ApiProperty({ description: 'Whether calls go by a Zero Data Retention route; show `Not private.` when false.' })
    zdr: boolean;

    @ApiProperty({ description: 'Whether its context holds a turn (`minContextTokens`); only such a model can be chosen.' })
    fitsTurns: boolean;
}

export class NanoGptPlayModelsResponseBodyDTO {
    @ApiProperty({ description: "Every text model on NanoGPT's subscription list, by name. Search them on the web side; none when the list could not be read.", type: [NanoGptPlayModelDTO] })
    models: NanoGptPlayModelDTO[];

    @ApiProperty({ description: 'The samplers every NanoGPT model is offered, with their ranges (no suggested values).', type: [SamplerOptionDTO] })
    samplers: SamplerOptionDTO[];

    @ApiProperty({ description: 'The least context a model needs to be chosen, in tokens.', example: 40000 })
    minContextTokens: number;

    @ApiProperty({ type: ImageProviderStatusDTO })
    status: ImageProviderStatusDTO;
}

export class SettingsResponseBodyDTO {
    @ApiProperty({ description: 'The current Settings.', type: SettingsDTO })
    settings: SettingsDTO;

    @ApiProperty({ description: 'The play models that can be chosen, with their prices.', type: [PlayModelOptionDTO] })
    playModels: PlayModelOptionDTO[];

    @ApiProperty({ description: 'Where the play model can be chosen from. NanoGPT models come from GET /settings/nanogpt-play-models.', type: [PlayProviderOfferDTO] })
    playProviders: PlayProviderOfferDTO[];

    @ApiProperty({ description: 'The Snapshot models that can be chosen.', type: [ImageModelOptionDTO] })
    imageModels: ImageModelOptionDTO[];

    @ApiProperty({
        description: "The image providers and their models, for `imageRoutes`. A saved route whose model is not in its provider's `models` still works (show it as no longer offered).",
        type: [ImageProviderOfferDTO],
    })
    imageProviders: ImageProviderOfferDTO[];

    @ApiProperty({ description: "What cutting one picture out costs now, in USD: 0 with the app's own background remover.", example: 0 })
    cutoutPriceUsd: number;

    @ApiProperty({ description: "Whether the app's own background remover is set up here, so a free cut-out can be asked for (`?with=own`).", example: true })
    freeCutout: boolean;

    @ApiProperty({ description: 'Whether a small picture is enlarged two times before its soft cut-out here (`?with=soft`): the cut-out then comes minutes after the request.', example: false })
    softCutoutEnlarges: boolean;

    @ApiProperty({ description: "What a cut-out made by Venice costs, in USD (`?with=venice`).", example: 0.03 })
    veniceCutoutPriceUsd: number;
}
