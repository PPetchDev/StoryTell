import { apiFetch, apiRemove, apiSend } from './api';
import type { BondAxis, BondLevels } from './bonds';
import type { MessagePart } from './chat';
import type { Expression, ExpressionDrawing, ExpressionEmotion } from './expressions';
import type { SavedReply } from './saved-replies';
import type { ReplaceRule } from './replace-rules';

// Mirrors the API's Story response DTOs (apps/api/src/api/story/dto/story.response.dto.ts).

export type Pov = 'first' | 'second' | 'third';
export type Tense = 'past' | 'present';
export type ReplyLength = 'short' | 'medium' | 'long';
/** Style controls (.scratch/style-controls/spec.md): the middle value of each leaves it to the Narrator. */
export type Pacing = 'fast' | 'natural' | 'slow';
/** Who keeps the user company on an ordinary day (.scratch/lives-of-their-own/spec.md); `quiet` limits company and honours the wish to be alone. */
export type Company = 'natural' | 'quiet';
export type Balance = 'dialogue' | 'balanced' | 'action';
export type Difficulty = 'easy' | 'normal' | 'hard';

/** A Story's most recently played Chat (mirrors LatestChatDTO). */
export interface LatestChat {
    id: number;
    /** The Scene the Chat is on; null means free play. */
    sceneName: string | null;
    /** The last line a Character said in it; null when none has. This and the next two are left out by an older API. */
    lastLine?: LastLine | null;
    /** Up to three who spoke last, the speaker first; empty when the speaker has no Cut-out. */
    figures?: { characterId: number; cutoutPath: string }[];
    /** The Place the Chat stands at; null without a picture of it. */
    placePicturePath?: string | null;
}

/** A Character's last words, for Home (mirrors LastLineDTO). */
export interface LastLine {
    characterId: number;
    /** What they are Introduced as, else the name on the line. */
    name: string;
    /** What to show: the short name the Chat has at the start of the line. An older API leaves it out. */
    shortName?: string;
    /** Plain, about 200 characters at most; it may hold quote marks of its own. */
    text: string;
    /** 1 to 8: their Signature's, else by their place in the cast. */
    colour: number;
    /** The key of their Signature's piece (lib/signature.ts). */
    piece: string | null;
}

/** A Story as Home's cards read it (mirrors StorySummaryDTO). */
export interface StorySummary {
    id: number;
    title: string;
    playable: boolean;
    missing: MissingField[];
    createdAt: string;
    updatedAt: string;
    /** When its most recently played Chat was last played; null when it has no Chats. */
    lastPlayedAt: string | null;
    /** That Chat; null when it has no Chats. */
    latestChat: LatestChat | null;
    /** The card's picture, relative to the image folder: the Cover if one is chosen, else the newest Snapshot; null when neither. */
    coverImagePath: string | null;
    /** The Cover's focus point; null for the newest Snapshot or a Cover with none chosen. */
    coverFocus: CoverFocus | null;
    /** The Setting's first sentence, cut to about 120 characters. */
    hook: string;
    /** Its Introduction, as on the whole Story; empty without one, left out by an older API. */
    introduction?: string;
    /** Whether a new Chat asks Opening questions first: New Chat then opens their form. */
    asksOpeningQuestions: boolean;
}

export interface Style {
    pov: Pov;
    tense: Tense;
    replyLength: ReplyLength;
    pacing: Pacing;
    company: Company;
    balance: Balance;
    difficulty: Difficulty;
    imageStyle: string;
}

export interface Role {
    id: number;
    name: string;
    description: string;
    /** Its Stats (CONTEXT.md, "Stat"), in the author's order; left out by an older API. */
    stats?: RoleStat[];
    /** Its own sections (CONTEXT.md, "Role section"), in the author's order; left out by an older API. */
    sections?: RoleSection[];
    /** Its picture's path (.scratch/role-image/spec.md), shown beside your lines written as the Role; null without, left out by an older API. */
    imagePath?: string | null;
    /** Its picture's face square (.scratch/your-faces/spec.md); null uses the default, left out by an older API. */
    imageCrop?: PortraitCrop | null;
    /** Its picture with the background taken away, for the Visual novel stage (.scratch/role-image-cutout/spec.md); null without a current one, left out by an older API. */
    imageCutoutPath?: string | null;
    /** Its Expressions, drawn from its picture or uploaded (.scratch/your-faces/spec.md); left out by an older API. */
    expressions?: Expression[];
    /** Its Signature (CONTEXT.md), as a Character's; left out by an older API. */
    signatureColour?: number | null;
    signaturePiece?: string | null;
}

/** One of the Role's own sections: a heading and free text, read with the Description. */
export interface RoleSection {
    heading: string;
    text: string;
}

/** The Role's sections' limits (mirrors apps/api/src/manager/story/role-sections.ts). */
export const MAX_ROLE_SECTIONS = 20;
export const ROLE_SECTION_HEADING_MAX = 60;
export const ROLE_SECTION_TEXT_MAX = 20000;

/** One of the Role's Stats: a name and the number it adds to a Roll made for it. */
export interface RoleStat {
    name: string;
    value: number;
}

/** The Role's Stats' limits (mirrors apps/api/src/manager/chat/roll-offer/roll-offer.ts). */
export const MAX_STATS = 6;
export const STAT_NAME_MAX = 24;
export const STAT_MIN = -3;
export const STAT_MAX = 5;

/** A square of the Reference image, in fractions of the image's width: left edge, top edge, side. */
export interface PortraitCrop {
    x: number;
    y: number;
    size: number;
}

export interface Character {
    id: number;
    /** Their Signature's colour (CONTEXT.md), 1 to 8; null for the colour by place in the cast, left out by an older API. */
    signatureColour?: number | null;
    /** Their Signature's piece, a key of lib/signature.ts; null without one, left out by an older API. */
    signaturePiece?: string | null;
    name: string;
    /** Their Introduction (CONTEXT.md): one line for the player on the Story page, never read by the AI; left out by an older API. */
    introduction?: string;
    /** Introduced as (CONTEXT.md): their name on the Story page, where the card's own gives something away; empty means `name`. Left out by an older API. */
    introducedAs?: string;
    appearance: string;
    personality: string;
    voice: string;
    exampleLines: string[];
    background: string;
    secrets: string;
    arcDirections: string;
    /** Relative path of the Reference image (ticket 30); null while there is none. In play its Portrait shows, and the whole image only in the Character profile. */
    referenceImagePath: string | null;
    /** The square of the Reference image shown beside their lines in a Chat; null while none is chosen. */
    portraitCrop: PortraitCrop | null;
    /** The Reference image with its background taken away, for the Visual novel stage; null until cut out (.scratch/stage-pictures/spec.md). */
    referenceCutoutPath?: string | null;
    /** The voice their lines are read aloud in; null reads them in the Narration voice. Apart from `voice`. */
    speakingVoice: string | null;
    /** Their voice in a Japanese dub (.scratch/japanese-dub/spec.md); null for the default. */
    dubVoice?: string | null;
    /** Their pictures per emotion, in the fixed order of the emotions (.scratch/expressions/spec.md). */
    expressions: Expression[];
    /** Their Secrets one by one, in order, each with the Bond level it needs or none (.scratch/secret-reveals/spec.md). */
    secretList?: CharacterSecret[];
    /** Their Wardrobes in order, at most MAX_WARDROBES (.scratch/outfit-references/spec.md); left out by an API from before them. */
    wardrobes?: CharacterWardrobe[];
}

/** One Wardrobe of a Character: a name, the words for the clothing, and a picture drawn from the Reference image or none. */
export interface CharacterWardrobe {
    id: number;
    name: string;
    words: string;
    /** Relative path of its picture; null until one is drawn. */
    imagePath: string | null;
    /** The words changed since the picture was drawn, so it may no longer match. */
    stale: boolean;
}

/** The most Wardrobes one Character can have (the API's limit), and the longest name and words. */
export const MAX_WARDROBES = 4;
export const WARDROBE_NAME_MAX = 80;
export const WARDROBE_WORDS_MAX = 1500;

/**
 * One Secret of a Character (.scratch/secret-reveals/spec.md): the feeling toward the Role it needs,
 * and how far it must have grown, picked by its word; both null for none.
 */
export interface CharacterSecret {
    id: number;
    text: string;
    axis: BondAxis | null;
    atLeast: number | null;
}

/** A change to one Secret; `axis: null` clears its level. */
export type CharacterSecretFields = Partial<Pick<CharacterSecret, 'text' | 'axis' | 'atLeast'>>;

/** The most Secrets one Character can hold (the API's limit). */
export const MAX_SECRETS = 8;

/** Its starting levels on the Bond axes ride along flat; the editor shows only their words. */
export interface StartingBond extends BondLevels {
    id: number;
    fromCharacterId: number;
    /** null means toward the Role. */
    toCharacterId: number | null;
    label: string;
    description: string;
}

/** One question asked when a Chat starts; its answer fills `{key}` in the Opening and the Role (.scratch/opening-questions/spec.md). */
export interface OpeningQuestion {
    key: string;
    question: string;
    /** Used when the user skips it or leaves it blank. */
    defaultAnswer: string;
}

/** What a Character believes when a Chat starts, which may be false (.scratch/memory-by-meaning/spec.md). */
export interface StartingBelief {
    id: number;
    characterId: number;
    /** With `{user}` where it names the one the user plays. */
    text: string;
}

export interface Scene {
    id: number;
    name: string;
    situation: string;
    moveOnCondition: string;
    /** Its Bond gates: it moves on only when every one holds (.scratch/bond-axes/spec.md). */
    gates: SceneBondGate[];
}

/** Which way the user must move a Sudden event's Gauge (mirrors the API's GaugeDirection). */
/**
 * An Ending (CONTEXT.md): a way the story can end, written by the author. A Chat reaches it when
 * its condition has happened there (mirrors EndingDTO).
 */
export interface Ending {
    id: number;
    name: string;
    /** When the story has reached it, in plain language. Without one it is never reached. */
    condition: string;
    /** What its Epilogue should tell, for the Narrator. */
    epilogue: string;
}

export type GaugeDirection = 'lower' | 'raise';

/**
 * A Sudden event (CONTEXT.md): a moment of pressure the author writes, which starts in a Chat when
 * its trigger happens and gives the user a few replies to move its Gauge (mirrors SuddenEventDTO).
 */
export interface SuddenEvent {
    id: number;
    name: string;
    /** When it starts, in plain language. */
    trigger: string;
    /** What the Gauge measures, e.g. "Suspicion". */
    gauge: string;
    direction: GaugeDirection;
    /** How many replies the user has. */
    turns: number;
    /** What follows a success, for the Narrator. */
    success: string;
    /** What follows a failure, for the Narrator. */
    failure: string;
}

/** One Bond at least a level on one axis (CONTEXT.md: "Bond gate"); the editor shows the level only as its word. */
export interface SceneBondGate {
    fromCharacterId: number;
    /** null means toward the user. */
    toCharacterId: number | null;
    axis: BondAxis;
    atLeast: number;
}

/**
 * A Lore set (CONTEXT.md): Lore kept apart from any one Story and linked to the Stories that share
 * it, as a Story that links it reads it (mirrors LoreSetDTO).
 */
export interface LoreSet {
    id: number;
    /** May be empty; shown as "Lore set" then. */
    name: string;
    /** In add order. */
    entries: LoreEntry[];
    /** How many Stories link it, this one included: a change to it reaches them all. */
    usedBy: number;
}

/** A Lore set as the picker lists it (mirrors LoreSetSummaryDTO). */
export interface LoreSetSummary {
    id: number;
    name: string;
    /** How many entries it holds. */
    entries: number;
    /** The Stories that link it. */
    stories: Array<{ id: number; title: string }>;
}

/** The most Lore sets a Story links (mirrors MAX_LORE_SETS_PER_STORY). */
export const MAX_LORE_SETS_PER_STORY = 5;

/** A note about the Story's world, sent when its name or a keyword comes up (mirrors LoreEntryDTO). */
export interface LoreEntry {
    id: number;
    /** What it is about; it also counts as a keyword. */
    name: string;
    keywords: string[];
    text: string;
    /** Sent on every turn, whether or not it comes up. */
    alwaysOn: boolean;
    /** Second keywords: they filter an entry that came up, by `secondaryMode` (.scratch/lore-triggers/spec.md). */
    secondaryKeywords: string[];
    secondaryMode: LoreSecondaryMode;
    /** Patterns: regular expressions, matched ignoring case, that bring the entry up like keywords. */
    patterns: string[];
    /** "Brought in by other entries": named in the text of a chosen entry, it comes along. */
    recursable: boolean;
    /** "Stays for", "Rests for", "Waits until the Chat has": in Messages, 0 = off. */
    sticky: number;
    cooldown: number;
    delay: number;
    /** "Chance": the percentage of the times it would come in that it does; 100 = no roll. */
    chance: number;
    /** "Group": at most one entry of a group goes in per turn; blank = none. */
    group: string;
}

/** Where a Document's text came from. */
export type DocumentSource = 'pasted' | 'file' | 'web';

/** A longer text the Narrator looks things up in by meaning (mirrors DocumentSummaryDTO): no text, no vectors. */
export interface DocumentSummary {
    id: number;
    title: string;
    source: DocumentSource;
    /** The file name or the page URL; null for pasted text. */
    sourceName: string | null;
    characters: number;
    passages: number;
    createdAt: string;
}

/** A Document with its text, for reading. */
export interface DocumentText {
    id: number;
    title: string;
    source: DocumentSource;
    sourceName: string | null;
    text: string;
}

export interface NewDocument {
    title: string;
    text: string;
    source: DocumentSource;
    sourceName?: string | null;
}

/** "alsoNeeds": one of the second keywords must be there too; "unless": none of them may be. */
export type LoreSecondaryMode = 'alsoNeeds' | 'unless';

export interface MissingField {
    field: string;
    label: string;
}

/** The point of a Cover kept in view when it is cropped, in fractions of its width and height (mirrors CoverFocusDTO). */
export interface CoverFocus {
    x: number;
    y: number;
}

/** Only an upload's file belongs to the Cover; the others point at a Snapshot or a Reference image. */
export type CoverSource = 'snapshot' | 'reference_image' | 'upload';

/** The picture the author chose for the Story (mirrors StoryCoverDTO). */
export interface StoryCover {
    source: CoverSource;
    /** Relative to the image folder. */
    imagePath: string;
    /** Null while none is chosen: the picture is centred. */
    focus: CoverFocus | null;
    snapshotId: number | null;
    characterId: number | null;
}

/** What sits behind a Story's Chats: nothing, its Cover, or the Chat's newest Snapshot (mirrors the API). */
export type Backdrop = 'none' | 'cover' | 'snapshot' | 'place';

export const BACKDROP_LABELS: Record<Backdrop, string> = { none: 'None', cover: 'Cover', snapshot: 'Snapshot', place: 'Place' };

/** The longest Introductions the API takes (mirrors STORY_INTRODUCTION_MAX and CHARACTER_INTRODUCTION_MAX). */
export const STORY_INTRODUCTION_MAX = 600;
export const CHARACTER_INTRODUCTION_MAX = 140;
/** The longest Introduced as the API takes (mirrors its INTRODUCED_AS_MAX). */
export const INTRODUCED_AS_MAX = 80;

export interface Story {
    id: number;
    title: string;
    /** Its Introduction (CONTEXT.md): what it is about, for the player on the Story page, never read by the AI; left out by an older API. */
    introduction?: string;
    setting: string;
    opening: string;
    /** Asked when a Chat starts, in the author's order. */
    openingQuestions: OpeningQuestion[];
    style: Style;
    role: Role;
    characters: Character[];
    startingBonds: StartingBond[];
    /** In the author's order; every new Chat and Reset begins with them as Beliefs. */
    startingBeliefs: StartingBelief[];
    scenes: Scene[];
    /** Its Sudden events, in the author's order. */
    suddenEvents: SuddenEvent[];
    /** "Let the story make up events": the AI may propose Sudden events of its own in its Chats (.scratch/ai-events/spec.md). */
    aiEvents: boolean;
    /** Its Endings, in the author's order. */
    endings: Ending[];
    /** In add order. */
    lore: LoreEntry[];
    /** The Lore sets it links, in the order they were linked, each with its entries. */
    loreSets: LoreSet[];
    /** In add order. */
    documents: DocumentSummary[];
    /** The Story's own Saved replies, in add order (.scratch/saved-replies-and-replace-rules/spec.md). */
    savedReplies: SavedReply[];
    /** The Story's own Replace rules, in order; they run after the app-wide ones. */
    replaceRules: ReplaceRule[];
    /** What the Narrator never writes in this Story's Chats, on top of the Account's (.scratch/hard-limits/spec.md). */
    hardLimits: string;
    /** Null while the author has chosen none. */
    cover: StoryCover | null;
    /** The voice narration is read aloud in; null for the default (.scratch/read-aloud/spec.md). */
    narrationVoice: string | null;
    /** The language Read aloud speaks: English as written, or a Japanese dub (.scratch/japanese-dub/spec.md). */
    readAloudLanguage?: ReadAloudLanguage;
    /** A Japanese dub's narration voice; null for the default. */
    dubNarrationVoice?: string | null;
    /** What sits behind its Chats' Messages (.scratch/chat-looks/spec.md, "Backdrop"). */
    backdrop: Backdrop;
    /** Whether the Judge may offer a Roll at a key moment (.scratch/judge-rolls/spec.md); left out by an older API, which means on. */
    rollOffers?: boolean;
    playable: boolean;
    missing: MissingField[];
    createdAt: string;
    updatedAt: string;
}

export type StoryFields = Partial<Pick<Story, 'title' | 'introduction' | 'setting' | 'opening' | 'narrationVoice' | 'readAloudLanguage' | 'dubNarrationVoice' | 'backdrop' | 'rollOffers'> & Style> & { hardLimits?: string };

/** GET and PUT /hard-limits: the current Account's Hard limits, empty when none. */
export interface HardLimitsAnswer {
    hardLimits: string;
}

/** The language Read aloud speaks (.scratch/japanese-dub/spec.md). */
export type ReadAloudLanguage = 'english' | 'japanese';
export const READ_ALOUD_LANGUAGE_LABELS: Record<ReadAloudLanguage, string> = { english: 'English', japanese: 'Japanese dub' };
export type CharacterFields = Partial<Omit<Character, 'id' | 'referenceImagePath' | 'referenceCutoutPath' | 'portraitCrop' | 'expressions'>>;
export type SceneFields = Partial<Omit<Scene, 'id' | 'gates'>>;
export type SuddenEventFields = Partial<Omit<SuddenEvent, 'id'>>;
export type EndingFields = Partial<Omit<Ending, 'id'>>;
export type StartingBondFields = Partial<Pick<StartingBond, 'label' | 'description'> & BondLevels>;
export type LoreEntryFields = Partial<Omit<LoreEntry, 'id'>>;

export const POV_LABELS: Record<Pov, string> = {
    first: '1st person',
    second: '2nd person',
    third: '3rd person',
};
export const TENSE_LABELS: Record<Tense, string> = { past: 'Past', present: 'Present' };
export const REPLY_LENGTH_LABELS: Record<ReplyLength, string> = {
    short: 'Short',
    medium: 'Medium',
    long: 'Long',
};
export const PACING_LABELS: Record<Pacing, string> = { fast: 'Fast', natural: 'Natural', slow: 'Slow burn' };
export const COMPANY_LABELS: Record<Company, string> = { natural: 'Natural', quiet: 'Quiet' };
export const BALANCE_LABELS: Record<Balance, string> = { dialogue: 'More dialogue', balanced: 'Balanced', action: 'More action' };
export const DIFFICULTY_LABELS: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

export const GAUGE_DIRECTION_LABELS: Record<GaugeDirection, string> = { lower: 'Bring it down', raise: 'Bring it up' };
/** Where a Gauge starts, the goal and the end that fails at once (mirrors GAUGE_RULES in the API). */
export const GAUGE_RULES: Record<GaugeDirection, { start: number; goal: number; fail: number }> = {
    lower: { start: 60, goal: 20, fail: 100 },
    raise: { start: 40, goal: 80, fail: 0 },
};
/** "20 or lower" / "80 or higher". */
export function gaugeGoalInWords(direction: GaugeDirection): string {
    return direction === 'lower' ? `${GAUGE_RULES.lower.goal} or lower` : `${GAUGE_RULES.raise.goal} or higher`;
}
/** The replies a Sudden event can give, as the editor's choices (mirrors SUDDEN_EVENT_TURNS: 2 to 8). */
export const SUDDEN_EVENT_TURN_LABELS: Record<string, string> = { 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8' };
export const MAX_SUDDEN_EVENTS = 13;
/** The most Endings a Story holds (mirrors MAX_ENDINGS). */
export const MAX_ENDINGS = 9;

export const MAX_CHARACTERS = 12;

/**
 * Which part of the Story a rewrite is for (mirrors the API's REWRITE_TARGETS). `lore` only
 * names Lore fields for the assistant's highlights and links: Lore has no ✨ Rewrite.
 */
export type RewriteTarget = 'story' | 'role' | 'character' | 'startingBond' | 'scene' | 'lore';

export interface RewriteRequest {
    target: RewriteTarget;
    /** The Character, starting Bond or Scene; not used for `story` and `role`. */
    id?: number;
    field: string;
}

/** How many candidates one round makes (the API's CANDIDATE_COUNT; 3 since 2026-11-12, to cut image cost). */
export const REFERENCE_CANDIDATES = 3;

export interface ReferenceCandidate {
    id: string;
}

/** One round of Reference image candidates (mirrors GenerateReferenceCandidatesResponseBodyDTO). */
export interface ReferenceCandidateRound {
    candidates: ReferenceCandidate[];
    /** Calls of the round that failed while at least one succeeded. */
    failed: number;
    failureMessage: string | null;
}

/** Where the API serves a stored image, by its path relative to the image folder. */
export function referenceImageUrl(relativePath: string): string {
    return `/api/images/${relativePath}`;
}

/** Where the API serves a candidate of the latest round, until it is picked or replaced. */
export function candidateImageUrl(storyId: number, characterId: number, candidateId: string): string {
    return `/api/stories/${storyId}/characters/${characterId}/reference-image/candidates/${candidateId}`;
}

export function storyTitle(story: { title: string }): string {
    return story.title.trim() === '' ? 'Untitled Story' : story.title;
}

/** Spec story 32: what removing a Character deletes in the Story's Chats, said before it happens. */
export function characterRemovalWarning(name: string): string {
    return (
        `In every Chat of this Story, ${name}'s Bonds (both ways, with their history), Arc steps and Arc directions ` +
        `are deleted, ${name} is dropped from every Memory's Known by, and the Reference image is deleted. ` +
        `Past lines and Snapshots keep the name ${name}. This can't be undone.`
    );
}

/** Spec story 34: where a Chat on a removed Scene goes. */
export const SCENE_REMOVAL_WARNING = 'A Chat on this Scene moves to the next Scene, or to free play if this is the last.';

/** Every write answers with the whole Story, playable status included. */
export const storyApi = {
    create: (fields: StoryFields = {}) => apiSend<Story>('POST', '/stories', fields),
    /** One play-model call turns the idea into a whole, saved Story (ticket 22). */
    draft: (idea: string) => apiSend<Story>('POST', '/stories/draft', { idea }),
    /** One call regenerates a single text field; the answer differs only in that field. */
    rewrite: (storyId: number, request: RewriteRequest) =>
        apiSend<Story>('POST', `/stories/${storyId}/rewrite`, request),
    update: (storyId: number, fields: StoryFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}`, fields),
    remove: (storyId: number) => apiRemove(`/stories/${storyId}`, { wait: true }),
    /** A new Story, "<title> (copy)", with everything the author wrote; no Chats or Snapshots. */
    duplicate: (storyId: number) => apiSend<Story>('POST', `/stories/${storyId}/duplicate`),
    /** The stored Opening split by the Chat's own parser, for the editor's preview (Friendly UI ticket 09). */
    opening: (storyId: number) => apiFetch<{ parts: MessagePart[] }>(`/stories/${storyId}/opening`),

    updateRole: (storyId: number, fields: Partial<Omit<Role, 'id'>>) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/role`, fields),

    addCharacter: (storyId: number, fields: CharacterFields = {}) =>
        apiSend<Story>('POST', `/stories/${storyId}/characters`, fields),
    updateCharacter: (storyId: number, characterId: number, fields: CharacterFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/characters/${characterId}`, fields),
    removeCharacter: (storyId: number, characterId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/characters/${characterId}`),
    reorderCharacters: (storyId: number, characterIds: number[]) =>
        apiSend<Story>('PUT', `/stories/${storyId}/characters/order`, { characterIds }),

    addStartingBond: (
        storyId: number,
        bond: { fromCharacterId: number; toCharacterId: number | null } & StartingBondFields,
    ) => apiSend<Story>('POST', `/stories/${storyId}/starting-bonds`, bond),
    updateStartingBond: (storyId: number, bondId: number, fields: StartingBondFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/starting-bonds/${bondId}`, fields),
    removeStartingBond: (storyId: number, bondId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/starting-bonds/${bondId}`),
    /** The whole list of Starting Beliefs, in order; it replaces the Story's. */
    setOpeningQuestions: (storyId: number, openingQuestions: OpeningQuestion[]) =>
        apiSend<Story>('PUT', `/stories/${storyId}/opening-questions`, { openingQuestions }),
    setStartingBeliefs: (storyId: number, beliefs: Array<{ characterId: number; text: string }>) =>
        apiSend<Story>('PUT', `/stories/${storyId}/starting-beliefs`, { startingBeliefs: beliefs }),

    addSuddenEvent: (storyId: number, fields: SuddenEventFields = {}) =>
        apiSend<Story>('POST', `/stories/${storyId}/sudden-events`, fields),
    updateSuddenEvent: (storyId: number, eventId: number, fields: SuddenEventFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/sudden-events/${eventId}`, fields),
    removeSuddenEvent: (storyId: number, eventId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/sudden-events/${eventId}`),
    /** "Let the story make up events", on or off. */
    setAiEvents: (storyId: number, on: boolean) => apiSend<Story>('PUT', `/stories/${storyId}/ai-events`, { on }),

    addEnding: (storyId: number, fields: EndingFields = {}) => apiSend<Story>('POST', `/stories/${storyId}/endings`, fields),
    updateEnding: (storyId: number, endingId: number, fields: EndingFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/endings/${endingId}`, fields),
    removeEnding: (storyId: number, endingId: number) => apiSend<Story>('DELETE', `/stories/${storyId}/endings/${endingId}`),

    addScene: (storyId: number, fields: SceneFields = {}) =>
        apiSend<Story>('POST', `/stories/${storyId}/scenes`, fields),
    updateScene: (storyId: number, sceneId: number, fields: SceneFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/scenes/${sceneId}`, fields),
    /** Replaces a Scene's Bond gates with the whole list. */
    /** A Character's Secrets one by one (.scratch/secret-reveals/spec.md). */
    addSecret: (storyId: number, characterId: number) => apiSend<Story>('POST', `/stories/${storyId}/characters/${characterId}/secrets`),
    updateSecret: (storyId: number, characterId: number, secretId: number, fields: CharacterSecretFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/characters/${characterId}/secrets/${secretId}`, fields),
    removeSecret: (storyId: number, characterId: number, secretId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/characters/${characterId}/secrets/${secretId}`),
    /** A Character's Wardrobes (.scratch/outfit-references/spec.md); each answers the Story. */
    addWardrobe: (storyId: number, characterId: number, fields: { name: string; words?: string }) =>
        apiSend<Story>('POST', `/stories/${storyId}/characters/${characterId}/wardrobes`, fields),
    updateWardrobe: (storyId: number, characterId: number, wardrobeId: number, fields: { name?: string; words?: string }) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/characters/${characterId}/wardrobes/${wardrobeId}`, fields),
    removeWardrobe: (storyId: number, characterId: number, wardrobeId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/characters/${characterId}/wardrobes/${wardrobeId}`),
    /** One Alibaba edit of the Reference image, waited on. */
    drawWardrobe: (storyId: number, characterId: number, wardrobeId: number) =>
        apiSend<Story>('POST', `/stories/${storyId}/characters/${characterId}/wardrobes/${wardrobeId}/draw`),
    removeWardrobePicture: (storyId: number, characterId: number, wardrobeId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/characters/${characterId}/wardrobes/${wardrobeId}/picture`),
    setSceneGates: (storyId: number, sceneId: number, gates: SceneBondGate[]) =>
        apiSend<Story>('PUT', `/stories/${storyId}/scenes/${sceneId}/gates`, gates),
    removeScene: (storyId: number, sceneId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/scenes/${sceneId}`),
    reorderScenes: (storyId: number, sceneIds: number[]) =>
        apiSend<Story>('PUT', `/stories/${storyId}/scenes/order`, { sceneIds }),

    addLoreEntry: (storyId: number, fields: LoreEntryFields = {}) =>
        apiSend<Story>('POST', `/stories/${storyId}/lore`, fields),
    updateLoreEntry: (storyId: number, loreId: number, fields: LoreEntryFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/lore/${loreId}`, fields),
    removeLoreEntry: (storyId: number, loreId: number) => apiSend<Story>('DELETE', `/stories/${storyId}/lore/${loreId}`),

    /** The Account's Lore sets, for a Story's picker. */
    listLoreSets: () => apiFetch<{ loreSets: LoreSetSummary[] }>('/lore-sets'),
    /** A new Lore set, linked to the Story; with `moveLore`, the Story's own Lore entries become the set's. */
    createLoreSet: (storyId: number, fields: { name?: string; moveLore?: boolean } = {}) =>
        apiSend<Story>('POST', `/stories/${storyId}/lore-sets`, fields),
    /** The Story links exactly these sets, in this order; one left out is unlinked, not deleted. */
    linkLoreSets: (storyId: number, loreSetIds: number[]) => apiSend<Story>('PUT', `/stories/${storyId}/lore-sets`, { loreSetIds }),
    renameLoreSet: (storyId: number, setId: number, name: string) => apiSend<Story>('PATCH', `/stories/${storyId}/lore-sets/${setId}`, { name }),
    /** Deletes the set for good, from every Story that links it. */
    deleteLoreSet: (storyId: number, setId: number) => apiSend<Story>('DELETE', `/stories/${storyId}/lore-sets/${setId}`),
    addLoreSetEntry: (storyId: number, setId: number, fields: LoreEntryFields = {}) =>
        apiSend<Story>('POST', `/stories/${storyId}/lore-sets/${setId}/entries`, fields),
    updateLoreSetEntry: (storyId: number, setId: number, entryId: number, fields: LoreEntryFields) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/lore-sets/${setId}/entries/${entryId}`, fields),
    removeLoreSetEntry: (storyId: number, setId: number, entryId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/lore-sets/${setId}/entries/${entryId}`),

    /** Splits and embeds the text (a fraction of a cent), then stores it; the only Document write that spends. */
    addDocument: (storyId: number, document: NewDocument) => apiSend<Story>('POST', `/stories/${storyId}/documents`, document),
    /** A web page's title and plain text for the Add sheet; the API stores nothing and spends nothing. */
    fetchPage: (storyId: number, url: string) =>
        apiSend<{ title: string; text: string; url: string }>('POST', `/stories/${storyId}/documents/fetch-page`, { url }),
    /** Only the title changes: the text stays as added. */
    renameDocument: (storyId: number, documentId: number, title: string) =>
        apiSend<Story>('PATCH', `/stories/${storyId}/documents/${documentId}`, { title }),
    readDocument: (storyId: number, documentId: number) => apiFetch<DocumentText>(`/stories/${storyId}/documents/${documentId}`),
    removeDocument: (storyId: number, documentId: number) => apiSend<Story>('DELETE', `/stories/${storyId}/documents/${documentId}`),

    /** Makes a round of REFERENCE_CANDIDATES Reference image candidates; a new round discards the Character's old one (ticket 30). */
    generateReferenceCandidates: (storyId: number, characterId: number) =>
        apiSend<ReferenceCandidateRound>('POST', `/stories/${storyId}/characters/${characterId}/reference-image/candidates`),
    /** Stores the picked candidate as the Character's one Reference image, replacing the old one. */
    pickReferenceImage: (storyId: number, characterId: number, candidateId: string) =>
        apiSend<Story>('PUT', `/stories/${storyId}/characters/${characterId}/reference-image`, { candidateId }),
    /** Stores a picture from the phone as the Character's Reference image (.scratch/reference-upload/spec.md), replacing the old one. */
    uploadReferenceImage: (storyId: number, characterId: number, picture: Blob, filename: string) => {
        const form = new FormData();
        form.append('image', picture, filename);
        return apiFetch<Story>(`/stories/${storyId}/characters/${characterId}/reference-image/upload`, { method: 'PUT', body: form });
    },
    removeReferenceImage: (storyId: number, characterId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/characters/${characterId}/reference-image`),
    setPortraitCrop: (storyId: number, characterId: number, crop: PortraitCrop) =>
        apiSend<Story>('PUT', `/stories/${storyId}/characters/${characterId}/reference-image/portrait`, crop),
    clearPortraitCrop: (storyId: number, characterId: number) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/characters/${characterId}/reference-image/portrait`),

    /** Draws the emotion's Expression from the Reference image, at the Settings Snapshot model's 1K price; replaces any there, keeping its square. */
    drawExpression: (storyId: number, characterId: number, emotion: ExpressionEmotion) =>
        apiSend<Story>('POST', `/stories/${storyId}/characters/${characterId}/expressions/${emotion}/draw`),
    /** Takes the background away from the Expression (and the Reference image if not yet) for the Visual novel stage (.scratch/stage-pictures/spec.md). */
    cutOutExpression: (storyId: number, characterId: number, emotion: ExpressionEmotion) =>
        apiSend<Story>('POST', `/stories/${storyId}/characters/${characterId}/expressions/${emotion}/cutout`),
    /** Stores a picture from the phone as the emotion's Expression, replacing any there (.scratch/expressions/spec.md). */
    uploadExpression: (storyId: number, characterId: number, emotion: ExpressionEmotion, picture: Blob, filename: string) => {
        const form = new FormData();
        form.append('image', picture, filename);
        return apiFetch<Story>(`/stories/${storyId}/characters/${characterId}/expressions/${emotion}`, { method: 'PUT', body: form });
    },
    setExpressionCrop: (storyId: number, characterId: number, emotion: ExpressionEmotion, crop: PortraitCrop) =>
        apiSend<Story>('PUT', `/stories/${storyId}/characters/${characterId}/expressions/${emotion}/crop`, crop),
    /** Back to the Portrait's square. */
    clearExpressionCrop: (storyId: number, characterId: number, emotion: ExpressionEmotion) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/characters/${characterId}/expressions/${emotion}/crop`),
    removeExpression: (storyId: number, characterId: number, emotion: ExpressionEmotion) =>
        apiSend<Story>('DELETE', `/stories/${storyId}/characters/${characterId}/expressions/${emotion}`),

    /** Starts Draw all on the server, or answers the run going; it goes on without the page (.scratch/expression-drawing/spec.md). */
    startExpressionDrawing: (storyId: number, characterId: number, redraw: boolean) =>
        apiSend<ExpressionDrawing>('POST', `/stories/${storyId}/characters/${characterId}/expression-drawing`, { redraw }),
    /** The running or last Draw all run of the Character, or an idle one. */
    expressionDrawing: (storyId: number, characterId: number) =>
        apiFetch<ExpressionDrawing>(`/stories/${storyId}/characters/${characterId}/expression-drawing`),
    /** The whole Story as saved, e.g. to take in the Expressions a Draw all run has drawn. */
    get: (storyId: number) => apiFetch<Story>(`/stories/${storyId}`),

    /** Makes a Snapshot of the Gallery, or a Character's Reference image, the Cover; the Cover only points at it. */
    chooseCover: (storyId: number, choice: { snapshotId: number } | { characterId: number }) =>
        apiSend<Story>('PUT', `/stories/${storyId}/cover`, choice),
    /** Stores a picture from the phone as the Cover, which owns its file. */
    uploadCover: (storyId: number, picture: Blob, filename: string) => {
        const form = new FormData();
        form.append('image', picture, filename);
        return apiFetch<Story>(`/stories/${storyId}/cover/upload`, { method: 'PUT', body: form });
    },
    clearCover: (storyId: number) => apiSend<Story>('DELETE', `/stories/${storyId}/cover`),
    /** Stores a picture from the phone as the Role's (.scratch/role-image/spec.md), which owns its file. */
    uploadRoleImage: (storyId: number, picture: Blob, filename: string) => {
        const form = new FormData();
        form.append('image', picture, filename);
        return apiFetch<Story>(`/stories/${storyId}/role/image`, { method: 'PUT', body: form });
    },
    clearRoleImage: (storyId: number) => apiSend<Story>('DELETE', `/stories/${storyId}/role/image`),
    /** Cuts the Role picture out for the stage (.scratch/role-image-cutout/spec.md); `by` as for an Expression, left out the API's choice. */
    cutOutRoleImage: (storyId: number, by?: 'own' | 'venice' | 'soft') =>
        apiSend<Story>('POST', `/stories/${storyId}/role/image/cutout${by ? `?with=${by}` : ''}`),
    /** A see-through picture made elsewhere, kept as the Role picture's cut-out. */
    uploadRoleCutout: (storyId: number, picture: Blob, filename: string) => {
        const form = new FormData();
        form.append('image', picture, filename);
        return apiFetch<Story>(`/stories/${storyId}/role/image/cutout`, { method: 'PUT', body: form });
    },
    /** The Role picture's face square (.scratch/your-faces/spec.md); null goes back to the default. */
    setRoleImageCrop: (storyId: number, crop: PortraitCrop | null) =>
        crop ? apiSend<Story>('PUT', `/stories/${storyId}/role/image/crop`, crop) : apiSend<Story>('DELETE', `/stories/${storyId}/role/image/crop`),
    setCoverFocus: (storyId: number, focus: CoverFocus) =>
        apiSend<Story>('PUT', `/stories/${storyId}/cover/focus`, focus),
    clearCoverFocus: (storyId: number) => apiSend<Story>('DELETE', `/stories/${storyId}/cover/focus`),
};
