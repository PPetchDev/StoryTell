import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CharacterExpressionEntity } from './entities/character-expression.entity.js';
import { ReferenceCutoutEntity } from './entities/reference-cutout.entity.js';
import { CharacterSecretEntity } from './entities/character-secret.entity.js';
import { CharacterWardrobeEntity } from './entities/character-wardrobe.entity.js';
import { CharacterEntity } from './entities/character.entity.js';
import { LoreEntryEntity } from './entities/lore-entry.entity.js';
import { RoleCutoutEntity } from './entities/role-cutout.entity.js';
import { RoleEntity } from './entities/role.entity.js';
import { SceneEntity } from './entities/scene.entity.js';
import { SceneBondGateEntity } from './entities/scene-bond-gate.entity.js';
import { SuddenEventEntity } from './entities/sudden-event.entity.js';
import { EndingEntity } from './entities/ending.entity.js';
import { LoreSetEntity, StoryLoreSetEntity } from './entities/lore-set.entity.js';
import { StartingBeliefEntity } from './entities/starting-belief.entity.js';
import { StartingBondEntity } from './entities/starting-bond.entity.js';
import { StoryEntity } from './entities/story.entity.js';
import { StoryModelService } from './story.service.js';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            StoryEntity,
            RoleEntity,
            CharacterEntity,
            CharacterExpressionEntity,
            ReferenceCutoutEntity,
            RoleCutoutEntity,
            CharacterSecretEntity,
            CharacterWardrobeEntity,
            StartingBondEntity,
            StartingBeliefEntity,
            SceneBondGateEntity,
            SceneEntity,
            SuddenEventEntity,
            EndingEntity,
            LoreSetEntity,
            StoryLoreSetEntity,
            LoreEntryEntity,
        ]),
    ],
    providers: [StoryModelService],
    exports: [StoryModelService],
})
export class StoryModelModule {}
