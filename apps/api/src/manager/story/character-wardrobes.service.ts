import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

import { InvalidWardrobeError, NoWardrobeWordsError, NoReferenceImageForWardrobeError, WardrobeLimitError, WardrobeNotFoundError } from '../../errors/wardrobe.errors.js';
import { CharacterNotFoundError, StoryNotFoundError } from '../../errors/story.errors.js';
import { CharacterWardrobeEntity, MAX_WARDROBES } from '../../model/story/entities/character-wardrobe.entity.js';
import { CharacterEntity } from '../../model/story/entities/character.entity.js';
import { SettingsModelService } from '../../model/settings/settings.service.js';
import { StoryModelService } from '../../model/story/story.service.js';
import { ModelGateway } from '../../service/model-gateway/model-gateway.js';
import { ImageStoreService } from '../../store/image/image-store.service.js';
import { wardrobePrompt } from './wardrobe-prompt.js';
import { StoryDetail, StoryManagerService } from './story.service.js';

export interface NewWardrobe {
    name: string;
    words?: string;
}

/** A change to one Wardrobe: the fields sent change. */
export interface WardrobeFields {
    name?: string;
    words?: string;
    /** Where it moves in the list, 0 first; the others keep their order around it. */
    position?: number;
}

/** Where a Wardrobe's picture goes: a fresh token per draw, so a browser never shows a replaced picture from its cache. */
export function wardrobeImagePath(storyId: number, characterId: number, wardrobeId: number, extension: string): string {
    return `wardrobes/story-${storyId}/character-${characterId}-wardrobe-${wardrobeId}-${randomBytes(6).toString('hex')}.${extension}`;
}

/**
 * A Character's Wardrobes (.scratch/outfit-references/spec.md, "API"): create, update, delete, and draw
 * or remove a Wardrobe's picture. Each change answers the whole Story. The picture is drawn by Qwen Image 3 Pro
 * on the Alibaba Token Plan only here, on the author's press, never in the background. Removing a
 * Character or a Story, and Duplicate, handle Wardrobe files in the Story authoring module.
 */
@Injectable()
export class CharacterWardrobesManagerService {
    private readonly logger = new Logger(CharacterWardrobesManagerService.name);

    constructor(
        private readonly storyModel: StoryModelService,
        private readonly storyManager: StoryManagerService,
        private readonly imageStore: ImageStoreService,
        private readonly gateway: ModelGateway,
        private readonly settingsModel: SettingsModelService,
    ) {}

    /** A new Wardrobe with no picture at the end of the Character's list; refused past four or under a name it already has. */
    async add(storyId: number, characterId: number, fields: NewWardrobe): Promise<StoryDetail> {
        const character = await this.character(storyId, characterId);
        const wardrobes = character.wardrobes ?? [];
        if (wardrobes.length >= MAX_WARDROBES) throw new WardrobeLimitError(MAX_WARDROBES);
        const name = this.cleanName(fields.name, wardrobes);
        await this.storyModel.addWardrobe(character.id, wardrobes.length, name, fields.words ?? '');
        return this.saved(storyId);
    }

    /** Its name, its words, its place in the list, or any of them. A picture whose words changed reads as stale. */
    async update(storyId: number, characterId: number, wardrobeId: number, fields: WardrobeFields): Promise<StoryDetail> {
        const character = await this.character(storyId, characterId);
        const wardrobes = character.wardrobes ?? [];
        const wardrobe = this.find(character, wardrobeId);
        if (fields.position !== undefined && fields.position >= wardrobes.length) {
            throw new InvalidWardrobeError(`its place must be from 0 to ${wardrobes.length - 1}.`);
        }
        if (fields.name !== undefined) wardrobe.name = this.cleanName(fields.name, wardrobes.filter((other) => other.id !== wardrobe.id));
        if (fields.words !== undefined) wardrobe.words = fields.words;
        if (fields.name !== undefined || fields.words !== undefined) await this.storyModel.saveWardrobe(wardrobe);
        if (fields.position !== undefined) {
            const order = wardrobes.filter((other) => other.id !== wardrobe.id).map((other) => other.id);
            order.splice(fields.position, 0, wardrobe.id);
            await this.storyModel.setWardrobeOrder(order);
        }
        return this.saved(storyId);
    }

    /** Removes it and its picture file; the rest close up. */
    async remove(storyId: number, characterId: number, wardrobeId: number): Promise<StoryDetail> {
        const character = await this.character(storyId, characterId);
        const wardrobe = this.find(character, wardrobeId);
        const rest = (character.wardrobes ?? []).filter((other) => other.id !== wardrobeId).map((other) => other.id);
        await this.storyModel.removeWardrobe(wardrobe.id, rest);
        if (wardrobe.imagePath) await this.removeFile(wardrobe.imagePath);
        return this.saved(storyId);
    }

    /**
     * Draws the Wardrobe's picture from the Character's Reference image: one edit by the Wardrobe route
     * (Qwen Image 3 Pro on Alibaba unless Settings say otherwise), waited on here, then stored, replacing
     * any picture there and its file. Refused before any call without a Reference image, without words,
     * or without a key for the route's provider. A failed draw is the error, in words,
     * and the picture it had stays.
     */
    async draw(storyId: number, characterId: number, wardrobeId: number): Promise<StoryDetail> {
        const character = await this.character(storyId, characterId);
        const wardrobe = this.find(character, wardrobeId);
        if (!character.referenceImagePath) throw new NoReferenceImageForWardrobeError();
        const words = wardrobe.words.trim();
        if (words === '') throw new NoWardrobeWordsError();
        // Wardrobe has no Venice fallback: a route whose provider has no key here, or whose model cannot edit, is refused before any call.
        await this.gateway.quoteImage('wardrobe_reference', 1, await this.settingsModel.get());
        const reference = await this.imageStore.read(character.referenceImagePath);
        const result = await this.gateway.generateImage({
            kind: 'wardrobe_reference',
            prompt: wardrobePrompt(words),
            referenceImages: [reference],
            servedFor: { storyId },
        });
        const extension = ImageStoreService.extensionFor(result.image.mimeType) ?? 'png';
        const imagePath = wardrobeImagePath(storyId, characterId, wardrobeId, extension);
        await this.imageStore.write(imagePath, result.image.bytes);
        let previous: string | null | false;
        try {
            previous = await this.storyModel.setWardrobePicture(wardrobe.id, imagePath, wardrobe.words);
        } catch (error) {
            await this.removeFile(imagePath);
            throw error;
        }
        // Deleted while it was drawn: the picture belongs to no Wardrobe.
        if (previous === false) {
            await this.removeFile(imagePath);
            throw new WardrobeNotFoundError();
        }
        if (previous && previous !== imagePath) await this.removeFile(previous);
        return this.saved(storyId);
    }

    /** Removes the Wardrobe's picture and its file; the Wardrobe and its words stay. Not an error when there is none. */
    async removePicture(storyId: number, characterId: number, wardrobeId: number): Promise<StoryDetail> {
        const character = await this.character(storyId, characterId);
        const wardrobe = this.find(character, wardrobeId);
        if (wardrobe.imagePath) {
            const previous = await this.storyModel.setWardrobePicture(wardrobe.id, null, null);
            if (previous) await this.removeFile(previous);
        }
        return this.saved(storyId);
    }

    /** A name as stored: trimmed, not blank, and not one the Character already has in any case. */
    private cleanName(name: string, others: CharacterWardrobeEntity[]): string {
        const trimmed = name.trim();
        if (trimmed === '') throw new InvalidWardrobeError('it needs a name.');
        const key = trimmed.toLowerCase();
        if (others.some((other) => other.name.toLowerCase() === key)) throw new InvalidWardrobeError(`this Character already has a Wardrobe named "${trimmed}".`);
        return trimmed;
    }

    private find(character: CharacterEntity, wardrobeId: number): CharacterWardrobeEntity {
        const wardrobe = (character.wardrobes ?? []).find((candidate) => candidate.id === wardrobeId);
        if (!wardrobe) throw new WardrobeNotFoundError();
        return wardrobe;
    }

    /** The current Account's Character; another Account's Story answers as a missing one. */
    private async character(storyId: number, characterId: number): Promise<CharacterEntity> {
        const story = await this.storyModel.findFull(storyId);
        if (!story) throw new StoryNotFoundError();
        const character = story.characters.find((candidate) => candidate.id === characterId);
        if (!character) throw new CharacterNotFoundError();
        return character;
    }

    private async saved(storyId: number): Promise<StoryDetail> {
        await this.storyModel.touch(storyId);
        return this.storyManager.getStory(storyId);
    }

    /** The record is already gone or updated, so a file that can't be deleted is logged, not an error. */
    private async removeFile(relativePath: string): Promise<void> {
        try {
            await this.imageStore.remove(relativePath);
        } catch (error) {
            this.logger.warn(`Could not delete ${relativePath}: ${error instanceof Error ? error.message : error}`);
        }
    }
}
