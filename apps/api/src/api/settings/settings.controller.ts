import { Body, Controller, Get, Param, Patch, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { AppConfig } from '../../config/app-config.js';
import { nanoGptPlayOptions, playModelOptions } from '../../manager/settings/play-model-options.js';
import { SettingsManagerService } from '../../manager/settings/settings.service.js';
import { SettingsResponse } from '../../model/settings/entities/settings.entity.js';
import { SamplersPathDTO, UpdateSamplersRequestBodyDTO, UpdateSettingsRequestBodyDTO } from './dto/settings.request.dto.js';
import { ALIBABA_SNAPSHOT_MODEL, IMAGE_CUTOUT_PRICE_USD, ModelGateway, SNAPSHOT_MODEL_PRICES, SnapshotModel, snapshotSizesOf } from '../../service/model-gateway/model-gateway.js';
import { ImageModelOptionDTO, NanoGptPlayModelsResponseBodyDTO, PlayProviderOfferDTO, SettingsResponseBodyDTO } from './dto/settings.response.dto.js';
import { OwnerOnly } from '../auth/public.decorator.js';
import { IMAGE_MODEL_NAMES } from '../../service/model-gateway/image-routes.js';
import { PLAY_PROVIDER_LABELS, PLAY_PROVIDERS } from '../../service/model-gateway/play-providers.js';

const IMAGE_MODEL_OPTIONS: ImageModelOptionDTO[] = (Object.keys(IMAGE_MODEL_NAMES) as SnapshotModel[]).map((id) => ({
    id,
    // The Alibaba model draws on the plan's Credits, not Venice money (.scratch/alibaba-snapshots/spec.md).
    label: id === ALIBABA_SNAPSHOT_MODEL ? `${IMAGE_MODEL_NAMES[id]} (Alibaba plan)` : `${IMAGE_MODEL_NAMES[id]} (Venice, $${SNAPSHOT_MODEL_PRICES[id]['1K'].toFixed(2)})`,
    sizes: snapshotSizesOf(id).map((size) => ({ size, priceUsd: SNAPSHOT_MODEL_PRICES[id][size]! })),
}));

@ApiTags('Settings')
@Controller('settings')
export class SettingsApiController {
    constructor(
        private readonly settingsManager: SettingsManagerService,
        private readonly gateway: ModelGateway,
        private readonly config: AppConfig,
    ) {}

    @Get()
    @ApiOkResponse({ type: SettingsResponseBodyDTO })
    async get(): Promise<SettingsResponseBodyDTO> {
        return this.respond(await this.settingsManager.getSettings());
    }

    // The Owner chooses Models, Sampling and credit settings for everyone (.scratch/accounts/spec.md: "Owner-only").
    @OwnerOnly()
    @Put()
    @ApiOkResponse({ type: SettingsResponseBodyDTO })
    async update(@Body() body: UpdateSettingsRequestBodyDTO): Promise<SettingsResponseBodyDTO> {
        return this.respond(await this.settingsManager.updateSettings(body));
    }

    /** The same change as PUT: only the fields sent change, and `imageRoutes` only the slots sent. */
    @OwnerOnly()
    @Patch()
    @ApiOkResponse({ type: SettingsResponseBodyDTO })
    async patch(@Body() body: UpdateSettingsRequestBodyDTO): Promise<SettingsResponseBodyDTO> {
        return this.respond(await this.settingsManager.updateSettings(body));
    }

    /**
     * The text models on the NanoGPT subscription, for the play model picker (.scratch/task-model-routes/spec.md,
     * "Text"). The list is read from NanoGPT at most once an hour; it is free and needs no key.
     */
    @OwnerOnly()
    @Get('nanogpt-play-models')
    @ApiOkResponse({ type: NanoGptPlayModelsResponseBodyDTO })
    async nanoGptPlayModels(): Promise<NanoGptPlayModelsResponseBodyDTO> {
        return nanoGptPlayOptions(await this.gateway.nanoGptPlayModels());
    }

    /** Sampling for one play model, built-in or the NanoGPT one chosen (its id URL-encoded). "Reset to defaults" is this with all four null. */
    @OwnerOnly()
    @Put('samplers/:playModel')
    @ApiOkResponse({ type: SettingsResponseBodyDTO })
    async updateSamplers(
        @Param() path: SamplersPathDTO,
        @Body() body: UpdateSamplersRequestBodyDTO,
    ): Promise<SettingsResponseBodyDTO> {
        return this.respond(await this.settingsManager.updateSamplers(path.playModel, body));
    }

    /** The Alibaba model is offered only where an Alibaba key is set. */
    private imageModelOptions(): ImageModelOptionDTO[] {
        return this.gateway.alibabaAvailable() ? IMAGE_MODEL_OPTIONS : IMAGE_MODEL_OPTIONS.filter((option) => option.id !== ALIBABA_SNAPSHOT_MODEL);
    }

    private playProviders(): PlayProviderOfferDTO[] {
        return PLAY_PROVIDERS.map((id) => ({ id, label: PLAY_PROVIDER_LABELS[id], available: this.gateway.playProviderAvailable(id) }));
    }

    private async respond(settings: SettingsResponse): Promise<SettingsResponseBodyDTO> {
        return { settings, playModels: playModelOptions(this.config.textHosts), playProviders: this.playProviders(), imageModels: this.imageModelOptions(), imageProviders: await this.gateway.imageProviders(), cutoutPriceUsd: this.gateway.cutoutPriceUsd(), freeCutout: this.gateway.ownCutoutAvailable(), softCutoutEnlarges: this.gateway.softCutoutEnlarges(), veniceCutoutPriceUsd: IMAGE_CUTOUT_PRICE_USD };
    }
}
