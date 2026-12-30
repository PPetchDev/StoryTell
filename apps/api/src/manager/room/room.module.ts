import { Module } from '@nestjs/common';

import { RoomModelModule } from '../../model/room/room.module.js';
import { StageModelModule } from '../../model/stage/stage.module.js';
import { ChatManagerModule } from '../chat/chat.module.js';
import { PlaceManagerModule } from '../place/place.module.js';
import { RoomManagerService } from './room.service.js';

@Module({
    imports: [ChatManagerModule, StageModelModule, RoomModelModule, PlaceManagerModule],
    providers: [RoomManagerService],
    exports: [RoomManagerService],
})
export class RoomManagerModule {}
