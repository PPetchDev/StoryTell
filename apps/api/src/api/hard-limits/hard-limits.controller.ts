import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { HardLimitsManagerService } from '../../manager/hard-limits/hard-limits.service.js';
import { HardLimitsRequestBodyDTO } from './dto/hard-limits.request.dto.js';
import { HardLimitsResponseBodyDTO } from './dto/hard-limits.response.dto.js';

/**
 * The current Account's Hard limits (.scratch/hard-limits/spec.md). A Story's own are a field of
 * the Story (`PATCH /api/stories/:storyId`).
 */
@ApiTags('Hard limits')
@Controller('hard-limits')
export class HardLimitsApiController {
    constructor(private readonly hardLimits: HardLimitsManagerService) {}

    @Get()
    @ApiOkResponse({ type: HardLimitsResponseBodyDTO })
    async get(): Promise<HardLimitsResponseBodyDTO> {
        return { hardLimits: await this.hardLimits.get() };
    }

    @Put()
    @ApiOkResponse({ type: HardLimitsResponseBodyDTO })
    async set(@Body() body: HardLimitsRequestBodyDTO): Promise<HardLimitsResponseBodyDTO> {
        return { hardLimits: await this.hardLimits.set(body.text) };
    }
}
