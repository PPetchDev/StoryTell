import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

import { ChatModelService } from '../../../model/chat/chat.service.js';
import type { ChatEntity, TimeOfDay } from '../../../model/chat/entities/chat.entity.js';
import { MessageKind } from '../../../model/chat/entities/message.entity.js';
import { LedgerModelService } from '../../../model/ledger/ledger.service.js';
import { DetailKind } from '../../../model/ledger/entities/detail-change.entity.js';
import { SettingsModelService } from '../../../model/settings/settings.service.js';
import { STAGE_WEATHERS } from '../../../model/stage/stage.entities.js';
import type { OutfitSpriteEntity, PlaceLook, StageLight, StageWeather } from '../../../model/stage/stage.entities.js';
import { StageModelService } from '../../../model/stage/stage.service.js';
import type { CharacterEntity } from '../../../model/story/entities/character.entity.js';
import type { StoryEntity } from '../../../model/story/entities/story.entity.js';
import { StoryModelService } from '../../../model/story/story.service.js';
import { isExpressionEmotion } from '../../../model/story/emotion.js';
import { ModelScopeQuotaUsedUpError, NoPicturesLeftTodayError } from '../../../errors/model-gateway.errors.js';
import { CutoutMaker, ImageData, ModelGateway, ServedFor } from '../../../service/model-gateway/model-gateway.js';
import { drawsOnVenice, venicePoolUsedUp } from '../../../service/model-gateway/venice-pool.js';
import { ImageStoreService } from '../../../store/image/image-store.service.js';
import { outfitExpressionPrompt } from '../../expression/prompt.js';
import { currentDetails } from '../details/details.js';
import { currentLook, readLook } from '../details/look.js';
import { garmentWords, looksOnly } from '../../story/appearance.js';

export { STAGE_WEATHERS };
export type { StageWeather };

/** What one Chat's dressed stage may spend in a day, in USD (.scratch/dressed-stage/spec.md): asked where a host is paid. */
export const STAGE_DAILY_CAP_USD = 1;

/** How many pictures one Chat's dressed stage may draw in a day on any host, cut-outs aside (.scratch/living-stage/spec.md). */
export const STAGE_DAILY_PICTURES = 20;

/** The light a place is drawn in, from the Chat's time of day: three pictures a place at most. */
export function lightOf(timeOfDay: TimeOfDay | null): StageLight {
    if (timeOfDay === 'evening') return 'evening';
    if (timeOfDay === 'night') return 'night';
    return 'day';
}

/** A place or an outfit as a key: lowercased, its spaces tidied, so the same words find the same picture. */
export function stageKey(text: string): string {
    return text.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200);
}

/**
 * A piece of an outfit the Judge wrote that is not worn: held, carried, a weapon or prop, a pose
 * or a place. A wand, a sword or a ledger is not clothing: it would only become a stray prop.
 */
const HELD_THINGS = /\b(wands?|swords?|blades?|daggers?|ledgers?|lances?|spears?|staves?|staffs?|brooms?|books?|scrolls?|cups?|mugs?|jugs?|bowls?|plates?|baskets?|lanterns?|torches?|keys?)\b/i;
const NOT_WORN = /\b(in (?:her |his |their |one |both )?hands?|under (?:her |his |their |one |both )?arms?|holding|holds|carrying|carries|clutching|standing|sitting|kneeling|lying|swaying|catching|by the|at the|at (?:her |his |their |one |both )?(?:hip|hips|side|waist)|near the|beside)\b/i;

/**
 * The worn part of an outfit as the Judge wrote it (.scratch/dressed-stage/spec.md, "Fixes after
 * the live test"): its comma-separated pieces without what is held or done ("clay jugs in hand",
 * "tail swaying", "sword at hip", "wand", "leather ledger under arm"). Empty when nothing is worn.
 */
export function wornOnly(outfit: string): string {
    return outfit
        .split(/[,;]/)
        .map((piece) => piece.trim())
        .filter((piece) => piece !== '' && !NOT_WORN.test(piece) && !HELD_THINGS.test(piece))
        .join(', ');
}

/**
 * Whether an outfit is the Character's usual one, the clothes their card describes
 * (.scratch/dressed-stage/spec.md, "The usual outfit"): three in four of its garment words are in
 * their Appearance. Then the stage shows their Expressions, with nothing drawn, so a Character back
 * in their own clothes looks as the author made them, and the reader never has to switch anything.
 */
export function isUsualOutfit(outfit: string, appearance: string): boolean {
    const words = garmentWords(outfit);
    if (words.size === 0) return true;
    const card = garmentWords(appearance);
    const known = [...words].filter((word) => card.has(word) || card.has(word.replace(/s$/, '')) || card.has(`${word}s`)).length;
    return known / words.size >= 3 / 4;
}

/**
 * The outfit key to draw or show for a Character's outfit: an outfit already drawn in the Chat when
 * this one is the same in other words (its garment words two-thirds alike), else its own key. So
 * "ties loose at throat" and "ties done at throat" share one drawing.
 */
export function sameOutfitKey(outfit: string, drawn: readonly string[]): string {
    const words = garmentWords(outfit);
    for (const key of drawn) {
        const other = garmentWords(key);
        const shared = [...words].filter((word) => other.has(word)).length;
        const all = new Set([...words, ...other]).size;
        if (all > 0 && shared / all >= 2 / 3) return key;
    }
    return stageKey(outfit);
}

const LIGHT_WORDS: Record<StageLight, string> = {
    day: 'clear daylight',
    evening: 'warm evening light at dusk, the first lamps glowing',
    night: 'night, a dark sky, lit only by firelight, lamps or moonlight',
};

/** A place with no one in it, for the back of the stage. The Setting gives the world, the place the spot. */
export function placePrompt(setting: string, place: string, light: StageLight): string {
    return [
        `A background painting for a visual novel: ${place.trim()}, in ${LIGHT_WORDS[light]}.`,
        'An empty scene with no people and no characters in it, seen at eye level as if standing there. Detailed, painterly, soft depth. No text, no watermark.',
        `The world of the story: ${setting.trim().slice(0, 600)}`,
    ].join('\n');
}

/** Outdoors, the first round's wording, which was right in all five. */
const OUTDOOR_WEATHER_WORDS: Record<StageWeather, string> = {
    rain: 'steady rain: heavy grey rain clouds, visible falling rain streaks, wet glistening surfaces and puddles reflecting the light',
    snow: 'gently falling snow: an overcast winter sky, soft snowflakes in the air, snow settled on roofs, ground and branches',
    fog: 'thick fog: pale grey mist drifting through the scene, the distance softly veiled, dim diffuse light',
    storm: 'a thunderstorm: dark towering storm clouds, a flash of lightning, heavy wind-driven rain and wind-blown branches',
    eclipse: 'a solar eclipse: the moon covering the sun with a bright ring of light, an eerie twilight glow over the landscape, stars faintly visible',
};

/** Indoors, only the light in the room and what the windows and open doors show; never weather in the room. */
const INDOOR_WEATHER_WORDS: Record<StageWeather, string> = {
    rain: 'A dull grey day outside, soft even dim light across the room, the lamps brighter, grey rain behind wet panes.',
    snow: 'Cool white light in the room, white branches and roofs outside the windows.',
    fog: 'Flat pale light in the room, the panes white and blank.',
    storm: 'Near dark outside, blue-white light at the windows, the lamps strong and lighting the room.',
    eclipse: 'Deep dusk outside, the room lit by its candles.',
};

/**
 * The clear place edited into another weather (.scratch/living-stage/spec.md): two prompts, chosen
 * by the Judge's `indoors`. Outdoors is round one's prompt as it was. Indoors changes only the
 * light in the room and what the windows and open doors show, without naming weather in the room.
 */
export function weatherPrompt(weather: StageWeather, indoors: boolean): string {
    if (indoors) {
        return (
            'Edit this picture. Keep the same place, layout, objects, camera and art style exactly. ' +
            `Change only the light in the room and what the windows and open doors show. ${INDOOR_WEATHER_WORDS[weather]} ` +
            'No people, no text, no watermark.'
        );
    }
    return (
        'Edit this picture. Keep the same place, layout, objects, camera and art style exactly. ' +
        `Change only the weather and sky, to ${OUTDOOR_WEATHER_WORDS[weather]}. No people, no text, no watermark.`
    );
}

/** The same place in another light, edited from a picture of it, so it stays the same place. */
export function relightPrompt(light: StageLight): string {
    return (
        'Edit this picture. Keep the same place, layout, objects, camera and art style exactly. ' +
        `Change only the light and the sky, to ${LIGHT_WORDS[light]}. No people, no text, no watermark.`
    );
}

/** Garments that cover the body by themselves: a dress, a robe or a gown covers it; a cloak alone or boots alone does not. */
const BODY_COVERING = new Set([
    'dress', 'dresses', 'gown', 'gowns', 'robe', 'robes', 'coat', 'coats', 'tunic', 'tunics', 'shirt', 'shirts', 'blouse', 'blouses',
    'top', 'tops', 'bodice', 'bodices', 'armour', 'armor', 'breastplate', 'leathers', 'suit', 'suits', 'uniform', 'uniforms',
    'jumpsuit', 'jumpsuits', 'overalls', 'smock', 'smocks', 'kirtle', 'kirtles', 'frock', 'frocks',
]);

/** Whether the outfit names something that covers the body, so no plain clothes need to be added under it. */
export function coversBody(outfit: string): boolean {
    return [...garmentWords(outfit)].some((word) => BODY_COVERING.has(word) || BODY_COVERING.has(word.replace(/s$/, '')));
}

/**
 * A Character in another outfit, edited from their Reference image: the same adult person, pose and
 * framing. Everything worn in the picture is replaced and nothing held is kept; the Appearance keeps
 * only the person (its clothing sentences are dropped). Plain modest clothes are added only when
 * nothing the outfit names covers the body (a cloak alone, boots alone).
 */
export function outfitPrompt(character: { name: string; appearance: string }, outfit: string): string {
    const name = character.name.trim();
    const who = name === '' ? 'this adult character' : `${name}, an adult`;
    const looks = looksOnly(character.appearance);
    const plainClothes = coversBody(outfit)
        ? ''
        : 'The outfit does not cover the body by itself: add plain, simple, modest clothes in colours that match the outfit, such as a plain shirt or tunic with trousers or a skirt, or a plain dress, so they are fully and modestly dressed. ';
    return [
        `Edit this picture of ${who}. Keep the same person, face, hair, body, every feature of the character, pose, full-body framing and art style. ` +
            `Replace everything worn in the picture, all old clothes and accessories, with this outfit only: ${outfit.trim()}. ` +
            'Do not keep any object, weapon or book from the old picture. ' +
            plainClothes +
            'Plain flat background in the same colour. No text, no watermark, no other people.',
        ...(looks ? [`Appearance to keep: ${looks}`] : []),
    ].join('\n');
}

/** The Character to draw in this outfit and what of it is worn; null with no Reference image, nothing worn, or their usual clothes, which their Expressions show. */
function drawable(story: StoryEntity, characterId: number, outfit: string): { character: CharacterEntity; worn: string } | null {
    const character = story.characters.find((one) => one.id === characterId);
    const worn = wornOnly(outfit);
    return !character?.referenceImagePath || worn === '' || isUsualOutfit(worn, character.appearance) ? null : { character, worn };
}

/** Whether the host said today's free pictures are used up: asking it for the next one would only be refused again. */
function quotaUsedUp(error: unknown): boolean {
    return error instanceof ModelScopeQuotaUsedUpError || error instanceof NoPicturesLeftTodayError;
}

/**
 * The dressed stage (.scratch/dressed-stage/spec.md). After each judgement in a Chat whose switch
 * is on, and when the switch is turned on, it draws what the stage now needs, one drawing at a
 * time per Chat, in the background:
 * - the place the Chat is in, in its light: first from words, then each other light edited from it;
 *   then, where the story has it in rain, snow, fog, a storm or an eclipse, that one edited into it
 *   (.scratch/living-stage/spec.md);
 * - the outfit of each Character who speaks in the newest reply, edited from their Reference image, cut
 *   out, and each emotion their lines carried there, edited from that outfit, cut out;
 * - ahead of need, the plain drawing of every other outfit the Chat has noted, current ones first. It
 *   gives way as soon as a newer reply waits for its round.
 * Each is drawn once and kept: places for the Story, outfits for the Chat. It stops for the day at
 * `STAGE_DAILY_PICTURES`, and on Venice at `STAGE_DAILY_CAP_USD` or with the pool out. Where the slot
 * draws on a host that costs nothing, no paid call is made in its place, the cut-out included. A
 * failure is tried again half an hour on, and a used-up free quota ends the round.
 */
@Injectable()
export class StageManagerService implements OnApplicationBootstrap {
    private readonly logger = new Logger(StageManagerService.name);
    private readonly chains = new Map<number, Promise<void>>();
    /** The newest round queued for each Chat, so what is drawn ahead knows when to give way. */
    private readonly rounds = new Map<number, number>();

    constructor(
        private readonly chatModel: ChatModelService,
        private readonly storyModel: StoryModelService,
        private readonly ledger: LedgerModelService,
        private readonly stage: StageModelService,
        private readonly imageStore: ImageStoreService,
        private readonly gateway: ModelGateway,
        private readonly settings: SettingsModelService,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.stage.failInterrupted();
    }

    /** The Story's Place names, for the Judge to answer with (.scratch/places-ahead/spec.md). */
    async placeNames(storyId: number): Promise<string[]> {
        return (await this.stage.placesOf(storyId)).map((place) => place.name);
    }

    /** Queues what the Chat's stage needs now. Never rejects; does nothing with the switch off. */
    dress(storyId: number, chatId: number): void {
        const round = (this.rounds.get(chatId) ?? 0) + 1;
        this.rounds.set(chatId, round);
        const previous = this.chains.get(chatId) ?? Promise.resolve();
        const next = previous
            .then(() => this.dressNow(storyId, chatId, () => this.rounds.get(chatId) !== round))
            .catch((error) => this.logger.warn(`Chat ${chatId}: the stage was not dressed (${error instanceof Error ? error.message : String(error)})`));
        this.chains.set(chatId, next);
        void next.finally(() => {
            if (this.chains.get(chatId) !== next) return;
            this.chains.delete(chatId);
            this.rounds.delete(chatId);
        });
    }

    /** Whether a round of the Chat runs or waits, so more may be drawn yet (.scratch/living-stage/issues/08-light-watching.md). */
    dressing(chatId: number): boolean {
        return this.chains.has(chatId);
    }

    /** Resolves once the Chat's queue is empty (for tests). */
    async idle(chatId: number): Promise<void> {
        while (this.chains.has(chatId)) await this.chains.get(chatId);
    }

    /** One round, in the order the reader needs it. `newer`: whether another round waits behind this one. */
    private async dressNow(storyId: number, chatId: number, newer: () => boolean): Promise<void> {
        const [story, chat] = await Promise.all([this.storyModel.findFull(storyId), this.chatModel.findWithMessages(chatId)]);
        if (!story || !chat || !chat.dressStage) return;
        const records = await this.ledger.detailChangesOf(chatId);
        const details = currentDetails(records);
        if (details.place) {
            const light = lightOf(chat.timeOfDay);
            if (!(await this.drawPlace(story, chat, details.place, light))) return;
            const look = currentLook(records);
            if (look && look.weather !== 'clear' && !(await this.drawWeather(story, chat, details.place, light, look.weather, look.indoors))) return;
        }

        // Who speaks in the newest reply first, most lines first: they are on the stage now.
        const newest = [...chat.messages].reverse().find((message) => message.kind === MessageKind.Ai);
        const lines = new Map<number, number>();
        for (const part of newest?.parts ?? []) if (part.characterId !== null) lines.set(part.characterId, (lines.get(part.characterId) ?? 0) + 1);
        const speakers = details.outfits.filter(({ characterId }) => lines.has(characterId)).sort((a, b) => lines.get(b.characterId)! - lines.get(a.characterId)!);
        /** What each speaker's outfit was asked for as, drawn or failed: not asked for again below in other words. */
        const tried = new Map<number, string>();
        for (const { characterId, outfit } of speakers) {
            const dressed = drawable(story, characterId, outfit);
            if (!dressed) continue;
            const { character, worn } = dressed;
            const key = sameOutfitKey(worn, await this.stage.outfitKeys(chat.id, characterId));
            tried.set(characterId, key);
            if (!(await this.drawOutfit(story, chat, character, worn, key))) return;
            const emotions = new Set(
                (newest?.parts ?? [])
                    .filter((part) => part.characterId === characterId && part.emotion && isExpressionEmotion(part.emotion))
                    .map((part) => part.emotion as string),
            );
            for (const emotion of emotions) if (!(await this.drawEmotion(story, chat, character, key, emotion))) return;
        }

        // Ahead of need: everyone else as they are dressed now, then what anyone wore before, newest first.
        const others = details.outfits.filter(({ characterId }) => !lines.has(characterId));
        const before = records.flatMap((record) => (record.kind === DetailKind.Outfit && record.characterId !== null ? [{ characterId: record.characterId, outfit: record.value }] : [])).reverse();
        await this.drawAhead(story, chat, [...others, ...before], tried, newer);
    }

    /**
     * Draws the plain drawing of each outfit not drawn yet, in order. An outfit in other words than one
     * drawn, or than one tried earlier in this round (`tried`: the speakers'), is that one. Stops for a newer round.
     */
    private async drawAhead(
        story: StoryEntity,
        chat: ChatEntity,
        outfits: { characterId: number; outfit: string }[],
        tried: ReadonlyMap<number, string>,
        newer: () => boolean,
    ): Promise<void> {
        const known = new Map<number, string[]>();
        for (const { characterId, outfit } of outfits) {
            const dressed = drawable(story, characterId, outfit);
            if (!dressed) continue;
            if (!known.has(characterId)) known.set(characterId, [...(tried.has(characterId) ? [tried.get(characterId)!] : []), ...(await this.stage.outfitKeys(chat.id, characterId))]);
            const keys = known.get(characterId)!;
            const key = sameOutfitKey(dressed.worn, keys);
            if (keys.includes(key)) continue;
            keys.push(key);
            if (newer()) return;
            if (!(await this.drawOutfit(story, chat, dressed.character, dressed.worn, key))) return;
        }
    }

    /**
     * False when the switch was turned off meanwhile, the stage drew its pictures for today, or the
     * picture would be drawn on Venice and the day's dollar or the pool is spent. `kind` and
     * `referenceCount` say which host that is: Venice's pool says nothing of a free one.
     */
    private async mayDraw(chatId: number, kind: 'place_picture' | 'outfit_sprite', referenceCount: number): Promise<boolean> {
        if (!(await this.chatModel.findOne(chatId))?.dressStage) return false;
        if ((await this.stage.drawnToday(chatId)) >= STAGE_DAILY_PICTURES) return false;
        if (!(await this.onVenice(kind, referenceCount))) return true;
        return (await this.stage.spentToday(chatId)) < STAGE_DAILY_CAP_USD && !(await venicePoolUsedUp(this.gateway));
    }

    private async onVenice(kind: 'place_picture' | 'outfit_sprite', referenceCount: number): Promise<boolean> {
        return drawsOnVenice(this.gateway, kind, referenceCount, await this.settings.get());
    }

    /** Draws the clear place in that light if it is not drawn yet. False when the round ends here. */
    private async drawPlace(story: StoryEntity, chat: ChatEntity, place: string, light: StageLight): Promise<boolean> {
        const key = stageKey(place);
        if (await this.stage.readyPlace(story.id, key, light)) return true;
        const drawn = (await this.stage.readyPlaces(story.id, key))[0];
        if (!(await this.mayDraw(chat.id, 'place_picture', drawn?.imagePath ? 1 : 0))) return false;
        const id = await this.stage.claimPlace(story.id, key, light);
        if (id === null) return true;
        try {
            const result = drawn?.imagePath
                ? await this.gateway.generateImage({
                      kind: 'place_picture',
                      prompt: relightPrompt(light),
                      referenceImages: [await this.imageStore.read(drawn.imagePath)],
                      servedFor: { storyId: story.id, chatId: chat.id },
                  })
                : await this.gateway.generateImage({ kind: 'place_picture', prompt: placePrompt(story.setting, place, light), servedFor: { storyId: story.id, chatId: chat.id } });
            const imagePath = await this.write(`stage/story-${story.id}/place`, result.image);
            const { kept, dropped } = await this.stage.finishPlace(id, imagePath);
            await this.removeFiles(kept ? dropped : [imagePath]);
            this.logger.log(`Story ${story.id}, Chat ${chat.id}: drew the place "${key}" (${light})`);
        } catch (error) {
            await this.stage.failPlace(id);
            this.logger.warn(`Story ${story.id}, Chat ${chat.id}: the place "${key}" (${light}) was not drawn (${error instanceof Error ? error.message : String(error)})`);
            return !quotaUsedUp(error);
        }
        return true;
    }

    /** Edits the clear place in that light into the weather, if not drawn yet and the clear one is there. False when the round ends here. */
    private async drawWeather(story: StoryEntity, chat: ChatEntity, place: string, light: StageLight, weather: StageWeather, indoors: boolean): Promise<boolean> {
        const key = stageKey(place);
        if (await this.stage.readyPlace(story.id, key, light, { weather, indoors })) return true;
        const clear = await this.stage.readyPlace(story.id, key, light);
        if (!clear) return true;
        if (!(await this.mayDraw(chat.id, 'place_picture', 1))) return false;
        const id = await this.stage.claimPlace(story.id, key, light, { weather, indoors });
        if (id === null) return true;
        const what = `"${key}" (${light}, ${weather}${indoors ? ', indoors' : ''})`;
        try {
            const result = await this.gateway.generateImage({
                kind: 'place_picture',
                prompt: weatherPrompt(weather, indoors),
                referenceImages: [await this.imageStore.read(clear)],
                servedFor: { storyId: story.id, chatId: chat.id },
            });
            const imagePath = await this.write(`stage/story-${story.id}/place-${weather}`, result.image);
            if (await this.stage.finishWeather(id, imagePath, clear)) this.logger.log(`Story ${story.id}, Chat ${chat.id}: drew the place ${what}`);
            else {
                await this.removeFiles([imagePath]);
                this.logger.log(`Story ${story.id}, Chat ${chat.id}: the clear picture of ${what} changed meanwhile, so its weather is drawn again later`);
            }
        } catch (error) {
            await this.stage.failPlace(id);
            this.logger.warn(`Story ${story.id}, Chat ${chat.id}: the place ${what} was not drawn (${error instanceof Error ? error.message : String(error)})`);
            return !quotaUsedUp(error);
        }
        return true;
    }

    /** Draws the Character in the outfit, cut out, if not drawn yet. False when the round ends here. */
    private async drawOutfit(story: StoryEntity, chat: ChatEntity, character: CharacterEntity, outfit: string, key: string): Promise<boolean> {
        if ((await this.stage.readySprites(chat.id, character.id, key)).some((sprite) => sprite.emotion === 'neutral')) return true;
        if (!(await this.mayDraw(chat.id, 'outfit_sprite', 1))) return false;
        const id = await this.stage.claimSprite(chat.id, character.id, key, 'neutral');
        if (id === null) return true;
        return this.drawSprite(story, chat, character, id, key, 'neutral', outfitPrompt(character, outfit), character.referenceImagePath!);
    }

    /** Draws an emotion in the outfit, from its plain drawing, if not drawn yet. False when the round ends here. */
    private async drawEmotion(story: StoryEntity, chat: ChatEntity, character: CharacterEntity, key: string, emotion: string): Promise<boolean> {
        const sprites = await this.stage.readySprites(chat.id, character.id, key);
        const plain = sprites.find((sprite) => sprite.emotion === 'neutral');
        if (!plain?.sourcePath || sprites.some((sprite) => sprite.emotion === emotion)) return true;
        if (!(await this.mayDraw(chat.id, 'outfit_sprite', 1))) return false;
        const id = await this.stage.claimSprite(chat.id, character.id, key, emotion);
        if (id === null || !isExpressionEmotion(emotion)) return true;
        return this.drawSprite(story, chat, character, id, key, emotion, outfitExpressionPrompt(character, emotion), plain.sourcePath);
    }

    /** One claimed sprite, edited from the picture at `from`, then cut out. False when the free quota is used up. */
    private async drawSprite(story: StoryEntity, chat: ChatEntity, character: CharacterEntity, id: number, key: string, emotion: string, prompt: string, from: string): Promise<boolean> {
        const servedFor = { storyId: story.id, chatId: chat.id };
        try {
            const drawn = await this.gateway.generateImage({ kind: 'outfit_sprite', prompt, referenceImages: [await this.imageStore.read(from)], servedFor });
            const folder = `stage/story-${story.id}/chat-${chat.id}/character-${character.id}-${emotion}`;
            const sourcePath = await this.write(folder, drawn.image);
            let imagePath = sourcePath;
            let cutOut = false;
            try {
                const cut = await this.cutOut(drawn.image, servedFor);
                // A WebP from the soft cut-out, a PNG from the others.
                imagePath = await this.write(`${folder}-cutout`, cut, cut.mimeType === 'image/webp' ? 'webp' : 'png');
                cutOut = true;
            } catch (error) {
                this.logger.warn(`Chat ${chat.id}: ${character.name} (${emotion}) was not cut out (${error instanceof Error ? error.message : String(error)})`);
            }
            await this.stage.finishSprite(id, { sourcePath, imagePath, cutOut });
            this.logger.log(`Chat ${chat.id}: drew ${character.name} in "${key}" (${emotion})`);
        } catch (error) {
            await this.stage.failSprite(id);
            this.logger.warn(`Chat ${chat.id}: ${character.name} in "${key}" (${emotion}) was not drawn (${error instanceof Error ? error.message : String(error)})`);
            return !quotaUsedUp(error);
        }
        return true;
    }

    /**
     * The drawing with its background taken away. Where outfits are drawn on Venice, as every cut-out:
     * the app's own remover, else Venice's. Where they are drawn for nothing, only a remover that costs
     * nothing, asked for by name so none can turn into a paid one: the app's own, else the soft one.
     */
    private async cutOut(image: ImageData, servedFor: ServedFor): Promise<ImageData> {
        const by = async (cutoutBy?: CutoutMaker): Promise<ImageData> =>
            (await this.gateway.generateImage({ kind: 'image_cutout', prompt: '', referenceImages: [image], ...(cutoutBy ? { cutoutBy } : {}), servedFor })).image;
        if (await this.onVenice('outfit_sprite', 1)) return by();
        if (!this.gateway.ownCutoutAvailable()) return by('soft');
        return by('own').catch((error: unknown) => {
            this.logger.warn(`Chat ${servedFor.chatId}: the app's own remover failed (${error instanceof Error ? error.message : String(error)}); trying the soft one`);
            return by('soft');
        });
    }

    /** Files whose rows are gone: one that cannot be deleted is only logged. */
    private async removeFiles(files: string[]): Promise<void> {
        for (const file of files) {
            await this.imageStore.remove(file).catch((error: unknown) => this.logger.warn(`Could not remove ${file}: ${error instanceof Error ? error.message : String(error)}`));
        }
    }

    private async write(prefix: string, image: ImageData, extension?: string): Promise<string> {
        const ext = extension ?? ImageStoreService.extensionFor(image.mimeType) ?? 'jpg';
        const path = `${prefix}-${randomBytes(6).toString('hex')}.${ext}`;
        await this.imageStore.write(path, image.bytes);
        return path;
    }
}

export interface StageSpriteView {
    emotion: string;
    imagePath: string;
    cutOut: boolean;
}

/** The stage a Chat answers (.scratch/dressed-stage/spec.md): the place picture and each Character's outfit sprites. */
export interface ChatStage {
    /** The place the Chat is in, in its light and weather, or clear, or in another light, until that one is drawn; null for none yet. */
    placePicturePath: string | null;
    /** Per Character in an outfit with a plain drawing: each drawn emotion's picture. */
    outfits: { characterId: number; sprites: StageSpriteView[] }[];
    /**
     * The story's place at each change of it or its weather, oldest first, one per Message that made
     * one: so a line shows the place as it was then. `imagePath` is its picture, null while none is drawn.
     */
    places: { messageId: number | null; imagePath: string | null }[];
    /**
     * Each Character's outfit at each change, oldest first, by the Message that made it: so a line shows
     * the Character as they were dressed then. `usual` is their own clothes (their Expressions show);
     * `sprites` is what is drawn of any other outfit, empty while nothing is.
     */
    outfitChanges: { messageId: number | null; characterId: number; usual: boolean; sprites: StageSpriteView[] }[];
    /** How many drawings are under way, so the page can look again: at least 1 while a round runs or waits, also between two pictures. */
    drawing: number;
}

/**
 * Reads what the Chat's stage shows now. With the switch off it still answers the place pictures
 * already drawn (drawn ahead, or by another Chat), with no outfits, so the Place backdrop and the
 * novel view show them; null when none of its places has one (.scratch/places-ahead/spec.md).
 * `dressing`: whether a round of the Chat runs or waits, asked before this reads anything.
 */
export async function chatStage(
    stage: StageModelService,
    story: StoryEntity,
    chat: ChatEntity,
    details: { place: string | null; outfits: { characterId: number; outfit: string }[] },
    records: readonly { kind: DetailKind; characterId: number | null; value: string; messageId: number | null }[] = [],
    dressing = false,
): Promise<ChatStage | null> {
    const dressed = chat.dressStage;
    // Counted before the pictures are read: one finished meanwhile is then looked for once more, never missed.
    const drawing = dressed ? Math.max(await stage.drawingFor(story.id, chat.id), dressing ? 1 : 0) : 0;
    const light = lightOf(chat.timeOfDay);
    const paths = new Map<string, string | null>();
    /** A place's picture in the Chat's light: in its weather once that is drawn, else clear, else clear in another light. */
    const pictureOf = async (place: string, look: PlaceLook | null): Promise<string | null> => {
        const key = stageKey(place);
        const weather = look && look.weather !== 'clear' ? look : null;
        const id = JSON.stringify([key, weather?.weather, weather?.indoors]);
        if (!paths.has(id)) {
            paths.set(
                id,
                (weather && (await stage.readyPlace(story.id, key, light, weather))) ??
                    (await stage.readyPlace(story.id, key, light)) ??
                    (await stage.readyPlaces(story.id, key))[0]?.imagePath ??
                    null,
            );
        }
        return paths.get(id)!;
    };
    // The weather is the dressed stage's alone: with the switch off every place is clear.
    const placePicturePath = details.place ? await pictureOf(details.place, dressed ? currentLook(records) : null) : null;
    const outfits: ChatStage['outfits'] = [];
    const appearance = new Map(story.characters.map((character) => [character.id, character.appearance]));
    for (const { characterId, outfit } of dressed ? details.outfits : []) {
        const worn = wornOnly(outfit);
        if (worn === '' || isUsualOutfit(worn, appearance.get(characterId) ?? '')) continue;
        const sprites: OutfitSpriteEntity[] = await stage.readySprites(chat.id, characterId, sameOutfitKey(worn, await stage.outfitKeys(chat.id, characterId)));
        if (!sprites.some((sprite) => sprite.emotion === 'neutral')) continue;
        outfits.push({
            characterId,
            sprites: sprites.filter((sprite) => sprite.imagePath).map((sprite) => ({ emotion: sprite.emotion, imagePath: sprite.imagePath!, cutOut: sprite.cutOut })),
        });
    }

    // The history, so each line shows the place and the clothes of its moment.
    const places: ChatStage['places'] = [];
    const outfitChanges: ChatStage['outfitChanges'] = [];
    const keys = new Map<number, string[]>();
    let place: string | null = null;
    let look: PlaceLook | null = null;
    /** Notes the place as it stands after a Message's change; a second change in one Message replaces the first. */
    const placeNow = async (messageId: number | null): Promise<void> => {
        if (place === null) return;
        if (places.length > 0 && places.at(-1)!.messageId === messageId) places.pop();
        places.push({ messageId, imagePath: await pictureOf(place, look) });
    };
    for (const record of records) {
        if (record.kind === DetailKind.Place) {
            place = record.value;
            await placeNow(record.messageId);
        } else if (dressed && record.kind === DetailKind.Look) {
            const next = readLook(record.value);
            // Going in or out under a clear sky shows the same picture of the place.
            const changed = next !== null && (next.weather !== (look?.weather ?? 'clear') || (next.weather !== 'clear' && next.indoors !== look?.indoors));
            look = next ?? look;
            if (changed) await placeNow(record.messageId);
        } else if (dressed && record.kind === DetailKind.Outfit && record.characterId !== null) {
            const worn = wornOnly(record.value);
            // Held things and poses alone say nothing about clothes: the outfit before stands.
            if (worn === '') continue;
            const usual = isUsualOutfit(worn, appearance.get(record.characterId) ?? '');
            let sprites: StageSpriteView[] = [];
            if (!usual) {
                if (!keys.has(record.characterId)) keys.set(record.characterId, await stage.outfitKeys(chat.id, record.characterId));
                const rows = await stage.readySprites(chat.id, record.characterId, sameOutfitKey(worn, keys.get(record.characterId)!));
                if (rows.some((row) => row.emotion === 'neutral')) {
                    sprites = rows.filter((row) => row.imagePath).map((row) => ({ emotion: row.emotion, imagePath: row.imagePath!, cutOut: row.cutOut }));
                }
            }
            outfitChanges.push({ messageId: record.messageId, characterId: record.characterId, usual, sprites });
        }
    }
    if (!dressed) {
        return placePicturePath === null && places.every((place) => place.imagePath === null)
            ? null
            : { placePicturePath, outfits: [], places, outfitChanges: [], drawing: 0 };
    }
    return { placePicturePath, outfits, places, outfitChanges, drawing };
}
