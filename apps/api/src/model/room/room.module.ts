import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ChatRoomCharacterEntity, ChatRoomStateEntity, ChatVisitedPlaceEntity } from './room.entities.js';
import { RoomModelService } from './room.service.js';

@Module({
    imports: [TypeOrmModule.forFeature([ChatVisitedPlaceEntity, ChatRoomStateEntity, ChatRoomCharacterEntity])],
    providers: [RoomModelService],
    exports: [RoomModelService],
})
export class RoomModelModule {}
