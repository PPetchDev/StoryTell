import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { RoomManagerService } from '../../manager/room/room.service.js';
import { ChatPlacesResponseBodyDTO } from '../place/dto/place.dto.js';

/** The Places a Chat is told of (.scratch/world-map/spec.md). `stories/:storyId/places` is the author's, with every one. */
@ApiTags('Places')
@Controller('stories/:storyId/chats/:chatId/places')
export class ChatPlacesApiController {
    constructor(private readonly rooms: RoomManagerService) {}

    @Get()
    @ApiOkResponse({ type: ChatPlacesResponseBodyDTO, description: 'What the World Map and every Room of a Chat show names from. A Place hidden until visited is not in it before the Chat has been there.' })
    list(@Param('storyId', ParseIntPipe) storyId: number, @Param('chatId', ParseIntPipe) chatId: number): Promise<ChatPlacesResponseBodyDTO> {
        return this.rooms.places(storyId, chatId);
    }
}
