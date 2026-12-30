import { Module } from '@nestjs/common';

import { RoomManagerModule } from '../../manager/room/room.module.js';
import { PaintedRoomApiController } from './painted-room.controller.js';
import { RoomApiController } from './room.controller.js';

@Module({
    imports: [RoomManagerModule],
    controllers: [RoomApiController, PaintedRoomApiController],
})
export class RoomApiModule {}
