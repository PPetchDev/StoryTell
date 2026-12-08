import { Body, Controller, Delete, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { CharacterWardrobesManagerService } from '../../manager/story/character-wardrobes.service.js';
import { CreateWardrobeRequestBodyDTO, UpdateWardrobeRequestBodyDTO } from './dto/character-wardrobe.dto.js';
import { StoryResponseBodyDTO } from './dto/story.response.dto.js';

const Id = (name: string) => Param(name, ParseIntPipe);

/** A Character's Wardrobes and their pictures (.scratch/outfit-references/spec.md, "API"). Each answers the Story. */
@ApiTags('Stories')
@Controller('stories/:storyId/characters/:characterId/wardrobes')
export class CharacterWardrobesApiController {
    constructor(private readonly wardrobes: CharacterWardrobesManagerService) {}

    @Post()
    @ApiCreatedResponse({ type: StoryResponseBodyDTO, description: 'At the end of the list, with no picture; refused past four or under a name the Character has.' })
    add(@Id('storyId') storyId: number, @Id('characterId') characterId: number, @Body() body: CreateWardrobeRequestBodyDTO): Promise<StoryResponseBodyDTO> {
        return this.wardrobes.add(storyId, characterId, body);
    }

    @Patch(':wardrobeId')
    @ApiOkResponse({ type: StoryResponseBodyDTO })
    update(
        @Id('storyId') storyId: number,
        @Id('characterId') characterId: number,
        @Id('wardrobeId') wardrobeId: number,
        @Body() body: UpdateWardrobeRequestBodyDTO,
    ): Promise<StoryResponseBodyDTO> {
        return this.wardrobes.update(storyId, characterId, wardrobeId, body);
    }

    @Delete(':wardrobeId')
    @ApiOkResponse({ type: StoryResponseBodyDTO, description: 'The Wardrobe and its picture file are gone; the rest close up.' })
    remove(@Id('storyId') storyId: number, @Id('characterId') characterId: number, @Id('wardrobeId') wardrobeId: number): Promise<StoryResponseBodyDTO> {
        return this.wardrobes.remove(storyId, characterId, wardrobeId);
    }

    @Post(':wardrobeId/draw')
    @ApiCreatedResponse({
        type: StoryResponseBodyDTO,
        description: "One Qwen Image 3 Pro edit of the Reference image on the Alibaba Token Plan, waited on; it replaces the Wardrobe's picture. A failure is answered in words and keeps the old picture.",
    })
    draw(@Id('storyId') storyId: number, @Id('characterId') characterId: number, @Id('wardrobeId') wardrobeId: number): Promise<StoryResponseBodyDTO> {
        return this.wardrobes.draw(storyId, characterId, wardrobeId);
    }

    @Delete(':wardrobeId/picture')
    @ApiOkResponse({ type: StoryResponseBodyDTO, description: 'The picture and its file are gone; the Wardrobe and its words stay.' })
    removePicture(@Id('storyId') storyId: number, @Id('characterId') characterId: number, @Id('wardrobeId') wardrobeId: number): Promise<StoryResponseBodyDTO> {
        return this.wardrobes.removePicture(storyId, characterId, wardrobeId);
    }
}
