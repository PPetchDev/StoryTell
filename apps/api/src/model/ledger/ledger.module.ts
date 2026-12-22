import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ArcStepEntity } from './entities/arc-step.entity.js';
import { BeliefChangeEntity } from './entities/belief-change.entity.js';
import { BondChangeEntity } from './entities/bond-change.entity.js';
import { BondStretchEntity } from './entities/bond-stretch.entity.js';
import { ChatArcDirectionEntity } from './entities/chat-arc-direction.entity.js';
import { MemoryChangeEntity } from './entities/memory-change.entity.js';
import { SceneAdvanceEntity } from './entities/scene-advance.entity.js';
import { SuddenEventStepEntity } from './entities/sudden-event-step.entity.js';
import { DetailChangeEntity } from './entities/detail-change.entity.js';
import { DiaryEntryEntity } from './entities/diary-entry.entity.js';
import { MeanwhileEntity } from './entities/meanwhile.entity.js';
import { EndingReachedEntity } from './entities/ending-reached.entity.js';
import { SecretRevealEntity } from './entities/secret-reveal.entity.js';
import { TimeChangeEntity } from './entities/time-change.entity.js';
import { LedgerModelService } from './ledger.service.js';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            BondChangeEntity,
            BondStretchEntity,
            ArcStepEntity,
            SceneAdvanceEntity,
            TimeChangeEntity,
            SuddenEventStepEntity,
            DetailChangeEntity,
            DiaryEntryEntity,
            MeanwhileEntity,
            EndingReachedEntity,
            SecretRevealEntity,
            ChatArcDirectionEntity,
            MemoryChangeEntity,
            BeliefChangeEntity,
        ]),
    ],
    providers: [LedgerModelService],
    exports: [LedgerModelService],
})
export class LedgerModelModule {}
