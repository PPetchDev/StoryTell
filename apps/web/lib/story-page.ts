import { characterColour, type Portrait, roundFace } from './character-colour';
import type { ChatListItem, ChatListResponse } from './chat';
import { EVERYDAY_EMOTIONS, type EverydayEmotion } from './expressions';
import { playedAgo } from './home';
import { type Character, type PortraitCrop, referenceImageUrl } from './story';

// The Story page (CONTEXT.md; brief 2026-12-24-app-rework-step-3-home-story-page): what it shows, worked out.

export function storyPageHref(storyId: number | string): string {
    return `/stories/${storyId}/about`;
}

/** The query that opens one Character on the Story page. */
export const CHARACTER_PARAM = 'character';

/** The tallest and the widest shape a Cover is shown whole in, as width over height; past these it is cropped to them. */
const TALLEST = 2 / 3;
const WIDEST = 16 / 9;
/** A Story without a Cover shows its gradient in this shape. */
export const NO_COVER_SHAPE = 3 / 2;
/** Until a Cover's own shape is known: most are drawn 2:3. */
export const USUAL_COVER_SHAPE = 2 / 3;

/** The shape a Cover of this size is shown in: its own, within the two limits. */
export function coverShape(width: number, height: number): number {
    return Math.min(WIDEST, Math.max(TALLEST, width / height));
}

/**
 * A Cover standing still. A WebP may be a moving one, whose every frame would be in the thumbnail
 * too (up to 9.7 MB), so its first frame is asked for alone (.scratch/speed/issues/03-covers-on-home.md).
 */
export function stillCoverUrl(imagePath: string, width: 320 | 640 | 1280): string {
    return `${referenceImageUrl(imagePath)}?w=${width}${mayMove(imagePath) ? '&still=1' : ''}`;
}

/** The light moving file of a Cover that may move; it begins with the picture of `stillCoverUrl`. */
export function movingCoverUrl(imagePath: string, width: 320 | 640): string {
    return `${referenceImageUrl(imagePath)}?w=${width}&v=2`;
}

/** Where a large Cover is read from: a moving one at 640px, no sharper than it is once it moves; any other at 1280. */
export function largeCoverUrl(imagePath: string): string {
    return stillCoverUrl(imagePath, mayMove(imagePath) ? 640 : 1280);
}

/** Whether the picture may be a moving one: only an uploaded WebP keeps its frames. */
export function mayMove(imagePath: string): boolean {
    return /\.webp$/i.test(imagePath);
}

/** What stands for a Character on the Story page: the figure alone, the whole picture in an arch, or an arch with the initial. */
export type CastPicture = { kind: 'figure'; src: string } | { kind: 'arch'; src: string } | { kind: 'initial' };

/** One Character as the Story page knows them. Never their Personality, Background, Secrets or Bonds. */
export interface CastMember {
    id: number;
    /** What they are Introduced as, else the card's name: nothing else on the page may say the card's. */
    name: string;
    /** Empty when none is written. */
    introduction: string;
    colour: string;
    /** On the stage. Full screen shows that of the face chosen. */
    picture: CastPicture;
    /** The face square of their picture; null uses the default. */
    crop: PortraitCrop | null;
    /** "As usual" first, then each everyday Expression that has a picture; empty without any. */
    faces: CastFace[];
}

export interface CastFace {
    emotion: 'usual' | EverydayEmotion;
    picture: CastPicture;
    /** The round picture on its button; null shows the initial. */
    round: Portrait | null;
}

type Pictured = Pick<Character, 'id' | 'name' | 'introducedAs' | 'introduction' | 'signatureColour' | 'referenceImagePath' | 'referenceCutoutPath' | 'portraitCrop' | 'expressions'>;

/** A Character's faces to look at: never one of an intimate scene, not even its name. */
function facesOf(character: Pictured, usual: CastPicture, colour: string): CastFace[] {
    const round = (imagePath: string, cutoutPath: string | null | undefined, crop: PortraitCrop | null): Portrait =>
        cutoutPath ? roundFace({ imagePath, cutoutPath, crop }, colour) : { src: `${referenceImageUrl(imagePath)}?w=640`, crop };
    const faces = EVERYDAY_EMOTIONS.flatMap((emotion): CastFace[] => {
        const drawn = character.expressions.find((expression) => expression.emotion === emotion);
        if (!drawn) return [];
        return [
            {
                emotion,
                picture: drawn.cutoutPath ? { kind: 'figure', src: referenceImageUrl(drawn.cutoutPath) } : { kind: 'arch', src: referenceImageUrl(drawn.imagePath) },
                round: round(drawn.imagePath, drawn.cutoutPath, drawn.crop ?? character.portraitCrop),
            },
        ];
    });
    if (faces.length === 0) return [];
    const own = character.referenceImagePath ? round(character.referenceImagePath, character.referenceCutoutPath, character.portraitCrop) : null;
    return [{ emotion: 'usual', picture: usual, round: own }, ...faces];
}

/** Their own picture, for "As usual" in full screen. */
function pictureOf(character: Pictured): CastPicture {
    if (character.referenceCutoutPath) return { kind: 'figure', src: referenceImageUrl(character.referenceCutoutPath) };
    if (character.referenceImagePath) return { kind: 'arch', src: referenceImageUrl(character.referenceImagePath) };
    return { kind: 'initial' };
}

/**
 * What stands on the stage: their own picture, but where only their Expressions are cut out, the proud
 * one, so they stand among the others and not in an arch (ticket 05, 2026-12-25). Proud is a small smile
 * with the eyes open; five open laughs in a row, the joy one, looked like one face.
 */
function stagePictureOf(character: Pictured): CastPicture {
    const own = pictureOf(character);
    if (own.kind === 'figure') return own;
    for (const emotion of ['proud', 'joy']) {
        const cutout = character.expressions.find((expression) => expression.emotion === emotion)?.cutoutPath;
        if (cutout) return { kind: 'figure', src: referenceImageUrl(cutout) };
    }
    return own;
}

const introducedName = (character: Pick<Character, 'introducedAs'>) => (character.introducedAs ?? '').trim();

/**
 * The API's words on what a Draft still needs ("Mira: Voice") carry the card's name: on the Story
 * page each one Introduced as something else is called that here too.
 */
export function asIntroduced(text: string, characters: ReadonlyArray<Pick<Character, 'name' | 'introducedAs'>>): string {
    const shown = new Map(characters.filter((character) => introducedName(character) && character.name.trim()).map((character) => [character.name, introducedName(character)]));
    if (shown.size === 0) return text;
    // The longest first, all in one pass: "Mira Vale" is not "Mira", and a name put in is not looked at again.
    const names = [...shown.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${names.join('|')})(?=: )`, 'gu'), (name) => shown.get(name) ?? name);
}

/** The whole cast in the Story's own order, met or not. */
export function castOf(characters: readonly Pictured[]): CastMember[] {
    return characters.map((character, index) => {
        const colour = characterColour(character.id, characters);
        return {
            id: character.id,
            name: introducedName(character) || character.name.trim() || `Character ${index + 1}`,
            introduction: (character.introduction ?? '').trim(),
            colour,
            picture: stagePictureOf(character),
            crop: character.portraitCrop,
            faces: facesOf(character, pictureOf(character), colour),
        };
    });
}

/** A Character as a screen reader hears them when they come forward: "Mira. Lives in the lake." */
export const castWords = (member: Pick<CastMember, 'name' | 'introduction'>) => `${member.name}. ${member.introduction}`.trim();

/** The Chat played last, archived ones aside; null when there is none. */
export function lastPlayed(chats: readonly ChatListItem[]): ChatListItem | null {
    let newest: ChatListItem | null = null;
    for (const chat of chats) if (!newest || Date.parse(chat.lastPlayedAt) > Date.parse(newest.lastPlayedAt)) newest = chat;
    return newest;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Under "All Chats": "2 Chats, last played yesterday", "1 archived Chat"; null when the Story has none at all. */
export function chatsLine(list: Pick<ChatListResponse, 'chats' | 'archivedCount'>, now?: Date): string | null {
    const latest = lastPlayed(list.chats);
    if (latest) return `${count(list.chats.length, 'Chat')}, last played ${playedAgo(latest.lastPlayedAt, now)}`;
    return list.archivedCount > 0 ? count(list.archivedCount, 'archived Chat') : null;
}

export const snapshotsLine = (n: number) => count(n, 'Snapshot');
