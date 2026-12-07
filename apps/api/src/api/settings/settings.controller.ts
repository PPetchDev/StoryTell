import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { AppConfig } from '../../config/app-config.js';
import { playModelOptions } from '../../manager/settings/play-model-options.js';
import { SettingsManagerService } from '../../manager/settings/settings.service.js';
import { SettingsResponse } from '../../model/settings/entities/settings.entity.js';
import { SamplersPathDTO, UpdateSamplersRequestBodyDTO, UpdateSettingsRequestBodyDTO } from './dto/settings.request.dto.js';
import { ALIBABA_SNAPSHOT_MODEL, IMAGE_CUTOUT_PRICE_USD, ModelGateway, SNAPSHOT_MODEL_PRICES, SnapshotModel, snapshotSizesOf } from '../../service/model-gateway/model-gateway.js';
import { ImageModelOptionDTO, SettingsResponseBodyDTO } from './dto/settings.response.dto.js';
import { OwnerOnly } from '../auth/public.decorator.js';

const IMAGE_MODEL_NAMES: Record<SnapshotModel, string> = {
    'seedream-v4-edit': 'Seedream V4.5 edit',
    'seedream-v5-pro-edit': 'Seedream V5 Pro edit',
    'qwen-edit-uncensored': 'Qwen edit uncensored',
    'wan2.7-image': 'Wan 2.7',
};

const IMAGE_MODEL_OPTIONS: ImageModelOptionDTO[] = (Object.keys(IMAGE_MODEL_NAMES) as SnapshotModel[]).map((id) => ({
    id,
    // Wan draws on the Alibaba plan's Credits, not Venice money (.scratch/alibaba-snapshots/spec.md).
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

    /** Sampling for one play model. "Reset to defaults" is this with all four null. */
    @OwnerOnly()
    @Put('samplers/:playModel')
    @ApiOkResponse({ type: SettingsResponseBodyDTO })
    async updateSamplers(
        @Param() path: SamplersPathDTO,
        @Body() body: UpdateSamplersRequestBodyDTO,
    ): Promise<SettingsResponseBodyDTO> {
        return this.respond(await this.settingsManager.updateSamplers(path.playModel, body));
    }

    /** Wan 2.7 is offered only where an Alibaba key is set. */
    private imageModelOptions(): ImageModelOptionDTO[] {
        return this.gateway.alibabaAvailable() ? IMAGE_MODEL_OPTIONS : IMAGE_MODEL_OPTIONS.filter((option) => option.id !== ALIBABA_SNAPSHOT_MODEL);
    }

    private respond(settings: SettingsResponse): SettingsResponseBodyDTO {
        return { settings, playModels: playModelOptions(this.config.textHosts), imageModels: this.imageModelOptions(), cutoutPriceUsd: this.gateway.cutoutPriceUsd(), freeCutout: this.gateway.ownCutoutAvailable(), softCutoutEnlarges: this.gateway.softCutoutEnlarges(), veniceCutoutPriceUsd: IMAGE_CUTOUT_PRICE_USD };
    }
}
