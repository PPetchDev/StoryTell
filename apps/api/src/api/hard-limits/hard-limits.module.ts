import { Module } from '@nestjs/common';

import { HardLimitsManagerModule } from '../../manager/hard-limits/hard-limits.module.js';
import { HardLimitsApiController } from './hard-limits.controller.js';

@Module({
    imports: [HardLimitsManagerModule],
    controllers: [HardLimitsApiController],
})
export class HardLimitsApiModule {}
