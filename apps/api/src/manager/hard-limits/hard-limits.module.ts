import { Module } from '@nestjs/common';

import { HardLimitsManagerService } from './hard-limits.service.js';

// AccountModelModule is global, so AccountModelService needs no import here.
@Module({
    providers: [HardLimitsManagerService],
    exports: [HardLimitsManagerService],
})
export class HardLimitsManagerModule {}
