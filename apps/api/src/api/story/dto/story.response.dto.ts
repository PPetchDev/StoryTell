import { ApiProperty } from '@nestjs/swagger';

import { MissingField } from '../../../manager/story/playable.js';
import { READ_ALOUD_LANGUAGES } from '../../../model/story/entities/story.entity.js';
import type { ReadAloudLanguage } from '../../../model/story/entities/story.entity.js';
import { LatestChat, StoryDetail, StoryListItem } from '../../../manager/story/story.service.js';
import type { Figure, LastLine } from '../../../manager/story/latest-chat.js';
import { DOCUMENT_SOURCES, DocumentSummary } from '../../../model/document/entities/document.entity.js';
import type { DocumentSource } from '../../../model/document/entities/document.entity.js';
import { FACE_EMOTIONS } from '../../../model/story/emotion.js';
import type { FaceEmotion } from '../../../model/story/emotion.js';
import type { ExpressionFrames, ExpressionFramesBox, ExpressionResponse } from '../../../model/story/entities/character-expression.entity.js';
import { CharacterResponse, PortraitCrop, SIGNATURE_COLOURS } from '../../../model/story/entities/character.entity.js';
import { RoleResponse, RoleSection, RoleStat } from '../../../model/story/entities/role.entity.js';
import { SavedReplyDTO } from '../../saved-reply/dto/saved-reply.response.dto.js';
import { ReplaceRuleDTO } from '../../replace-rule/dto/replace-rule.response.dto.js';
import { LORE_SECONDARY_MODES, LoreEntryResponse } from '../../../model/story/entities/lore-entry.entity.js';
import type { LoreSecondaryMode } from '../../../model/story/entities/lore-entry.entity.js';
import { SceneResponse } from '../../../model/story/entities/scene.entity.js';
import { GaugeDirection, SuddenEventResponse } from '../../../model/story/entities/sudden-event.entity.js';
import { EndingResponse } from '../../../model/story/entities/ending.entity.js';
import type { LoreSetResponse } from '../../../model/story/entities/lore-set.entity.js';
import type { LoreSetSummary } from '../../../manager/story/story.service.js';
import { StartingBeliefResponse } from '../../../model/story/entities/starting-belief.entity.js';
import { StartingBondResponse } from '../../../model/story/entities/starting-bond.entity.js';
import { SceneBondGateResponse } from '../../../model/story/entities/scene-bond-gate.entity.js';
import { BOND_AXES } from '../../../model/ledger/bond-axes.js';
import type { BondAxis } from '../../../model/ledger/bond-axes.js';
import { CharacterSecretDTO } from './character-secret.dto.js';
import { CharacterWardrobeDTO } from './character-wardrobe.dto.js';
import {
    Backdrop,
    Balance,
    Company,
    CoverFocus,
    CoverSource,
    Difficulty,
    Pacing,
    Pov,
    ReplyLength,
    StoryCover,
    Tense,
} from '../../../model/story/entities/story.entity.js';

export class CoverFocusDTO implements CoverFocus {
    @ApiProperty({ description: "Across, as a fraction of the picture's width.", minimum: 0, maximum: 1 })
    x: number;

    @ApiProperty({ description: "Down, as a fraction of the picture's height.", minimum: 0, maximum: 1 })
    y: number;
}

export class StoryCoverDTO implements StoryCover {
    @ApiProperty({ enum: CoverSource, description: 'Only an `upload` owns its file; the others point at a Snapshot or a Reference image.' })
    source: CoverSource;

    @ApiProperty({ description: 'Relative to the image folder, served at `GET /api/images/{path}`.' })
    imagePath: string;

    @ApiProperty({ type: CoverFocusDTO, nullable: true, description: 'The point kept in view when it is cropped; null centres it.' })
    focus: CoverFocusDTO | null;

    @ApiProperty({ type: Number, nullable: true, description: 'The Snapshot it shows, for `snapshot`.' })
    snapshotId: number | null;

    @ApiProperty({ type: Number, nullable: true, description: 'The Character whose Reference image it shows, for `reference_image`.' })
    characterId: number | null;
}

export class LastLineDTO implements LastLine {
    @ApiProperty({ description: 'The Character who said it.' })
    characterId: number;

    @ApiProperty({ description: 'Their name for the player: Introduced as when there is one, else the name on the line in the Chat.' })
    name: string;

    @ApiProperty({ description: 'What the Chat calls them at the start of a line, or Introduced as cut the same way; the whole name when another of the cast would be called the same.' })
    shortName: string;

    @ApiProperty({ description: 'What they said, plain, without stage directions, cut to about 200 characters.' })
    text: string;

    @ApiProperty({ minimum: 1, maximum: SIGNATURE_COLOURS, description: "Their Signature's colour, else the one by their place in the cast." })
    colour: number;

    @ApiProperty({ type: String, nullable: true, description: "Their Signature's piece; null for none." })
    piece: string | null;
}

export class FigureDTO implements Figure {
    @ApiProperty({ description: 'Character id.' })
    characterId: number;

    @ApiProperty({ description: 'Their Cut-out, relative to the image folder.' })
    cutoutPath: string;
}

export class LatestChatDTO implements LatestChat {
    @ApiProperty({ description: 'Chat id.' })
    id: number;

    @ApiProperty({ type: String, nullable: true, description: 'The Scene the Chat is on; null for free play.' })
    sceneName: string | null;

    @ApiProperty({ type: LastLineDTO, nullable: true, description: 'The last thing a Character said in it, as the Chat shows it; null before any did.' })
    lastLine: LastLineDTO | null;

    @ApiProperty({ type: [FigureDTO], description: 'Up to three Characters with a Cut-out: who said the last line, then those who spoke most recently before. Empty without a last line, or a Cut-out of who said it.' })
    figures: FigureDTO[];

    @ApiProperty({ type: String, nullable: true, description: 'The picture of the Place it is in, relative to the image folder; null while there is none.' })
    placePicturePath: string | null;
}

export class StorySummaryDTO implements StoryListItem {
    @ApiProperty({ description: 'Story id.', example: 1 })
    id: number;

    @ApiProperty({ description: 'The Story title as the author wrote it.' })
    title: string;

    @ApiProperty({ description: 'Whether every required field is filled.' })
    playable: boolean;

    @ApiProperty({ description: 'When the Story was created (ISO 8601).' })
    createdAt: string;

    @ApiProperty({ description: 'When the Story was last saved (ISO 8601).' })
    updatedAt: string;

    @ApiProperty({ type: () => [MissingFieldDTO], description: 'Required fields still empty; empty when playable.' })
    missing: MissingFieldDTO[];

    @ApiProperty({
        type: String,
        nullable: true,
        description: 'When its most recently played Chat was last played (ISO 8601); null when it has no Chats.',
    })
    lastPlayedAt: string | null;

    @ApiProperty({
        type: () => LatestChatDTO,
        nullable: true,
        description: 'Its most recently played Chat; null when it has no Chats.',
    })
    latestChat: LatestChatDTO | null;

    @ApiProperty({
        type: String,
        nullable: true,
        description:
            "The card's picture, relative to the image folder: the Cover when one is chosen, else the newest Snapshot; " +
            'null when there is neither.',
    })
    coverImagePath: string | null;

    @ApiProperty({
        type: CoverFocusDTO,
        nullable: true,
        description: "The Cover's focus point; null for the newest Snapshot or a Cover with none chosen.",
    })
    coverFocus: CoverFocusDTO | null;

    @ApiProperty({ description: "The Setting's first sentence, cut to about 120 characters; empty when there is none." })
    hook: string;

    @ApiProperty({ description: 'Its Introduction, as on the whole Story; empty when there is none.' })
    introduction: string;

    @ApiProperty({ description: 'Whether a new Chat asks Opening questions first (.scratch/opening-questions/spec.md).' })
    asksOpeningQuestions: boolean;
}

export class ListStoriesResponseBodyDTO {
    @ApiProperty({
        description: 'Every Story, most recently saved first.',
        type: [StorySummaryDTO],
    })
    stories: StorySummaryDTO[];
}

export class StyleDTO {
    @ApiProperty({ enum: Pov })
    pov: Pov;

    @ApiProperty({ enum: Tense })
    tense: Tense;

    @ApiProperty({ enum: ReplyLength })
    replyLength: ReplyLength;

    @ApiProperty({ enum: Pacing })
    pacing: Pacing;

    @ApiProperty({ enum: Balance })
    balance: Balance;

    @ApiProperty({ enum: Difficulty })
    difficulty: Difficulty;

    @ApiProperty({ enum: Company, description: 'Who keeps the user company: quiet limits it and honours the wish to be alone; natural leaves it to the Narrator.' })
    company: Company;

    @ApiProperty({ description: 'Image style in plain language. Empty when unset.' })
    imageStyle: string;
}

export class RoleStatDTO implements RoleStat {
    @ApiProperty()
    name: string;

    @ApiProperty({ description: "What it adds to a Roll made for it, -3 to 5." })
    value: number;
}

export class RoleSectionDTO implements RoleSection {
    @ApiProperty()
    heading: string;

    @ApiProperty()
    text: string;
}

export class RoleDTO implements RoleResponse {
    @ApiProperty()
    id: number;

    @ApiProperty()
    name: string;

    @ApiProperty()
    description: string;

    @ApiProperty({ type: [RoleStatDTO], description: "Its Stats, in the author's order (.scratch/judge-rolls/spec.md); empty without." })
    stats: RoleStatDTO[];

    @ApiProperty({ type: [RoleSectionDTO], description: "Its own sections, in the author's order (.scratch/role-sections/spec.md); empty without." })
    sections: RoleSectionDTO[];

    @ApiProperty({
        type: String,
        nullable: true,
        description: "Its picture's path, served by `GET /api/images/{path}` (.scratch/role-image/spec.md); null without.",
    })
    imagePath: string | null;

    @ApiProperty({ type: () => PortraitCropDTO, nullable: true, description: "Its picture's face square (.scratch/your-faces/spec.md); null uses the default." })
    imageCrop: PortraitCropDTO | null;

    @ApiProperty({
        type: String,
        nullable: true,
        description: "Its picture with the background taken away, for the Visual novel stage (.scratch/role-image-cutout/spec.md); null without one, or when it was cut from an older picture.",
    })
    imageCutoutPath: string | null;

    @ApiProperty({ type: () => [ExpressionDTO], description: 'Its Expressions, drawn from its picture or uploaded (.scratch/your-faces/spec.md); empty without.' })
    expressions: ExpressionDTO[];

    @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: SIGNATURE_COLOURS, description: "Its Signature's colour (.scratch/ink-look/spec.md); null for none." })
    signatureColour: number | null;

    @ApiProperty({ type: String, nullable: true, description: "Its Signature's piece, a key of the web's drawings; null for none." })
    signaturePiece: string | null;
}

export class PortraitCropDTO implements PortraitCrop {
    @ApiProperty({ description: "Left edge, as a fraction of the image's width." })
    x: number;

    @ApiProperty({ description: "Top edge, as a fraction of the image's width." })
    y: number;

    @ApiProperty({ description: "Side of the square, as a fraction of the image's width." })
    size: number;
}

export class ExpressionFramesBoxDTO implements ExpressionFramesBox {
    @ApiProperty({ description: "Left edge of both patches, as a fraction of the cut-out's width." })
    x: number;

    @ApiProperty({ description: "Top edge of both patches, as a fraction of the cut-out's height." })
    y: number;

    @ApiProperty({ description: "Width of both patches, as a fraction of the cut-out's width." })
    w: number;

    @ApiProperty({ description: "Height of both patches, as a fraction of the cut-out's height." })
    h: number;
}

export class ExpressionFramesDTO implements ExpressionFrames {
    @ApiProperty({
        type: String,
        nullable: true,
        description: 'The blink patch (closed eyes), a see-through PNG or WebP, relative to the image folder; null when the Expression needs no blink patch.',
    })
    eyesPath: string | null;

    @ApiProperty({
        type: String,
        nullable: true,
        description: "The other mouth patch (open when the picture's is shut, shut when it is open), a see-through PNG or WebP, relative to the image folder; null when the Expression needs no mouth patch.",
    })
    mouthPath: string | null;

    @ApiProperty({ type: ExpressionFramesBoxDTO, description: 'The box both patches fill, in fractions of the cut-out.' })
    box: ExpressionFramesBox;
}

export class ExpressionDTO implements ExpressionResponse {
    @ApiProperty({ enum: FACE_EMOTIONS, description: 'The emotion it shows. "neutral" never has one: the Portrait is the neutral face.' })
    emotion: FaceEmotion;

    @ApiProperty({ description: 'Relative to the image folder, served at `GET /api/images/{path}`.' })
    imagePath: string;

    @ApiProperty({ type: PortraitCropDTO, nullable: true, description: "Its own square of its picture; null uses the Portrait's." })
    crop: PortraitCrop | null;

    @ApiProperty({ description: 'Drawn from a Reference image the Character no longer has. Never true for an upload.' })
    outdated: boolean;

    @ApiProperty({ type: String, nullable: true, description: 'The picture with its background taken away, a PNG for the Visual novel stage; null until cut out (.scratch/stage-pictures/spec.md).' })
    cutoutPath: string | null;

    @ApiProperty({ type: ExpressionFramesDTO, nullable: true, description: 'Blink and lip patches laid over the cut-out (.scratch/living-stage/spec.md); null until uploaded.' })
    frames: ExpressionFrames | null;
}

export class CharacterDTO implements CharacterResponse {
    @ApiProperty()
    id: number;

    @ApiProperty()
    name: string;

    @ApiProperty({ description: 'Who they are, in a line for the player on the Story page (.scratch/app-rework/spec.md); empty when there is none.' })
    introduction: string;

    @ApiProperty({ description: "Their name on the Story page, where the card's own gives something away (.scratch/app-rework/issues/06-introduced-as.md); empty means `name`." })
    introducedAs: string;

    @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: SIGNATURE_COLOURS, description: "Their Signature's colour (.scratch/ink-look/spec.md); null for the one by their place in the cast." })
    signatureColour: number | null;

    @ApiProperty({ type: String, nullable: true, description: "Their Signature's piece, a key of the web's drawings; null for the colour alone." })
    signaturePiece: string | null;

    @ApiProperty()
    appearance: string;

    @ApiProperty()
    personality: string;

    @ApiProperty()
    voice: string;

    @ApiProperty({ type: [String] })
    exampleLines: string[];

    @ApiProperty()
    background: string;

    @ApiProperty()
    secrets: string;

    @ApiProperty()
    arcDirections: string;

    @ApiProperty({
        type: String,
        nullable: true,
        description:
            'Path of the Reference image relative to the image folder, served at `GET /api/images/{path}`; ' +
            'null while there is none. Shown on the Character page and, cropped to the Portrait, in a Chat.',
    })
    referenceImagePath: string | null;

    @ApiProperty({
        type: String,
        nullable: true,
        description: 'The Reference image with its background taken away, for the Visual novel stage; null until cut out, or once the Reference image changed (.scratch/stage-pictures/spec.md).',
    })
    referenceCutoutPath: string | null;

    @ApiProperty({
        type: PortraitCropDTO,
        nullable: true,
        description: 'The square of the Reference image shown beside their lines in a Chat; null while none is chosen.',
    })
    portraitCrop: PortraitCrop | null;

    @ApiProperty({
        type: String,
        nullable: true,
        description: 'The voice their lines are read aloud in; null reads them in the Narration voice. Apart from `voice`.',
    })
    speakingVoice: string | null;

    @ApiProperty({ type: String, nullable: true, description: 'Their voice in a Japanese dub; null for the default (GET /api/voices).' })
    dubVoice: string | null;

    @ApiProperty({ type: [ExpressionDTO], description: 'Their picture per emotion, in the fixed order of the emotions.' })
    expressions: ExpressionDTO[];

    @ApiProperty({ type: [CharacterSecretDTO], description: 'Their Secrets one by one, in order, each with the Bond level it needs (.scratch/secret-reveals/spec.md).' })
    secretList: CharacterSecretDTO[];

    @ApiProperty({ type: [CharacterWardrobeDTO], description: 'Their Wardrobes in order, at most four, each with its picture or none (.scratch/outfit-references/spec.md).' })
    wardrobes: CharacterWardrobeDTO[];
}

/** One Opening question (.scratch/opening-questions/spec.md). */
export class OpeningQuestionDTO {
    @ApiProperty({ description: 'The placeholder, written `{key}` in the Opening and the Role.', example: 'name' })
    key: string;

    @ApiProperty({ example: 'What is your name?' })
    question: string;

    @ApiProperty({ description: 'Used when the user skips the question or leaves it blank.', example: 'Aria' })
    defaultAnswer: string;
}

export class StartingBeliefDTO implements StartingBeliefResponse {
    @ApiProperty()
    id: number;

    @ApiProperty({ description: 'The Character who believes it when a Chat starts.' })
    characterId: number;

    @ApiProperty({ description: 'What they believe, with `{user}` where it names the user.' })
    text: string;
}

export class StartingBondDTO implements StartingBondResponse {
    @ApiProperty()
    id: number;

    @ApiProperty()
    fromCharacterId: number;

    @ApiProperty({ type: Number, nullable: true, description: 'null means toward the Role.' })
    toCharacterId: number | null;

    @ApiProperty()
    label: string;

    @ApiProperty()
    description: string;

    @ApiProperty({ minimum: -3, maximum: 3, description: 'Starting Trust: betrayed (−3) … trusts completely (+3).' })
    trust: number;

    @ApiProperty({ minimum: -3, maximum: 3, description: 'Starting Affection: hates (−3) … devoted (+3).' })
    affection: number;

    @ApiProperty({ minimum: -3, maximum: 3, description: 'Starting Desire: repelled (−3) … aches for (+3).' })
    desire: number;

    @ApiProperty({ minimum: 0, maximum: 3, description: 'Starting Tension: at ease (0) … at breaking point (3).' })
    tension: number;
}

/** A Sudden event (.scratch/sudden-events/spec.md). */
export class SuddenEventDTO implements SuddenEventResponse {
    @ApiProperty()
    id: number;

    @ApiProperty()
    name: string;

    @ApiProperty({ description: 'When it starts, in plain language.' })
    trigger: string;

    @ApiProperty({ description: 'What the Gauge measures.' })
    gauge: string;

    @ApiProperty({ enum: GaugeDirection })
    direction: GaugeDirection;

    @ApiProperty({ description: 'How many replies the user has.' })
    turns: number;

    @ApiProperty()
    success: string;

    @ApiProperty()
    failure: string;
}

/** An Ending (.scratch/endings/spec.md). */
export class EndingDTO implements EndingResponse {
    @ApiProperty()
    id: number;

    @ApiProperty()
    name: string;

    @ApiProperty({ description: 'When the story has reached it, in plain language. An Ending without one is never reached.' })
    condition: string;

    @ApiProperty({ description: 'What its Epilogue should tell, for the Narrator; may be empty.' })
    epilogue: string;
}

export class SceneDTO implements SceneResponse {
    @ApiProperty()
    id: number;

    @ApiProperty()
    name: string;

    @ApiProperty()
    situation: string;

    @ApiProperty()
    moveOnCondition: string;

    @ApiProperty({ type: () => [SceneBondGateDTO], description: 'Its Bond gates: the Scene moves on only when every one holds.' })
    gates: SceneBondGateDTO[];
}

/** A Bond gate (.scratch/bond-axes/spec.md): one Bond at least a level on one axis. */
export class SceneBondGateDTO implements SceneBondGateResponse {
    @ApiProperty({ description: 'The Character whose feelings it reads.' })
    fromCharacterId: number;

    @ApiProperty({ type: Number, nullable: true, description: 'Toward whom; null means toward the user.' })
    toCharacterId: number | null;

    @ApiProperty({ enum: BOND_AXES })
    axis: BondAxis;

    @ApiProperty({ minimum: -3, maximum: 3, description: "The least level, within the axis's range (Tension 0 to 3)." })
    atLeast: number;
}

export class LoreEntryDTO implements LoreEntryResponse {
    @ApiProperty()
    id: number;

    @ApiProperty({ description: 'What the entry is about; it also counts as a keyword.' })
    name: string;

    @ApiProperty({ type: [String] })
    keywords: string[];

    @ApiProperty()
    text: string;

    @ApiProperty({ description: 'Sent on every turn, whether or not it comes up.' })
    alwaysOn: boolean;

    @ApiProperty({ type: [String], description: 'Second keywords: they filter an entry that came up, by `secondaryMode`.' })
    secondaryKeywords: string[];

    @ApiProperty({ enum: LORE_SECONDARY_MODES })
    secondaryMode: LoreSecondaryMode;

    @ApiProperty({ type: [String], description: 'Patterns: regular-expression sources that bring the entry up like keywords.' })
    patterns: string[];

    @ApiProperty({ description: '"Brought in by other entries".' })
    recursable: boolean;

    @ApiProperty({ description: '"Stays for", in Messages; 0 = off.' })
    sticky: number;

    @ApiProperty({ description: '"Rests for", in Messages; 0 = off.' })
    cooldown: number;

    @ApiProperty({ description: '"Waits until the Chat has", in Messages; 0 = off.' })
    delay: number;

    @ApiProperty({ description: '"Chance", 0–100; 100 means no roll.' })
    chance: number;

    @ApiProperty({ description: '"Group"; blank = none.' })
    group: string;
}

export class DocumentSummaryDTO implements DocumentSummary {
    @ApiProperty()
    id: number;

    @ApiProperty()
    title: string;

    @ApiProperty({ enum: DOCUMENT_SOURCES })
    source: DocumentSource;

    @ApiProperty({ type: String, nullable: true, description: 'The file name or the page URL; null for pasted text.' })
    sourceName: string | null;

    @ApiProperty({ description: "How many characters the Document's text has." })
    characters: number;

    @ApiProperty({ description: 'How many passages it was split into.' })
    passages: number;

    @ApiProperty()
    createdAt: string;
}

export class MissingFieldDTO implements MissingField {
    @ApiProperty({ description: 'Stable field path, e.g. `role.name` or `characters.0.voice`.' })
    field: string;

    @ApiProperty({ description: 'What to tell the author, e.g. "Mira: Voice".' })
    label: string;
}

/** The whole Story with its derived playable status. Every write answers with this. */
export class StoryResponseBodyDTO implements StoryDetail {
    @ApiProperty()
    id: number;

    @ApiProperty()
    title: string;

    @ApiProperty({ description: 'What it is about, for the player on the Story page (.scratch/app-rework/spec.md); empty when there is none.' })
    introduction: string;

    @ApiProperty()
    setting: string;

    @ApiProperty()
    opening: string;

    @ApiProperty({ type: [OpeningQuestionDTO], description: 'Asked when a Chat starts, in order; each answer fills `{key}` in the Opening and the Role.' })
    openingQuestions: OpeningQuestionDTO[];

    @ApiProperty({ type: StyleDTO })
    style: StyleDTO;

    @ApiProperty({ type: RoleDTO })
    role: RoleDTO;

    @ApiProperty({ type: [CharacterDTO], description: 'In cast order.' })
    characters: CharacterDTO[];

    @ApiProperty({ type: [StartingBondDTO] })
    startingBonds: StartingBondDTO[];

    @ApiProperty({ type: [StartingBeliefDTO], description: 'What Characters believe when a Chat starts, in order. New and reset Chats seed one Belief from each.' })
    startingBeliefs: StartingBeliefDTO[];

    @ApiProperty({ type: [SceneDTO], description: 'In play order.' })
    scenes: SceneDTO[];

    @ApiProperty({ type: [SuddenEventDTO], description: "The Story's Sudden events, in the author's order." })
    suddenEvents: SuddenEventDTO[];

    @ApiProperty({ description: '"Let the story make up events": whether the Judge may propose Sudden events in its Chats (.scratch/ai-events/spec.md).' })
    aiEvents: boolean;

    @ApiProperty({ type: [EndingDTO], description: "The Story's Endings, in the author's order." })
    endings: EndingDTO[];

    @ApiProperty({ type: [LoreEntryDTO], description: 'In add order.' })
    lore: LoreEntryDTO[];

    @ApiProperty({ type: () => [LoreSetDTO], description: 'The Lore sets it links, in the order they were linked, each with its entries.' })
    loreSets: LoreSetDTO[];

    @ApiProperty({ type: [DocumentSummaryDTO], description: 'In add order, without text or vectors.' })
    documents: DocumentSummaryDTO[];

    @ApiProperty({ type: [SavedReplyDTO], description: "The Story's own Saved replies, in add order." })
    savedReplies: SavedReplyDTO[];

    @ApiProperty({ type: [ReplaceRuleDTO], description: "The Story's own Replace rules, in order; they run after the app-wide ones." })
    replaceRules: ReplaceRuleDTO[];

    @ApiProperty({ type: StoryCoverDTO, nullable: true, description: 'The picture the author chose; null while there is none.' })
    cover: StoryCoverDTO | null;

    @ApiProperty({ type: String, nullable: true, description: 'The voice narration is read aloud in; null for the default (GET /api/voices).' })
    narrationVoice: string | null;

    @ApiProperty({ enum: READ_ALOUD_LANGUAGES, description: 'The language Read aloud speaks: English as written, or a Japanese dub (.scratch/japanese-dub/spec.md).' })
    readAloudLanguage: ReadAloudLanguage;

    @ApiProperty({ type: String, nullable: true, description: "A Japanese dub's narration voice; null for the default (GET /api/voices)." })
    dubNarrationVoice: string | null;

    @ApiProperty({ enum: Backdrop, description: "What sits behind the Story's Chats: nothing, the Cover, or the Chat's newest Snapshot." })
    backdrop: Backdrop;

    @ApiProperty({ description: "Whether the Judge may offer a Roll at a key moment (.scratch/judge-rolls/spec.md)." })
    rollOffers: boolean;

    @ApiProperty({ description: "The Story's Hard limits (.scratch/hard-limits/spec.md), trimmed; empty when none." })
    hardLimits: string;

    @ApiProperty({ description: 'True when `missing` is empty.' })
    playable: boolean;

    @ApiProperty({ type: [MissingFieldDTO], description: 'Required fields still empty.' })
    missing: MissingFieldDTO[];

    @ApiProperty()
    createdAt: string;

    @ApiProperty()
    updatedAt: string;
}

/** A Lore set as a Story that links it reads it (.scratch/shared-lore/spec.md). */
export class LoreSetDTO implements LoreSetResponse {
    @ApiProperty()
    id: number;

    @ApiProperty({ description: 'May be empty.' })
    name: string;

    @ApiProperty({ type: [LoreEntryDTO], description: 'In add order.' })
    entries: LoreEntryDTO[];

    @ApiProperty({ description: 'How many Stories link it, this one included: a change to it reaches them all.' })
    usedBy: number;
}

export class LoreSetStoryDTO {
    @ApiProperty()
    id: number;

    @ApiProperty()
    title: string;
}

/** A Lore set as the picker lists it. */
export class LoreSetSummaryDTO implements LoreSetSummary {
    @ApiProperty()
    id: number;

    @ApiProperty({ description: '"Lore set" where the author gave it no name.' })
    name: string;

    @ApiProperty({ description: 'How many entries it holds.' })
    entries: number;

    @ApiProperty({ type: [LoreSetStoryDTO], description: 'The Stories that link it.' })
    stories: LoreSetStoryDTO[];
}

export class ListLoreSetsResponseBodyDTO {
    @ApiProperty({ type: [LoreSetSummaryDTO], description: "The Account's Lore sets, oldest first." })
    loreSets: LoreSetSummaryDTO[];
}
