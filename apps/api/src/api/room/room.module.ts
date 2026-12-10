import { Module } from '@nestjs/common';

import { RoomManagerModule } from '../../manager/room/room.module.js';
import { RoomApiController } from './room.controller.js';

@Module({
    imports: [RoomManagerModule],
    controllers: [RoomApiController],
})
export class RoomApiModule {}
