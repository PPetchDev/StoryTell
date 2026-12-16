import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { StoryMapTerrainEntity } from './map-terrain.entities.js';
import { MapTerrainModelService } from './map-terrain.service.js';

@Module({
    imports: [TypeOrmModule.forFeature([StoryMapTerrainEntity])],
    providers: [MapTerrainModelService],
    exports: [MapTerrainModelService],
})
export class MapTerrainModelModule {}
