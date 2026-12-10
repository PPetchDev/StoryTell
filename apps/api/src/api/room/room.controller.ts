import { Body, Controller, Get, Param, ParseIntPipe, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { RoomManagerService } from '../../manager/room/room.service.js';
import { ChatRoomResponseBodyDTO, ChatRoomsResponseBodyDTO, SetRoomStateRequestBodyDTO } from './dto/room.dto.js';

const Id = (name: string) => Param(name, ParseIntPipe);

/**
 * Rooms of Places in a Chat (Map step 2b). A Place's room opens when the Chat is at it now or has
 * been there. Nothing here changes the Chat's Place, its Memories or its Turns.
 */
@ApiTags('Rooms')
@Controller('stories/:storyId/chats/:chatId/rooms')
export class RoomApiController {
    constructor(private readonly rooms: RoomManagerService) {}

    @Get()
    @ApiOkResponse({ type: ChatRoomsResponseBodyDTO, description: 'Every Place of the Story with whether its room is open to this Chat.' })
    list(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatRoomsResponseBodyDTO> {
        return this.rooms.list(storyId, chatId);
    }

    @Get(':placeId')
    @ApiOkResponse({
        type: ChatRoomResponseBodyDTO,
        description: 'The room as laid out, with where people last stood. A Chat or Place not in this Story is a 404 (404.004.001, 404.003.160); a Place not open is 403.004.143.',
    })
    get(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Id('placeId') placeId: number): Promise<ChatRoomResponseBodyDTO> {
        return this.rooms.get(storyId, chatId, placeId);
    }

    @Put(':placeId/state')
    @ApiOkResponse({
        type: ChatRoomResponseBodyDTO,
        description:
            'Saves where the owner and Characters stand; all or none. Refused as the GET is, with a Character not in the Story (404.003.002), ' +
            'or a spot off the 15 by 18 grid or a Character listed twice (400).',
    })
    setState(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('placeId') placeId: number,
        @Body() body: SetRoomStateRequestBodyDTO,
    ): Promise<ChatRoomResponseBodyDTO> {
        const owner = body.owner === undefined ? undefined : body.owner === null ? null : { col: body.owner.col, row: body.owner.row };
        const characters = (body.characters ?? []).map(({ characterId, col, row }) => ({ characterId, col, row }));
        return this.rooms.setState(storyId, chatId, placeId, owner, characters);
    }
}
