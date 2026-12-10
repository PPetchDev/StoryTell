import { Module } from '@nestjs/common';

import { RoomModelModule } from '../../model/room/room.module.js';
import { StageModelModule } from '../../model/stage/stage.module.js';
import { ChatManagerModule } from '../chat/chat.module.js';
import { RoomManagerService } from './room.service.js';

@Module({
    imports: [ChatManagerModule, StageModelModule, RoomModelModule],
    providers: [RoomManagerService],
    exports: [RoomManagerService],
})
export class RoomManagerModule {}
