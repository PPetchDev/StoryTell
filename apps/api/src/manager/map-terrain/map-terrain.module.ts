import { Module } from '@nestjs/common';

import { MapTerrainModelModule } from '../../model/map-terrain/map-terrain.module.js';
import { StoryModelModule } from '../../model/story/story.module.js';
import { MapTerrainManagerService } from './map-terrain.service.js';

@Module({
    imports: [StoryModelModule, MapTerrainModelModule],
    providers: [MapTerrainManagerService],
    exports: [MapTerrainManagerService],
})
export class MapTerrainManagerModule {}
