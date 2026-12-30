import { Controller, Get, Param } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { RoomManagerService } from '../../manager/room/room.service.js';
import { PaintedRoomResponseBodyDTO } from './dto/painted-room.dto.js';

/** The painted Rooms' own data (.scratch/painted-rooms/spec.md): the one copy, the same for every Story and Chat. */
@ApiTags('Rooms')
@Controller('painted-rooms')
export class PaintedRoomApiController {
    constructor(private readonly rooms: RoomManagerService) {}

    @Get(':key')
    @ApiOkResponse({
        type: PaintedRoomResponseBodyDTO,
        description: 'Its ground, things, doors, things to use and townspeople with their texts. A key that is not a painted Room is 404.003.179.',
    })
    get(@Param('key') key: string): PaintedRoomResponseBodyDTO {
        return this.rooms.painted(key);
    }
}
