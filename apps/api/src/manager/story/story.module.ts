import { Module } from '@nestjs/common';

import { DocumentModelModule } from '../../model/document/document.module.js';
import { StageModelModule } from '../../model/stage/stage.module.js';
import { ChatModelModule } from '../../model/chat/chat.module.js';
import { LedgerModelModule } from '../../model/ledger/ledger.module.js';
import { ReplaceRuleModelModule } from '../../model/replace-rule/replace-rule.module.js';
import { SettingsModelModule } from '../../model/settings/settings.module.js';
import { SnapshotModelModule } from '../../model/snapshot/snapshot.module.js';
import { StoryModelModule } from '../../model/story/story.module.js';
import { YourFaceModelModule } from '../../model/your-face/your-face.module.js';
import { ImageStoreModule } from '../../store/image/image-store.module.js';
import { ReadAloudManagerModule } from '../read-aloud/read-aloud.module.js';
import { VoiceManagerModule } from '../voice/voice.module.js';
import { StoryManagerService } from './story.service.js';
import { CharacterSecretsManagerService } from './character-secrets.service.js';
import { CharacterWardrobesManagerService } from './character-wardrobes.service.js';

@Module({
    imports: [StageModelModule, StoryModelModule, DocumentModelModule, ChatModelModule, LedgerModelModule, SnapshotModelModule, SettingsModelModule, ImageStoreModule, ReadAloudManagerModule, VoiceManagerModule, YourFaceModelModule, ReplaceRuleModelModule],
    providers: [StoryManagerService, CharacterSecretsManagerService, CharacterWardrobesManagerService],
    exports: [StoryManagerService, CharacterSecretsManagerService, CharacterWardrobesManagerService],
})
export class StoryManagerModule {}
