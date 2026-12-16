import { Body, Controller, Get, Param, ParseIntPipe, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { MapTerrainManagerService } from '../../manager/map-terrain/map-terrain.service.js';
import { MapTerrainResponseBodyDTO, SaveMapTerrainRequestBodyDTO } from './dto/map-terrain.dto.js';

const Id = (name: string) => Param(name, ParseIntPipe);

/**
 * A Story's Terrain, the ground of its Map (Shared/Terrain Audit/World-Map-Slice/API-contract.md).
 * Another Account's Story is a 404 (404.003.001) on both.
 */
@ApiTags('Map Terrain')
@Controller('stories/:storyId/map/terrain')
export class MapTerrainApiController {
    constructor(private readonly terrains: MapTerrainManagerService) {}

    @Get()
    @ApiOkResponse({ type: MapTerrainResponseBodyDTO, description: 'The saved Terrain, or all Grass with saved false. Never stores anything.' })
    get(@Id('storyId') storyId: number): Promise<MapTerrainResponseBodyDTO> {
        return this.terrains.get(storyId);
    }

    @Put()
    @ApiOkResponse({
        type: MapTerrainResponseBodyDTO,
        description:
            'Replaces the whole Terrain; all or none. Refused with a bad shape or letter (422.003.176), ' +
            'Forest (422.003.177) or Water touching Road without Grass between (422.003.178).',
    })
    save(@Id('storyId') storyId: number, @Body() body: SaveMapTerrainRequestBodyDTO): Promise<MapTerrainResponseBodyDTO> {
        return this.terrains.save(storyId, body.grid);
    }
}
