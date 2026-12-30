import { Body, Controller, Delete, Get, Param, ParseEnumPipe, ParseIntPipe, Patch, Post, Put, UploadedFile, UseFilters, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';

import { NoImageFileError } from '../../errors/image.errors.js';

import { PlaceManagerService } from '../../manager/place/place.service.js';
import type { StageLight } from '../../model/stage/stage.entities.js';
import { MAX_UPLOAD_MB, UploadTooLargeFilter } from '../expression/expression.controller.js';
import { SetPaintedRoomRequestBodyDTO } from '../room/dto/painted-room.dto.js';
import { PlaceRoomResponseBodyDTO, SetPlaceRoomRequestBodyDTO } from '../room/dto/room.dto.js';
import {
    AddPlaceRequestBodyDTO,
    ChangePlaceRequestBodyDTO,
    DrawPlaceRequestBodyDTO,
    PlaceLayoutRequestBodyDTO,
    PlacesResponseBodyDTO,
    RemoveMetPlaceRequestBodyDTO,
    SetPaintedMapRequestBodyDTO,
    UploadPlaceRequestBodyDTO,
} from './dto/place.dto.js';

const Id = (name: string) => Param(name, ParseIntPipe);

/** Day, evening or night; anything else is a 400. */
const Light = () => Param('light', new ParseEnumPipe({ day: 'day', evening: 'evening', night: 'night' }));

/** The part of a multer file this controller reads. */
interface UploadedImage {
    buffer: Buffer;
}

/** Places drawn ahead (.scratch/places-ahead/spec.md). Every write answers the Story's Places. */
@ApiTags('Places')
@Controller('stories/:storyId/places')
export class PlaceApiController {
    constructor(private readonly places: PlaceManagerService) {}

    @Get()
    @ApiOkResponse({ type: PlacesResponseBodyDTO })
    list(@Id('storyId') storyId: number): Promise<PlacesResponseBodyDTO> {
        return this.places.list(storyId);
    }

    @Post()
    @ApiCreatedResponse({ type: PlacesResponseBodyDTO, description: 'Refused with no name, a name the Story has, or a 31st Place (422.003.161).' })
    add(@Id('storyId') storyId: number, @Body() body: AddPlaceRequestBodyDTO): Promise<PlacesResponseBodyDTO> {
        return this.places.add(storyId, body);
    }

    /** Before `:placeId`, so "met" is never read as an id. */
    @Post('met/remove')
    @ApiCreatedResponse({ type: PlacesResponseBodyDTO, description: "Removes a place met in play: its pictures, by its key. A Place's own key is left alone." })
    removeMet(@Id('storyId') storyId: number, @Body() body: RemoveMetPlaceRequestBodyDTO): Promise<PlacesResponseBodyDTO> {
        return this.places.removeMet(storyId, body.key);
    }

    /** Before `:placeId`, so "layout" is never read as an id. */
    @Patch('layout')
    @ApiOkResponse({
        type: PlacesResponseBodyDTO,
        description:
            'Lays several Places out on the Map at once; all or none. Refused with a Place this Story does not have (404.003.160), ' +
            'a Place listed twice or an x without its y (422.003.161), or x, y or floor out of range (400).',
    })
    arrange(@Id('storyId') storyId: number, @Body() body: PlaceLayoutRequestBodyDTO): Promise<PlacesResponseBodyDTO> {
        return this.places.arrange(storyId, body.places);
    }

    /** One word after "places", so never an id: every PUT of a Place has more. */
    @Put('world-map')
    @ApiOkResponse({
        type: PlacesResponseBodyDTO,
        description:
            "Gives the Story a painted World Map by its key, each spot tied to the Story's Place of that name, or none with key null. " +
            'Refused with a key that is not one (404.003.181), or when the Story has none of its Places (422.003.161).',
    })
    setPaintedMap(@Id('storyId') storyId: number, @Body() body: SetPaintedMapRequestBodyDTO): Promise<PlacesResponseBodyDTO> {
        return this.places.setPaintedMap(storyId, body.key);
    }

    @Patch(':placeId')
    @ApiOkResponse({ type: PlacesResponseBodyDTO, description: 'A new name takes its pictures along. Refused with a bigger Place outside the Story (404.003.160), or one it cannot lie inside (422.003.161).' })
    change(@Id('storyId') storyId: number, @Id('placeId') placeId: number, @Body() body: ChangePlaceRequestBodyDTO): Promise<PlacesResponseBodyDTO> {
        return this.places.change(storyId, placeId, body);
    }

    @Delete(':placeId')
    @ApiOkResponse({ type: PlacesResponseBodyDTO, description: 'Removes the Place and its pictures.' })
    remove(@Id('storyId') storyId: number, @Id('placeId') placeId: number): Promise<PlacesResponseBodyDTO> {
        return this.places.remove(storyId, placeId);
    }

    @Get(':placeId/room')
    @ApiOkResponse({ type: PlaceRoomResponseBodyDTO, description: "The Place's room as the author laid it out (Map step 2b); room is null until then." })
    room(@Id('storyId') storyId: number, @Id('placeId') placeId: number): Promise<PlaceRoomResponseBodyDTO> {
        return this.places.room(storyId, placeId);
    }

    @Put(':placeId/room')
    @ApiOkResponse({
        type: PlaceRoomResponseBodyDTO,
        description:
            'Lays out the room, or clears it with room null; all or none. Refused with a door to a Place outside the Story (404.003.160), ' +
            'a broken layout rule, a door to its own Place or two doors to one Place (422.003.175), a Place with a painted Room (409.003.180), or a wrong type, unknown piece, over 30 pieces or 8 doors (400).',
    })
    setRoom(@Id('storyId') storyId: number, @Id('placeId') placeId: number, @Body() body: SetPlaceRoomRequestBodyDTO): Promise<PlaceRoomResponseBodyDTO> {
        return this.places.setRoom(storyId, placeId, body.room);
    }

    @Put(':placeId/painted-room')
    @ApiOkResponse({
        type: PlaceRoomResponseBodyDTO,
        description:
            'Gives the Place a painted Room by its key, or a grid Room again with key null; a change clears where people stood there, but for another layout of the same town. ' +
            'Refused with a key that is not a painted Room (404.003.179), or a Place with a room laid out (409.003.180).',
    })
    setPaintedRoom(@Id('storyId') storyId: number, @Id('placeId') placeId: number, @Body() body: SetPaintedRoomRequestBodyDTO): Promise<PlaceRoomResponseBodyDTO> {
        return this.places.setPaintedRoom(storyId, placeId, body.key);
    }

    @Post(':placeId/draw')
    @ApiCreatedResponse({
        type: PlacesResponseBodyDTO,
        description:
            'Draws it in that light now, replacing any picture there: one `place_picture` call. Refused before any call where Places are drawn on Venice and its pool is used up (402.001.004), ' +
            'evening or night with no day picture (409.003.163), or while it draws (409.003.162). Drawn on a host that costs nothing, a failure there is the error (429.001.007 with ModelScope\'s free quota used up): no paid host draws it instead.',
    })
    draw(@Id('storyId') storyId: number, @Id('placeId') placeId: number, @Body() body: DrawPlaceRequestBodyDTO): Promise<PlacesResponseBodyDTO> {
        return this.places.draw(storyId, placeId, body.light);
    }

    @Put(':placeId/pictures/:light')
    @UseFilters(UploadTooLargeFilter)
    @UseInterceptors(FileInterceptor('image', { limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1 } }))
    @ApiConsumes('multipart/form-data')
    @ApiParam({ name: 'light', enum: ['day', 'evening', 'night'] })
    @ApiBody({ type: UploadPlaceRequestBodyDTO })
    @ApiOkResponse({
        type: PlacesResponseBodyDTO,
        description:
            'The picture is now the Place in that light, replacing any there; no call and no credit. Any light, with or without a day picture. ' +
            'Refused with no file (400.002.008), a file that is not a picture (415.002.009), over 15 MB (413.002.010), or while that light draws (409.003.162).',
    })
    upload(
        @Id('storyId') storyId: number,
        @Id('placeId') placeId: number,
        @Light() light: StageLight,
        @UploadedFile() file: UploadedImage | undefined,
    ): Promise<PlacesResponseBodyDTO> {
        if (!file) throw new NoImageFileError();
        return this.places.upload(storyId, placeId, light, file.buffer);
    }
}
