import { Module } from '@nestjs/common';

import { MapTerrainManagerModule } from '../../manager/map-terrain/map-terrain.module.js';
import { MapTerrainApiController } from './map-terrain.controller.js';

@Module({
    imports: [MapTerrainManagerModule],
    controllers: [MapTerrainApiController],
})
export class MapTerrainApiModule {}
