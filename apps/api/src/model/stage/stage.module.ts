import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { OutfitSpriteEntity, PlacePictureEntity, StoryPaintedMapEntity, StoryPlaceEntity } from './stage.entities.js';
import { StageModelService } from './stage.service.js';

@Module({
    imports: [TypeOrmModule.forFeature([PlacePictureEntity, OutfitSpriteEntity, StoryPlaceEntity, StoryPaintedMapEntity])],
    providers: [StageModelService],
    exports: [StageModelService],
})
export class StageModelModule {}
