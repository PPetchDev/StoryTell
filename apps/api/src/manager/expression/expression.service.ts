import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

import { InvalidFramesBoxError, MissingFramesImagesError, NotSeeThroughError, UnsupportedImageError } from '../../errors/image.errors.js';
import { OutOfCreditError } from '../../errors/model-gateway.errors.js';
import { CharacterNotFoundError, ExpressionNotFoundError, NoCutoutForFramesError, NoReferenceImageToDrawError } from '../../errors/story.errors.js';
import { ExpressionEmotion } from '../../model/story/emotion.js';
import { ExpressionFrames, ExpressionFramesBox } from '../../model/story/entities/character-expression.entity.js';
import { CharacterResponse, PortraitCrop } from '../../model/story/entities/character.entity.js';
import { StoryModelService } from '../../model/story/story.service.js';
import { CutoutMaker, ImageData, ModelGateway } from '../../service/model-gateway/model-gateway.js';
import { ImageStoreService } from '../../store/image/image-store.service.js';
import { StoryDetail, StoryManagerService } from '../story/story.service.js';
import { expressionPrompt } from './prompt.js';

/** Where an Expression's file goes: a fresh token per write, so a browser never shows a replaced picture from its cache. */
export function expressionImagePath(storyId: number, characterId: number, emotion: ExpressionEmotion, extension: string): string {
    return `expressions/story-${storyId}/character-${characterId}-${emotion}-${randomBytes(6).toString('hex')}.${extension}`;
}

/** Where one of an Expression's frames patches goes: its own fresh token, like the picture and cut-out. */
export function expressionFramesPath(
    storyId: number,
    characterId: number,
    emotion: ExpressionEmotion,
    kind: 'eyes' | 'mouth',
    extension: 'png' | 'webp',
): string {
    return `expressions/story-${storyId}/character-${characterId}-${emotion}-${randomBytes(6).toString('hex')}-frames-${kind}.${extension}`;
}

/** Reads and checks the multipart `box` JSON: fractions of the cut-out, both patches filling it inside the cut-out. */
export function parseFramesBox(raw: string | undefined): ExpressionFramesBox {
    if (typeof raw !== 'string' || raw.trim() === '') throw new InvalidFramesBoxError();
    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        throw new InvalidFramesBoxError();
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InvalidFramesBoxError();
    const { x, y, w, h } = value as Record<string, unknown>;
    if (![x, y, w, h].every((number) => typeof number === 'number' && Number.isFinite(number))) throw new InvalidFramesBoxError();
    const box = { x: x as number, y: y as number, w: w as number, h: h as number };
    if (box.x < 0 || box.y < 0 || box.w <= 0 || box.h <= 0 || box.x + box.w > 1 + 1e-9 || box.y + box.h > 1 + 1e-9) {
        throw new InvalidFramesBoxError();
    }
    return box;
}

/**
 * A Character's Expressions (.scratch/expressions/spec.md, "Authoring API"): draw one from the
 * Reference image, upload one, set or reset its square, remove it. Every write answers the whole Story. Removing a Character or a
 * Story, and Duplicate, handle their files in the Story authoring module.
 */
@Injectable()
export class ExpressionManagerService {
    private readonly logger = new Logger(ExpressionManagerService.name);

    constructor(
        private readonly storyManager: StoryManagerService,
        private readonly storyModel: StoryModelService,
        private readonly imageStore: ImageStoreService,
        private readonly gateway: ModelGateway,
    ) {}

    /**
     * Draws the emotion's Expression from the Character's Reference image: one `expression_image`
     * call, no text call. It replaces any there, keeping its square, and remembers the Reference
     * image it was drawn from, so it reads as outdated once that changes. Refused before any call
     * without a Reference image, or with the Venice pool known to be used up.
     */
    async draw(storyId: number, characterId: number, emotion: ExpressionEmotion): Promise<StoryDetail> {
        const character = await this.findCharacter(storyId, characterId);
        const drawnFrom = character.referenceImagePath;
        if (!drawnFrom) throw new NoReferenceImageToDrawError();
        if (await this.imageCreditOut()) throw new OutOfCreditError('image');
        const reference = await this.imageStore.read(drawnFrom);
        const result = await this.gateway.generateImage({
            kind: 'expression_image',
            prompt: expressionPrompt(character, emotion),
            referenceImages: [reference],
            servedFor: { storyId },
        });
        const extension = ImageStoreService.extensionFor(result.image.mimeType) ?? 'jpg';
        const imagePath = await this.storeFile(storyId, characterId, emotion, result.image.bytes, extension, { crop: 'keep', drawnFrom });
        // Cut out for the stage (.scratch/stage-pictures/spec.md): the drawn picture, and the Reference
        // image when it has no current cut-out yet. Best effort: the Expression stands either way.
        await this.cutOutExpression(storyId, characterId, emotion, imagePath, result.image);
        if (!character.referenceCutoutPath) await this.cutOutReference(storyId, characterId, drawnFrom, reference);
        return this.saved(storyId);
    }

    /**
     * Cuts out an Expression that is there (an upload, or one whose cut-out failed or is missing):
     * one `image_cutout` call. Refused before the call without the Expression, or with the Venice
     * pool known to be used up; a failed call is the error.
     */
    async cutOut(storyId: number, characterId: number, emotion: ExpressionEmotion, by?: CutoutMaker): Promise<StoryDetail> {
        const character = await this.findCharacter(storyId, characterId);
        const expression = character.expressions.find((one) => one.emotion === emotion);
        if (!expression) throw new ExpressionNotFoundError();
        // Only Venice's remover spends image credit; the app's own costs nothing (.scratch/own-cutout/spec.md).
        const paid = by === 'venice' || (by !== 'soft' && !this.gateway.ownCutoutAvailable());
        if (paid && (await this.imageCreditOut())) throw new OutOfCreditError('image');
        const bytes = await this.imageStore.read(expression.imagePath);
        // Enlarged first, which takes minutes (.scratch/soft-cutout/spec.md): the request does not wait, and a failure is only logged.
        if (by === 'soft' && (await this.gateway.softCutoutPlan(bytes)) === 'later') {
            void this.cutOutExpression(storyId, characterId, emotion, expression.imagePath, bytes, false, by);
            return this.saved(storyId);
        }
        await this.cutOutExpression(storyId, characterId, emotion, expression.imagePath, bytes, true, by);
        if (character.referenceImagePath && !character.referenceCutoutPath) {
            await this.cutOutReference(storyId, characterId, character.referenceImagePath, await this.imageStore.read(character.referenceImagePath));
        }
        return this.saved(storyId);
    }

    /** Cuts out the picture now at `imagePath` and keeps it as that Expression's cut-out. Swallows a failure unless `rethrow`. */
    private async cutOutExpression(storyId: number, characterId: number, emotion: ExpressionEmotion, imagePath: string, image: ImageData | Buffer, rethrow = false, by?: CutoutMaker): Promise<void> {
        let cutoutPath: string | null = null;
        try {
            const cut = await this.cutOutImage(storyId, image, by);
            // A PNG from the app's own remover and Venice's, a WebP from the soft cut-out.
            const extension = ImageStoreService.sniffMimeType(cut) === 'image/webp' ? 'webp' : 'png';
            cutoutPath = expressionImagePath(storyId, characterId, emotion, extension).replace(/\.(png|webp)$/, '-cutout.$1');
            await this.imageStore.write(cutoutPath, cut);
            const previous = await this.storyModel.setExpressionCutout(characterId, emotion, imagePath, cutoutPath);
            // Redrawn or removed meanwhile: this cut-out belongs to no Expression.
            if (previous === false) await this.removeFile(cutoutPath);
            else {
                if (previous.cutoutPath) await this.removeFile(previous.cutoutPath);
                if (previous.frames) await this.removeFramesFiles(previous.frames);
            }
        } catch (error) {
            if (cutoutPath) await this.removeFile(cutoutPath);
            this.logger.warn(`Story ${storyId}, Character ${characterId}: no cut-out for ${emotion} (${error instanceof Error ? error.message : error})`);
            if (rethrow) throw error;
        }
    }

    /** Cuts out the Reference image at `referencePath` and keeps it as the stage's neutral picture. Swallows a failure. */
    private async cutOutReference(storyId: number, characterId: number, referencePath: string, image: ImageData | Buffer): Promise<void> {
        let cutoutPath: string | null = null;
        try {
            const cut = await this.cutOutImage(storyId, image);
            cutoutPath = `reference-images/story-${storyId}/character-${characterId}-cutout-${randomBytes(6).toString('hex')}.png`;
            await this.imageStore.write(cutoutPath, cut);
            const previous = await this.storyModel.putReferenceCutout(characterId, cutoutPath, referencePath);
            if (previous && previous !== cutoutPath) await this.removeFile(previous);
        } catch (error) {
            if (cutoutPath) await this.removeFile(cutoutPath);
            this.logger.warn(`Story ${storyId}, Character ${characterId}: no cut-out of the Reference image (${error instanceof Error ? error.message : error})`);
        }
    }

    /** One `image_cutout` call; its PNG's bytes. */
    private async cutOutImage(storyId: number, image: ImageData | Buffer, by?: CutoutMaker): Promise<Buffer> {
        const source: ImageData = Buffer.isBuffer(image) ? { bytes: image, mimeType: ImageStoreService.sniffMimeType(image) ?? 'image/jpeg' } : image;
        const result = await this.gateway.generateImage({ kind: 'image_cutout', prompt: '', referenceImages: [source], ...(by ? { cutoutBy: by } : {}), servedFor: { storyId } });
        return result.image.bytes;
    }

    /**
     * Stores an uploaded picture as the emotion's Expression, replacing any there, with the
     * Portrait's square and no Reference image it was drawn from. The type is read from the bytes.
     */
    async upload(storyId: number, characterId: number, emotion: ExpressionEmotion, bytes: Buffer): Promise<StoryDetail> {
        await this.findCharacter(storyId, characterId);
        const mimeType = ImageStoreService.sniffMimeType(bytes);
        if (!mimeType) throw new UnsupportedImageError();
        await this.storeFile(storyId, characterId, emotion, bytes, ImageStoreService.extensionFor(mimeType)!, { crop: null, drawnFrom: null });
        return this.saved(storyId);
    }

    /**
     * Keeps an uploaded see-through picture as the Expression's cut-out (.scratch/stage-pictures/spec.md,
     * "Upload a cut-out"), replacing any there; the Expression's own picture stays. No model call.
     */
    async uploadCutout(storyId: number, characterId: number, emotion: ExpressionEmotion, bytes: Buffer): Promise<StoryDetail> {
        const character = await this.findCharacter(storyId, characterId);
        const expression = character.expressions.find((one) => one.emotion === emotion);
        if (!expression) throw new ExpressionNotFoundError();
        if (!ImageStoreService.sniffMimeType(bytes)) throw new UnsupportedImageError();
        const extension = await ImageStoreService.seeThroughExtension(bytes);
        if (!extension) throw new NotSeeThroughError();
        await this.imageStore.requireSameShape(expression.imagePath, bytes);
        const cutoutPath = expressionImagePath(storyId, characterId, emotion, extension).replace(/\.(png|webp)$/, '-cutout.$1');
        await this.imageStore.write(cutoutPath, bytes);
        let previous: { cutoutPath: string | null; frames: ExpressionFrames | null } | false;
        try {
            previous = await this.storyModel.setExpressionCutout(characterId, emotion, expression.imagePath, cutoutPath);
        } catch (error) {
            await this.removeFile(cutoutPath);
            throw error;
        }
        // Redrawn, uploaded or removed meanwhile: this cut-out belongs to no Expression.
        if (previous === false) {
            await this.removeFile(cutoutPath);
            throw new ExpressionNotFoundError();
        }
        if (previous.cutoutPath) await this.removeFile(previous.cutoutPath);
        if (previous.frames) await this.removeFramesFiles(previous.frames);
        return this.saved(storyId);
    }

    /**
     * Keeps uploaded see-through eyes and/or mouth patches as the Expression's frames (.scratch/living-stage/spec.md),
     * with their box in fractions of its cut-out. Either patch may be missing, never both. Needs the Expression's
     * cut-out; replaces any frames there and deletes their files. No model call.
     */
    async uploadFrames(
        storyId: number,
        characterId: number,
        emotion: ExpressionEmotion,
        eyes: Buffer | undefined,
        mouth: Buffer | undefined,
        boxRaw: string | undefined,
    ): Promise<StoryDetail> {
        const character = await this.findCharacter(storyId, characterId);
        const expression = character.expressions.find((one) => one.emotion === emotion);
        if (!expression) throw new ExpressionNotFoundError();
        if (!expression.cutoutPath) throw new NoCutoutForFramesError();
        if (!eyes && !mouth) throw new MissingFramesImagesError();
        const box = parseFramesBox(boxRaw);
        const validate = async (bytes: Buffer): Promise<'png' | 'webp'> => {
            if (!ImageStoreService.sniffMimeType(bytes)) throw new UnsupportedImageError();
            const extension = await ImageStoreService.seeThroughExtension(bytes);
            if (!extension) throw new NotSeeThroughError();
            return extension;
        };
        const eyesExtension = eyes ? await validate(eyes) : null;
        const mouthExtension = mouth ? await validate(mouth) : null;
        const eyesPath = eyes && eyesExtension ? expressionFramesPath(storyId, characterId, emotion, 'eyes', eyesExtension) : null;
        const mouthPath = mouth && mouthExtension ? expressionFramesPath(storyId, characterId, emotion, 'mouth', mouthExtension) : null;
        const written: string[] = [];
        try {
            if (eyesPath && eyes) {
                await this.imageStore.write(eyesPath, eyes);
                written.push(eyesPath);
            }
            if (mouthPath && mouth) {
                await this.imageStore.write(mouthPath, mouth);
                written.push(mouthPath);
            }
            const frames: ExpressionFrames = { eyesPath, mouthPath, box };
            const previous = await this.storyModel.setExpressionFrames(characterId, emotion, expression.cutoutPath, frames);
            // Redrawn, re-cut, or removed meanwhile: these frames belong to no cut-out.
            if (previous === false) throw new ExpressionNotFoundError();
            if (previous) await this.removeFramesFiles(previous);
        } catch (error) {
            for (const path of written) await this.removeFile(path);
            throw error;
        }
        return this.saved(storyId);
    }

    /** Deletes the Expression's frames and their files; the cut-out and picture stay. */
    async clearFrames(storyId: number, characterId: number, emotion: ExpressionEmotion): Promise<StoryDetail> {
        await this.findCharacter(storyId, characterId);
        const previous = await this.storyModel.clearExpressionFrames(characterId, emotion);
        if (previous === false) throw new ExpressionNotFoundError();
        if (previous) await this.removeFramesFiles(previous);
        return this.saved(storyId);
    }

    async setCrop(storyId: number, characterId: number, emotion: ExpressionEmotion, crop: PortraitCrop | null): Promise<StoryDetail> {
        await this.findCharacter(storyId, characterId);
        const square = crop ? { x: crop.x, y: crop.y, size: crop.size } : null;
        if (!(await this.storyModel.setExpressionCrop(characterId, emotion, square))) throw new ExpressionNotFoundError();
        return this.saved(storyId);
    }

    /** Deletes the Expression and its files; its emotion shows the Portrait again. */
    async remove(storyId: number, characterId: number, emotion: ExpressionEmotion): Promise<StoryDetail> {
        await this.findCharacter(storyId, characterId);
        const removed = await this.storyModel.removeExpression(characterId, emotion);
        if (removed === null) throw new ExpressionNotFoundError();
        await this.removeFile(removed.imagePath);
        if (removed.cutoutPath) await this.removeFile(removed.cutoutPath);
        if (removed.frames) await this.removeFramesFiles(removed.frames);
        return this.saved(storyId);
    }

    /**
     * Writes the file, then inserts or replaces the row (with no cut-out), then deletes the replaced
     * file and its cut-out. A failure before the row is saved deletes the new file and leaves the
     * old Expression as it was. Answers the new file's path.
     */
    protected async storeFile(
        storyId: number,
        characterId: number,
        emotion: ExpressionEmotion,
        bytes: Buffer,
        extension: string,
        fields: { crop: PortraitCrop | null | 'keep'; drawnFrom: string | null },
    ): Promise<string> {
        const imagePath = expressionImagePath(storyId, characterId, emotion, extension);
        await this.imageStore.write(imagePath, bytes);
        let previous;
        try {
            previous = await this.storyModel.putExpression({ characterId, emotion, imagePath, ...fields });
        } catch (error) {
            await this.removeFile(imagePath);
            throw error;
        }
        if (previous && previous.imagePath !== imagePath) await this.removeFile(previous.imagePath);
        if (previous?.cutoutPath) await this.removeFile(previous.cutoutPath);
        if (previous?.frames) await this.removeFramesFiles(previous.frames);
        return imagePath;
    }

    /** Deletes whichever frame patches an Expression had. */
    private async removeFramesFiles(frames: ExpressionFrames): Promise<void> {
        if (frames.eyesPath) await this.removeFile(frames.eyesPath);
        if (frames.mouthPath) await this.removeFile(frames.mouthPath);
    }

    private async imageCreditOut(): Promise<boolean> {
        const remaining = (await this.gateway.remainingCredit()).image.remainingUsd;
        return remaining !== null && remaining <= 0;
    }

    /** The Character when an Expression can be drawn for it now, refused as a drawing is, before any call. */
    async drawable(storyId: number, characterId: number): Promise<CharacterResponse> {
        const character = await this.findCharacter(storyId, characterId);
        if (!character.referenceImagePath) throw new NoReferenceImageToDrawError();
        if (await this.imageCreditOut()) throw new OutOfCreditError('image');
        return character;
    }

    async findCharacter(storyId: number, characterId: number): Promise<CharacterResponse> {
        const story = await this.storyManager.getStory(storyId);
        const character = story.characters.find((other) => other.id === characterId);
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
