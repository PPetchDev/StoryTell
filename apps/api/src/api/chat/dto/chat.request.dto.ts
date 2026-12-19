import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FACE_EMOTIONS } from '../../../model/story/emotion.js';
import type { FaceEmotion } from '../../../model/story/emotion.js';
import { IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, MaxLength, Min, ValidateIf } from 'class-validator';

import type { ChatFields } from '../../../manager/chat/chat.service.js';
import { CUE_MAX } from '../../../manager/chat/turn/prompt.js';
import { NOW_MAX } from '../../../manager/chat/details/now-notes.js';
import { CONDITION_MAX } from '../../../manager/chat/details/conditions.js';
import { FACT_TEXT_MAX, FACT_TOPIC_MAX } from '../../../manager/chat/details/facts.js';
import { ITEM_ENDS, ITEM_HOLDER_MAX, ITEM_HOW_MAX, ITEM_NAME_MAX, ItemEnd } from '../../../manager/chat/details/items.js';
import { PERSON_NAME_MAX, PERSON_WHO_MAX } from '../../../manager/chat/details/people.js';
import { LOOSE_TEXT_MAX } from '../../../manager/chat/details/loose-ends.js';
import { WRITE_FOR_ME_DRAFT_MAX } from '../../../manager/chat/write-for-me/write-for-me-prompt.js';

const TITLE_MAX = 200;
// Long enough for any turn the user writes, short enough to refuse a runaway client.
const TEXT_MAX = 20_000;

/** Starting a Chat (.scratch/opening-questions/spec.md). With no body, every Opening question takes its default. */
export class CreateChatRequestBodyDTO {
    @ApiPropertyOptional({
        type: 'object',
        additionalProperties: { type: 'string' },
        description:
            "The answers to the Story's Opening questions, by placeholder key. A missing or blank answer takes the question's default; " +
            'a key the Story does not ask is ignored. Each is made one line and cut to 200 characters.',
        example: { name: 'Petch', trade: 'herder' },
    })
    @IsOptional()
    @IsObject()
    answers?: Record<string, unknown>;
}

/** The Chat's own settings; each is changed only when sent. */
export class UpdateChatRequestBodyDTO implements ChatFields {
    @ApiPropertyOptional({ description: 'The new title. Whitespace only keeps the current title.' })
    @IsOptional()
    @IsString()
    @MaxLength(TITLE_MAX)
    title?: string;

    @ApiPropertyOptional({ description: 'Read replies aloud: new replies of turns started in a tab play by themselves there.' })
    @IsOptional()
    @IsBoolean()
    autoRead?: boolean;

    @ApiPropertyOptional({
        description:
            'Whether the Judge may suggest an Ending in this Chat. "Not yet" on a suggested Ending turns it off; this turns it back on, or off without waiting for one.',
    })
    @IsOptional()
    @IsBoolean()
    endingSuggestions?: boolean;

    @ApiPropertyOptional({ description: 'Whether the Characters write Diary entries by themselves as the story goes. Off, entries come only when asked.' })
    @IsOptional()
    @IsBoolean()
    autoDiary?: boolean;

    @ApiPropertyOptional({
        description:
            'Whether the stage is dressed as the story goes: places drawn as the Chat reaches them, and the Characters in the outfits it has them in (.scratch/dressed-stage/spec.md). Off by default.',
    })
    @IsOptional()
    @IsBoolean()
    dressStage?: boolean;

    @ApiPropertyOptional({ description: 'Whether each Character thinks on their own before a reply. Off, no Thoughts are asked for.' })
    @IsOptional()
    @IsBoolean()
    characterThoughts?: boolean;

    @ApiPropertyOptional({ description: 'Whether each reply is checked for continuity mistakes before it is shown, and written once more when it has any (.scratch/characters-think-first/spec.md).' })
    @IsOptional()
    @IsBoolean()
    checkReplies?: boolean;

    @ApiPropertyOptional({ description: 'Whether Characters away from the moment do things on their own (.scratch/meanwhile/spec.md). Off, no new Meanwhile is written.' })
    @IsOptional()
    @IsBoolean()
    charactersLive?: boolean;

    @ApiPropertyOptional({ description: 'Whether the Chat shows only the Characters met so far (.scratch/hide-characters-not-met/spec.md). The Chat menu shows it as "Show the whole cast", on when this is false.' })
    @IsOptional()
    @IsBoolean()
    hideUnmet?: boolean;
}

/** .scratch/speaker-controls/spec.md, "Nudge": who the user would like to hear from in this turn. */
const NUDGE_DESCRIPTION =
    'Optional: a Character of the Story to nudge in this turn. The Narrator is asked to give them a line if they could plausibly be there. Never stored. Left out or null: no nudge.';

/** CONTEXT.md, "Cue": a few words to the Narrator for this one reply. */
const CUE_DESCRIPTION =
    'Optional: a Cue, a few words from the user to the Narrator for this one reply ("make her angrier", "skip to the next morning"). It steers that reply only, is never part of the story and is never stored. Left out, null or blank: no Cue.';

/** The optional body of Retry, Continue and Regenerate: without one they behave as before. */
export class TurnRequestBodyDTO {
    @ApiPropertyOptional({ type: Number, nullable: true, description: NUDGE_DESCRIPTION })
    @IsOptional()
    @IsInt()
    nudgeCharacterId?: number | null;

    @ApiPropertyOptional({ type: String, nullable: true, maxLength: CUE_MAX, description: CUE_DESCRIPTION })
    @IsOptional()
    @IsString()
    @MaxLength(CUE_MAX)
    cue?: string | null;
}

export class SendMessageRequestBodyDTO extends TurnRequestBodyDTO {
    @ApiProperty({ description: "The user's message, written as the worn identity." })
    @IsString()
    @MaxLength(TEXT_MAX)
    text: string;

    @ApiPropertyOptional({
        description:
            "Optional: true sends the message with a Roll (.scratch/roll/spec.md). The app throws a d20 against the number the Story's Difficulty sets, keeps the result on the Message, and the Narrator writes what the user attempts turning out that way. Left out or false: no Roll.",
    })
    @IsOptional()
    @IsBoolean()
    roll?: boolean;

    @ApiPropertyOptional({
        description:
            "Optional, with `roll: true`: the Role's Stat the Roll is made for, by name ignoring case (.scratch/judge-rolls/spec.md); its number adds to the throw. A name the Role doesn't have makes a Roll without a Stat. Ignored without a Roll.",
    })
    @IsOptional()
    @IsString()
    @MaxLength(100)
    rollStat?: string;

    @ApiPropertyOptional({
        enum: FACE_EMOTIONS,
        description:
            "Optional: the face the user's character makes as they say this (.scratch/your-faces/spec.md). The Narrator is told it, so the Characters see it; it shows beside the line with the Role's or Persona's Expression. Left out: none, and the Judge may guess one for the picture.",
    })
    @IsOptional()
    @IsIn(FACE_EMOTIONS)
    face?: FaceEmotion;
}

export class EditMessageRequestBodyDTO extends TurnRequestBodyDTO {
    @ApiProperty({
        description:
            'The new text. For an AI Message, narration paragraphs and `@Name:` speech lines, as the parser reads them.',
    })
    @IsString()
    @MaxLength(TEXT_MAX)
    text: string;
}

export class ChooseReplyVersionRequestBodyDTO {
    @ApiProperty({ description: 'The Reply version to show: the n of its ‹ n/m ›, 1-based, in the order the versions were written.' })
    @IsInt()
    @Min(1)
    version: number;
}

export class SetNowNoteRequestBodyDTO {
    @ApiProperty({
        maxLength: NOW_MAX,
        description: "The user's own Now note for the Character (.scratch/growing-cards/spec.md): what has lastingly changed about them in this Chat, as facts. Trimmed; whitespace only clears it.",
    })
    @IsString()
    @MaxLength(NOW_MAX)
    text: string;
}

export class SetConditionRequestBodyDTO {
    @ApiProperty({ type: Number, nullable: true, description: "The Character whose Condition it is; null for the user's own." })
    @IsOptional()
    @IsInt()
    characterId: number | null;

    @ApiProperty({
        maxLength: CONDITION_MAX,
        description: 'How they are now in body or senses (.scratch/scene-state/spec.md), as a short phrase. Trimmed; whitespace only clears it.',
    })
    @IsString()
    @MaxLength(CONDITION_MAX)
    text: string;
}

export class SetFactRequestBodyDTO {
    @ApiProperty({
        maxLength: FACT_TOPIC_MAX,
        description: `What the fact is about, such as "Nara's age" (.scratch/facts-panel/spec.md). Matched loosely to a listed topic, which keeps its wording.`,
    })
    @IsString()
    @MaxLength(FACT_TOPIC_MAX)
    topic: string;

    @ApiProperty({ maxLength: FACT_TEXT_MAX, description: 'The fact, in a few words ("twenty-six"). Whitespace only deletes the topic.' })
    @IsString()
    @MaxLength(FACT_TEXT_MAX)
    fact: string;
}

/** The user's own Item (.scratch/story-items/spec.md). */
export class SetItemRequestBodyDTO {
    @ApiProperty({ maxLength: ITEM_NAME_MAX, description: 'The Item, in a few words ("the brass key"). Matched loosely to a listed one, which keeps its wording.' })
    @IsString()
    @MaxLength(ITEM_NAME_MAX)
    name: string;

    @ApiPropertyOptional({
        maxLength: ITEM_HOLDER_MAX,
        description: "Who has it: `{user}` (or \"you\") for the user, a Character's name, or anyone or anywhere else in a few words. Needed while it is held.",
    })
    @IsOptional()
    @IsString()
    @MaxLength(ITEM_HOLDER_MAX)
    holder?: string;

    @ApiPropertyOptional({ maxLength: ITEM_HOW_MAX, description: 'How it came to them ("given by Nara"), or how it ended.' })
    @IsOptional()
    @IsString()
    @MaxLength(ITEM_HOW_MAX)
    how?: string;

    @ApiPropertyOptional({ enum: ITEM_ENDS, nullable: true, description: 'How it ended; null or left out while it is still held.' })
    @IsOptional()
    @IsIn([...ITEM_ENDS, null])
    end?: ItemEnd | null;

    @ApiPropertyOptional({ description: 'Deletes the Item; the rest is ignored.' })
    @IsOptional()
    @IsBoolean()
    remove?: boolean;
}

/** The user's own person met (.scratch/people-met/spec.md). */
export class SetPersonRequestBodyDTO {
    @ApiProperty({ maxLength: PERSON_NAME_MAX, description: 'The person\'s name ("Bertram"). Matched loosely to a listed one, which keeps its wording.' })
    @IsString()
    @MaxLength(PERSON_NAME_MAX)
    name: string;

    @ApiPropertyOptional({ maxLength: PERSON_WHO_MAX, description: 'One line on who they are: their role, where they belong, and what they are to the user or the cast.' })
    @IsOptional()
    @IsString()
    @MaxLength(PERSON_WHO_MAX)
    who?: string;

    @ApiPropertyOptional({ description: 'Deletes the person; the rest is ignored.' })
    @IsOptional()
    @IsBoolean()
    remove?: boolean;
}

/** The user's own loose end (.scratch/open-threads/spec.md). */
export class SetLooseEndRequestBodyDTO {
    @ApiProperty({ maxLength: LOOSE_TEXT_MAX, description: 'One line on what is promised, planned or asked ("I promised Nara the key by the festival"). Matched loosely by its opening words to a listed one, which keeps its wording.' })
    @IsString()
    @MaxLength(LOOSE_TEXT_MAX)
    text: string;

    @ApiPropertyOptional({ enum: ['open', 'kept', 'broken'], description: 'Marks the loose end kept or broken by the user\'s own say-so, or reopens it; the user\'s marking carries no cause. Left out: open for a new one, unchanged for a listed one.' })
    @IsOptional()
    @IsIn(['open', 'kept', 'broken'])
    state?: 'open' | 'kept' | 'broken';

    @ApiPropertyOptional({ description: 'Deletes the loose end; the rest is ignored.' })
    @IsOptional()
    @IsBoolean()
    remove?: boolean;
}

/** .scratch/authors-note/spec.md: about 250 tokens, so the note never crowds the story out of the prompt. */
export const AUTHORS_NOTE_MAX = 1_000;

export class SetAuthorsNoteRequestBodyDTO {
    @ApiProperty({
        maxLength: AUTHORS_NOTE_MAX,
        description: "The Chat's Author's note: the user's standing direction, read on every turn. Trimmed; whitespace only clears it.",
    })
    @IsString()
    @MaxLength(AUTHORS_NOTE_MAX)
    text: string;
}

/** .scratch/players-notebook/spec.md: room for a long story's notes. */
export const NOTEBOOK_MAX = 8_000;

export class SetNotebookRequestBodyDTO {
    @ApiProperty({
        maxLength: NOTEBOOK_MAX,
        description: "The Chat's Player's notebook: the user's private notes, which no prompt ever reads. Trimmed; whitespace only clears it.",
    })
    @IsString()
    @MaxLength(NOTEBOOK_MAX)
    text: string;
}

export class SetSittingOutRequestBodyDTO {
    @ApiProperty({
        type: [Number],
        description: "Every Character to keep out of this Chat's turns until brought back; replaces the whole set. Empty brings everyone back.",
    })
    @IsArray()
    @IsInt({ each: true })
    characterIds: number[];
}

export class SwapIdentityRequestBodyDTO {
    @ApiProperty({
        type: Number,
        nullable: true,
        description: "The Persona to wear from now on, or null for the Story's Role.",
    })
    @ValidateIf((body: SwapIdentityRequestBodyDTO) => body.personaId !== null)
    @IsInt()
    personaId: number | null;
}

export class WriteForMeRequestBodyDTO {
    @ApiProperty({
        maxLength: WRITE_FOR_ME_DRAFT_MAX,
        description:
            "What is in the composer: Thai or another language, notes, half a line, or a line to polish. Empty or whitespace asks for a reply from nothing.",
    })
    @IsString()
    @MaxLength(WRITE_FOR_ME_DRAFT_MAX)
    draft: string;
}
