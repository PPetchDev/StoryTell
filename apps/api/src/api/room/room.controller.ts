import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { RoomManagerService } from '../../manager/room/room.service.js';
import { ChatRoomResponseBodyDTO, ChatRoomsResponseBodyDTO, offTheGrid, SetRoomStateRequestBodyDTO } from './dto/room.dto.js';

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
    @ApiOkResponse({ type: ChatRoomsResponseBodyDTO, description: 'Every Place of the Story with whether its room is open to this Chat; one hidden from it is left out.' })
    list(@Id('storyId') storyId: number, @Id('chatId') chatId: number): Promise<ChatRoomsResponseBodyDTO> {
        return this.rooms.list(storyId, chatId);
    }

    @Get(':placeId')
    @ApiOkResponse({
        type: ChatRoomResponseBodyDTO,
        description:
            'The room as laid out, with where people last stood. A painted Room also answers `kind` and `painted`: its key, the Chat\'s Time of day and its doors. A Chat or Place not in this Story, or a Place hidden from the Chat, is a 404 (404.004.001, 404.003.160); a Place not open is 403.004.143.',
    })
    get(@Id('storyId') storyId: number, @Id('chatId') chatId: number, @Id('placeId') placeId: number): Promise<ChatRoomResponseBodyDTO> {
        return this.rooms.get(storyId, chatId, placeId);
    }

    @Put(':placeId/state')
    @ApiOkResponse({
        type: ChatRoomResponseBodyDTO,
        description:
            'Saves where the owner and Characters stand; all or none. Refused as the GET is, with a Character not in the Story (404.003.002), ' +
            'a spot off the 15 by 18 grid or between its tiles or a Character listed twice (400), or in a painted Room a spot where nobody can stand (422.004.149).',
    })
    async setState(
        @Id('storyId') storyId: number,
        @Id('chatId') chatId: number,
        @Id('placeId') placeId: number,
        @Body() body: SetRoomStateRequestBodyDTO,
    ): Promise<ChatRoomResponseBodyDTO> {
        const owner = body.owner === undefined ? undefined : body.owner === null ? null : { col: body.owner.col, row: body.owner.row };
        const characters = (body.characters ?? []).map(({ characterId, col, row }) => ({ characterId, col, row }));
        // A spot fits the kind of Room it is in; a grid Room refuses one off its grid before anything else.
        const problems = offTheGrid(body);
        if (problems.length > 0 && !(await this.rooms.isPainted(storyId, chatId, placeId))) throw new BadRequestException(problems);
        return this.rooms.setState(storyId, chatId, placeId, owner, characters);
    }
}
