import { Module } from '@nestjs/common';

import { SettingsModelModule } from '../../model/settings/settings.module.js';
import { StageModelModule } from '../../model/stage/stage.module.js';
import { ImageStoreModule } from '../../store/image/image-store.module.js';
import { StoryManagerModule } from '../story/story.module.js';
import { PlaceManagerService } from './place.service.js';

@Module({
    imports: [StoryManagerModule, SettingsModelModule, StageModelModule, ImageStoreModule],
    providers: [PlaceManagerService],
    exports: [PlaceManagerService],
})
export class PlaceManagerModule {}
