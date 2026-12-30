import { Module } from '@nestjs/common';

import { RoomManagerModule } from '../../manager/room/room.module.js';
import { ChatPlacesApiController } from './chat-places.controller.js';
import { PaintedRoomApiController } from './painted-room.controller.js';
import { RoomApiController } from './room.controller.js';

@Module({
    imports: [RoomManagerModule],
    controllers: [RoomApiController, PaintedRoomApiController, ChatPlacesApiController],
})
export class RoomApiModule {}
