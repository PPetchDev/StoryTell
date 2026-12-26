import type { SpokenLine } from '../../model/chat/chat.service.js';
import type { ChatEntity } from '../../model/chat/entities/chat.entity.js';
import { DetailKind } from '../../model/ledger/entities/detail-change.entity.js';
import type { PlacePictureEntity } from '../../model/stage/stage.entities.js';
import { SIGNATURE_COLOURS } from '../../model/story/entities/character.entity.js';
import type { CharacterEntity } from '../../model/story/entities/character.entity.js';
import type { StoryEntity } from '../../model/story/entities/story.entity.js';
import { currentLook } from '../chat/details/look.js';
import type { LookRecord } from '../chat/details/look.js';
import { lightOf, stageKey } from '../chat/stage/stage.service.js';
import { spokenExcerpt } from '../excerpt.js';
import { shortName } from './short-name.js';
import { applyReplaceRules } from '../replace-rule/apply-replace-rules.js';
import type { ReplaceRuleLogic } from '../replace-rule/apply-replace-rules.js';

/**
 * What Home shows of a Story's latest Chat (.scratch/ink-look/issues/01-signature-and-last-line-api.md):
 * the last thing a Character said, who stands there, and where. Pure logic over what the manager gathered.
 */

/** The last thing a Character said in a Chat, as Home's balloon shows it. */
export interface LastLine {
    characterId: number;
    /** Their name for the player: Introduced as when there is one, else the name on the line. */
    name: string;
    /** What the Chat calls them at the start of a line, or Introduced as cut the same way; whole when another of the cast would be called the same. */
    shortName: string;
    /** What they said, plain, cut to about 200 characters. */
    text: string;
    /** 1 to 8: their Signature's colour, else the one by their place in the cast. */
    colour: number;
    /** Their Signature's piece; null for none. */
    piece: string | null;
}

/** A Character standing on Home. */
export interface Figure {
    characterId: number;
    /** Relative to the image folder. */
    cutoutPath: string;
}

/** At most this many Characters stand on Home. */
const MAX_FIGURES = 3;

/** The Cut-out they stand as, chosen as the Story page does: their own, else the proud one, else the joy one. */
function cutoutOf(character: CharacterEntity): string | null {
    const { referenceCutoutPath, expressions } = character.toResponse();
    const drawn = (emotion: string) => expressions.find((expression) => expression.emotion === emotion)?.cutoutPath;
    return referenceCutoutPath ?? drawn('proud') ?? drawn('joy') ?? null;
}

/**
 * The last line and the figures, from the Chat's newest spoken lines, newest first. `rules` are the
 * Replace rules the Chat shows its replies through. The speaker is always the first figure: without a
 * Cut-out of theirs nobody stands. The others spoke most recently before, so the player has met them.
 */
export function lastSpoken(story: StoryEntity, lines: readonly SpokenLine[], rules: readonly ReplaceRuleLogic[]): { lastLine: LastLine | null; figures: Figure[] } {
    for (const line of lines) {
        const index = story.characters.findIndex((character) => character.id === line.characterId);
        const text = index < 0 ? '' : spokenExcerpt(applyReplaceRules(line.text, rules));
        // A line of stage direction alone says nothing: the one before it is the last thing said.
        if (text === '') continue;
        const speaker = story.characters[index];
        const name = speaker.introducedAs || line.speakerName;
        const others = story.characters.filter((character) => character !== speaker).map((character) => character.name);
        const lastLine: LastLine = {
            characterId: speaker.id,
            name,
            // As in the Chat, a name the line has from before a rename stays whole.
            shortName: speaker.introducedAs || speaker.name === line.speakerName ? shortName(name, others) : name,
            text,
            colour: speaker.signatureColour ?? (index % SIGNATURE_COLOURS) + 1,
            piece: speaker.signaturePiece,
        };
        if (cutoutOf(speaker) === null) return { lastLine, figures: [] };
        const figures = [...new Set([speaker.id, ...lines.map((other) => other.characterId)])].flatMap((characterId): Figure[] => {
            const character = story.characters.find((candidate) => candidate.id === characterId);
            const cutoutPath = character ? cutoutOf(character) : null;
            return cutoutPath === null ? [] : [{ characterId, cutoutPath }];
        });
        return { lastLine, figures: figures.slice(0, MAX_FIGURES) };
    }
    return { lastLine: null, figures: [] };
}

/**
 * The picture of the Place the Chat is in, as the Chat's stage picks it (`chatStage`): in its light and,
 * on a dressed stage, its weather; else clear in that light; else clear in another. `details` are its newest
 * Place and look; `pictures` are drawn
 * ones, oldest first.
 */
export function placePictureNow(chat: ChatEntity, details: readonly LookRecord[], pictures: readonly PlacePictureEntity[]): string | null {
    const place = details.find((detail) => detail.kind === DetailKind.Place)?.value;
    if (!place) return null;
    const light = lightOf(chat.timeOfDay);
    const look = chat.dressStage ? currentLook(details) : null;
    const here = pictures.filter((picture) => picture.storyId === chat.storyId && picture.placeKey === stageKey(place));
    const clear = here.filter((picture) => picture.weather === 'clear');
    const picture =
        (look && look.weather !== 'clear' ? here.find((one) => one.light === light && one.weather === look.weather && one.indoors === look.indoors) : undefined) ??
        clear.find((one) => one.light === light && !one.indoors) ??
        clear[0];
    return picture?.imagePath ?? null;
}
