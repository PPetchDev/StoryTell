import { Injectable, Logger } from '@nestjs/common';
import type { PortraitCrop } from '../../model/story/entities/character.entity.js';
import type { ExpressionResponse } from '../../model/story/entities/character-expression.entity.js';
import type { FaceEmotion } from '../../model/story/emotion.js';

import {
    AlreadyEpilogueError,
    AwaitingReplyError,
    BackgroundCallName,
    BackgroundFailedError,
    BackgroundStillSavingError,
    ChatNotFoundError,
    DiaryEntryNotFoundError,
    EmptyMessageError,
    MessageNotFoundError,
    NothingNewForDiaryError,
    NoFailedExtractionError,
    NoFailedJudgeError,
    NoSuggestedEndingError,
    NoEventProposalError,
    NoTurnToRetryError,
    NotRegenerableError,
    NudgeSittingOutError,
    ReplyVersionNotFoundError,
    StoryNotPlayableError,
    TurnInProgressError,
    FactWithoutTopicError,
    ItemWithoutHolderError,
    ItemWithoutNameError,
    TooManyItemsError,
    TooManyFactsError,
} from '../../errors/chat.errors.js';
import { OutOfCreditError, UnparseableOutputError } from '../../errors/model-gateway.errors.js';
import { WatchNeedsYouError } from '../../errors/watch.errors.js';
import { SpendCap } from '../../service/model-gateway/spend-cap.js';
import { stageKey } from './stage/outfit.js';
import { ChatStage, chatStage, StageManagerService } from './stage/stage.service.js';
import { StageModelService } from '../../model/stage/stage.service.js';
import { ImageStoreService } from '../../store/image/image-store.service.js';
import { PersonaNotFoundError } from '../../errors/persona.errors.js';
import { CharacterNotFoundError, StoryNotFoundError } from '../../errors/story.errors.js';
import { BranchModelService } from '../../model/branch/branch.service.js';
import { ChatModelService } from '../../model/chat/chat.service.js';
import { ChatEntity, ChatSummary, TimeOfDay } from '../../model/chat/entities/chat.entity.js';
import { ThaiReadingEntity } from '../../model/chat/entities/thai-reading.entity.js';
import {
    AUTHOR_MODEL,
    BackgroundCallResponse,
    BackgroundStatus,
    MessageEntity,
    MemoriesUsed,
    MessageKind,
    MessageResponse,
} from '../../model/chat/entities/message.entity.js';
import { BondLevels } from '../../model/ledger/bond-axes.js';
import { BondChangeResponse } from '../../model/ledger/entities/bond-change.entity.js';
import { SceneAdvanceResponse } from '../../model/ledger/entities/scene-advance.entity.js';
import { LedgerModelService, LedgerState, RollbackCounts } from '../../model/ledger/ledger.service.js';
import { BeliefModelService } from '../../model/memory/belief.service.js';
import { BeliefResponse } from '../../model/memory/entities/belief.entity.js';
import { MemoryModelService } from '../../model/memory/memory.service.js';
import { PersonaModelService } from '../../model/persona/persona.service.js';
import { SnapshotModelService } from '../../model/snapshot/snapshot.service.js';
import { firstSpeakerName, PushAlertsManagerService } from '../push/push-alerts.service.js';
import { RepairKind } from '../../model/reply-record/entities/repair-record.entity.js';
import { RepairOutcome, ReplyRecordModelService } from '../../model/reply-record/reply-record.service.js';
import { UsageRecordModelService } from '../../model/usage-record/usage-record.service.js';
import { SettingsModelService } from '../../model/settings/settings.service.js';
import { StoryEntity } from '../../model/story/entities/story.entity.js';
import { GaugeDirection } from '../../model/story/entities/sudden-event.entity.js';
import { StoryModelService } from '../../model/story/story.service.js';
import { AccountModelService } from '../../model/account/account.service.js';
import {
    DictationLanguage,
    ModelGateway,
    playModelName,
    TextCompletionRequest,
    TextCompletionResult,
} from '../../service/model-gateway/model-gateway.js';
import { ReadAloudManagerService } from '../read-aloud/read-aloud.service.js';
import { checkRecording } from './dictation/recording.js';
import { latestLine } from '../excerpt.js';
import { exchangeUserText } from './exchange.js';
import { repliesInScene } from './scene-replies.js';
import { MissingField, playableStatus } from '../story/playable.js';
import { WornIdentity, wornIdentity } from './identity.js';
import { PlayerSignatures, playerSignatures } from './player-signature.js';
import { fillPlaceholders, resolveOpeningAnswers } from '../story/opening-questions.js';
import { currentBonds, JudgeManagerService, latestJudged, SettledBackground } from './judge/judge.service.js';
import { latestExtracted, MemoryExtractionManagerService } from './memory/extraction.service.js';
import { charactersInExchange, charactersOnStage } from './memory/present.js';
import { choiceMemories, chooseForChat, memoriesInPlayOf, memoryRoomTokens, presentForMemory } from './memory/chat-memory-choice.js';
import { ChoiceBelief, ContextQueryVector, MemoryChoice, memorySearchLogLine } from './memory/memory-choice.js';
import { beliefResponses, choiceBeliefs } from './memory/beliefs.js';
import { promptStorySoFar, StorySoFarManagerService } from './story-so-far/story-so-far.service.js';
import { ChaptersManagerService } from './chapters/chapters.service.js';
import { sceneMove } from './chapters/chapters.js';
import { SuggestedRepliesManagerService } from './suggestions/suggested-replies.service.js';
import { DiaryManagerService } from './diary/diary.service.js';
import { MeanwhileManagerService } from './meanwhile/meanwhile.service.js';
import { meanwhileActors, meanwhilesInPlay } from './meanwhile/meanwhile.js';
import { BondStretchManagerService } from './bond-stretch/bond-stretch.service.js';
import {
    BOND_STRETCH_MAJORITY,
    BondStretchExchange,
    BondStretchInput,
    BondStretchJudgeMove,
    bondStretchDue,
    boundBondStretchExchanges,
    voteBondStretch,
} from './bond-stretch/bond-stretch.js';
import { ThoughtsManagerService } from './thoughts/thoughts.service.js';
import { SpeechRepairManagerService } from './speech/speech-repair.service.js';
import { repeatedOpenings } from './speech/repeated-openings.js';
import { repairLogLine, spokenPart } from './speech/speech-repair.js';
import { thinkers, ThoughtPromptInput } from './thoughts/thoughts.js';
import { foreignFaults, foreignWords, KnownWords, slipSize } from './thoughts/foreign-letters.js';
import { ReplyFault } from './thoughts/reply-check.js';
import type { MessageThoughtEntity } from '../../model/chat/entities/message-thought.entity.js';
import { renderUser } from './memory/render-user.js';
import { autoDiaryWriters, diariesInPlay, DIARY_AFTER_THE_ENDING, diaryMoment, storySince } from './diary/diary.js';
import type { DiaryEntryEntity, DiaryEntryResponse } from '../../model/ledger/entities/diary-entry.entity.js';
import { WriteForMeManagerService } from './write-for-me/write-for-me.service.js';
import { ThaiReadingManagerService } from './thai-reading/thai-reading.service.js';
import { sourceFingerprint, thaiReadingSource } from './thai-reading/thai-reading.js';
import { SuggestedReply } from './suggestions/suggestions-prompt.js';
import { TraySavedReply, trayLines } from '../saved-reply/tray.js';
import { ChatReplaceRule, chatReplaceRules } from '../replace-rule/chat-rules.js';
import { ReplaceRuleModelService } from '../../model/replace-rule/replace-rule.service.js';
import { SavedReplyModelService } from '../../model/saved-reply/saved-reply.service.js';
import {
    buildTurnPrompt,
    OPENING_REPLIES,
    PromptArc,
    PromptBelief,
    PromptBond,
    PromptDiary,
    PromptHistoryMessage,
    PromptLayersInput,
    PromptMemory,
    PromptScene,
} from './turn/prompt.js';
import { promptBudgetFor } from './turn/prompt-budget.js';
import { chosenPlayModel } from '../../service/model-gateway/play-providers.js';
import { bondGateInWords } from './judge/bond-gates.js';
import { chosenLore, LoreInPlay, loreInPlayOf, promptLore, selectLoreAt } from './lore/lore-select.js';
import { documentQuery } from '../document/document-search.js';
import { DocumentSearchManagerService, DocumentsInPlay, hasDocumentPassages } from './document-search.service.js';
import { TurnMemoryRecord } from '../../model/chat/chat.service.js';
import { CastName, historyPartsText, ParseOptions, parseReply, partsToText, releasedText, ReplyPart, withoutEchoedUserText } from './turn/reply-parser.js';
import { REPLIES_BEFORE, replyCounts, replyText } from './turn/reply-counts.js';
import { repairSpeechLines } from './turn/speech-line-repair.js';
import { TurnStoppedError, type TurnStream } from './turn/turn-stream.js';
import { traced, Traced, turnTrace } from './turn/turn-trace.js';
import { chatProgress, ChatProgress, newestReplyOf } from './progress.js';
import { Dice } from '../../service/dice/dice.js';
import { Roll, ROLL_SIDES, ROLL_TARGETS, RollStat } from './roll.js';
import { pendingRollOffer, RollOfferView, statNamed } from './roll-offer/roll-offer.js';
import { endingName, endingReady, endingState, EndingView, endingView, promptEpilogue } from './ending/ending.js';
import { eventReady, GAUGE_RULES, promptSuddenEvent, SuddenEventView, suddenEventView } from './sudden-event/sudden-event.js';
import { chatEventState, EventProposalView, eventProposalView, shownProposal } from './sudden-event/ai-events.js';
import { currentDetails, placeAge, promptDetails } from './details/details.js';
import { DetailKind } from '../../model/ledger/entities/detail-change.entity.js';
import { FACTS_MAX, factsState, promptFacts, userFactChange } from './details/facts.js';
import { pressingOf } from './details/pressing.js';
import { currentItems, ItemEnd, ITEMS_MAX, itemsState, userItemChange } from './details/items.js';
import { currentPeople, peopleState } from './details/people.js';
import { currentLooseEnds, looseEndsState } from './details/loose-ends.js';
import { ChatCondition, currentConditions, PromptCondition, promptConditions, tidyCondition } from './details/conditions.js';
import { keptStateBlock } from './thoughts/kept-state.js';
import { secretsState, StorySecret, storySecrets } from './secrets/secrets.js';
import { castNowNotes, currentNowNotes, tidyNow } from './details/now-notes.js';
import type { PromptNowNote } from './details/now-notes.js';
import { ReachOutModelService } from '../../model/chat/reach-out.service.js';
import { buildReachOutPrompt, inQuietHours, reachOutAlertBody, reachOutCheck, ReachOutMessage, readReachOut, reachOutSpeaker } from './reach-out/reach-out.js';

/** A Chat as a Story's Chat list shows it (spec: "Lists and Home"). */
export interface ChatListItem extends ChatSummary {
    /** The Scene the Chat is on; null means free play. */
    sceneName: string | null;
    /** The latest Message as one plain line of about 100 characters. */
    latestLine: string;
    /** The Chat it was branched from, with that Chat's title now; null when never branched or that Chat is gone. */
    branchedFrom: { chatId: number; title: string } | null;
    /** The Ending the Chat reached (.scratch/endings/spec.md), its id null for one the Judge suggested; null when it reached none. */
    ending: { id: number | null; name: string } | null;
}

/** A Story's archived Chats, newest archived first (.scratch/archive-a-chat/spec.md). */
export interface ArchivedChatList {
    chats: ChatListItem[];
}

/** A Story's Chats, and how many of its Endings they have found between them. */
export interface ChatList {
    /** The Chats that are not archived. */
    chats: ChatListItem[];
    /** How many of the Story's Chats are archived (.scratch/archive-a-chat/spec.md). */
    archivedCount: number;
    endings: {
        /** How many Endings the Story has that can be reached. */
        total: number;
        /** The ones reached in at least one of its Chats, in the author's order. */
        found: Array<{ id: number; name: string }>;
    };
}

/** A Message on the Chat screen: what it is, and its current Thai reading or null. */
export type ChatMessageResponse = MessageResponse & {
    thaiReading: string | null;
    /** What each Character thought before this reply (.scratch/character-minds/spec.md), in order; empty for none. */
    thoughts: Array<{ characterId: number; characterName: string; text: string }>;
    /** What Characters away from the moment did after this reply (.scratch/meanwhile/spec.md); empty for none. */
    meanwhile: Array<{ characterId: number; characterName: string; text: string }>;
};

/** A Chat as the Chat screen reads it: its Messages plus everything the notice line needs. */
export interface ChatDetail extends ChatSummary, PlayerSignatures {
    /** The Scene the Chat is on; null means free play. */
    currentScene: { id: number; name: string } | null;
    /** The Time of day in the story (spec: "Story clock"); null until the story makes one clear. */
    timeOfDay: TimeOfDay | null;
    /**
     * The Chat's Sudden event (.scratch/sudden-events/spec.md): the one under way, or the one that
     * ended with the newest AI Message; null otherwise.
     */
    suddenEvent: SuddenEventView | null;
    /**
     * A Sudden event the story made up and proposes now (.scratch/ai-events/spec.md), for the user to
     * start or decline; null otherwise. It shows only while its reply is the newest and none is under way.
     */
    eventProposal: EventProposalView | null;
    /** The Ending the Chat reached (.scratch/endings/spec.md), with the Message it reached it at; null when it reached none. */
    ending: EndingView | null;
    /** The number a Roll sent now must reach (.scratch/roll/spec.md), from the Story's Difficulty. */
    rollTarget: number;
    /** The Roll the Judge offers for the next Message (.scratch/judge-rolls/spec.md); null when none is pending. */
    rollOffer: RollOfferView | null;
    /** Where the story is now (.scratch/info-box/spec.md); null until the story makes it clear. */
    place: string | null;
    /** The weather in the story now; null until the story shows it. */
    weather: string | null;
    /** What each Character is wearing now, for those the story has shown, in cast order. */
    outfits: Array<{ characterId: number; outfit: string }>;
    /** What each Character is after now (.scratch/character-minds/spec.md), for those who are after something, in cast order. */
    goals: Array<{ characterId: number; goal: string }>;
    /**
     * What has lastingly changed about each Character in this Chat (.scratch/growing-cards/spec.md),
     * for those with a Now note, in cast order; `note` with `{user}`.
     */
    nowNotes: Array<{ characterId: number; note: string }>;
    /**
     * The Chat's Established facts (.scratch/facts-panel/spec.md), in the order their topics were
     * first set; `byUser` when the current telling is the user's own.
     */
    facts: Array<{ topic: string; fact: string; byUser: boolean }>;
    /** The Chat's Items (.scratch/story-items/spec.md), held and gone, in the order first recorded; `holder` is `{user}` for the user. */
    items: Array<{ name: string; holder: string; how: string; end: ItemEnd | null; byUser: boolean }>;
    /** The Chat's people met (.scratch/people-met/spec.md), in the order first recorded. */
    people: Array<{ name: string; who: string; byUser: boolean }>;
    /** The Chat's loose ends (.scratch/open-threads/spec.md), in the order first recorded. */
    looseEnds: Array<{ text: string; state: 'open' | 'kept' | 'broken'; cause: string | null; byUser: boolean }>;
    /**
     * How the user (`characterId` null) and each Character are now in body or senses
     * (.scratch/scene-state/spec.md): the user's first, then the cast's in cast order; `byUser` when the user set it.
     */
    conditions: Array<{ characterId: number | null; condition: string; byUser: boolean }>;
    /** The worn identity's name, under which the next User Message shows. */
    identityName: string;
    /** The worn Persona; null while the Chat wears its Story's Role. */
    personaId: number | null;
    /** The Story's Role's name, which the swap offers beside the Personas; its placeholders filled with this Chat's answers. */
    roleName: string;
    /** What this Chat answered to its Story's Opening questions, by key (.scratch/opening-questions/spec.md); null when it was asked none. */
    openingAnswers: Record<string, string> | null;
    /** Each with its current Thai reading (.scratch/write-for-me/spec.md), or null. */
    messages: ChatMessageResponse[];
    /** True when the last Message is a User Message, so its turn failed and Retry applies. */
    awaitingReply: boolean;
    playable: boolean;
    missing: MissingField[];
    /** True when the text pool's remaining credit is known and used up. */
    textCreditOut: boolean;
    /** The same for the image pool: it disables only the camera. */
    imageCreditOut: boolean;
    playModel: string;
    /** Set when the last AI Message came from a different model than the current play model. */
    drift: { lastModel: string; playModel: string; lastModelLabel: string; playModelLabel: string } | null;
    /**
     * The Chat it was branched from, with that Chat's title now and the Message the user tapped
     * there (null once that Message is gone); null when never branched or that Chat is gone.
     */
    branchedFrom: { chatId: number; title: string; messageId: number | null } | null;
    /**
     * The pictures of the Personas in this Chat (.scratch/persona-image/spec.md): the worn one and
     * those its User Messages were written as, where they still exist and have one.
     */
    personaImages: Array<{ personaId: number; imagePath: string; crop: PortraitCrop | null }>;
    /** The Role's picture, for the user's lines written as the Role (.scratch/role-image/spec.md). */
    roleImagePath: string | null;
    /** Its face square (.scratch/your-faces/spec.md); null uses the default. */
    roleImageCrop: PortraitCrop | null;
    /** Its stage cut-out (.scratch/role-image-cutout/spec.md); null without a current one. */
    roleImageCutoutPath: string | null;
    /** The Role's Expressions, for the faces of the user's lines written as the Role (.scratch/your-faces/spec.md). */
    roleExpressions: ExpressionResponse[];
    /** The Expressions of the Personas in this Chat that have any (.scratch/your-faces/spec.md). */
    personaExpressions: Array<{ personaId: number; expressions: ExpressionResponse[] }>;
    /** The Author's note (.scratch/authors-note/spec.md); empty when there is none. */
    authorsNote: string;
    /** The Player's notebook (.scratch/players-notebook/spec.md): never passed to a prompt builder; empty when there is none. */
    notebook: string;
    /** Read replies aloud (.scratch/read-aloud/spec.md, "Auto-read"); off by default. */
    autoRead: boolean;
    /**
     * Whether the Judge may suggest an Ending in this Chat (.scratch/endings/spec.md); null when
     * the Story has Endings of its author's, which are then the only ones the Chat can reach.
     */
    endingSuggestions: boolean | null;
    /** Whether the Characters write Diary entries by themselves in this Chat (.scratch/diary/spec.md). */
    autoDiary: boolean;
    /** Whether the stage is dressed as the story goes (.scratch/dressed-stage/spec.md). */
    dressStage: boolean;
    /** What the dressed stage shows now; null with the switch off. */
    stage: ChatStage | null;
    /** Whether each Character thinks before a reply in this Chat (.scratch/character-minds/spec.md). */
    characterThoughts: boolean;
    /** Whether each reply is checked before it is shown (.scratch/characters-think-first/spec.md). */
    checkReplies: boolean;
    /** Whether Characters away from the moment do things on their own (.scratch/meanwhile/spec.md). */
    charactersLive: boolean;
    /** Whether the Chat shows only the Characters met so far (.scratch/hide-characters-not-met/spec.md). */
    hideUnmet: boolean;
    /** The Characters met in this Chat, in cast order: each spoke in or was named by an AI Message, the Opening included. */
    metCharacterIds: number[];
    /** What is still being worked out after the newest reply; `progress()` alone answers the same (.scratch/speed/issues/02-after-a-reply.md). */
    progress: ChatProgress;
    /** Entries are being written by themselves right now: the Chat screen re-reads until they are done. */
    diaryWriting: boolean;
    /** Each Character's newest Diary entry, in cast order: a new one is shown to the user. */
    diaryLatest: Array<{ characterId: number; entryId: number }>;
    /** The ids of the Characters sitting out (.scratch/speaker-controls/spec.md), in cast order. */
    sittingOut: number[];
    /** The composer tray's lines (.scratch/saved-replies-and-replace-rules/spec.md): the Story's, then the app-wide ones. */
    savedReplies: TraySavedReply[];
    /** The Chat's Replace rules in apply order, app-wide then the Story's, parked ones left out. */
    replaceRules: ChatReplaceRule[];
    /** Every current Bond (.scratch/bond-axes/spec.md), in the order the ledger first saw each. */
    bonds: ChatBond[];
    /**
     * The Memories and Beliefs the last turn sent (.scratch/memory-by-meaning/spec.md: "Used last
     * turn"), for "In play" in the Memory drawer; both empty before any turn chose.
     */
    memoriesInPlay: MemoriesUsed;
    /** Every Belief of the Chat, given-up ones included, oldest first (.scratch/memory-by-meaning/spec.md: "GET comes with the Chat"). */
    beliefs: BeliefResponse[];
    /**
     * The Secrets this Chat has revealed (.scratch/secret-reveals/spec.md), in the order they came out,
     * each with the AI Message that told it. Never a Secret not yet revealed.
     */
    secretReveals: Array<{ secretId: number; characterId: number; messageId: number; text: string }>;
}

/** A current Bond as the Chat screen reads it: its direction, label and levels. */
export interface ChatBond {
    fromCharacterId: number;
    /** null means toward the user. */
    toCharacterId: number | null;
    label: string;
    /** null while the Bond has no levels yet. */
    levels: BondLevels | null;
}

/** What a Branch answers with: the new Chat, plus the User Message's text when it was branched from one. */
export interface BranchResult extends ChatDetail {
    draft: string | null;
}

/** What an edit answers with: the Chat, plus what the rewind rolled back for the notice. */
export interface EditResult extends ChatDetail {
    rolledBack: RollbackCounts;
}

/** A Bond as the dashboard shows it: its current value, expandable to its history. */
export interface DashboardBond {
    toward: { characterId: number | null; name: string };
    label: string;
    description: string;
    /** Its current levels on the Bond axes; null while it has none yet. */
    levels: BondLevels | null;
    /** Every change of this Bond, newest first; the seed, if any, comes last. */
    history: BondChangeResponse[];
    /** The same changes oldest first, as the Bond chart draws them (.scratch/bond-axes/spec.md, "The Dashboard"). */
    trend: BondTrendPoint[];
}

/** One change of a Bond, as a point on its chart. */
export interface BondTrendPoint {
    /** The change, as the history lists it. */
    id: number;
    /** The causing Message; null for the seed. */
    messageId: number | null;
    /** That Message's place in the Chat; null for the seed, which stands at the start. */
    position: number | null;
    /** Its levels after the change; null while the Bond had none. */
    levels: BondLevels | null;
    /** A turning point: the label changed here (a pin on the chart). A Bond that forms in play has one at its first label; the seed is the start, not a turn. */
    labelChanged: boolean;
}

export interface DashboardCharacter {
    id: number;
    name: string;
    bonds: DashboardBond[];
    /**
     * Every change to their Arc, in story order (.scratch/arc-changes/spec.md): only the event
     * that caused it, never the step's words or the Arc direction, which would give the story away.
     */
    arcChanges: ArcChange[];
}

/** One change to a Character's Arc, as the Dashboard shows it: what caused it, and where. */
export interface ArcChange {
    /** The causing AI Message. */
    messageId: number;
    /** The story event that caused it. */
    cause: string;
    createdAt: string;
}

export interface DashboardBackground {
    messageId: number;
    position: number;
    judge: BackgroundCallResponse;
    /** null on replies from before ticket 28, which were never extracted from. */
    memory: BackgroundCallResponse | null;
}

/** The read-only dashboard (spec: "Dashboard"). */
export interface ChatDashboard {
    chatId: number;
    storyId: number;
    title: string;
    identityName: string;
    characters: DashboardCharacter[];
    scene: {
        current: { id: number; name: string } | null;
        /** The advance that brought the Chat here; null while it is still on the first Scene. */
        advance: SceneAdvanceResponse | null;
    };
    /** The background status of the most recent AI Messages, newest first. */
    background: DashboardBackground[];
    /** The newest Message's place in the Chat: where the Bond charts end. */
    lastPosition: number;
}

/** How many of a Chat's latest replies Watch's cost estimate averages (.scratch/watch-mode/spec.md). */
export const WATCH_ESTIMATE_REPLIES = 5;

/** How many Reply versions the newest AI Message keeps, the shown one included (spec: .scratch/swipe/spec.md). */
export const MAX_REPLY_VERSIONS = 5;

const NOTHING_ROLLED_BACK: RollbackCounts = { memoryChanges: 0, bondChanges: 0, arcSteps: 0, sceneAdvances: 0 };

/** How many recent AI Messages the dashboard lists the background status of. */
export const DASHBOARD_BACKGROUND_MESSAGES = 10;

/**
 * Chats and the turn engine (spec: "Chat and turn engine"). One play-model call writes the
 * whole turn; the reply is parsed and guarded, and an AI Message is stored only once it is
 * complete, after which the judge and Memory extraction run in the background in parallel.
 */

/** The Chat's own settings (PATCH): each is changed only when sent. */
export interface ChatFields {
    /** Whitespace only keeps the current title. */
    title?: string;
    /** Read replies aloud (.scratch/read-aloud/spec.md, "Auto-read"). */
    autoRead?: boolean;
    /** Whether the Judge may suggest an Ending (.scratch/endings/spec.md): "Not yet" turns it off, this turns it back on. */
    endingSuggestions?: boolean;
    /** Whether the Characters write Diary entries by themselves (.scratch/diary/spec.md). */
    autoDiary?: boolean;
    /** Whether each Character thinks before a reply (.scratch/character-minds/spec.md). */
    characterThoughts?: boolean;
    /** Whether each reply is checked before it is shown (.scratch/characters-think-first/spec.md). */
    checkReplies?: boolean;
    /** Whether Characters away from the moment do things on their own (.scratch/meanwhile/spec.md). */
    charactersLive?: boolean;
    /** Whether the Chat shows only the Characters met so far (.scratch/hide-characters-not-met/spec.md). */
    hideUnmet?: boolean;
    /** Whether the stage is dressed as the story goes (.scratch/dressed-stage/spec.md). */
    dressStage?: boolean;
}
/** The story so far as it was told, oldest first, the user's lines under the name they play. */
function toldLines(history: PromptHistoryMessage[], identityName: string): string[] {
    return history.map((message) => (message.role === 'user' ? `${identityName}: ${message.text}` : message.text));
}

/** Fields that are not told: what brings a Lore entry in (often Thai words), what the user keeps for typing, and rules. */
const NOT_TOLD = new Set(['keywords', 'secondaryKeywords', 'patterns', 'savedReplies', 'replaceRules', 'hardLimits']);

/** Every word of the Story that may come up in a reply, in no order (thoughts/foreign-letters.ts). */
function storyWords(story: StoryEntity): string {
    return JSON.stringify(story.toResponse(), (key, value: unknown) => (NOT_TOLD.has(key) ? undefined : value));
}

/** A reply after Line repair: its parts, what was done to them, and what to log if it is the reply kept. */
interface SpokenReply {
    parts: ReplyPart[];
    outcomes: RepairOutcome[];
    log: string[];
}

@Injectable()
export class ChatManagerService {
    private readonly logger = new Logger(ChatManagerService.name);
    /** Chats whose turn is being written right now. */
    private readonly inFlight = new Set<number>();
    /** Each Chat's latest background chain: the judge and the extraction, then the Story so far check. */
    private readonly background = new Map<number, Promise<void>>();
    /**
     * A turn's background calls, waiting for the turn's answer to be read: started as the turn lock
     * is let go, so the answer always shows them pending, however fast they run.
     */
    private readonly startAfterTurn = new Map<number, () => void>();
    /** Each Chat's Diary entries being written by themselves after a reply (.scratch/diary/spec.md); play never waits on them. */
    private readonly diaryRuns = new Map<number, Promise<void>>();
    /** The Meanwhile run under way for each Chat (.scratch/meanwhile/spec.md). */
    private readonly meanwhileRuns = new Map<number, Promise<void>>();
    /** The Bond stretch run under way for each Chat (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md). */
    private readonly bondStretchRuns = new Map<number, Promise<void>>();
    /** Each Chat's newest reply's Judge and Memory extraction, settled together: what Watch waits on between replies. */
    private readonly replyCalls = new Map<number, Promise<unknown>>();

    constructor(
        private readonly chatModel: ChatModelService,
        private readonly branchModel: BranchModelService,
        private readonly readAloud: ReadAloudManagerService,
        private readonly storyModel: StoryModelService,
        private readonly settingsModel: SettingsModelService,
        private readonly ledger: LedgerModelService,
        private readonly replyRecords: ReplyRecordModelService,
        private readonly memoryModel: MemoryModelService,
        private readonly beliefModel: BeliefModelService,
        private readonly personaModel: PersonaModelService,
        private readonly savedReplyModel: SavedReplyModelService,
        private readonly replaceRuleModel: ReplaceRuleModelService,
        private readonly snapshotModel: SnapshotModelService,
        private readonly judge: JudgeManagerService,
        private readonly extraction: MemoryExtractionManagerService,
        private readonly suggestedReplies: SuggestedRepliesManagerService,
        private readonly writeForMeWriter: WriteForMeManagerService,
        private readonly thaiReadings: ThaiReadingManagerService,
        private readonly diaryWriter: DiaryManagerService,
        private readonly meanwhileWriter: MeanwhileManagerService,
        private readonly bondStretchWriter: BondStretchManagerService,
        private readonly thinker: ThoughtsManagerService,
        private readonly speechRepair: SpeechRepairManagerService,
        private readonly storySoFar: StorySoFarManagerService,
        private readonly chapters: ChaptersManagerService,
        private readonly documentSearch: DocumentSearchManagerService,
        private readonly usageModel: UsageRecordModelService,
        private readonly gateway: ModelGateway,
        private readonly spendCap: SpendCap,
        private readonly dice: Dice,
        private readonly pushAlerts: PushAlertsManagerService,
        private readonly reachOutModel: ReachOutModelService,
        private readonly stageManager: StageManagerService,
        private readonly stageModel: StageModelService,
        private readonly imageStore: ImageStoreService,
        private readonly accounts: AccountModelService,
    ) {}

    /** The Story's Chats that are not archived, most recently played first, with how many are (.scratch/archive-a-chat/spec.md). */
    async listChats(storyId: number): Promise<ChatList> {
        const { items, endings } = await this.chatListItems(storyId);
        return {
            chats: items.filter((item) => item.archivedAt === null),
            archivedCount: items.filter((item) => item.archivedAt !== null).length,
            endings,
        };
    }

    /** The Story's archived Chats, newest archived first (.scratch/archive-a-chat/spec.md). */
    async listArchivedChats(storyId: number): Promise<ArchivedChatList> {
        const { items } = await this.chatListItems(storyId);
        return { chats: items.filter((item) => item.archivedAt !== null).sort((a, b) => b.archivedAt!.localeCompare(a.archivedAt!) || b.id - a.id) };
    }

    /**
     * Archives the Chat (.scratch/archive-a-chat/spec.md): it leaves the Chat list and the Continue
     * row and sends no Reach-outs, with everything in it kept. Refused while a turn is in flight; a
     * running Watch is stopped before this is called, as for Delete.
     */
    async archiveChat(storyId: number, chatId: number): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        if (this.inFlight.has(chat.id)) throw new TurnInProgressError();
        if (chat.archivedAt === null) await this.chatModel.setArchived(chat.id, true);
        return this.getChat(storyId, chatId);
    }

    /** Brings an archived Chat back into the Chat list, its own settings as they were. */
    async unarchiveChat(storyId: number, chatId: number): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        if (chat.archivedAt !== null) await this.chatModel.setArchived(chat.id, false);
        return this.getChat(storyId, chatId);
    }

    /** Every Chat of the Story as a list item, archived or not, and the Endings they found between them. */
    private async chatListItems(storyId: number): Promise<{ items: ChatListItem[]; endings: ChatList['endings'] }> {
        const story = await this.loadStory(storyId);
        const chats = await this.chatModel.findByStory(storyId);
        const latest = await this.chatModel.findLatestMessages(chats.map((chat) => chat.id));
        // The Ending each Chat reached (.scratch/endings/spec.md): the author's, or one the Judge suggested.
        const endings = story.endings ?? [];
        const records = await this.ledger.endingsReachedOf(chats.map((chat) => chat.id));
        const reachedBy = new Map(chats.map((chat) => [chat.id, endingState(endings, records.filter((record) => record.chatId === chat.id)).reached]));
        // Only the author's count as found: a suggested one is that Chat's alone.
        const foundIds = new Set([...reachedBy.values()].flatMap((reached) => (reached?.ending ? [reached.ending.id] : [])));
        const latestOf = new Map(latest.map((message) => [message.chatId, message]));
        const titleOf = new Map(chats.map((chat) => [chat.id, chat.title]));
        const items = chats.map((chat) => {
            const sourceTitle = chat.branchedFromChatId === null ? undefined : titleOf.get(chat.branchedFromChatId);
            const reached = reachedBy.get(chat.id) ?? null;
            return {
                ...chat.toSummary(),
                sceneName: story.scenes.find((scene) => scene.id === chat.currentSceneId)?.name ?? null,
                latestLine: latestLine(latestOf.get(chat.id)),
                branchedFrom: sourceTitle === undefined ? null : { chatId: chat.branchedFromChatId!, title: sourceTitle },
                ending: reached ? { id: reached.ending?.id ?? null, name: reached.name } : null,
            };
        });
        return {
            items,
            endings: {
                total: endings.filter((ending) => endingReady(ending) || foundIds.has(ending.id)).length,
                found: endings.filter((ending) => foundIds.has(ending.id)).map((ending) => ({ id: ending.id, name: endingName(ending) })),
            },
        };
    }

    /**
     * Spec: "Starting a Chat". The Opening becomes Message 1; the first Scene, or free play;
     * StartingBonds seed the first BondChanges and Arc directions are copied in. The answers to the
     * Story's Opening questions are kept on the Chat, a default for each one missing or blank, and
     * fill the Opening's placeholders (.scratch/opening-questions/spec.md).
     */
    async createChat(storyId: number, answers?: Record<string, unknown> | null): Promise<ChatDetail> {
        const story = await this.loadStory(storyId);
        this.requirePlayable(story);

        const existing = await this.chatModel.findByStory(storyId);
        const chat = await this.chatModel.saveChat(
            this.chatModel.createChat({
                storyId,
                title: defaultTitle(existing.map((other) => other.title)),
                currentSceneId: story.scenes[0]?.id ?? null,
                openingAnswers: (story.openingQuestions ?? []).length > 0 ? resolveOpeningAnswers(story.openingQuestions, answers) : null,
            }),
        );
        await this.copyOpening(story, chat.id, chat.openingAnswers);
        await this.seedLedger(story, chat.id);
        return this.getChat(storyId, chat.id);
    }

    /**
     * Move on (.scratch/scene-chapters/spec.md): the user ends the current Scene, to `toSceneId` or into
     * free play (null). A Scene advance against the Chat's newest AI Message, as the Judge's are, so
     * taking that Message back takes it back. Refused during a turn, and while the newest reply's
     * background calls are pending (waited for first) or failed: a Judge run after the move would
     * judge that reply against the new Scene. The Chapter it ends is then written in the background.
     */
    async moveOn(storyId: number, chatId: number, toSceneId: number | null): Promise<ChatDetail> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        sceneMove(story.scenes, loaded.currentSceneId, toSceneId);
        if (this.inFlight.has(loaded.id)) throw new TurnInProgressError();
        const settled = await this.settleBackground(loaded);
        if (settled.pending) throw new BackgroundStillSavingError();
        if (settled.failed.length > 0) throw new BackgroundFailedError(settled.failed);
        await this.writingTurn(loaded.id, async () => {
            // Read again inside the lock: the Judge may have moved the Scene on while it was waited for.
            const chat = await this.reload(loaded.id);
            const at = newestAiMessage(chat);
            if (!at) throw new MessageNotFoundError();
            await this.ledger.moveScene(chat.id, at.id, sceneMove(story.scenes, chat.currentSceneId, toSceneId));
            this.logger.log(`Chat ${chat.id}: the user moved the story on to ${toSceneId === null ? 'free play' : `Scene ${toSceneId}`}`);
        });
        this.chapters.start(story, loaded.id);
        return this.getChat(storyId, chatId);
    }

    /**
     * Spec: "Reset Chat". The title and the worn identity stay; every Message, all Memory,
     * the Bond history, Arc steps, Scene advances and copied Arc directions go; the Opening as it is
     * now comes in again as Message 1, StartingBonds and Arc directions are re-seeded from
     * the current Story, and the Chat returns to the first Scene or free play. Snapshots lose
     * their Message link with the Messages (ON DELETE SET NULL). Like starting a Chat, it
     * needs a playable Story.
     */
    async resetChat(storyId: number, chatId: number): Promise<ChatDetail> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        this.requirePlayable(story);
        if (this.inFlight.has(loaded.id)) throw new TurnInProgressError();
        const chat = await this.settledForWrite(loaded);

        // Under the turn lock, so a Branch never copies a half-reset Chat.
        return this.writingTurn(chat.id, async () => {
            await this.ledger.clear(chat.id);
            // Column updates, not a save of the loaded Chat: a save would write its old Story so far back.
            await this.chatModel.setCurrentScene(chat.id, story.scenes[0]?.id ?? null);
            await this.storySoFar.clear(chat.id);
            await this.chatModel.clearMessages(chat.id);
            // The Chat's own answers stay (.scratch/opening-questions/spec.md).
            await this.copyOpening(story, chat.id, chat.openingAnswers);
            await this.seedLedger(story, chat.id);
            await this.readAloud.sweep();
            return this.getChat(storyId, chatId);
        });
    }

    /**
     * Spec: "Edit User Message N" and "Edit AI Message N". Every Message after it is deleted
     * for good, and every change those Messages caused is rolled back, newest first. An
     * edited User Message gets a fresh reply through the same turn as a send, so a failed
     * one leaves it with Retry. An edited AI Message loses its own changes too, is re-split
     * into parts from its `@Name:` text, and both background calls run again on it; the Chat
     * then waits for the user. The Opening copy is never judged or extracted from.
     */
    @Traced('edit')
    async editMessage(
        storyId: number,
        chatId: number,
        messageId: number,
        text: string,
        stream?: TurnStream,
        nudgeCharacterId?: number | null,
        cue?: string | null,
    ): Promise<EditResult> {
        if (text.trim() === '') throw new EmptyMessageError();
        const { story, chat: loaded } = await this.load(storyId, chatId);
        const found = loaded.messages.find((message) => message.id === messageId);
        if (!found) throw new MessageNotFoundError();

        if (found.kind === MessageKind.User) {
            const nudge = nudgeOf(story, loaded, nudgeCharacterId);
            const chat = await this.requireSendable(story, loaded);
            // The Messages after it are gone even when the fresh reply fails: their audio goes with them.
            return this.sweepingSpeech(() => this.writingTurn(chat.id, () =>
                // The fresh reply is written to the identity worn now, so the edited text is stamped with it.
                this.rewindAndWrite(
                    story,
                    chat.id,
                    found.position + 1,
                    () => this.chatModel.rewriteUserMessage(found, text, wornIdentity(story, chat)),
                    stream,
                    nudge,
                    cueOf(cue),
                ),
            ));
        }

        if (this.inFlight.has(loaded.id)) throw new TurnInProgressError();
        const chat = await this.settledForWrite(loaded);
        const message = chat.messages.find((candidate) => candidate.id === messageId) ?? found;
        // The user wrote this text, like the author wrote the Opening: the guard is off.
        const reply = parseReply(text, story.characters, wornIdentity(story, chat).name, { guard: false });
        for (const name of reply.unknownSpeakers) {
            this.logger.warn(`Chat ${chat.id}: unknown speaker "${name}" in the edited Message; kept by name with no Character link`);
        }
        // Under the turn lock, so a Branch never copies a half-made edit.
        return this.sweepingSpeech(() => this.writingTurn(chat.id, async () => {
            const rolledBack = await this.ledger.rollbackFrom(chat.id, message.position);
            await this.storySoFar.rewound(chat, message.position);
            await this.chatModel.rewriteAiMessage(message, reply.parts);
            // Its Snapshots show a moment the edit took away; they stay in the Gallery.
            await this.snapshotModel.clearMessageLinks([message.id]);
            // Neither the Opening nor a Reach-out (.scratch/reach-outs/spec.md) is judged or extracted from.
            if (message.model !== AUTHOR_MODEL && !message.reachOut) await this.rerunBackground(story, chat.id, message.id);
            return { ...(await this.getChat(storyId, chatId)), rolledBack };
        }));
    }

    /** Runs a write that may discard Messages, then sweeps the audio of any Message that is gone, whatever the write's outcome. */
    private async sweepingSpeech<T>(write: () => Promise<T>): Promise<T> {
        try {
            return await write();
        } finally {
            await this.readAloud.sweep();
        }
    }

    /**
     * Spec: "Regenerate" and .scratch/swipe/spec.md. The newest AI Message is written again,
     * under the same gate as a send. Its Memory, Bond, Arc and Scene changes are rolled back as
     * an edit's are; then the turn runs again from the history without it (the User Message's
     * turn when one comes before it, a Continue otherwise), and the new reply is written into
     * the same Message as its last Reply version. The replaced one is kept as a version, with
     * its Snapshots. On a failed or stopped turn the Message keeps the reply it had; since its
     * changes were rolled back for the new turn's prompt, both background calls run on it again.
     */
    @Traced('regenerate')
    async regenerateMessage(
        storyId: number,
        chatId: number,
        messageId: number,
        stream?: TurnStream,
        nudgeCharacterId?: number | null,
        cue?: string | null,
    ): Promise<EditResult> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        // First: mid-turn, the Message may already be gone, deleted by the Regenerate under way.
        if (this.inFlight.has(loaded.id)) throw new TurnInProgressError();
        const message = loaded.messages.find((candidate) => candidate.id === messageId);
        if (!message) throw new MessageNotFoundError();
        const newest = loaded.messages[loaded.messages.length - 1];
        if (message !== newest || message.kind !== MessageKind.Ai || message.model === AUTHOR_MODEL) {
            throw new NotRegenerableError();
        }
        const nudge = nudgeOf(story, loaded, nudgeCharacterId);
        const chat = await this.requireSendable(story, loaded);

        return this.writingTurn(chat.id, async () => {
            // Stopped while the gate waited: nothing is rolled back or changed.
            if (stream?.signal.aborted) throw new TurnStoppedError();
            const rolledBack = await this.ledger.rollbackFrom(chat.id, message.position);
            await this.storySoFar.rewound(await this.reload(chat.id), message.position);
            // Reloaded: the rollback may have put the Chat back on an earlier Scene.
            const rewound = await this.reload(chat.id);
            const replaced = rewound.messages.find((candidate) => candidate.id === message.id) ?? message;
            rewound.messages = rewound.messages.filter((candidate) => candidate.id !== message.id);
            try {
                // A Reach-out is written again as one (.scratch/reach-outs/spec.md).
                if (replaced.reachOut) await this.rewriteReachOut(story, rewound, replaced, stream);
                else await this.writeTurn(story, rewound, stream, replaced, nudge, cueOf(cue));
            } catch (error) {
                // A Reach-out changed nothing to roll back, and is never judged.
                if (!replaced.reachOut) await this.rerunBackground(story, chat.id, message.id);
                throw error;
            }
            return { ...(await this.getChat(story.id, chat.id)), rolledBack };
        });
    }

    /**
     * Spec: .scratch/swipe/spec.md, "Choosing a version". Shows the newest AI Message's Reply
     * version `version` (1-based, in the order they were written). Under the same gate as an AI
     * Message edit: the shown version's changes are rolled back, the two swap, and both
     * background calls run on the chosen one. The version already shown changes nothing.
     */
    async chooseReplyVersion(storyId: number, chatId: number, messageId: number, version: number): Promise<EditResult> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        if (this.inFlight.has(loaded.id)) throw new TurnInProgressError();
        const found = loaded.messages.find((candidate) => candidate.id === messageId);
        if (!found) throw new MessageNotFoundError();
        const ordinal = found.versionOrder()[version - 1];
        if (ordinal === undefined) throw new ReplyVersionNotFoundError();
        if (ordinal === (found.versionOrdinal ?? 1)) return { ...(await this.detail(story, loaded)), rolledBack: NOTHING_ROLLED_BACK };
        const settled = await this.settledForWrite(loaded);

        return this.writingTurn(settled.id, async () => {
            // Read again inside the lock: a send meanwhile may have dropped the versions.
            const chat = await this.reload(settled.id);
            const message = chat.messages.find((candidate) => candidate.id === messageId);
            const chosen = message?.versions?.find((candidate) => candidate.ordinal === ordinal);
            if (!message || !chosen) throw new ReplyVersionNotFoundError();
            const rolledBack = await this.ledger.rollbackFrom(chat.id, message.position);
            await this.storySoFar.rewound(chat, message.position);
            await this.chatModel.chooseVersion(message, chosen);
            if (!message.reachOut) this.startBackground(story, chat.id, message.id);
            return { ...(await this.getChat(storyId, chatId)), rolledBack };
        });
    }

    /**
     * Spec: .scratch/branch/spec.md. A new Chat holding the source's Messages up to and including
     * Message N, with everything the Chat knew there; the source is not touched. From a User
     * Message, N is the Message before it. No model is called, so neither an unplayable Story nor
     * credit being out nor a failed background call blocks it. Like an AI Message edit it waits
     * for pending background calls, and it holds the source's turn lock while it copies.
     * Answers with the new Chat, and the User Message's text as `draft` for its composer.
     */
    async branchChat(storyId: number, chatId: number, messageId: number): Promise<BranchResult> {
        const { chat: loaded } = await this.load(storyId, chatId);
        if (this.inFlight.has(loaded.id)) throw new TurnInProgressError();
        if (!loaded.messages.some((candidate) => candidate.id === messageId)) throw new MessageNotFoundError();
        const settled = await this.settledForWrite(loaded);

        return this.writingTurn(settled.id, async () => {
            // Read again inside the lock: an edit meanwhile may have deleted the Message.
            const chat = await this.reload(settled.id);
            const message = chat.messages.find((candidate) => candidate.id === messageId);
            if (!message) throw new MessageNotFoundError();
            const fromUser = message.kind === MessageKind.User;
            // A User Message is never first (the Opening is), so there is always a Message before it.
            const through = fromUser ? message.position - 1 : message.position;
            const taken = (await this.chatModel.findByStory(storyId)).map((other) => other.title);
            const { chatId: branchId, messageIds } = await this.branchModel.copy(chat.id, through, {
                title: branchTitle(chat.title, taken),
                branchedFromMessageId: message.id,
            });
            // After the copy commits: the kept Messages' audio, so the Branch replays it for free.
            await this.readAloud.copyForBranch(messageIds);
            const draft = fromUser ? (message.text ?? '') : null;
            return { ...(await this.getChat(storyId, branchId)), draft };
        });
    }

    /** Both background calls again on an AI Message whose ledger changes were just rolled back. */
    private async rerunBackground(story: StoryEntity, chatId: number, messageId: number): Promise<void> {
        await this.chatModel.setJudgeStatus(messageId, BackgroundStatus.Pending);
        await this.chatModel.setMemoryStatus(messageId, BackgroundStatus.Pending);
        this.startBackground(story, chatId, messageId);
    }

    /**
     * Inside the turn lock: rolls back every change from `fromPosition` on, applies `change`
     * to the Messages, then writes the turn, answering with what was rolled back. Shared by a
     * User Message edit. A failed turn throws with the rollback and change kept.
     */
    private async rewindAndWrite(
        story: StoryEntity,
        chatId: number,
        fromPosition: number,
        change: () => Promise<void>,
        stream: TurnStream | undefined,
        nudge: string | null,
        cue: string | null,
    ): Promise<EditResult> {
        // Stopped while the gate waited: nothing is rolled back or changed.
        if (stream?.signal.aborted) throw new TurnStoppedError();
        const rolledBack = await this.ledger.rollbackFrom(chatId, fromPosition);
        await this.storySoFar.rewound(await this.reload(chatId), fromPosition);
        await change();
        // Reloaded: the rollback may have put the Chat back on an earlier Scene.
        await this.writeTurn(story, await this.reload(chatId), stream, undefined, nudge, cue);
        return { ...(await this.getChat(story.id, chatId)), rolledBack };
    }

    /**
     * The Thoughts before a reply (.scratch/character-minds/spec.md): each Character the moment
     * holds thinks, in parallel, from only what they know. A failed or slow one is dropped and
     * logged; the reply never waits on it.
     */
    private async thinkFirst(
        story: StoryEntity,
        chat: ChatEntity,
        context: {
            identity: WornIdentity;
            state: LedgerState;
            memories: Awaited<ReturnType<MemoryModelService['findByChat']>>;
            held: Awaited<ReturnType<BeliefModelService['findByChat']>>;
            entries: DiaryEntryEntity[];
            history: PromptHistoryMessage[];
            userText: string | null;
            nudge: string | null;
            sittingOut: CastName[];
        },
    ): Promise<Array<{ characterId: number; name: string; text: string }>> {
        const { identity, state } = context;
        const who = thinkers({
            cast: story.characters.map((character) => ({ id: character.id, name: character.name })),
            present: inLatestExchange(story, chat, context.userText),
            nudge: context.nudge,
            sittingOut: context.sittingOut.map((character) => character.id),
        });
        if (who.length === 0) return [];
        const details = currentDetails(state.detailChanges);
        const scene = story.scenes.find((candidate) => candidate.id === chat.currentSceneId) ?? null;
        const bonds = currentBonds(state.bondChanges);
        const innerLives = promptDiaries(story, chat, context.entries);
        const nameOf = (id: number | null): string | null => (id === null ? identity.name : (story.characters.find((character) => character.id === id)?.name ?? null));
        const told = toldLines(context.history, identity.name);
        const thoughts = await Promise.all(
            who.map(async (member) => {
                const character = story.characters.find((candidate) => candidate.id === member.id)!;
                const input: ThoughtPromptInput = {
                    character: { name: character.name, personality: character.personality, voice: character.voice, background: character.background },
                    identityName: identity.name,
                    identityDescription: identity.description,
                    setting: story.setting,
                    scene: scene ? { name: scene.name, situation: scene.situation } : null,
                    timeOfDay: chat.timeOfDay,
                    place: details.place,
                    goal: details.goals.find((goal) => goal.characterId === member.id)?.goal ?? null,
                    bonds: bonds.flatMap((bond) => {
                        const towardName = nameOf(bond.toCharacterId);
                        if (bond.fromCharacterId !== member.id || towardName === null) return [];
                        return [{ towardName, label: bond.label, description: bond.description, levels: bond.levels() }];
                    }),
                    beliefs: context.held.filter((belief) => belief.active && belief.characterId === member.id).map((belief) => renderUser(belief.text, identity.name)),
                    memories: context.memories
                        .filter((memory) => !memory.archived && memory.knownByIds().includes(member.id))
                        .map((memory) => renderUser(memory.text, identity.name)),
                    innerLife: innerLives.find((line) => line.characterName === member.name)?.text ?? null,
                    story: told,
                    userText: context.userText,
                };
                const thought = await this.thinker.think(input, { storyId: story.id, chatId: chat.id });
                if (thought.text === null) this.logger.warn(`Chat ${chat.id}: ${member.name}'s Thought dropped: ${thought.error}`);
                return thought.text === null ? null : { characterId: member.id, name: member.name, text: thought.text };
            }),
        );
        return thoughts.filter((thought): thought is { characterId: number; name: string; text: string } => thought !== null);
    }

    /**
     * The Scene note (.scratch/characters-think-first/spec.md): what still holds right now, read from
     * the latest of the story, for the reply to keep to. A failed or late note is dropped and logged.
     */
    private async noteScene(
        story: StoryEntity,
        chat: ChatEntity,
        context: { identity: WornIdentity; state: LedgerState; history: PromptHistoryMessage[]; userText: string | null },
    ): Promise<string | null> {
        const { note, error } = await this.thinker.noteScene(
            {
                setting: story.setting,
                identityName: context.identity.name,
                present: inLatestExchange(story, chat, context.userText),
                place: currentDetails(context.state.detailChanges).place,
                timeOfDay: chat.timeOfDay,
                story: toldLines(context.history, context.identity.name),
                userText: context.userText,
                // What the Chat keeps, however long ago the story set it (.scratch/scene-state/spec.md).
                kept: keptStateFor(story, chat, context.state, context.identity.name),
            },
            { storyId: story.id, chatId: chat.id },
        );
        if (error !== null) this.logger.warn(`Chat ${chat.id}: the Scene note dropped: ${error}`);
        return note;
    }

    /**
     * The Reply check (.scratch/characters-think-first/spec.md): the reply read against the story
     * for continuity mistakes and, when it has any, written once more with them named. A check or
     * rewrite that fails or is late leaves the reply as written. What was found is logged, so the
     * check can be judged on live. Letters of another language that slipped in ("Foreign letters")
     * are found by code and named in the same rewrite, whatever became of the check.
     */
    private async checkAndRewrite(
        story: StoryEntity,
        chat: ChatEntity,
        context: { identity: WornIdentity; state: LedgerState; history: PromptHistoryMessage[]; userText: string | null; sittingOut: CastName[]; known: KnownWords },
        request: TextCompletionRequest,
        draft: TextCompletionResult,
        /** The user's Stop: neither call is waited on once it comes, and the turn then stores nothing. */
        signal?: AbortSignal,
    ): Promise<TextCompletionResult> {
        const out = new Set(context.sittingOut.map((character) => character.id));
        const { faults, error } = await turnTrace().time('check', () => this.thinker.checkReply(
            {
                setting: story.setting,
                identityName: context.identity.name,
                cast: story.characters.filter((character) => !out.has(character.id)).map((character) => ({ name: character.name, personality: character.personality })),
                story: toldLines(context.history, context.identity.name),
                userText: context.userText,
                reply: draft.text,
                kept: keptStateFor(story, chat, context.state, context.identity.name),
            },
            { storyId: story.id, chatId: chat.id },
            signal,
        ));
        if (signal?.aborted) throw new TurnStoppedError();
        if (faults === null) this.logger.warn(`Chat ${chat.id}: the Reply check dropped: ${error}`);
        const slipped = foreignWords(draft.text, context.known);
        const all = [...(faults ?? []), ...foreignFaults(slipped)];
        if (all.length === 0) {
            if (faults !== null) this.logger.log(`Chat ${chat.id}: the Reply check found nothing`);
            return draft;
        }
        const found = all.map((fault: ReplyFault) => ({ kind: fault.kind, who: fault.who, quote: fault.quote, why: fault.why }));
        const again = await turnTrace().time('rewrite', () => this.thinker.rewrite(request, draft.text, all, signal));
        if (signal?.aborted) throw new TurnStoppedError();
        if (again.result === null) {
            this.logger.warn(`Chat ${chat.id}: the Reply check found ${JSON.stringify(found)}; the rewrite failed (${again.error}), kept as written`);
            return draft;
        }
        // There is no third try: of two that slipped, the one that slipped less is shown.
        const slippedAgain = foreignWords(again.result.text, context.known);
        if (slippedAgain.length > 0) {
            const kept = slipSize(slippedAgain) > slipSize(slipped) ? draft : again.result;
            this.logger.warn(`Chat ${chat.id}: the rewrite has foreign letters ${JSON.stringify(slippedAgain.flatMap(({ words }) => words))}; ${kept === draft ? 'the reply kept as written' : 'kept all the same'}`);
            if (kept === draft) return draft;
        }
        this.logger.log(`Chat ${chat.id}: the Reply check found ${JSON.stringify(found)}; written again ${JSON.stringify({ written: draft.text, kept: again.result.text })}`);
        return again.result;
    }

    /**
     * Line repair (.scratch/natural-speech/line-repair.md): each speech line with runs of sentences
     * that open the same way is sent back alone, in parallel, to be said the way its Character would
     * say it. A repair that fails, is late or is no better leaves the line as written. The log lines
     * are handed back, not written: a repair made on a draft that is then written again is no reply's.
     */
    private async repairSpeech(story: StoryEntity, chatId: number, parts: ReplyPart[]): Promise<SpokenReply> {
        const flagged = parts.flatMap((part, index) => {
            if (part.kind !== 'speech') return [];
            const { aside, spoken } = spokenPart(part.text);
            const found = spoken === null ? [] : repeatedOpenings(spoken);
            return spoken !== null && found.length > 0 ? [{ part, index, found, aside, spoken }] : [];
        });
        if (flagged.length === 0) return { parts, outcomes: [], log: [] };
        const repaired = [...parts];
        const log: string[] = [];
        await Promise.all(
            flagged.map(async ({ part, index, found, aside, spoken }) => {
                const voice = story.characters.find((character) => character.id === part.characterId)?.voice ?? '';
                const result = await this.speechRepair.repair({ speakerName: part.speakerName, voice, line: spoken, found }, { storyId: story.id, chatId });
                if (result.line !== null) repaired[index] = { ...part, text: `${aside}${result.line}` };
                // Before and after, one line per repair, so a repair on live can be checked later.
                log.push(
                    repairLogLine(chatId, {
                        speaker: part.speakerName,
                        part: index,
                        written: part.text,
                        repaired: result.line === null ? null : repaired[index].text,
                        answer: result.answer,
                        reason: result.reason,
                        error: result.error,
                    }),
                );
            }),
        );
        const changed = repaired.filter((part, index) => part !== parts[index]).length;
        log.push(`Chat ${chatId}: repaired ${changed} of ${flagged.length} speech lines with repeated openings`);
        // One outcome a line sent back: kept, or refused by a guard, late or failed.
        return { parts: repaired, outcomes: flagged.map(({ index }) => ({ kind: RepairKind.Line, made: repaired[index] !== parts[index] })), log };
    }

    /**
     * A reply's text as the parts it is stored in, but for Line repair: read, with an echo of the
     * user's message left out and quoted speech moved onto speech lines. In code alone, no call.
     */
    private readReply(story: StoryEntity, identityName: string, options: ParseOptions, userText: string | null, text: string) {
        const reply = parseReply(text, story.characters, identityName, options);
        // A reply that opened by saying the user's message back (seen on live) keeps only its own words.
        const unechoed = withoutEchoedUserText(reply.parts, userText);
        // Speech-line repair (.scratch/reply-repair/spec.md): a reply with no speech line has its quoted speech moved onto speech lines, where code can tell who spoke.
        const out = new Set(options.sittingOut);
        const mended = repairSpeechLines(
            unechoed.parts,
            story.characters.filter((character) => !out.has(character.id)),
            identityName,
        );
        return { reply, unechoed, mended };
    }

    /** Spec: "Start both background calls in parallel, with their status set to pending." */
    private startBackground(story: StoryEntity, chatId: number, messageId: number): void {
        const judged = this.judge.run(story, chatId, messageId);
        const extracted = this.extraction.run(story, chatId, messageId);
        // Spec: "Story so far". Once both are done, so it measures the Memory they leave; never awaited.
        // The Characters' own Diary entries then too: they need the Judge's word on the Scene and the Ending.
        const settled = Promise.allSettled([judged, extracted]);
        this.replyCalls.set(chatId, settled);
        void settled.finally(() => {
            if (this.replyCalls.get(chatId) === settled) this.replyCalls.delete(chatId);
        });
        // Registered now, not once both are done: the Chat says entries may be on the way from the moment the
        // reply's calls start, so a screen reading it between the two never stops looking too soon.
        const diaries = this.writeDiariesAfter(story, chatId, messageId, settled);
        const meanwhiles = this.liveMeanwhileAfter(story, chatId, messageId, settled);
        const bondStretches = this.liveBondStretchAfter(story, chatId, messageId, settled);
        const chain = settled.then(() => {
            this.storySoFar.start(story, chatId, (chat) => this.promptLayersFor(story, chat), () => this.promptBudget());
            // A Scene the Judge moved on ends a Chapter (.scratch/scene-chapters/spec.md); never awaited.
            this.chapters.start(story, chatId);
            return Promise.all([diaries, meanwhiles, bondStretches]).then(() => undefined);
        });
        this.background.set(chatId, chain);
        void chain.finally(() => {
            if (this.background.get(chatId) === chain) this.background.delete(chatId);
        });
    }

    /**
     * Resolves once everything a turn started in the background has finished: the judge, the
     * extraction, the Story so far check they lead to, with any update it ran, and the Diary
     * entries written by themselves. For tests and shutdown; play never waits on it.
     */
    async backgroundIdle(chatId: number): Promise<void> {
        while (this.background.has(chatId)) await this.background.get(chatId);
        await this.storySoFar.idle(chatId);
        while (this.diaryRuns.has(chatId)) await this.diaryRuns.get(chatId);
        while (this.meanwhileRuns.has(chatId)) await this.meanwhileRuns.get(chatId);
        while (this.bondStretchRuns.has(chatId)) await this.bondStretchRuns.get(chatId);
        await this.chapters.idle(chatId);
    }

    /**
     * Resolves once the newest reply's Judge and Memory extraction are done or failed, their
     * automatic retry included (.scratch/watch-mode/spec.md, "One step"): not the Story so far or
     * the Diary entries, which play never waits on.
     */
    async replyCallsSettled(chatId: number): Promise<void> {
        while (this.replyCalls.has(chatId)) await this.replyCalls.get(chatId);
    }

    /** Throws as every Chat endpoint does when the Chat isn't the current Account's, in this Story. */
    async requireChat(storyId: number, chatId: number): Promise<void> {
        await this.load(storyId, chatId);
    }

    /**
     * Where the Chat's story is, for the rooms of its Places (Map step 2b). Reads only: `place` is
     * the Chat's Place now; `placesNamed` every Place its records name, as they stand; `here` the
     * Characters the Map shows as here, in cast order: those who speak in or are named by the
     * newest AI Message (the app tracks no presence, so the scene as last written is it), less the
     * unmet ones when the Chat hides them and those sitting out; `cast` the whole cast. Throws as
     * `requireChat` does.
     */
    async whereabouts(storyId: number, chatId: number): Promise<{ place: string | null; timeOfDay: TimeOfDay | null; placesNamed: string[]; here: CastName[]; cast: CastName[] }> {
        const { story, chat } = await this.load(storyId, chatId);
        const records = await this.ledger.detailChangesOf(chat.id);
        const met = new Set(metCharacterIds(story, chat));
        const out = new Set(chat.sittingOutIds());
        const present = new Set(inNewestReply(story, chat));
        return {
            place: currentDetails(records).place,
            timeOfDay: chat.timeOfDay,
            placesNamed: records.filter((record) => record.kind === DetailKind.Place).map((record) => record.value),
            here: story.characters
                .filter((character) => present.has(character.id) && (!chat.hideUnmet || met.has(character.id)) && !out.has(character.id))
                .map((character) => ({ id: character.id, name: character.name })),
            cast: story.characters.map((character) => ({ id: character.id, name: character.name })),
        };
    }

    /**
     * .scratch/watch-mode/spec.md, "Starting": what a Continue checks before anything is written,
     * plus a Sudden event under way, which the user must play. Waits for nothing.
     */
    async assertCanWatch(storyId: number, chatId: number): Promise<void> {
        const { story, chat } = await this.load(storyId, chatId);
        if (awaitingReply(chat)) throw new AwaitingReplyError();
        this.requirePlayable(story);
        if (await this.textCreditOut()) throw new OutOfCreditError('text');
        await this.spendCap.assertUnderCap();
        if (this.inFlight.has(chat.id)) throw new TurnInProgressError();
        if ((await this.detail(story, chat)).suddenEvent?.status === 'active') throw new WatchNeedsYouError();
    }

    /**
     * One reply of Watch (.scratch/watch-mode/spec.md, "One step"): a Continue under the same gate,
     * written with the watch instruction, with no reply alert of its own. A Stop while the gate
     * waited stores nothing.
     */
    @Traced('watch')
    async watchStep(storyId: number, chatId: number, stream: TurnStream): Promise<ChatDetail> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        if (awaitingReply(loaded)) throw new AwaitingReplyError();
        const chat = await this.requireSendable(story, loaded);

        return this.writingTurn(chat.id, async () => {
            if (stream.signal.aborted) throw new TurnStoppedError();
            await this.writeTurn(story, chat, stream, undefined, null, null, false, true);
            return this.getChat(storyId, chatId);
        });
    }

    /**
     * Whether the story needs the user after the reply Watch just wrote (.scratch/watch-mode/spec.md,
     * "Stopping"): an Ending reached at it, a Sudden event under way, one the story proposes, or a
     * Roll offer. Read once the reply's Judge is done.
     */
    async watchNeedsUser(storyId: number, chatId: number): Promise<'ending' | 'sudden_event' | 'event_proposal' | 'roll_offer' | null> {
        const { story, chat } = await this.load(storyId, chatId);
        const view = await this.detail(story, chat);
        const newest = newestAiMessage(chat);
        if (view.ending && newest && view.ending.messageId === newest.id) return 'ending';
        if (view.suddenEvent?.status === 'active') return 'sudden_event';
        if (view.eventProposal) return 'event_proposal';
        if (view.rollOffer) return 'roll_offer';
        return null;
    }

    /**
     * What a reply of this Chat costs, for Watch's estimate (.scratch/watch-mode/spec.md): the mean
     * of the Cost view's cost of its last few replies that have any; null with none yet.
     */
    async replyCostEstimate(storyId: number, chatId: number): Promise<number | null> {
        const { chat } = await this.load(storyId, chatId);
        const costs = (await this.usageModel.costsOfChat(chat.id)).filter((cost) => cost.costUsd > 0).slice(-WATCH_ESTIMATE_REPLIES);
        if (costs.length === 0) return null;
        return costs.reduce((sum, cost) => sum + cost.costUsd, 0) / costs.length;
    }

    /**
     * The Diary entries the Characters write by themselves at a reply (.scratch/diary/spec.md,
     * "Entries the Characters write by themselves"), after any run before it for the Chat. Never
     * rejects: a failure is logged, and the next due reply tries again.
     */
    private writeDiariesAfter(story: StoryEntity, chatId: number, messageId: number, ready: Promise<unknown>): Promise<void> {
        const before = this.diaryRuns.get(chatId) ?? Promise.resolve();
        // After the reply's Judge and Memory extraction: the Scene, the Ending and the Memories it writes from.
        const run = Promise.all([before, ready])
            .then(() => this.autoDiaries(story, chatId, messageId))
            .catch((error: unknown) => {
                this.logger.warn(`Chat ${chatId}, Message ${messageId}: Diary entries not written: ${error instanceof Error ? error.message : String(error)}`);
            });
        this.diaryRuns.set(chatId, run);
        void run.finally(() => {
            if (this.diaryRuns.get(chatId) === run) this.diaryRuns.delete(chatId);
        });
        return run;
    }

    private async autoDiaries(story: StoryEntity, chatId: number, messageId: number): Promise<void> {
        const chat = await this.reload(chatId);
        if (!chat.autoDiary) return;
        // Only at the newest reply a model wrote: one overtaken by the next turn, or taken back, is past.
        const at = newestAiMessage(chat);
        if (!at || at.id !== messageId || at.model === AUTHOR_MODEL) return;
        if (await this.textCreditOut()) return;
        const [entries, state] = await Promise.all([this.ledger.diaryEntriesOf(chat.id), this.ledger.state(chat.id)]);
        const positionOf = new Map(chat.messages.map((message) => [message.id, message.position]));
        // Oldest first, so each Character's newest entry is the one left.
        const lastEntryAt = new Map<number, number>();
        for (const entry of entries) {
            const position = positionOf.get(entry.messageId);
            if (position !== undefined) lastEntryAt.set(entry.characterId, position);
        }
        const sittingOut = new Set(chat.sittingOutIds());
        const writers = autoDiaryWriters({
            messages: chat.messages.map((message) => ({
                position: message.position,
                written: message.kind === MessageKind.Ai && message.model !== AUTHOR_MODEL,
                speakers: (message.parts ?? []).flatMap((part) => (part.characterId === null ? [] : [part.characterId])),
            })),
            at: {
                position: at.position,
                epilogue: at.epilogue,
                sceneMoved: state.sceneAdvances.some((advance) => advance.messageId === at.id),
                endingReached: state.endingsReached.some((record) => record.messageId === at.id),
            },
            cast: story.characters.filter((character) => !sittingOut.has(character.id)).map((character) => character.id),
            lastEntryAt,
        });
        const expectedRevision = at.stateRevision ?? 0;
        for (const characterId of writers) {
            const character = story.characters.find((candidate) => candidate.id === characterId);
            if (!character) continue;
            try {
                // Read again for each: a later reply may have moved the story on (the next entry would be
                // written from what happens after `at`), or `at` may have been taken back or replaced.
                const now = await this.reload(chatId);
                const newest = newestAiMessage(now);
                if (newest?.id !== at.id || (newest.stateRevision ?? 0) !== expectedRevision) return;
                const written = await this.ledger.diaryEntriesOf(chatId);
                if (written.some((entry) => entry.characterId === characterId && entry.messageId === at.id)) continue;
                const entry = await this.composeDiaryEntry(story, now, character, at, written, true);
                if (!entry) {
                    this.logger.log(`Chat ${chatId}, Message ${at.id}: ${character.name}'s Diary entry dropped; the reply was taken back or replaced`);
                    return;
                }
            } catch (error) {
                this.logger.warn(`Chat ${chatId}, Message ${messageId}: ${character.name}'s Diary entry not written: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
    }

    /**
     * What the Characters away from the moment do on their own at a reply (.scratch/meanwhile/spec.md),
     * after any run before it for the Chat and the reply's Judge and Memory extraction. Never
     * rejects: a failure is logged, and the next due reply tries again.
     */
    private liveMeanwhileAfter(story: StoryEntity, chatId: number, messageId: number, ready: Promise<unknown>): Promise<void> {
        const before = this.meanwhileRuns.get(chatId) ?? Promise.resolve();
        const run = Promise.all([before, ready])
            .then(() => this.meanwhile(story, chatId, messageId))
            .catch((error: unknown) => {
                this.logger.warn(`Chat ${chatId}, Message ${messageId}: no Meanwhile: ${error instanceof Error ? error.message : String(error)}`);
            });
        this.meanwhileRuns.set(chatId, run);
        void run.finally(() => {
            if (this.meanwhileRuns.get(chatId) === run) this.meanwhileRuns.delete(chatId);
        });
        return run;
    }

    private async meanwhile(story: StoryEntity, chatId: number, messageId: number): Promise<void> {
        const chat = await this.reload(chatId);
        if (!chat.charactersLive) return;
        // Only at the newest reply a model wrote: one overtaken by the next turn, or taken back, is past.
        const at = newestAiMessage(chat);
        if (!at || at.id !== messageId || at.model === AUTHOR_MODEL) return;
        if (await this.textCreditOut()) return;
        const [state, meanwhiles] = await Promise.all([this.ledger.state(chat.id), this.ledger.meanwhilesOf(chat.id)]);
        const positionOf = new Map(chat.messages.map((message) => [message.id, message.position]));
        const lastMeanwhileAt = new Map<number, number>();
        for (const entry of meanwhiles) {
            const position = positionOf.get(entry.messageId);
            if (position !== undefined) lastMeanwhileAt.set(entry.characterId, position);
        }
        const details = currentDetails(state.detailChanges);
        const goalOf = (id: number) => details.goals.find((goal) => goal.characterId === id)?.goal ?? null;
        // On stage in the latest reply, narrated and silent as well as speaking: no Meanwhile elsewhere.
        // A Character only spoken of in someone's speech is not on stage.
        const latestParts = [...(at.parts ?? [])].sort((a, b) => a.position - b.position).map((part) => part.toResponse());
        const presentAtLatest = charactersOnStage(
            story.characters.map((character) => ({ id: character.id, name: character.name })),
            latestParts,
        ).map((character) => character.id);
        const actorIds = meanwhileActors({
            messages: chat.messages.map((message) => ({
                position: message.position,
                written: message.kind === MessageKind.Ai && message.model !== AUTHOR_MODEL,
                speakers: (message.parts ?? []).flatMap((part) => (part.characterId === null ? [] : [part.characterId])),
            })),
            at: {
                position: at.position,
                epilogue: at.epilogue,
                sceneMoved: state.sceneAdvances.some((advance) => advance.messageId === at.id),
                endingReached: state.endingsReached.some((record) => record.messageId === at.id),
            },
            cast: story.characters.map((character) => ({ id: character.id, goal: goalOf(character.id) })),
            sittingOut: chat.sittingOutIds(),
            presentAtLatest,
            lastMeanwhileAt,
        });
        if (actorIds.length === 0) return;

        const [held, memories, entries, thoughts] = await Promise.all([
            this.beliefModel.findByChat(chat.id),
            this.memoryModel.findByChatWithoutVectors(chat.id),
            this.ledger.diaryEntriesOf(chat.id),
            this.chatModel.findThoughts(chat.messages.filter((message) => message.kind === MessageKind.Ai).map((message) => message.id)),
        ]);
        const identity = wornIdentity(story, chat);
        const nameOf = (id: number | null): string | null => (id === null ? identity.name : (story.characters.find((candidate) => candidate.id === id)?.name ?? null));
        const bonds = currentBonds(state.bondChanges);
        const nowNotes = castNowNotes(currentNowNotes(state.detailChanges), story.characters);
        const innerLives = promptDiaries(story, chat, entries);
        const scene = story.scenes.find((candidate) => candidate.id === chat.currentSceneId) ?? null;
        const actors = actorIds.map((id) => story.characters.find((character) => character.id === id)!);
        const result = await this.meanwhileWriter.write(
            {
                setting: story.setting,
                identityName: identity.name,
                castNames: story.characters.map((character) => character.name),
                scene: scene ? { name: scene.name, situation: scene.situation } : null,
                timeOfDay: chat.timeOfDay,
                place: details.place,
                storySoFar: chat.storySoFar,
                story: chat.messages
                    .filter((message) => message.position <= at.position)
                    .slice(-12)
                    .map((message) =>
                        message.kind === MessageKind.User ? `${message.identityName ?? identity.name}: ${(message.text ?? '').trim()}` : thaiReadingSource(message.toResponse()),
                    ),
                actors: actors.map((character) => ({
                    character: { name: character.name, personality: character.personality, voice: character.voice, background: character.background },
                    nowNote: nowNotes.find((note) => note.characterId === character.id)?.note ?? null,
                    goal: goalOf(character.id),
                    bonds: bonds.flatMap((bond) => {
                        const towardName = nameOf(bond.toCharacterId);
                        if (bond.fromCharacterId !== character.id || towardName === null) return [];
                        return [{ towardName, label: bond.label, description: bond.description, levels: bond.levels() }];
                    }),
                    beliefs: held.filter((belief) => belief.active && belief.characterId === character.id).map((belief) => renderUser(belief.text, identity.name)),
                    // Only what they know: a Memory is the Characters' in its Known by.
                    memories: memories
                        .filter((memory) => !memory.archived && memory.knownByIds().includes(character.id))
                        .map((memory) => renderUser(memory.text, identity.name)),
                    innerLife: innerLives.find((line) => line.characterName === character.name)?.text ?? null,
                    thought: thoughts.filter((thought) => thought.characterId === character.id).at(-1)?.text ?? null,
                })),
                hardLimits: await this.hardLimitsFor(story),
            },
            // Its cost is the reply's (.scratch/cost-view/spec.md).
            { storyId: story.id, chatId: chat.id, messageId: at.id },
        );
        if (result.read === null) throw new Error(`the answer (${result.model}) could not be read`);
        // Read again: a later turn may have moved on or taken the reply back meanwhile.
        if (newestAiMessage(await this.reload(chatId))?.id !== at.id) return;
        const kept = result.read.flatMap((entry) => {
            const character = actors.find((candidate) => candidate.name === entry.character);
            return character ? [{ characterId: character.id, text: entry.did, goal: entry.goal }] : [];
        });
        if (kept.length > 0) {
            const added = await this.ledger.recordMeanwhile(chat.id, at.id, kept, { revision: at.stateRevision ?? 0, position: at.position });
            if (added.length === 0) this.logger.log(`Chat ${chat.id}, Message ${at.id}: Meanwhile result dropped; the reply was taken back or replaced`);
        }
    }

    /**
     * Bonds over a stretch (.scratch/lives-of-their-own/issues/02-bonds-over-a-stretch.md): a
     * Bond-only background call over the exchanges since the Bonds were last looked at this way,
     * due when an in-story day has turned or enough replies have passed. Runs after the reply's
     * Judge and Memory extraction, like Meanwhile; never rejects, a failure is logged and the next
     * due reply tries again.
     */
    private liveBondStretchAfter(story: StoryEntity, chatId: number, messageId: number, ready: Promise<unknown>): Promise<void> {
        const before = this.bondStretchRuns.get(chatId) ?? Promise.resolve();
        const run = Promise.all([before, ready])
            .then(() => this.bondStretch(story, chatId, messageId))
            .catch((error: unknown) => {
                this.logger.warn(`Chat ${chatId}, Message ${messageId}: no Bond stretch: ${error instanceof Error ? error.message : String(error)}`);
            });
        this.bondStretchRuns.set(chatId, run);
        void run.finally(() => {
            if (this.bondStretchRuns.get(chatId) === run) this.bondStretchRuns.delete(chatId);
        });
        return run;
    }

    private async bondStretch(story: StoryEntity, chatId: number, messageId: number): Promise<void> {
        const chat = await this.reload(chatId);
        // Only at the newest reply a model wrote: one overtaken by the next turn, or taken back, is past.
        const at = newestAiMessage(chat);
        if (!at || at.id !== messageId || at.model === AUTHOR_MODEL || at.epilogue) return;
        if (await this.textCreditOut()) return;
        const [state, looks, timeChanges, beliefs] = await Promise.all([
            this.ledger.state(chat.id),
            this.ledger.bondStretchesOf(chat.id),
            this.ledger.timeChangesOf(chat.id),
            this.beliefModel.findByChat(chat.id),
        ]);
        const lastLookMessageId = looks.at(-1)?.messageId ?? null;
        const due = bondStretchDue({
            messages: chat.messages.map((message) => ({ id: message.id, position: message.position, kind: message.kind, model: message.model })),
            timeChanges: timeChanges.map((change) => ({ fromTime: change.fromTime, toTime: change.toTime, messageId: change.messageId })),
            lastLookMessageId,
        });
        if (!due) return;
        const positionOf = new Map(chat.messages.map((message) => [message.id, message.position]));
        const lastLookPosition = lastLookMessageId === null ? -1 : (positionOf.get(lastLookMessageId) ?? -1);
        const identity = wornIdentity(story, chat);
        const allExchanges: BondStretchExchange[] = [];
        for (const [index, message] of chat.messages.entries()) {
            if (message.kind !== MessageKind.Ai || message.model === null || message.model === AUTHOR_MODEL) continue;
            if (message.position <= lastLookPosition || message.position > at.position) continue;
            const previous = chat.messages[index - 1];
            const fromUser = previous?.kind === MessageKind.User ? previous : null;
            allExchanges.push({
                messageId: message.id,
                position: message.position,
                identityName: fromUser?.identityName ?? identity.name,
                userText: fromUser ? (fromUser.text ?? '') : null,
                aiText: partsToText((message.parts ?? []).map((part) => part.toResponse())),
            });
        }
        // An old Chat with no look yet keeps only its newest bounded stretch; any stretch has a token limit.
        const exchanges = boundBondStretchExchanges(allExchanges, identity.name);
        if (exchanges.length === 0) return;
        // Moves the Judge made inside this stretch: those levels are not moved the same way again.
        const firstExchangePosition = exchanges[0].position;
        const previousLevels = new Map<string, BondLevels | null>();
        const judgeMovesInStretch: BondStretchJudgeMove[] = [];
        for (const change of state.bondChanges) {
            const key = `${change.fromCharacterId}->${change.toCharacterId ?? 'user'}`;
            const after = change.levels();
            const before = previousLevels.get(key) ?? null;
            if (after !== null) previousLevels.set(key, after);
            if (before === null || after === null || change.messageId === null) continue;
            const position = positionOf.get(change.messageId);
            if (position === undefined || position < firstExchangePosition || position > at.position) continue;
            judgeMovesInStretch.push({ fromCharacterId: change.fromCharacterId, toCharacterId: change.toCharacterId, before, after });
        }
        const nameOf = (id: number | null): string | null => (id === null ? null : (story.characters.find((character) => character.id === id)?.name ?? null));
        const sittingOut = chat.sittingOutIds();
        const bonds = currentBonds(state.bondChanges).flatMap((bond) => {
            const fromName = nameOf(bond.fromCharacterId);
            const toName = bond.toCharacterId === null ? 'user' : nameOf(bond.toCharacterId);
            if (!fromName || !toName) return [];
            return [{ fromCharacterId: bond.fromCharacterId, toCharacterId: bond.toCharacterId, label: bond.label, description: bond.description, levels: bond.levels() }];
        });
        if (!bonds.some((bond) => bond.levels !== null)) return;
        const input: BondStretchInput = {
            cast: story.characters.map((character) => ({
                id: character.id,
                name: character.name,
                personality: character.personality,
                ...(sittingOut.includes(character.id) ? { sittingOut: true } : {}),
            })),
            identityName: identity.name,
            bonds,
            beliefs: choiceBeliefs(story, beliefs).map(({ characterName, text }) => ({ characterName, text })),
            exchanges,
            sittingOut,
            // The Judge moves a Bond at once on a big event; this run never moves the same Bond again at that reply.
            movedByJudge: state.bondChanges
                .filter((bond) => bond.messageId === at.id)
                .map((bond) => ({ fromCharacterId: bond.fromCharacterId, toCharacterId: bond.toCharacterId })),
            judgeMovesInStretch,
        };
        const result = await this.bondStretchWriter.write(input, { storyId: story.id, chatId: chat.id, messageId: at.id });
        const readable = result.answers.filter((answer) => answer !== null).length;
        if (readable < BOND_STRETCH_MAJORITY) {
            throw new Error(
                `only ${readable} of ${result.answers.length} answers could be read (${result.model}${result.errors > 0 ? `, ${result.errors} failed` : ''})`,
            );
        }
        const voted = voteBondStretch(input, result.answers);
        // The check and the write are one transaction: a late result from a reply since taken back,
        // regenerated, switched to another version or edited drops itself and writes nothing.
        const recorded = await this.ledger.recordBondStretch(
            chat.id,
            at.id,
            voted.changes.map((change) => ({
                fromCharacterId: change.fromCharacterId,
                toCharacterId: change.toCharacterId,
                label: change.label,
                description: change.description,
                levels: change.levels,
                before: { label: change.before.label, description: change.before.description },
                event: change.event,
            })),
            { revision: at.stateRevision ?? 0, position: at.position },
        );
        if (!recorded) {
            this.logger.log(`Chat ${chat.id}, Message ${at.id}: Bond stretch result dropped; the reply was taken back or replaced`);
            return;
        }
        this.logger.log(
            `Chat ${chat.id}, Message ${at.id}: Bond stretch over ${exchanges.length} exchanges (${result.model}), kept ${voted.changes.length}, dropped ${voted.rejected.length}`,
        );
    }

    /**
     * The Opening becomes Message 1 with model "author", split by the same parser as replies, its
     * placeholders filled with the Chat's answers (.scratch/opening-questions/spec.md).
     */
    private async copyOpening(story: StoryEntity, chatId: number, answers: Record<string, string> | null): Promise<void> {
        const fill = (text: string) => fillPlaceholders(text, story.openingQuestions, answers);
        // The author wrote the Opening, so the guard that cuts lines written as the Role is off.
        const opening = parseReply(fill(story.opening), story.characters, fill(story.role.name), { guard: false });
        await this.chatModel.addAiMessage(chatId, 0, AUTHOR_MODEL, opening.parts, null);
    }

    /** Spec: StartingBonds seed the Chat's first BondChanges, Arc directions are copied in, Starting Beliefs seed its Beliefs. */
    private seedLedger(story: StoryEntity, chatId: number): Promise<void> {
        return this.ledger.seed(
            chatId,
            story.startingBonds.map((bond) => ({
                fromCharacterId: bond.fromCharacterId,
                toCharacterId: bond.toCharacterId,
                label: bond.label,
                description: bond.description,
                levels: bond.levels(),
            })),
            story.characters
                .filter((character) => character.arcDirections.trim() !== '')
                .map((character) => ({ characterId: character.id, text: character.arcDirections })),
            // Starting Beliefs seed the Chat's first Beliefs (.scratch/memory-by-meaning/spec.md).
            (story.startingBeliefs ?? []).map((belief) => ({ characterId: belief.characterId, text: belief.text })),
        );
    }

    async getChat(storyId: number, chatId: number): Promise<ChatDetail> {
        const { story, chat } = await this.load(storyId, chatId);
        return this.detail(story, chat);
    }

    /**
     * The Chat's `stage` alone, as `getChat` answers it, for a page that watches it being drawn
     * (.scratch/living-stage/issues/08-light-watching.md). Reads no Message. Throws as `getChat` does.
     */
    async stage(storyId: number, chatId: number): Promise<ChatStage | null> {
        const story = await this.loadStory(storyId);
        const chat = await this.chatModel.findOne(chatId);
        if (!chat || chat.storyId !== storyId) throw new ChatNotFoundError();
        const records = await this.ledger.detailChangesOf(chat.id);
        return chatStage(this.stageModel, story, chat, currentDetails(records), records, this.stageManager.dressing(chat.id));
    }

    /**
     * The Chat's `progress` alone, for a page that waits for the work after a reply
     * (.scratch/speed/issues/02-after-a-reply.md). Reads no Message's words. Throws as `getChat` does.
     */
    async progress(storyId: number, chatId: number): Promise<ChatProgress> {
        // Before any read, as in `detail`: entries that end meanwhile are told by the next one.
        const diaryWriting = this.diaryRuns.has(chatId);
        const [exists, chat] = await Promise.all([this.storyModel.exists(storyId), this.chatModel.findOne(chatId)]);
        if (!exists) throw new StoryNotFoundError();
        if (!chat || chat.storyId !== storyId) throw new ChatNotFoundError();
        const { newestId, reply } = await this.chatModel.newestReply(chatId);
        return chatProgress(newestId, reply, diaryWriting, await this.ledger.newestLaterRecords(chatId));
    }

    /**
     * The Chat's own settings: its title (whitespace only keeps the current one), Read replies
     * aloud, and whether the Judge may suggest an Ending. Each is written only when sent.
     */
    async updateChat(storyId: number, chatId: number, fields: ChatFields): Promise<ChatDetail> {
        const { story, chat } = await this.load(storyId, chatId);
        if (fields.title !== undefined && fields.title.trim() !== '') {
            chat.title = fields.title.trim();
            // Only the title: saving the loaded Chat could write back a Story so far updated meanwhile.
            await this.chatModel.setTitle(chat.id, chat.title);
        }
        if (fields.autoRead !== undefined) {
            chat.autoRead = fields.autoRead;
            await this.chatModel.setAutoRead(chat.id, chat.autoRead);
        }
        if (fields.characterThoughts !== undefined) {
            chat.characterThoughts = fields.characterThoughts;
            await this.chatModel.setCharacterThoughts(chat.id, chat.characterThoughts);
        }
        if (fields.checkReplies !== undefined) {
            chat.checkReplies = fields.checkReplies;
            await this.chatModel.setCheckReplies(chat.id, chat.checkReplies);
        }
        if (fields.charactersLive !== undefined) {
            chat.charactersLive = fields.charactersLive;
            await this.chatModel.setCharactersLive(chat.id, chat.charactersLive);
        }
        if (fields.hideUnmet !== undefined) {
            chat.hideUnmet = fields.hideUnmet;
            await this.chatModel.setHideUnmet(chat.id, chat.hideUnmet);
        }
        if (fields.autoDiary !== undefined) {
            chat.autoDiary = fields.autoDiary;
            await this.chatModel.setAutoDiary(chat.id, chat.autoDiary);
        }
        if (fields.dressStage !== undefined) {
            chat.dressStage = fields.dressStage;
            await this.chatModel.setDressStage(chat.id, chat.dressStage);
            // Turned on: draw what the stage needs now, not only after the next reply.
            if (chat.dressStage) this.stageManager.dress(story.id, chat.id);
        }
        if (fields.endingSuggestions !== undefined) {
            // Chat state outside the ledger, like the title: no rollback turns it back. Reset does (the ledger's clear).
            chat.endingSuggestions = fields.endingSuggestions;
            await this.chatModel.setEndingSuggestions(chat.id, chat.endingSuggestions);
        }
        return this.detail(story, chat);
    }

    /**
     * Spec: "swap worn identity". The Chat wears the Persona from now on, or its Story's Role
     * for null. Chat state outside the ledger: an edit never rolls it back and reset keeps
     * it. Messages already written keep the identity stamped on them; a turn already being
     * written finishes under the identity it started with.
     */
    async swapIdentity(storyId: number, chatId: number, personaId: number | null): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        if (personaId !== null && !(await this.personaModel.findOne(personaId))) throw new PersonaNotFoundError();
        await this.chatModel.setPersona(chat.id, personaId);
        return this.getChat(storyId, chatId);
    }

    /**
     * .scratch/authors-note/spec.md: the user's standing direction for this Chat, trimmed, read
     * from the next turn on; whitespace only clears it. Like swapping the worn identity it takes
     * no turn lock and waits for no background call: a turn already being written finishes with
     * the note it started with.
     */
    async setAuthorsNote(storyId: number, chatId: number, text: string): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        await this.chatModel.setAuthorsNote(chat.id, text.trim());
        return this.getChat(storyId, chatId);
    }

    /**
     * .scratch/players-notebook/spec.md: the user's private notes for this Chat, trimmed. No turn
     * lock, as for the Author's note, and no prompt builder ever receives them.
     */
    async setNotebook(storyId: number, chatId: number, text: string): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        await this.chatModel.setNotebook(chat.id, text.trim());
        return this.getChat(storyId, chatId);
    }

    /**
     * .scratch/scene-state/spec.md: the user's own Condition for themselves (`characterId` null) or
     * one Character, tidied as the Judge's are; whitespace only clears it. Tied to no Message, so no
     * rewind takes it away; current until a later judgement changes it. Like the Now note it takes no turn lock.
     */
    async setCondition(storyId: number, chatId: number, characterId: number | null, text: string): Promise<ChatDetail> {
        const { story, chat } = await this.load(storyId, chatId);
        if (characterId !== null && !story.characters.some((character) => character.id === characterId)) throw new CharacterNotFoundError();
        const value = tidyCondition(text);
        const current = currentConditions(await this.ledger.detailChangesOf(chat.id)).find((entry) => entry.characterId === characterId)?.condition;
        // Clearing what is not there, or writing what is, changes nothing.
        if (value === '' ? current !== undefined : current !== value) await this.ledger.setUserCondition(chat.id, characterId, value);
        return this.getChat(storyId, chatId);
    }

    /**
     * .scratch/growing-cards/spec.md: the user's own Now note for one Character of the cast, tidied
     * as the Judge's is (one line, the worn identity's name as `{user}`, at most `NOW_MAX`), read from
     * the next turn on; whitespace only clears it. Tied to no Message, so no rewind takes it away.
     * Like the Author's note it takes no turn lock: a judgement already running may still change it.
     */
    async setNowNote(storyId: number, chatId: number, characterId: number, text: string): Promise<ChatDetail> {
        const { story, chat } = await this.load(storyId, chatId);
        if (!story.characters.some((character) => character.id === characterId)) throw new CharacterNotFoundError();
        const value = tidyNow(text, wornIdentity(story, chat).name);
        const current = castNowNotes(currentNowNotes(await this.ledger.detailChangesOf(chat.id)), story.characters).find((entry) => entry.characterId === characterId);
        // Clearing what is not there, or writing what is, changes nothing.
        if (value === '' ? current !== undefined : current?.note !== value) await this.ledger.setUserNowNote(chat.id, characterId, value);
        return this.getChat(storyId, chatId);
    }

    /**
     * .scratch/facts-panel/spec.md: the user's own Established fact for a topic, added or changed,
     * tidied as the Judge's are; whitespace only deletes it. Tied to no Message, so no rewind takes
     * it away, and the Judge treats it as any listed fact: only the user's words change it. Like the
     * Now note it takes no turn lock.
     */
    async setFact(storyId: number, chatId: number, topic: string, fact: string): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        const change = userFactChange(factsState(await this.ledger.detailChangesOf(chat.id)).facts, topic, fact);
        if (change === 'no-topic') throw new FactWithoutTopicError();
        if (change === 'full') throw new TooManyFactsError(FACTS_MAX);
        if (change !== 'unchanged') await this.ledger.setUserFact(chat.id, change.value);
        return this.getChat(storyId, chatId);
    }

    /**
     * The user's own Item (.scratch/story-items/spec.md): added, changed or deleted in the Items sheet.
     * A record with no Message, so no rewind takes it away. Like the facts, it takes no turn lock.
     */
    async setItem(
        storyId: number,
        chatId: number,
        given: { name: string; holder?: string; how?: string; end?: ItemEnd | null; remove?: boolean },
    ): Promise<ChatDetail> {
        const { story, chat } = await this.load(storyId, chatId);
        const context = { identityName: wornIdentity(story, chat).name, cast: story.characters.map((character) => character.name) };
        const change = userItemChange(itemsState(await this.ledger.detailChangesOf(chat.id)).items, given, context);
        if (change === 'no-name') throw new ItemWithoutNameError();
        if (change === 'no-holder') throw new ItemWithoutHolderError();
        if (change === 'full') throw new TooManyItemsError(ITEMS_MAX);
        if (change !== 'unchanged') await this.ledger.setUserItem(chat.id, change.value);
        return this.getChat(storyId, chatId);
    }

    /**
     * .scratch/speaker-controls/spec.md, "Sitting out": replaces the whole set of Characters kept
     * out of this Chat's turns. An id outside the Story's cast is refused. Like the Author's note
     * it takes no turn lock and waits for no background call: a turn already being written
     * finishes with the set it started with.
     */
    async setSittingOut(storyId: number, chatId: number, characterIds: number[]): Promise<ChatDetail> {
        const { story, chat } = await this.load(storyId, chatId);
        const cast = new Set(story.characters.map((character) => character.id));
        if (characterIds.some((id) => !cast.has(id))) throw new CharacterNotFoundError();
        await this.chatModel.setSittingOut(chat.id, characterIds);
        return this.getChat(storyId, chatId);
    }

    /**
     * Spec: "Delete Chat". Its Messages and ledger records go with it; its Snapshots stay in
     * the Gallery, their Chat and Message links cleared by ON DELETE SET NULL.
     */
    async deleteChat(storyId: number, chatId: number): Promise<void> {
        const { chat } = await this.load(storyId, chatId);
        // Its outfit pictures (.scratch/dressed-stage/spec.md): the rows go with it, the files here.
        const stageFiles = await this.stageModel.chatFiles(chat.id);
        await this.chatModel.deleteChat(chat.id);
        for (const file of stageFiles) await this.imageStore.remove(file).catch(() => undefined);
        await this.readAloud.sweep();
    }

    /**
     * Dismisses the Chat's pending Roll offer (.scratch/judge-rolls/spec.md): marked on its Message,
     * so it still counts for the gap. With none pending, the Chat as it is.
     */
    async dismissRollOffer(storyId: number, chatId: number): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        const newest = chat.messages.at(-1);
        if (newest?.kind === MessageKind.Ai) await this.chatModel.dismissRollOffer(newest);
        return this.getChat(storyId, chatId);
    }

    /** Spec: "Send flow". */
    @Traced('send')
    async send(
        storyId: number,
        chatId: number,
        text: string,
        stream?: TurnStream,
        nudgeCharacterId?: number | null,
        cue?: string | null,
        /** .scratch/roll/spec.md: throw the dice for what this Message attempts. */
        withRoll = false,
        /** .scratch/judge-rolls/spec.md: the Role's Stat the Roll is made for; one it doesn't have adds nothing. */
        rollStat: string | null = null,
        /** .scratch/your-faces/spec.md: the face the user picked for this Message. */
        face: FaceEmotion | null = null,
    ): Promise<ChatDetail> {
        if (text.trim() === '') throw new EmptyMessageError();
        const { story, chat: loaded } = await this.load(storyId, chatId);
        const nudge = nudgeOf(story, loaded, nudgeCharacterId);
        const chat = await this.requireSendable(story, loaded);

        return this.writingTurn(chat.id, async () => {
            // Stopped while the gate waited: nothing is stored, and the client keeps the text.
            if (stream?.signal.aborted) throw new TurnStoppedError();
            // The Roll is thrown here, once, and kept on the Message: a Retry, an edit or Again reads the same one.
            const roll: Roll | null = withRoll ? { value: this.dice.roll(ROLL_SIDES), target: ROLL_TARGETS[story.difficulty], stat: rollStatOf(story, rollStat) } : null;
            const userMessage = await this.chatModel.addUserMessage(
                chat.id,
                chat.messages.length,
                text,
                wornIdentity(story, chat),
                roll,
                face,
            );
            chat.messages.push(userMessage);
            // The reply before it is settled on its shown version, even if this turn fails.
            await this.chatModel.dropReplyVersions(chat.id);
            await this.writeTurn(story, chat, stream, undefined, nudge, cueOf(cue));
            return this.getChat(storyId, chatId);
        });
    }

    /** Runs the same turn again for a User Message whose turn failed. */
    @Traced('retry')
    async retry(storyId: number, chatId: number, stream?: TurnStream, nudgeCharacterId?: number | null, cue?: string | null): Promise<ChatDetail> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        if (!awaitingReply(loaded)) throw new NoTurnToRetryError();
        const nudge = nudgeOf(story, loaded, nudgeCharacterId);
        const chat = await this.requireSendable(story, loaded);

        return this.writingTurn(chat.id, async () => {
            await this.writeTurn(story, chat, stream, undefined, nudge, cueOf(cue));
            return this.getChat(storyId, chatId);
        });
    }

    /**
     * Spec: "Continue". The same gate as a send, and refused while a User Message awaits its
     * reply (Retry is the way on there). No User Message is stored: the turn is written on
     * from the last AI Message, the Opening included. A failed call stores nothing. (Not
     * named `continue`, beside `send` and `retry`, since that is a reserved word.)
     */
    @Traced('continue')
    async continueChat(storyId: number, chatId: number, stream?: TurnStream, nudgeCharacterId?: number | null, cue?: string | null): Promise<ChatDetail> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        if (awaitingReply(loaded)) throw new AwaitingReplyError();
        const nudge = nudgeOf(story, loaded, nudgeCharacterId);
        const chat = await this.requireSendable(story, loaded);

        return this.writingTurn(chat.id, async () => {
            await this.writeTurn(story, chat, stream, undefined, nudge, cueOf(cue));
            return this.getChat(storyId, chatId);
        });
    }

    /**
     * .scratch/endings/spec.md, "The Epilogue": a turn without a User Message that closes the story,
     * for the Ending the Chat reached or, when it reached none, for an end of the user's own
     * choosing. Under the same gate as a Continue, so the Judge's word on the last reply is in
     * before it is written; refused right after an Epilogue (Again writes that one anew). The
     * reply is an ordinary AI Message marked as the Epilogue: the story can be played on after it.
     */
    @Traced('epilogue')
    async writeEpilogue(storyId: number, chatId: number, stream?: TurnStream): Promise<ChatDetail> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        if (awaitingReply(loaded)) throw new AwaitingReplyError();
        if (newestAiMessage(loaded)?.epilogue) throw new AlreadyEpilogueError();
        const chat = await this.requireSendable(story, loaded);

        return this.writingTurn(chat.id, async () => {
            await this.writeTurn(story, chat, stream, undefined, null, null, true);
            return this.getChat(storyId, chatId);
        });
    }

    /**
     * .scratch/reach-outs/spec.md: one Character messages the user first, when the Chat's
     * "Characters message first" is on and every rule holds at `now`. The scheduler runs it as the
     * Story's Account. Answers the stored Message's id, or null when the Chat is skipped (why, at
     * debug). Every rule is read again inside the turn lock, and the absence is claimed before the
     * call, so no absence ever gets two.
     */
    async reachOut(storyId: number, chatId: number, now: Date): Promise<number | null> {
        const skip = (why: string): null => {
            this.logger.debug(`Chat ${chatId}: no Reach-out: ${why}`);
            return null;
        };
        const setting = await this.reachOutModel.find(chatId);
        if (!setting) return skip('it is off');
        if (inQuietHours(now)) return skip('quiet hours');
        const { story, chat: loaded } = await this.load(storyId, chatId);
        // .scratch/archive-a-chat/spec.md: the setting stays, paused while the Chat is archived.
        if (loaded.archivedAt !== null) return skip('the Chat is archived');
        if (!reachOutCheck(reachOutMessages(loaded), loaded.lastPlayedAt, setting, now).due) return skip('not due');
        if (this.inFlight.has(loaded.id)) return skip('a turn is running');
        if (!playableStatus(story).playable) return skip('the Story is not playable');
        if (await this.textCreditOut()) return skip('text credit is used up');
        try {
            await this.spendCap.assertUnderCap(now);
        } catch {
            return skip('the Monthly cap is reached');
        }
        const settled = await this.settleBackground(loaded);
        if (settled.pending || settled.failed.length > 0) return skip('the newest reply has background calls not done');

        return this.writingTurn(loaded.id, async () => {
            const chat = await this.reload(loaded.id);
            // Archived while the background calls were waited for: still nobody writes.
            if (chat.archivedAt !== null) return skip('the Chat is archived');
            const check = reachOutCheck(reachOutMessages(chat), chat.lastPlayedAt, setting, now);
            if (!check.due) return skip(check.why);
            const state = await this.ledger.state(chat.id);
            if (endingState(story.endings ?? [], state.endingsReached).reached) return skip('the Chat reached an Ending');
            const writer = this.reachOutWriter(story, chat, state);
            if (!writer) return skip('every Character is sitting out');
            if (!(await this.reachOutModel.claim(chat.id, check.userMessageId, now))) return skip('this absence is claimed');
            const { messageId, parts } = await traced('reach_out', chat.id, () => {
                turnTrace().gate();
                return this.writeReachOut(story, chat, state, writer, check.hoursAway);
            });
            const body = reachOutAlertBody(parts);
            if (body) this.pushAlerts.reachOut({ storyId: story.id, chatId: chat.id, body });
            this.logger.log(`Chat ${chat.id}: ${writer.name} reached out after ${check.hoursAway} hours away (Message ${messageId})`);
            return messageId;
        });
    }

    /** Who writes a Reach-out now (.scratch/reach-outs/spec.md, "Who speaks"); null when everyone sits out. */
    private reachOutWriter(story: StoryEntity, chat: ChatEntity, state: LedgerState): { id: number; name: string } | null {
        const towardUser = currentBonds(state.bondChanges).filter((bond) => bond.toCharacterId === null);
        const lastSpoke = (characterId: number): number => {
            for (let i = chat.messages.length - 1; i >= 0; i--) {
                const message = chat.messages[i];
                if (message.kind === MessageKind.Ai && message.parts.some((part) => part.characterId === characterId)) return message.position;
            }
            return -1;
        };
        const speaker = reachOutSpeaker(
            story.characters.map((character) => {
                const bond = towardUser.find((candidate) => candidate.fromCharacterId === character.id);
                return { id: character.id, name: character.name, bondLevels: bond ? bond.levels() : undefined, lastSpokeAt: lastSpoke(character.id) };
            }),
            chat.sittingOutIds(),
        );
        return speaker ? { id: speaker.id, name: speaker.name } : null;
    }

    /**
     * The Reach-out's one call, read and stored: a new AI Message at the end of the Chat, or, for
     * Regenerate, the new Reply version of `replacing`. Never judged or extracted from. Throws the
     * gateway's error, or `UnparseableOutputError` when no line of the writer's came back.
     */
    private async writeReachOut(
        story: StoryEntity,
        chat: ChatEntity,
        state: LedgerState,
        writer: { id: number; name: string },
        hoursAway: number,
        replacing?: MessageEntity,
        stream?: TurnStream,
    ): Promise<{ messageId: number; parts: ReplyPart[] }> {
        const costsFrom = await this.usageModel.lastId();
        const identity = wornIdentity(story, chat);
        const character = story.characters.find((candidate) => candidate.id === writer.id)!;
        const [entries, thoughts] = await Promise.all([this.ledger.diaryEntriesOf(chat.id), this.chatModel.findThoughts(chat.messages.map((message) => message.id))]);
        const positionOf = new Map(chat.messages.map((message) => [message.id, message.position]));
        const thought = thoughts
            .filter((candidate) => candidate.characterId === writer.id)
            .sort((a, b) => (positionOf.get(a.messageId) ?? 0) - (positionOf.get(b.messageId) ?? 0))
            .at(-1);
        const details = currentDetails(state.detailChanges);
        const scene = story.scenes.find((candidate) => candidate.id === chat.currentSceneId) ?? null;
        const bond = currentBonds(state.bondChanges).find((candidate) => candidate.fromCharacterId === writer.id && candidate.toCharacterId === null);
        const nowNote = castNowNotes(currentNowNotes(state.detailChanges), story.characters).find((note) => note.characterId === writer.id)?.note ?? null;
        const prompt = buildReachOutPrompt({
            character: { name: character.name, personality: character.personality, voice: character.voice, background: character.background },
            identityName: identity.name,
            identityDescription: identity.description,
            setting: story.setting,
            scene: scene ? { name: scene.name, situation: scene.situation } : null,
            timeOfDay: chat.timeOfDay,
            place: details.place,
            nowNote: nowNote ? renderUser(nowNote, identity.name) : null,
            bond: bond ? { label: renderUser(bond.label, identity.name), description: renderUser(bond.description, identity.name), levels: bond.levels() } : null,
            innerLife: promptDiaries(story, chat, entries).find((line) => line.characterName === character.name)?.text ?? null,
            thought: thought?.text ?? null,
            storySoFar: chat.storySoFar ? renderUser(chat.storySoFar, identity.name) : null,
            story: promptHistory(chat.messages, story.characters, identity.name).map((message) => (message.role === 'user' ? `${identity.name}: ${message.text}` : message.text)),
            hoursAway,
            hardLimits: await this.hardLimitsFor(story),
        });
        stream?.onStart();
        const result = await turnTrace().time('write', () =>
            this.gateway.completeText({
                kind: 'reach_out',
                messages: prompt.messages,
                maxTokens: prompt.maxTokens,
                servedFor: { storyId: story.id, chatId: chat.id },
            }),
        );
        turnTrace().servedBy(result);
        const parts = readReachOut(result.text, writer, story.characters, identity.name, chat.sittingOutIds());
        if (!parts) throw new UnparseableOutputError(`The Reach-out held no line of ${writer.name}'s.`);
        if (stream?.signal.aborted) throw new TurnStoppedError();
        let messageId: number;
        if (replacing) {
            await this.chatModel.replaceReply(replacing, result.model, parts, MAX_REPLY_VERSIONS);
            messageId = replacing.id;
        } else {
            messageId = (await this.chatModel.addAiMessage(chat.id, chat.messages.length, result.model, parts, null, null, null, false, true)).id;
            // A Message after the one with versions settles it on its shown version, as a turn's does.
            await this.chatModel.dropReplyVersions(chat.id);
        }
        await this.usageModel.claimForReply(chat.id, costsFrom, messageId);
        turnTrace().wrote(messageId);
        turnTrace().at('stored');
        if (stream) turnTrace().at('shown');
        stream?.onParts(parts);
        return { messageId, parts };
    }

    /**
     * Regenerate of a Reach-out (.scratch/reach-outs/spec.md): the same Character writes one again,
     * as the Message's new Reply version; another when they are gone or sitting out. No alert.
     */
    private async rewriteReachOut(story: StoryEntity, chat: ChatEntity, replacing: MessageEntity, stream?: TurnStream): Promise<void> {
        await this.unarchiveToPlay(chat);
        const state = await this.ledger.state(chat.id);
        const wrote = replacing.parts.find((part) => part.characterId !== null)?.characterId ?? null;
        const same = story.characters.find((character) => character.id === wrote && !chat.sittingOutIds().includes(character.id));
        const writer = same ? { id: same.id, name: same.name } : this.reachOutWriter(story, chat, state);
        if (!writer) throw new UnparseableOutputError('Every Character is sitting out, so nobody can reach out.');
        const before = chat.messages.at(-1);
        const hoursAway = before ? Math.max(0, Math.floor((replacing.createdAt.getTime() - before.createdAt.getTime()) / 3_600_000)) : 0;
        await this.writeReachOut(story, chat, state, writer, hoursAway, replacing, stream);
    }

    /**
     * .scratch/endings/spec.md, "An Ending the Judge suggests": the user says the story has not
     * ended. The suggested Ending goes, and the Judge suggests no more in this Chat until a Reset;
     * "End the story" still ends it. Only a suggested Ending can be waved away: the author's stands.
     */
    async dismissEnding(storyId: number, chatId: number): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        if (this.inFlight.has(chat.id)) throw new TurnInProgressError();
        if (!(await this.ledger.dismissSuggestedEnding(chat.id))) throw new NoSuggestedEndingError();
        return this.getChat(storyId, chatId);
    }

    /**
     * .scratch/ai-events/spec.md: starts the Sudden event the story proposes now. Its start step goes
     * against the reply that proposed it, so the next reply finds it under way, as an authored event
     * after its trigger. Refused unless it is the proposal the Chat shows.
     */
    async acceptEventProposal(storyId: number, chatId: number, eventId: number): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        return this.writingTurn(chat.id, async () => {
            // Read again under the lock: a turn may have finished since, and the proposal lapsed with it.
            const { story, chat: now } = await this.load(storyId, chatId);
            const shown = await this.shownEventProposal(story, now);
            if (shown?.id !== eventId || !(await this.ledger.acceptEventProposal(chat.id, eventId, { gauge: GAUGE_RULES[shown.direction].start }))) {
                throw new NoEventProposalError();
            }
            return this.getChat(storyId, chatId);
        });
    }

    /** .scratch/ai-events/spec.md: declines the proposal the Chat shows; it never shows again. */
    async declineEventProposal(storyId: number, chatId: number, eventId: number): Promise<ChatDetail> {
        const { chat } = await this.load(storyId, chatId);
        return this.writingTurn(chat.id, async () => {
            // Read again under the lock: a turn may have finished since, and the proposal lapsed with it.
            const { story, chat: now } = await this.load(storyId, chatId);
            const shown = await this.shownEventProposal(story, now);
            if (shown?.id !== eventId || !(await this.ledger.declineEventProposal(chat.id, eventId))) throw new NoEventProposalError();
            return this.getChat(storyId, chatId);
        });
    }

    /** The proposal the Chat shows now, read as the Chat screen reads it. */
    private async shownEventProposal(story: StoryEntity, chat: ChatEntity): Promise<{ id: number; direction: GaugeDirection } | null> {
        if (!story.aiEvents) return null;
        const [chatEvents, steps] = await Promise.all([this.ledger.chatSuddenEventsOf(chat.id), this.ledger.suddenEventStepsOf(chat.id)]);
        const events = chatEventState(story.suddenEvents ?? [], chatEvents, steps);
        return shownProposal(chatEvents, events.active !== null, newestAiMessage(chat)?.id ?? null);
    }

    /**
     * Spec: "Retry re-runs only the failed call." Allowed on the latest judged AI Message
     * when its judge failed; it runs to the end before answering with the dashboard. It holds
     * the Chat's turn lock meanwhile, so a send, an edit, a reset or a Branch is refused.
     */
    async retryJudge(storyId: number, chatId: number, messageId: number): Promise<ChatDashboard> {
        const { story, chat } = await this.load(storyId, chatId);
        const message = chat.messages.find((candidate) => candidate.id === messageId);
        if (!message) throw new MessageNotFoundError();
        if (message.judgeStatus !== BackgroundStatus.Failed || latestJudged(chat)?.id !== message.id) {
            throw new NoFailedJudgeError();
        }
        // Under the turn lock, as a turn is, so a Branch never copies half of what it writes.
        return this.writingTurn(chat.id, async () => {
            await this.chatModel.setJudgeStatus(message.id, BackgroundStatus.Pending);
            // A press runs once: its answer comes at once, with no automatic retry.
            await this.judge.run(story, chat.id, message.id, false);
            return this.dashboard(storyId, chatId);
        });
    }

    /** The same for Memory extraction: a failed extraction on the latest extracted AI Message. */
    async retryExtraction(storyId: number, chatId: number, messageId: number): Promise<ChatDashboard> {
        const { story, chat } = await this.load(storyId, chatId);
        const message = chat.messages.find((candidate) => candidate.id === messageId);
        if (!message) throw new MessageNotFoundError();
        if (message.memoryStatus !== BackgroundStatus.Failed || latestExtracted(chat)?.id !== message.id) {
            throw new NoFailedExtractionError();
        }
        return this.writingTurn(chat.id, async () => {
            await this.chatModel.setMemoryStatus(message.id, BackgroundStatus.Pending);
            await this.extraction.run(story, chat.id, message.id, false);
            return this.dashboard(storyId, chatId);
        });
    }

    /**
     * Spec: "Documents in play": the passages the newest AI Message's search sent, or that it
     * failed. No model call: opening the drawer never spends.
     */
    async documentsInPlay(storyId: number, chatId: number): Promise<DocumentsInPlay> {
        const { story, chat } = await this.load(storyId, chatId);
        return this.documentSearch.inPlay(story, newestAiMessage(chat)?.documentPassages ?? null);
    }

    /**
     * Spec: "Lore in play": the entries a turn would send now with no new user message, as a
     * Continue would, for the Memory drawer.
     */
    async loreInPlay(storyId: number, chatId: number): Promise<LoreInPlay> {
        const { story, chat } = await this.load(storyId, chatId);
        return loreInPlayOf(selectLoreAt(promptLore(story), promptHistory(chat.messages, story.characters, wornIdentity(story, chat).name)));
    }

    /** Spec: "Dashboard (read-only)". */
    async dashboard(storyId: number, chatId: number): Promise<ChatDashboard> {
        const { story, chat } = await this.load(storyId, chatId);
        const state = await this.ledger.state(chat.id);
        const identity = wornIdentity(story, chat);
        // Bonds toward the user are the user's whichever identity is worn: they show under the worn name.
        const nameOf = (characterId: number | null): string =>
            characterId === null
                ? identity.name
                : (story.characters.find((c) => c.id === characterId)?.name ?? 'a removed Character');

        const positions = new Map(chat.messages.map((message) => [message.id, message.position]));
        const characters: DashboardCharacter[] = story.characters.map((character) => ({
            id: character.id,
            name: character.name,
            bonds: currentBonds(state.bondChanges)
                .filter((bond) => bond.fromCharacterId === character.id)
                .map((bond) => {
                    const changes = state.bondChanges.filter(
                        (change) => change.fromCharacterId === bond.fromCharacterId && change.toCharacterId === bond.toCharacterId,
                    );
                    return {
                        toward: { characterId: bond.toCharacterId, name: nameOf(bond.toCharacterId) },
                        label: bond.label,
                        description: bond.description,
                        levels: bond.levels(),
                        history: changes.map((change) => change.toResponse()).reverse(),
                        trend: changes.map((change) => ({
                            id: change.id,
                            messageId: change.messageId,
                            position: change.messageId === null ? null : (positions.get(change.messageId) ?? null),
                            levels: change.levels(),
                            labelChanged: change.messageId !== null && (change.beforeLabel === null || change.beforeLabel !== change.label),
                        })),
                    };
                }),
            // Story order: by the causing Message's place in the Chat, then as recorded.
            arcChanges: state.arcSteps
                .filter((step) => step.characterId === character.id)
                .map((step) => ({ step, position: positions.get(step.messageId) ?? 0 }))
                .sort((a, b) => a.position - b.position || a.step.id - b.step.id)
                .map(({ step }) => ({ messageId: step.messageId, cause: step.event, createdAt: step.createdAt.toISOString() })),
        }));

        const scene = story.scenes.find((candidate) => candidate.id === chat.currentSceneId);
        const advance = state.sceneAdvances[state.sceneAdvances.length - 1];
        const background: DashboardBackground[] = chat.messages
            .filter((message) => message.kind === MessageKind.Ai && message.judgeStatus !== null)
            .slice(-DASHBOARD_BACKGROUND_MESSAGES)
            .reverse()
            .map((message) => ({
                messageId: message.id,
                position: message.position,
                judge: { status: message.judgeStatus!, error: message.judgeError },
                memory: message.memoryStatus === null ? null : { status: message.memoryStatus, error: message.memoryError },
            }));

        return {
            chatId: chat.id,
            storyId: story.id,
            title: chat.title,
            identityName: identity.name,
            characters,
            scene: {
                current: scene ? { id: scene.id, name: scene.name } : null,
                advance: advance ? advance.toResponse() : null,
            },
            background,
            lastPosition: Math.max(0, ...chat.messages.map((message) => message.position)),
        };
    }

    /**
     * Spec: "Suggested replies". Three things the user might write next, from the turn's
     * layers and the whole history, written as the worn identity. Nothing is stored.
     * Refused while a turn is in flight or text credit is out. Unlike a send it never waits
     * for, or is blocked by, the previous reply's background calls: a slightly stale state is
     * fine for a suggestion.
     */
    async suggestReplies(storyId: number, chatId: number): Promise<SuggestedReply[]> {
        const { story, chat } = await this.load(storyId, chatId);
        if (this.inFlight.has(chat.id)) throw new TurnInProgressError();
        if (await this.textCreditOut()) throw new OutOfCreditError('text');
        const layers = await this.promptLayersFor(story, chat);
        const history = promptHistory(chat.messages, story.characters, wornIdentity(story, chat).name);
        // The point after the newest Message, as Lore in play reads it.
        const chosen = chosenLore(selectLoreAt(layers.lore ?? [], history));
        // The passages the last turn found, still existing ones only, with no search call (.scratch/documents/spec.md).
        const documentPassages = await this.documentSearch.recorded(story.id, newestAiMessage(chat)?.documentPassages ?? null);
        return this.suggestedReplies.suggest({ ...layers, chosenLore: chosen, documentPassages, history, tokenBudget: await this.promptBudget() }, { storyId: story.id, chatId: chat.id });
    }

    /**
     * .scratch/write-for-me/spec.md: the user's next Message, written as the worn identity from
     * the composer's draft (or from nothing), with the same layers, Lore and Document passages
     * Suggested replies read. Nothing is stored and no background call starts. Gated as
     * Suggested replies are: refused while a turn is in flight or text credit is out, and never
     * waiting for the previous reply's background calls.
     */
    async writeForMe(storyId: number, chatId: number, draft: string): Promise<string> {
        const { story, chat } = await this.load(storyId, chatId);
        if (this.inFlight.has(chat.id)) throw new TurnInProgressError();
        if (await this.textCreditOut()) throw new OutOfCreditError('text');
        const layers = await this.promptLayersFor(story, chat);
        const history = promptHistory(chat.messages, story.characters, wornIdentity(story, chat).name);
        // The point after the newest Message, through the one Lore selection turns use.
        const chosen = chosenLore(selectLoreAt(layers.lore ?? [], history));
        // The passages the last turn found, still existing ones only, with no search call.
        const documentPassages = await this.documentSearch.recorded(story.id, newestAiMessage(chat)?.documentPassages ?? null);
        return this.writeForMeWriter.write(
            { ...layers, chosenLore: chosen, documentPassages, history, draft, tokenBudget: await this.promptBudget() },
            { storyId: story.id, chatId: chat.id },
        );
    }

    /**
     * .scratch/write-for-me/spec.md, "Thai reading": a Thai translation of one Message's stored
     * text, made once and kept. Answered from what is stored when this text has a reading;
     * otherwise refused with text credit out, before any call. It takes no turn lock: a reading
     * of a text that changes meanwhile is kept under the old fingerprint and just never shows.
     */
    async thaiReading(storyId: number, chatId: number, messageId: number): Promise<{ messageId: number; text: string }> {
        const { story, chat } = await this.load(storyId, chatId);
        const message = chat.messages.find((candidate) => candidate.id === messageId);
        if (!message) throw new MessageNotFoundError();
        const source = thaiReadingSource(message.toResponse());
        const fingerprint = sourceFingerprint(source);
        // Already read: no call, so a double tap costs once, and no credit is needed.
        const stored = await this.chatModel.findThaiReading(message.id, fingerprint);
        if (stored) return { messageId: message.id, text: stored.text };
        if (await this.textCreditOut()) throw new OutOfCreditError('text');
        const names = [...story.characters.map((character) => character.name), wornIdentity(story, chat).name, message.identityName ?? ''];
        const text = await this.thaiReadings.make(message.id, source, fingerprint, names, { storyId: story.id, chatId: chat.id });
        return { messageId: message.id, text };
    }

    /** .scratch/diary/spec.md: every Diary entry of the Chat, newest first. A removed Character's went with them. */
    async diary(storyId: number, chatId: number): Promise<DiaryEntryResponse[]> {
        const { chat } = await this.load(storyId, chatId);
        const entries = await this.ledger.diaryEntriesOf(chat.id);
        return entries.reverse().map((entry) => entry.toResponse());
    }

    /**
     * .scratch/diary/spec.md: a Character's Diary entry about the story since their last one, up to
     * the Chat's newest AI Message, written by the play model and kept against that Message.
     * Refused, before any call, when they already wrote one there, while a turn is in flight or
     * with text credit out. It holds the turn lock while it is written, so the Message it tells of
     * can't be rewound or written again under it. It waits for the entries the Characters may be
     * writing by themselves after the last reply, and so for that reply's Judge and Memory
     * extraction: the one asked for then reads what they left, or has nothing new.
     */
    async writeDiaryEntry(storyId: number, chatId: number, characterId: number): Promise<DiaryEntryResponse> {
        const { story, chat: loaded } = await this.load(storyId, chatId);
        const character = story.characters.find((candidate) => candidate.id === characterId);
        if (!character) throw new CharacterNotFoundError();
        if (this.inFlight.has(loaded.id)) throw new TurnInProgressError();
        if (await this.textCreditOut()) throw new OutOfCreditError('text');
        // Entries being written by themselves go first: the one asked for may then have nothing new.
        while (this.diaryRuns.has(loaded.id)) await this.diaryRuns.get(loaded.id);

        return this.writingTurn(loaded.id, async () => {
            // Read again inside the lock: a turn that ended meanwhile may have added or taken Messages.
            const chat = await this.reload(loaded.id);
            const at = newestAiMessage(chat);
            if (!at) throw new MessageNotFoundError();
            const entries = await this.ledger.diaryEntriesOf(chat.id);
            const previous = entries.filter((entry) => entry.characterId === character.id).at(-1) ?? null;
            if (previous?.messageId === at.id) throw new NothingNewForDiaryError(character.name);
            const entry = await this.composeDiaryEntry(story, chat, character, at, entries);
            if (!entry) throw new Error('The Diary entry was not kept');
            return entry.toResponse();
        });
    }

    /** Writes and keeps a Character's entry at `at`, about the story since their last one in `entries`. */
    private async composeDiaryEntry(
        story: StoryEntity,
        chat: ChatEntity,
        character: StoryEntity['characters'][number],
        at: ChatEntity['messages'][number],
        entries: DiaryEntryEntity[],
        /** Written by themselves at the reply, so its cost is the reply's (.scratch/cost-view/spec.md); not one the user asked for. */
        byThemselves = false,
    ): Promise<DiaryEntryEntity | null> {
        {
            const [state, held, memories] = await Promise.all([
                this.ledger.state(chat.id),
                this.beliefModel.findByChat(chat.id),
                this.memoryModel.findByChatWithoutVectors(chat.id),
            ]);
            const previous = entries.filter((entry) => entry.characterId === character.id).at(-1) ?? null;
            const previousPosition = previous === null ? null : (chat.messages.find((message) => message.id === previous.messageId)?.position ?? null);
            const identity = wornIdentity(story, chat);
            const nameOf = (id: number | null): string | null =>
                id === null ? identity.name : (story.characters.find((candidate) => candidate.id === id)?.name ?? null);
            // At an Epilogue the Chat's Time and Place are where the story stood before it, not where the Epilogue ends.
            const moment = at.epilogue ? DIARY_AFTER_THE_ENDING : diaryMoment(chat.timeOfDay, currentDetails(state.detailChanges).place);
            const { text, innerLife } = await this.diaryWriter.write(
                {
                    character: { name: character.name, personality: character.personality, voice: character.voice, background: character.background },
                    identityName: identity.name,
                    identityDescription: identity.description,
                    setting: story.setting,
                    arcSteps: state.arcSteps.filter((step) => step.characterId === character.id).map((step) => step.step),
                    bonds: currentBonds(state.bondChanges).flatMap((bond) => {
                        const towardName = nameOf(bond.toCharacterId);
                        if (bond.fromCharacterId !== character.id || towardName === null) return [];
                        return [{ towardName, label: bond.label, description: bond.description, levels: bond.levels() }];
                    }),
                    beliefs: held.filter((belief) => belief.active && belief.characterId === character.id).map((belief) => renderUser(belief.text, identity.name)),
                    // Only what they know: a Memory is the Characters' in its Known by.
                    memories: memories
                        .filter((memory) => !memory.archived && memory.knownByIds().includes(character.id))
                        .map((memory) => renderUser(memory.text, identity.name)),
                    previousEntry: previous?.text ?? null,
                    story: storySince(chat.messages, previousPosition, at.position).map((message) => ({
                        position: message.position,
                        text:
                            message.kind === MessageKind.User
                                ? `${message.identityName ?? identity.name}: ${(message.text ?? '').trim()}`
                                : thaiReadingSource(message.toResponse()),
                        epilogue: message.kind === MessageKind.Ai && message.epilogue,
                    })),
                    moment,
                },
                { storyId: story.id, chatId: chat.id, ...(byThemselves ? { messageId: at.id } : {}) },
            );
            return this.ledger.addDiaryEntry(
                { chatId: chat.id, characterId: character.id, messageId: at.id, moment, text, innerLife },
                byThemselves ? { revision: at.stateRevision ?? 0, position: at.position } : undefined,
            );
        }
    }

    /** Deletes one Diary entry; the Character may then write about that moment again. */
    async deleteDiaryEntry(storyId: number, chatId: number, entryId: number): Promise<void> {
        const { chat } = await this.load(storyId, chatId);
        if (!(await this.ledger.deleteDiaryEntry(chat.id, entryId))) throw new DiaryEntryNotFoundError();
    }

    /**
     * .scratch/dictation/spec.md, "API": one recording turned into text for the composer. Every
     * check runs before the paid call. It takes no turn lock and stores nothing: the Chat is read
     * only to check it exists and to tag the usage, and the audio lives in memory for this call.
     */
    async dictate(
        storyId: number,
        chatId: number,
        recording: { bytes: Buffer; language: DictationLanguage; durationMs: number },
    ): Promise<{ text: string }> {
        const { story, chat } = await this.load(storyId, chatId);
        const mimeType = checkRecording(recording.bytes, recording.durationMs);
        if ((await this.creditOut()).image) throw new OutOfCreditError('image');
        const { text } = await this.gateway.transcribe({
            kind: 'dictation',
            audio: { bytes: recording.bytes, mimeType },
            language: recording.language,
            durationSeconds: recording.durationMs / 1000,
            servedFor: { storyId: story.id, chatId: chat.id },
        });
        return { text: text.trim() };
    }

    /**
     * One play-model call for the Chat's next turn. When the last Message is a User Message
     * it is that Message's turn; when it is an AI Message it is a Continue turn, written on
     * from the whole history with the continue instruction in place of user text (spec:
     * "Continue", and Regenerate's step 4). Throws the gateway's typed error on failure, with
     * nothing stored. On success both background calls start against the new AI Message.
     * With a `stream`, the reply is streamed to it as it is written; a stopped stream throws
     * `TurnStoppedError` with nothing stored.
     */
    private async writeTurn(
        story: StoryEntity,
        chat: ChatEntity,
        stream?: TurnStream,
        replacing?: MessageEntity,
        nudge: string | null = null,
        cue: string | null = null,
        epilogue = false,
        /** A step of Watch (.scratch/watch-mode/spec.md): the watch instruction, and no reply alert. */
        watch = false,
    ): Promise<void> {
        const trace = turnTrace();
        await this.unarchiveToPlay(chat);
        // An Epilogue written again (Regenerate) is written as one again.
        const asEpilogue = epilogue || replacing?.epilogue === true;
        const userText = exchangeUserText(chat.messages, chat.messages.length);
        const identity: WornIdentity = wornIdentity(story, chat);
        const history: PromptHistoryMessage[] = (userText !== null ? chat.messages.slice(0, -1) : chat.messages)
            .map((message) => ({
                role: message.kind === MessageKind.User ? 'user' : 'assistant',
                text:
                    message.kind === MessageKind.User
                        ? (message.text ?? '')
                        : // Spoken words only in speech lines, so the model is not taught to put stage directions there; a speech line
                          // written without its `@`, or as a quoted paragraph, reaches it as an `@Name:` line (.scratch/reply-shapes/spec.md).
                          historyPartsText(
                              message.parts.map((part) => part.toResponse()),
                              story.characters,
                              identity.name,
                          ),
                // Quiet state the Judge kept at the AI Message; Natural Stories have none.
                ...(message.kind === MessageKind.Ai && message.aloneWish ? { alone: message.aloneWish } : {}),
                ...(message.kind === MessageKind.Ai && message.presentCharacterIds
                    ? {
                          present: message.presentCharacterIds.flatMap((id) => {
                              const character = story.characters.find((candidate) => candidate.id === id);
                              return character ? [character.name] : [];
                          }),
                      }
                    : {}),
            }));
        const sittingOut = sittingOutOf(story, chat);
        // Reads only, read together; no model call starts before they are all in.
        const [costsFrom, hardLimits, state, memories, held, entries, meanwhileRows] = await trace.time('reads', () => Promise.all([
            // The calls this turn makes before its Message exists go to it once stored (.scratch/cost-view/spec.md).
            this.usageModel.lastId(),
            // The Hard limits as the turn starts (.scratch/hard-limits/spec.md): a text saved while it is written applies from the next turn.
            this.hardLimitsFor(story),
            this.ledger.state(chat.id),
            this.memoryModel.findByChat(chat.id),
            this.beliefModel.findByChat(chat.id),
            this.ledger.diaryEntriesOf(chat.id),
            this.ledger.meanwhilesOf(chat.id),
        ]));
        const beliefs = choiceBeliefs(story, held);
        // Each Character in the moment thinks first, from only what they know (.scratch/character-minds/spec.md). Never on an Epilogue.
        // And, beside them, a note of what still holds right now (.scratch/characters-think-first/spec.md, "Scene note"), under the same setting.
        const thinking = !asEpilogue && chat.characterThoughts;
        // Before the prompt is built (.scratch/documents/spec.md): out of text credit fails the turn here, with nothing stored.
        // One search for Documents and Memory (.scratch/memory-by-meaning/spec.md: "The query"). The Thoughts and the Scene note
        // read nothing it finds, so they run beside it, not after it. A failed search is thrown only once the Thoughts and the
        // Scene note are in (or timed out), so their costs are not counted to the next turn's Message.
        const [searched, thoughtsSettled, sceneNoteSettled] = await Promise.allSettled([
            trace.time('search', () => this.documentSearch.embedQuery(story, chat.id, documentQuery(history, userText), memories.some((memory) => memory.embedding !== null))),
            thinking ? trace.time('thoughts', () => this.thinkFirst(story, chat, { identity, state, memories, held, entries, history, userText, nudge, sittingOut })) : [],
            thinking ? trace.time('note', () => this.noteScene(story, chat, { identity, state, history, userText })) : null,
        ]);
        if (searched.status === 'rejected') throw searched.reason;
        if (thoughtsSettled.status === 'rejected') throw thoughtsSettled.reason;
        if (sceneNoteSettled.status === 'rejected') throw sceneNoteSettled.reason;
        const search = searched.value;
        const thoughts = thoughtsSettled.value;
        const sceneNote = sceneNoteSettled.value;
        const documents = await this.documentSearch.forTurn(story, chat.id, search);
        const query: ContextQueryVector | null = search.status === 'found' ? { vector: search.vector, model: search.model } : null;
        const choice = chooseForChat({
            story,
            memories,
            beliefs,
            present: presentForMemory(story, chat, userText !== null ? chat.messages.length - 1 : chat.messages.length, userText),
            identityName: identity.name,
            query,
            chat,
        });
        if (query) this.logger.debug(memorySearchLogLine(story.id, chat.id, choice));
        const memoryRecord: TurnMemoryRecord = { used: memoriesUsedOf(choice), query };
        // What a Character pressed the user for in the newest reply, told once; only a turn with a Message of the user's reads it.
        const pressingRead = userText === null ? [] : pressingOf(state.detailChanges, newestAiMessage(chat)?.id ?? null, story.characters);
        // The play model's budget: less than TURN_PROMPT_TOKEN_BUDGET for one that reads less (.scratch/kyrune-provider/spec.md).
        const tokenBudget = await this.promptBudget();
        const details = await this.detailsWithPlace(story, chat, state);
        const prompt = buildTurnPrompt({
            story,
            identity,
            scene: promptScene(story, chat, state, identity.name),
            ...promptLayers(story, state),
            ...promptMemoryLayer(choice, choiceMemories(story, memories), beliefs),
            diaries: promptDiaries(story, chat, entries),
            storySoFar: promptStorySoFar(chat),
            timeOfDay: chat.timeOfDay,
            details,
            // The facts, and the slips of the newest reply before this one (.scratch/story-quality/spec.md).
            facts: promptFacts(state.detailChanges, newestAiMessage(chat)?.id ?? null),
            // And what a Character pressed the user for in that reply, told once (.scratch/reply-repair/spec.md).
            pressing: pressingRead,
            // Who holds what (.scratch/story-items/spec.md), after the facts.
            items: currentItems(state.detailChanges),
            // The people the story has named (.scratch/people-met/spec.md), after the Items.
            people: currentPeople(state.detailChanges),
            // The promises, plans and unanswered questions the story has left open (.scratch/open-threads/spec.md), after the people met.
            loose: currentLooseEnds(state.detailChanges),
            // How each person is now in body or senses (.scratch/scene-state/spec.md), after the Items.
            conditions: conditionsFor(story, state, identity.name),
            // What each Character may now tell, and what they have told (.scratch/secret-reveals/spec.md).
            secrets: promptSecrets(story, chat, state),
            lore: promptLore(story),
            // The one selection, once per turn, at the reply's point: the user's new Message is before it.
            chosenLore: chosenLore(selectLoreAt(promptLore(story), promptHistory(chat.messages, story.characters, identity.name))),
            documentPassages: documents.passages,
            hasDocuments: documents.hasDocuments,
            authorsNote: chat.authorsNote,
            hardLimits,
            history,
            userText,
            present: inLatestExchange(story, chat, userText),
            sittingOut: sittingOut.map((character) => character.name),
            nudge,
            cue,
            // The event as this reply finds it: `chat.messages` holds everything before the reply.
            suddenEvent: promptSuddenEvent(chatEventState(story.suddenEvents ?? [], state.chatSuddenEvents, state.suddenEventSteps), newestAiMessage(chat)?.id ?? null),
            roll: userText !== null ? rollOf(chat.messages[chat.messages.length - 1]) : null,
            // The face the user picked (.scratch/your-faces/spec.md); never one the Judge only guessed.
            face: userText !== null ? pickedFaceOf(chat.messages[chat.messages.length - 1]) : null,
            epilogue: asEpilogue ? promptEpilogue(endingState(story.endings ?? [], state.endingsReached)) : null,
            thoughts: thoughts.map((thought) => ({ characterName: thought.name, text: thought.text })),
            sceneNote,
            // What Characters away from the moment did lately (.scratch/meanwhile/spec.md): not on an Epilogue.
            meanwhiles: asEpilogue ? [] : promptMeanwhiles(story, chat, meanwhileRows, userText),
            watch,
            tokenBudget,
        });
        if (prompt.trimmed > 0) {
            this.logger.log(`Chat ${chat.id}: left out the ${prompt.trimmed} oldest Messages to fit the prompt budget`);
        }
        if (prompt.memoriesLeftOut > 0) {
            this.logger.warn(`Chat ${chat.id}: left out ${prompt.memoriesLeftOut} unlocked Memories, the least relevant, to keep the Memory layer under its cap`);
        }

        const request: TextCompletionRequest = {
            kind: 'turn',
            messages: prompt.messages,
            maxTokens: prompt.maxTokens,
            stop: prompt.stop,
            servedFor: { storyId: story.id, chatId: chat.id },
        };
        // Quoted paragraphs are read below, as Speech-line repair, once the echo of the user's message is out: logged and counted there.
        const options: ParseOptions = { sittingOut: sittingOut.map((character) => character.id), quotedParagraphs: false };
        // The Reply check (.scratch/characters-think-first/spec.md): with it on, nothing of the reply shows until it is checked.
        const checking = chat.checkReplies && !asEpilogue;
        const draft = await trace.time('write', () =>
            stream ? this.streamReply(request, story.characters, identity.name, options, stream, checking) : this.gateway.completeText(request),
        );
        trace.servedBy(draft);
        // Line repair (.scratch/natural-speech/line-repair.md): a speech line with the repeated-sentence habit is said again, alone.
        const repair = (text: string) => {
            const read = this.readReply(story, identity.name, options, userText, text);
            const spoken = trace.time('repair', () => this.repairSpeech(story, chat.id, read.mended.parts));
            // Left behind when the turn is stopped or the draft written again; whoever awaits it still sees it fail.
            spoken.catch(() => undefined);
            return { ...read, spoken };
        };
        // The draft's lines are repaired beside the Reply check, not after it (.scratch/speed/issues/04-checked-then-streamed.md): most
        // drafts are kept, and their lines are then ready. A reply written again is repaired anew, and the draft's repair is dropped.
        const drafted = repair(draft.text);
        const known: KnownWords = {
            // With what else the author and the user gave the Narrator to write from; a Place's name only when it is the Story's own.
            story: () => [storyWords(story), identity.name, identity.description, chat.authorsNote, ...(details.placeLooks ? [details.place, details.placeLooks] : []), ...documents.passages.map((passage) => passage.text)].join('\n'),
            replies: history.filter((message) => message.role === 'assistant').map((message) => message.text),
            said: [userText, cue].join('\n'),
        };
        const result = checking ? await this.checkAndRewrite(story, chat, { identity, state, history, userText, sittingOut, known }, request, draft, stream?.signal) : draft;
        const { reply, unechoed, mended, spoken: repairing } = result === draft ? drafted : repair(result.text);

        for (const name of reply.unknownSpeakers) {
            this.logger.warn(`Chat ${chat.id}: unknown speaker "${name}" in the reply; kept by name with no Character link`);
        }
        for (const name of reply.droppedSpeakers) {
            this.logger.warn(`Chat ${chat.id}: the reply wrote lines for ${name}, who is sitting out; dropped`);
        }
        if (reply.cutAtUserLine) {
            this.logger.warn(`Chat ${chat.id}: the reply wrote a line as ${identity.name}; cut off there`);
        }

        if (unechoed.echoed) this.logger.warn(`Chat ${chat.id}: the reply opened with the user's own message; dropped that`);
        if (mended.considered) {
            // Before and after, so a repair on live can be judged later; one left alone says so.
            this.logger.log(
                mended.moved > 0
                    ? `Chat ${chat.id}: Speech-line repair kept ${JSON.stringify({ moved: mended.moved, written: partsToText(unechoed.parts), kept: partsToText(mended.parts) })}`
                    : `Chat ${chat.id}: Speech-line repair left the reply as written (no quotation could be given to a Character)`,
            );
        }
        const spoken = await repairing;
        for (const line of spoken.log) this.logger.log(line);
        const parts: ReplyPart[] = spoken.parts;
        // What was done to this reply, counted for the Usage page once it has a Message (.scratch/reply-repair/spec.md, "6. Repair counts").
        const repairs: RepairOutcome[] = [
            ...(mended.considered ? [{ kind: RepairKind.SpeechLines, made: mended.moved > 0 }] : []),
            ...spoken.outcomes,
            ...pressingRead.map(() => ({ kind: RepairKind.PressingNote, made: true })),
        ];
        // A Stop that came while the reply was parsed or repaired still stores nothing.
        if (stream?.signal.aborted) throw new TurnStoppedError();
        let aiMessageId: number;
        if (replacing) {
            // What the replaced reply came to, in counts: the reply itself is dropped when the next Message is sent, and it is
            // the best evidence there is of a bad reply (.scratch/reply-repair/spec.md, "5. The play-signals report"). Worked
            // out before the reply is put away, and against the play model's own replies before it, as the report reads the kept ones.
            const playReply = (message: MessageEntity) => message.kind === MessageKind.Ai && message.model !== AUTHOR_MODEL && !message.reachOut && !message.epilogue;
            const replaced = replacing.epilogue
                ? null
                : replyCounts(
                      replacing.parts.map((part) => part.toResponse()),
                      chat.messages.filter((message) => playReply(message) && message.position < replacing.position).slice(-REPLIES_BEFORE).map((message) => replyText(message.parts.map((part) => part.toResponse()))),
                      [identity.name, ...story.characters.map((character) => character.name)],
                  );
            // Regenerate: the new reply is the Message's last Reply version.
            await this.chatModel.replaceReply(replacing, result.model, parts, MAX_REPLY_VERSIONS, documents.record, memoryRecord);
            // Only once it is replaced, and never at the turn's cost: a count that cannot be written is logged and let go.
            if (replaced) {
                await this.replyRecords
                    .recordReplaced({ userId: story.userId, chatId: chat.id, messageId: replacing.id, model: replacing.model ?? result.model, writtenAt: replacing.createdAt }, replaced)
                    .catch((error) => this.logger.warn(`Chat ${chat.id}: the replaced reply's counts were not recorded: ${String(error)}`));
            }
            aiMessageId = replacing.id;
        } else {
            aiMessageId = (
                await this.chatModel.addAiMessage(chat.id, chat.messages.length, result.model, parts, BackgroundStatus.Pending, documents.record, memoryRecord, asEpilogue)
            ).id;
            // A Message after the one with versions settles it on its shown version.
            await this.chatModel.dropReplyVersions(chat.id);
        }
        await this.usageModel.claimForReply(chat.id, costsFrom, aiMessageId);
        // A count that cannot be written never costs the turn: the reply is stored, and the rest of the turn goes on.
        await this.replyRecords
            .recordRepairs({ userId: story.userId, chatId: chat.id, messageId: aiMessageId, model: result.model }, repairs)
            .catch((error) => this.logger.warn(`Chat ${chat.id}: the reply's repairs were not recorded: ${String(error)}`));
        // Kept with the reply they were thought for; a reply written again keeps only its own.
        await this.chatModel.setThoughts(aiMessageId, thoughts.map((thought) => ({ characterId: thought.characterId, text: thought.text })));
        trace.wrote(aiMessageId);
        trace.at('stored');
        // Last, and only once stored: the client's final parts are the stored Message.
        if (stream) trace.at('shown');
        stream?.onParts(parts);
        await this.chatModel.touchPlayed(chat.id);
        // .scratch/push-alerts/spec.md: the user's devices are told the reply is ready (a visible app shows nothing).
        // A step of Watch sends none: Watch sends one when it ends (.scratch/watch-mode/spec.md, "Push alert").
        if (!watch) this.pushAlerts.replyReady({ storyId: story.id, chatId: chat.id, chatTitle: chat.title, speakerName: firstSpeakerName(parts) });
        // Started once the turn's answer has been read (see `writingTurn`).
        this.startAfterTurn.set(chat.id, () => this.startBackground(story, chat.id, aiMessageId));
    }

    /**
     * The turn's call as a stream (spec: "The guard while streaming"). Each piece re-parses
     * the released reply for `onParts`; text that could still become a line written as the
     * worn identity is held back, and once such a line begins the call is aborted, leaving
     * the text before it for the usual parse and cut. The user's Stop throws. Each re-parse
     * drops the lines of Characters sitting out, as the final parse does, so none ever shows.
     */
    private async streamReply(
        request: TextCompletionRequest,
        cast: CastName[],
        identityName: string,
        options: ParseOptions,
        stream: TurnStream,
        /** Started, but nothing shown until the reply is checked: only the final parts are sent. */
        quiet = false,
    ): Promise<TextCompletionResult> {
        if (stream.signal.aborted) throw new TurnStoppedError();
        const trace = turnTrace();
        const guard = new AbortController();
        let text = '';
        let released = '';
        stream.onStart();
        const result = await this.gateway.streamText(request, {
            signal: AbortSignal.any([stream.signal, guard.signal]),
            onRoute: (route) => trace.servedBy(route),
            onText: (piece) => {
                trace.at('first');
                text += piece;
                const release = releasedText(text, identityName, cast);
                if (release.userLine) guard.abort();
                if (release.text !== released) {
                    released = release.text;
                    if (quiet) return;
                    trace.at('shown');
                    stream.onParts(parseReply(released, cast, identityName, options).parts);
                }
            },
        });
        if (stream.signal.aborted) throw new TurnStoppedError();
        return result;
    }

    /**
     * Layers 1–9 of a prompt as the Chat stands now: the worn identity, the current Scene,
     * every Bond and Arc, and the Memory, plus the Lore and the Author's note the closing
     * message reads, all read the way `writeTurn` reads them.
     */
    private async promptLayersFor(story: StoryEntity, chat: ChatEntity): Promise<PromptLayersInput> {
        const newest = newestAiMessage(chat);
        const [state, memories, held, query, entries, hardLimits] = await Promise.all([
            this.ledger.state(chat.id),
            this.memoryModel.findByChat(chat.id),
            this.beliefModel.findByChat(chat.id),
            // The last turn's query: the same choice, with no search call of its own (.scratch/memory-by-meaning/spec.md).
            newest ? this.chatModel.contextQueryOf(newest.id) : null,
            this.ledger.diaryEntriesOf(chat.id),
            this.hardLimitsFor(story),
        ]);
        const beliefs = choiceBeliefs(story, held);
        const identity = wornIdentity(story, chat);
        const choice = chooseForChat({
            story,
            memories,
            beliefs,
            present: presentForMemory(story, chat, chat.messages.length),
            identityName: identity.name,
            query,
            chat,
        });
        return {
            story,
            identity,
            scene: promptScene(story, chat, state, identity.name),
            ...promptLayers(story, state),
            ...promptMemoryLayer(choice, choiceMemories(story, memories), beliefs),
            diaries: promptDiaries(story, chat, entries),
            storySoFar: promptStorySoFar(chat),
            timeOfDay: chat.timeOfDay,
            details: await this.detailsWithPlace(story, chat, state),
            facts: promptFacts(state.detailChanges, newest?.id ?? null),
            items: currentItems(state.detailChanges),
            people: currentPeople(state.detailChanges),
            loose: currentLooseEnds(state.detailChanges),
            conditions: conditionsFor(story, state, identity.name),
            secrets: promptSecrets(story, chat, state),
            lore: promptLore(story),
            hasDocuments: hasDocumentPassages(story),
            // A Story that may make up events (.scratch/ai-events/spec.md) keeps the same room for the block.
            hasSuddenEvents: (story.suddenEvents ?? []).some(eventReady) || story.aiEvents === true,
            authorsNote: chat.authorsNote,
            hardLimits,
            present: inLatestExchange(story, chat, null),
            sittingOut: sittingOutOf(story, chat).map((character) => character.name),
        };
    }

    /**
     * The Hard limits a prompt on this Story reads (.scratch/hard-limits/spec.md): the Account's,
     * then the Story's, a blank line between, each trimmed and only when non-empty. Read by the
     * Story's owner, not the current Account, so a Member's Story and background work read the right
     * one. Empty when neither has any.
     */
    private async hardLimitsFor(story: StoryEntity): Promise<string> {
        const account = await this.accounts.findById(story.userId);
        return [account?.hardLimits ?? '', story.hardLimits ?? '']
            .map((text) => text.trim())
            .filter((text) => text !== '')
            .join('\n\n');
    }

    /** A Chat being played is never hidden (.scratch/archive-a-chat/spec.md): any turn unarchives it first. */
    private async unarchiveToPlay(chat: ChatEntity): Promise<void> {
        if (chat.archivedAt === null) return;
        await this.chatModel.setArchived(chat.id, false);
        chat.archivedAt = null;
    }

    /** Holds the Chat's turn lock while `work` runs; a second send meanwhile is refused. */
    private async writingTurn<T>(chatId: number, work: () => Promise<T>): Promise<T> {
        if (this.inFlight.has(chatId)) throw new TurnInProgressError();
        this.inFlight.add(chatId);
        try {
            return await work();
        } finally {
            // A turn written in `work` starts its background calls now, after its answer was read, still under the lock.
            const start = this.startAfterTurn.get(chatId);
            this.startAfterTurn.delete(chatId);
            start?.();
            this.inFlight.delete(chatId);
        }
    }

    /**
     * Spec: "Send flow", steps 1–2. Not playable, or text credit out, or a turn in flight,
     * refuses; a pending background call is waited for (a retry waiting out its delay runs at
     * once), and past the wait the user is told it is still saving; a call whose automatic retry
     * failed too blocks with Retry (either call failed blocks).
     * Returns the Chat as it is once the wait is over, since the judge may have moved it on.
     */
    private async requireSendable(story: StoryEntity, chat: ChatEntity): Promise<ChatEntity> {
        turnTrace().gate();
        return turnTrace().time('gate', () => this.letIn(story, chat));
    }

    private async letIn(story: StoryEntity, chat: ChatEntity): Promise<ChatEntity> {
        this.requirePlayable(story);
        // Both checks read only, so they run together; credit out is still told before the cap, as it was when they ran in turn.
        // Before anything is saved, so a refused send leaves the Chat as it was (.scratch/accounts/spec.md).
        const [creditOut, underCap] = await Promise.allSettled([this.gateway.textCreditOut(), this.spendCap.assertUnderCap()]);
        if (creditOut.status === 'rejected') throw creditOut.reason;
        if (creditOut.value) throw new OutOfCreditError('text');
        if (underCap.status === 'rejected') throw underCap.reason;
        if (this.inFlight.has(chat.id)) throw new TurnInProgressError();
        const settled = await this.settleBackground(chat);
        if (settled.pending) throw new BackgroundStillSavingError();
        if (settled.failed.length > 0) throw new BackgroundFailedError(settled.failed);
        return settled.waited ? this.reload(chat.id) : chat;
    }

    /** A write that runs no turn (an AI Message edit, a reset) waits for pending background calls too. */
    private async settledForWrite(chat: ChatEntity): Promise<ChatEntity> {
        const settled = await this.settleBackground(chat);
        if (settled.pending) throw new BackgroundStillSavingError();
        return settled.waited ? this.reload(chat.id) : chat;
    }

    /** Both background calls settled together: the wait runs once for both. */
    private async settleBackground(chat: ChatEntity): Promise<{ pending: boolean; failed: BackgroundCallName[]; waited: boolean }> {
        const [judge, extraction]: SettledBackground[] = await Promise.all([this.judge.settle(chat), this.extraction.settle(chat)]);
        const failed: BackgroundCallName[] = [];
        if (judge.status === BackgroundStatus.Failed) failed.push('Bonds, Arcs and Scene');
        if (extraction.status === BackgroundStatus.Failed) failed.push('Memories');
        return {
            pending: judge.status === BackgroundStatus.Pending || extraction.status === BackgroundStatus.Pending,
            failed,
            waited: judge.waited || extraction.waited,
        };
    }

    private async reload(chatId: number): Promise<ChatEntity> {
        const chat = await this.chatModel.findWithMessages(chatId);
        if (!chat) throw new ChatNotFoundError();
        return chat;
    }

    private requirePlayable(story: StoryEntity): void {
        const status = playableStatus(story);
        if (!status.playable) throw new StoryNotPlayableError(status.missing);
    }

    private async textCreditOut(): Promise<boolean> {
        return (await this.creditOut()).text;
    }

    /** Whether each pool's remaining credit is known and used up. */
    private async creditOut(): Promise<{ text: boolean; image: boolean }> {
        const credit = await this.gateway.remainingCredit();
        const out = (remaining: number | null) => remaining !== null && remaining <= 0;
        return { text: out(credit.text.remainingUsd), image: out(credit.image.remainingUsd) };
    }

    /**
     * `detailsFor`, with how the Story says the Place looks (.scratch/place-looks/spec.md). Only the Place the story is at is ever
     * read, so no other Place, and none hidden from the Chat, comes into a prompt.
     */
    private async detailsWithPlace(story: StoryEntity, chat: ChatEntity, state: LedgerState) {
        const details = detailsFor(story, chat, state);
        return { ...details, placeLooks: details.place === null ? null : await this.stageModel.looksOf(story.id, stageKey(details.place)) };
    }

    /** The current play model's prompt budget (`promptBudgetFor`). */
    private async promptBudget(): Promise<number> {
        return promptBudgetFor(chosenPlayModel(await this.settingsModel.get()));
    }

    private async detail(story: StoryEntity, chat: ChatEntity): Promise<ChatDetail> {
        // Before the entries are read: those that end meanwhile are told by the next read.
        const diaryWriting = this.diaryRuns.has(chat.id);
        const [settings, creditOut, source, readings, appSavedReplies, appReplaceRules, bondChanges, beliefs, eventSteps, detailChanges, endingsReached, personas, diaryEntries, thoughtRows, chatEvents, secretReveals, meanwhileRows] = await Promise.all([
            this.settingsModel.get(),
            this.creditOut(),
            // Read live, so a rename of the source shows.
            chat.branchedFromChatId === null ? null : this.chatModel.findOne(chat.branchedFromChatId),
            this.chatModel.findThaiReadings(chat.messages.map((message) => message.id)),
            this.savedReplyModel.findByScope(null),
            this.replaceRuleModel.findByScope(null),
            this.ledger.bondChangesOf(chat.id),
            this.beliefModel.findByChat(chat.id),
            // Read for every Chat: one may hold events it made up (.scratch/ai-events/spec.md) after the switch went off.
            this.ledger.suddenEventStepsOf(chat.id),
            this.ledger.detailChangesOf(chat.id),
            this.ledger.endingsReachedOf([chat.id]),
            // The Account's Personas: few, and only those this Chat shows are answered.
            this.personaModel.findAll(),
            this.ledger.diaryEntriesOf(chat.id),
            this.chatModel.findThoughts(chat.messages.map((message) => message.id)),
            this.ledger.chatSuddenEventsOf(chat.id),
            this.ledger.secretRevealsOf(chat.id),
            this.ledger.meanwhilesOf(chat.id),
        ]);
        const events = chatEventState(story.suddenEvents ?? [], chatEvents, eventSteps);
        // Oldest first, so each Character's newest entry is the one left.
        const newestEntry = new Map(diaryEntries.map((entry) => [entry.characterId, entry.id]));
        const inChat = new Set([chat.personaId, ...chat.messages.map((message) => message.personaId)]);
        const details = currentDetails(detailChanges);
        const scene = story.scenes.find((candidate) => candidate.id === chat.currentSceneId);
        const lastModel = lastAiModel(chat);
        const playing = chosenPlayModel(settings);
        const identity = wornIdentity(story, chat);
        return {
            ...chat.toSummary(),
            currentScene: scene ? { id: scene.id, name: scene.name } : null,
            timeOfDay: chat.timeOfDay,
            suddenEvent: suddenEventView(events, newestAiMessage(chat)?.id ?? null),
            // A proposal shows while the switch is on (.scratch/ai-events/spec.md): off stops new ones and hides one on show.
            eventProposal: story.aiEvents ? eventProposalView(shownProposal(chatEvents, events.active !== null, newestAiMessage(chat)?.id ?? null)) : null,
            ending: endingView(endingState(story.endings ?? [], endingsReached)),
            rollTarget: ROLL_TARGETS[story.difficulty],
            rollOffer: pendingRollOffer({ rollOffers: story.rollOffers ?? true, stats: story.role.stats ?? [] }, chat.messages.at(-1)),
            place: details.place,
            weather: details.weather,
            // In cast order, by id: a Character gone from the cast is left out.
            outfits: story.characters.flatMap((character) => {
                const outfit = details.outfits.find((entry) => entry.characterId === character.id)?.outfit;
                return outfit ? [{ characterId: character.id, outfit }] : [];
            }),
            goals: story.characters.flatMap((character) => {
                const goal = details.goals.find((entry) => entry.characterId === character.id)?.goal;
                return goal ? [{ characterId: character.id, goal }] : [];
            }),
            nowNotes: castNowNotes(currentNowNotes(detailChanges), story.characters).map(({ characterId, note }) => ({ characterId, note })),
            facts: factsState(detailChanges).facts,
            items: itemsState(detailChanges).items,
            people: peopleState(detailChanges).people,
            looseEnds: looseEndsState(detailChanges).loose,
            conditions: chatConditions(currentConditions(detailChanges), story.characters),
            identityName: identity.name,
            personaId: identity.personaId,
            roleName: fillPlaceholders(story.role.name, story.openingQuestions, chat.openingAnswers),
            openingAnswers: chat.openingAnswers ? { ...chat.openingAnswers } : null,
            personaImages: personas.flatMap((persona) =>
                persona.imagePath && inChat.has(persona.id) ? [{ personaId: persona.id, imagePath: persona.imagePath, crop: persona.imageCrop ?? null }] : [],
            ),
            roleImagePath: story.role.imagePath ?? null,
            roleImageCrop: story.role.imageCrop ?? null,
            roleImageCutoutPath: story.role.toResponse().imageCutoutPath,
            roleExpressions: story.role.toResponse().expressions,
            ...playerSignatures(story.role, personas, inChat),
            personaExpressions: personas.flatMap((persona) => {
                const expressions = persona.toResponse().expressions;
                return expressions.length > 0 && inChat.has(persona.id) ? [{ personaId: persona.id, expressions }] : [];
            }),
            messages: withThaiReadings(
                chat.messages.map((message) => message.toResponse()),
                readings,
                thoughtRows,
                meanwhileRows,
                story.characters,
            ),
            awaitingReply: awaitingReply(chat),
            ...playableStatus(story),
            textCreditOut: creditOut.text,
            imageCreditOut: creditOut.image,
            playModel: playing,
            drift:
                lastModel !== null && lastModel !== playing
                    ? {
                          lastModel,
                          playModel: playing,
                          lastModelLabel: playModelName(lastModel),
                          playModelLabel: playModelName(playing),
                      }
                    : null,
            branchedFrom: source ? { chatId: source.id, title: source.title, messageId: chat.branchedFromMessageId } : null,
            authorsNote: chat.authorsNote,
            notebook: chat.notebook,
            autoRead: chat.autoRead,
            endingSuggestions: (story.endings ?? []).some(endingReady) ? null : chat.endingSuggestions,
            autoDiary: chat.autoDiary,
            characterThoughts: chat.characterThoughts,
            checkReplies: chat.checkReplies,
            charactersLive: chat.charactersLive,
            hideUnmet: chat.hideUnmet,
            metCharacterIds: metCharacterIds(story, chat),
            dressStage: chat.dressStage,
            stage: await chatStage(this.stageModel, story, chat, details, detailChanges, this.stageManager.dressing(chat.id)),
            progress: chatProgress(chat.messages.at(-1)?.id ?? null, newestReplyOf(chat.messages), diaryWriting, {
                diaryId: newestIdOf(diaryEntries),
                meanwhileId: newestIdOf(meanwhileRows),
                bondChangeId: newestIdOf(bondChanges),
            }),
            diaryWriting,
            diaryLatest: story.characters.flatMap((character) => {
                const entryId = newestEntry.get(character.id);
                return entryId === undefined ? [] : [{ characterId: character.id, entryId }];
            }),
            sittingOut: sittingOutOf(story, chat).map((character) => character.id),
            savedReplies: trayLines(story.savedReplies, appSavedReplies),
            replaceRules: chatReplaceRules(appReplaceRules, story.replaceRules),
            bonds: currentBonds(bondChanges).map((bond) => ({
                fromCharacterId: bond.fromCharacterId,
                toCharacterId: bond.toCharacterId,
                label: bond.label,
                levels: bond.levels(),
            })),
            memoriesInPlay: memoriesInPlayOf(chat),
            beliefs: beliefResponses(beliefs, chat),
            // Only those revealed: an unrevealed Secret never reaches the Chat (.scratch/secret-reveals/spec.md).
            secretReveals: secretsState({ secrets: storySecrets(story.characters), bonds: [], reveals: secretReveals }).revealed.map((secret) => ({
                secretId: secret.id,
                characterId: secret.characterId,
                messageId: secret.messageId,
                text: secret.text,
            })),
        };
    }

    private async loadStory(storyId: number): Promise<StoryEntity> {
        const story = await this.storyModel.findFull(storyId);
        if (!story) throw new StoryNotFoundError();
        return story;
    }

    private async load(storyId: number, chatId: number): Promise<{ story: StoryEntity; chat: ChatEntity }> {
        const story = await this.loadStory(storyId);
        const chat = await this.chatModel.findWithMessages(chatId);
        if (!chat || chat.storyId !== storyId) throw new ChatNotFoundError();
        return { story, chat };
    }
}

/** The highest id among records, 0 without any. */
function newestIdOf(records: ReadonlyArray<{ id: number }>): number {
    return records.reduce((newest, record) => Math.max(newest, record.id), 0);
}

/**
 * Messages as the prompt reads them, the way `writeTurn` reads its history: the user's text, or the AI's `@Name:` text, with a
 * speech line written without its `@` or as a quoted paragraph read as one (.scratch/reply-shapes/spec.md).
 */
function promptHistory(messages: MessageEntity[], cast: CastName[], identityName: string): PromptHistoryMessage[] {
    return messages.map((message) => ({
        role: message.kind === MessageKind.User ? 'user' : 'assistant',
        text: message.kind === MessageKind.User ? (message.text ?? '') : historyPartsText(message.parts.map((part) => part.toResponse()), cast, identityName),
    }));
}

/** The Feelings and Arcs layers from the ledger: every current Bond, and each Character's Arc. */
/**
 * The current Scene as the Narrator reads it, its Bond gates in words (.scratch/bond-axes/spec.md),
 * with the replies in it before the one about to be written (.scratch/scene-flow/spec.md): those
 * in the Chat's `messages`, which hold everything before that reply.
 */
function promptScene(story: StoryEntity, chat: ChatEntity, state: LedgerState, identityName: string): PromptScene | null {
    const scene = story.scenes.find((candidate) => candidate.id === chat.currentSceneId) ?? null;
    if (!scene) return null;
    const nameOf = (characterId: number | null): string =>
        characterId === null ? identityName : (story.characters.find((character) => character.id === characterId)?.name ?? 'someone');
    const replies = repliesInScene({ currentSceneId: scene.id, messages: chat.messages, sceneAdvances: state.sceneAdvances }) ?? 0;
    const latest = state.sceneAdvances[state.sceneAdvances.length - 1];
    return {
        name: scene.name,
        situation: scene.situation,
        moveOnCondition: scene.moveOnCondition,
        gates: (scene.gates ?? []).map((gate) => bondGateInWords(nameOf(gate.fromCharacterId), nameOf(gate.toCharacterId), gate.axis, gate.atLeast)),
        replies,
        // The user's Move on brought the Chat here and no reply has been written in it (.scratch/scene-chapters/spec.md).
        chosenByUser: replies === 0 && latest?.movedBy === 'user' && latest.toSceneId === scene.id,
        // The Judge just moved it here (.scratch/worn-topics-and-scene-openings/spec.md): the Characters start toward it.
        justMovedOn: replies < OPENING_REPLIES && latest?.movedBy === 'judge' && latest.toSceneId === scene.id,
    };
}

function promptLayers(story: StoryEntity, state: LedgerState): { bonds: PromptBond[]; arcs: PromptArc[]; nowNotes: PromptNowNote[] } {
    const nameOf = (characterId: number): string | null =>
        story.characters.find((character) => character.id === characterId)?.name ?? null;
    return {
        bonds: currentBonds(state.bondChanges).flatMap((bond) => {
            const fromName = nameOf(bond.fromCharacterId);
            const toName = bond.toCharacterId === null ? null : nameOf(bond.toCharacterId);
            if (!fromName || (bond.toCharacterId !== null && !toName)) return [];
            return [{ fromName, toName, label: bond.label, description: bond.description, levels: bond.levels() }];
        }),
        arcs: story.characters.map((character) => ({
            name: character.name,
            steps: state.arcSteps.filter((step) => step.characterId === character.id).map((step) => step.step),
            direction: state.arcDirections.find((direction) => direction.characterId === character.id)?.text ?? '',
        })),
        // Each Character's Now note (.scratch/growing-cards/spec.md), in cast order, next to the Arcs.
        nowNotes: castNowNotes(currentNowNotes(state.detailChanges), story.characters).map(({ name, note }) => ({ name, note })),
    };
}

/**
 * The Memory layer from the Memory choice (.scratch/memory-by-meaning/spec.md): the chosen Memories
 * in story order, with their Known by as names, and the room the next turn may need for Memory.
 */
function promptMemoryLayer(
    choice: MemoryChoice,
    all: ReturnType<typeof choiceMemories>,
    beliefs: ChoiceBelief[],
): { memories: PromptMemory[]; beliefs: PromptBelief[]; memoryRoomTokens: number } {
    return {
        memories: choice.memories.map(({ memory, reason }) => ({
            text: memory.text,
            knownBy: memory.knownBy,
            locked: memory.locked,
            // In the prompt's standing part, where they change rarely (.scratch/prompt-cache/spec.md).
            standing: reason === 'locked' || reason === 'settled',
        })),
        beliefs: choice.beliefs.map(({ belief }) => ({ characterName: belief.characterName, text: belief.text })),
        memoryRoomTokens: memoryRoomTokens(all, beliefs),
    };
}

/** What a turn's choice sent, by id, as its AI Message records it, and what its search picked on its own. */
function memoriesUsedOf(choice: MemoryChoice): MemoriesUsed {
    return {
        memoryIds: choice.memories.map(({ memory }) => memory.id),
        beliefIds: choice.beliefs.map(({ belief }) => belief.id),
        pickedIds: choice.picked,
    };
}

/**
 * The Characters sitting out of the Chat (.scratch/speaker-controls/spec.md), in cast order. A
 * Chat loaded without its set (only `findWithMessages` reads it) has nobody sitting out.
 */
/**
 * The Secrets as a turn reads them (.scratch/secret-reveals/spec.md): per Character not sitting out,
 * the one they may now tell, by their Bond toward the user as it stands; and those already told.
 */
function promptSecrets(story: StoryEntity, chat: ChatEntity, state: LedgerState): { offered: StorySecret[]; revealed: StorySecret[] } {
    return secretsState({
        secrets: storySecrets(story.characters),
        bonds: currentBonds(state.bondChanges).map((bond) => ({ fromCharacterId: bond.fromCharacterId, toCharacterId: bond.toCharacterId, levels: bond.levels() })),
        reveals: state.secretReveals,
        sittingOut: sittingOutOf(story, chat).map((character) => character.id),
    });
}

function sittingOutOf(story: StoryEntity, chat: ChatEntity): CastName[] {
    const ids = new Set(chat.sittingOutIds());
    return story.characters.filter((character) => ids.has(character.id)).map((character) => ({ id: character.id, name: character.name }));
}

/**
 * The Meanwhiles the Narrator reads this turn (.scratch/meanwhile/spec.md): for the Characters not
 * in the latest exchange and not sitting out, at the Chat's Messages as they are now.
 */
function promptMeanwhiles(
    story: StoryEntity,
    chat: ChatEntity,
    entries: ReadonlyArray<{ characterId: number; messageId: number; text: string }>,
    userText: string | null,
): Array<{ characterName: string; text: string }> {
    const out = new Set(chat.sittingOutIds());
    return meanwhilesInPlay({
        entries,
        messages: chat.messages.map((message) => ({
            id: message.id,
            position: message.position,
            written: message.kind === MessageKind.Ai && message.model !== AUTHOR_MODEL,
            speakers: (message.parts ?? []).flatMap((part) => (part.characterId === null ? [] : [part.characterId])),
        })),
        cast: story.characters.filter((character) => !out.has(character.id)).map((character) => ({ id: character.id, name: character.name })),
        present: inLatestExchange(story, chat, userText),
    });
}

/**
 * The Diary entries the Narrator reads this turn (.scratch/diary/spec.md, "The Narrator reads
 * them, as feelings only"): the Characters not sitting out, at the Chat's Messages as they are now.
 */
function promptDiaries(story: StoryEntity, chat: ChatEntity, entries: Array<{ characterId: number; messageId: number; innerLife: string | null }>): PromptDiary[] {
    const out = new Set(chat.sittingOutIds());
    return diariesInPlay({
        entries,
        messages: chat.messages.map((message) => ({
            id: message.id,
            position: message.position,
            written: message.kind === MessageKind.Ai && message.model !== AUTHOR_MODEL,
        })),
        cast: story.characters.filter((character) => !out.has(character.id)).map((character) => ({ id: character.id, name: character.name })),
    });
}

/**
 * The Characters met in the Chat (.scratch/hide-characters-not-met/spec.md), in cast order: those who
 * speak in or are named by any of its AI Messages, the Opening included. The user's own Messages
 * never meet anyone. Read off the Messages each time, so a Regenerate or a Branch changes it too.
 */
function metCharacterIds(story: StoryEntity, chat: ChatEntity): number[] {
    const cast = story.characters.map((character) => ({ id: character.id, name: character.name }));
    const met = new Set<number>();
    for (const message of chat.messages) {
        if (message.kind !== MessageKind.Ai) continue;
        const parts = message.parts.map((part) => part.toResponse());
        for (const character of charactersInExchange(cast.filter((one) => !met.has(one.id)), '', parts)) met.add(character.id);
    }
    return cast.filter((character) => met.has(character.id)).map((character) => character.id);
}

/**
 * The Characters in the latest exchange, for the reminder near the end of the turn prompt: who
 * spoke in or was named by the newest AI Message, or by the user's new message.
 */
function inLatestExchange(story: StoryEntity, chat: ChatEntity, userText: string | null): string[] {
    const lastAi = [...chat.messages].reverse().find((message) => message.kind === MessageKind.Ai);
    const parts = lastAi ? [...lastAi.parts].sort((a, b) => a.position - b.position).map((part) => part.toResponse()) : [];
    const cast = story.characters.map((character) => ({ id: character.id, name: character.name }));
    return charactersInExchange(cast, userText ?? '', parts).map((character) => character.name);
}

/**
 * The Characters in the scene as last written, by id: those who speak in or are named by the
 * Chat's newest AI Message that has any parts (a reply still being written has none yet). The
 * user's own text puts no one there.
 */
function inNewestReply(story: StoryEntity, chat: ChatEntity): number[] {
    const newest = [...chat.messages].reverse().find((message) => message.kind === MessageKind.Ai && message.parts.length > 0);
    if (!newest) return [];
    const parts = [...newest.parts].sort((a, b) => a.position - b.position).map((part) => part.toResponse());
    const cast = story.characters.map((character) => ({ id: character.id, name: character.name }));
    return charactersInExchange(cast, '', parts).map((character) => character.id);
}

/** The title limit a rename keeps to (RenameChatRequestBodyDTO). */
const TITLE_MAX = 200;

/**
 * Spec: .scratch/branch/spec.md, "Title". "<title> (branch)", where <title> is the source's
 * title with any trailing " (branch)" or " (branch N)" taken off, so a Branch of a Branch never
 * stacks suffixes; when that is taken in the Story, the next free " (branch N)" from 2. Cut to
 * the title limit.
 */
function branchTitle(source: string, taken: string[]): string {
    const base = source.replace(/ \(branch(?: \d+)?\)$/, '');
    const titled = (suffix: string) => `${base.slice(0, TITLE_MAX - suffix.length)}${suffix}`;
    let title = titled(' (branch)');
    for (let n = 2; taken.includes(title); n++) title = titled(` (branch ${n})`);
    return title;
}

/** "Chat N" for the first title not yet taken in this Story. */
function defaultTitle(taken: string[]): string {
    let n = taken.length + 1;
    while (taken.includes(`Chat ${n}`)) n++;
    return `Chat ${n}`;
}

function awaitingReply(chat: ChatEntity): boolean {
    const last: MessageEntity | undefined = chat.messages[chat.messages.length - 1];
    return last?.kind === MessageKind.User;
}

/** The model of the last AI Message the play model wrote; the Opening ("author") and Reach-outs don't count. */
function lastAiModel(chat: ChatEntity): string | null {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
        const message = chat.messages[i];
        // A Reach-out is written by the background model, never the play model: it says nothing of a change.
        if (message.reachOut) continue;
        if (message.kind === MessageKind.Ai && message.model && message.model !== AUTHOR_MODEL) {
            return message.model;
        }
    }
    return null;
}

/** The Chat's newest AI Message, the Opening included; null for a Chat with none. */
function newestAiMessage(chat: ChatEntity): MessageEntity | null {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
        if (chat.messages[i].kind === MessageKind.Ai) return chat.messages[i];
    }
    return null;
}

/**
 * Each Message with its current Thai reading: the one whose fingerprint matches its stored text
 * now. A changed text (an edit, another Reply version) simply finds none.
 */
function withThaiReadings(
    messages: MessageResponse[],
    readings: ThaiReadingEntity[],
    thoughts: MessageThoughtEntity[] = [],
    meanwhiles: ReadonlyArray<{ messageId: number; characterId: number; text: string }> = [],
    characters: ReadonlyArray<{ id: number; name: string }> = [],
): ChatMessageResponse[] {
    const byMessage = new Map<string, string>(readings.map((reading) => [`${reading.messageId}:${reading.sourceFingerprint}`, reading.text]));
    return messages.map((message) => ({
        ...message,
        thaiReading: byMessage.get(`${message.id}:${sourceFingerprint(thaiReadingSource(message))}`) ?? null,
        thoughts: thoughts.flatMap((thought) => {
            const characterName = characters.find((character) => character.id === thought.characterId)?.name;
            return thought.messageId === message.id && characterName ? [{ characterId: thought.characterId, characterName, text: thought.text }] : [];
        }),
        meanwhile: meanwhiles.flatMap((entry) => {
            const characterName = characters.find((character) => character.id === entry.characterId)?.name;
            return entry.messageId === message.id && characterName ? [{ characterId: entry.characterId, characterName, text: entry.text }] : [];
        }),
    }));
}

/**
 * The nudged Character's name for the turn prompt (.scratch/speaker-controls/spec.md, "Nudge"), or
 * null for none. Checked before anything is stored: an id outside the cast is
 * `CharacterNotFoundError`, a Character sitting out is `NudgeSittingOutError`.
 */
/** The Conditions as the Chat's response shows them: the user's first, then the cast's in cast order; one gone from the cast is left out. */
function chatConditions(current: readonly ChatCondition[], cast: readonly { id: number }[]): ChatDetail['conditions'] {
    return [null, ...cast.map((member) => member.id)].flatMap((characterId) => {
        const held = current.find((entry) => entry.characterId === characterId);
        return held ? [{ characterId, condition: held.condition, byUser: held.byUser }] : [];
    });
}

/** How the user and each Character are now (.scratch/scene-state/spec.md), under their names, the user's first. */
function conditionsFor(story: StoryEntity, state: LedgerState, identityName: string): PromptCondition[] {
    return promptConditions(currentConditions(state.detailChanges), story.characters, identityName);
}

/**
 * What the Chat keeps of the story's state, as one block for the Scene note and the Reply check
 * (.scratch/scene-state/spec.md); null when nothing is kept.
 */
function keptStateFor(story: StoryEntity, chat: ChatEntity, state: LedgerState, identityName: string): string | null {
    const details = promptDetails(currentDetails(state.detailChanges), story.characters);
    return keptStateBlock({
        identityName,
        place: details.place,
        timeOfDay: chat.timeOfDay,
        weather: details.weather,
        outfits: details.outfits,
        conditions: conditionsFor(story, state, identityName),
        items: currentItems(state.detailChanges),
        facts: factsState(state.detailChanges).facts.map(({ topic, fact }) => ({ topic, fact })),
    });
}

/** The Chat's Place, Weather and Outfits as the prompts name them (.scratch/info-box/spec.md), with how long ago the Place was noted (.scratch/cache-and-voices/spec.md). */
function detailsFor(story: StoryEntity, chat: ChatEntity, state: LedgerState) {
    return {
        ...promptDetails(currentDetails(state.detailChanges), story.characters),
        placeAge: placeAge(state.detailChanges, chat.messages.map((message) => message.id)),
        weatherAge: placeAge(state.detailChanges, chat.messages.map((message) => message.id), DetailKind.Weather),
    };
}

/** A User Message's Roll as the prompt reads it; null without one. */
/** The face the user picked for their Message (.scratch/your-faces/spec.md); null for none or one the Judge guessed. */
function pickedFaceOf(message: MessageEntity | undefined): FaceEmotion | null {
    return message?.kind === MessageKind.User && message.faceBy === 'user' ? message.face : null;
}

function rollOf(message: MessageEntity | undefined): Roll | null {
    if (!message || message.roll === null || message.roll === undefined || message.rollTarget === null || message.rollTarget === undefined) return null;
    // The Stat stays with the Roll (.scratch/judge-rolls/spec.md), so a Retry, an edit or Again reads the same total.
    const stat = message.rollStat !== null && message.rollStat !== undefined ? { name: message.rollStat, bonus: message.rollBonus ?? 0 } : null;
    return { value: message.roll, target: message.rollTarget, stat };
}

/** The Role's Stat a Roll is made for, with its number now (.scratch/judge-rolls/spec.md); null for none or one the Role doesn't have. */
function rollStatOf(story: StoryEntity, name: string | null): RollStat | null {
    const stat = statNamed(story.role.stats ?? [], name);
    return stat ? { name: stat.name, bonus: stat.value } : null;
}

/** The Cue a turn was sent with (CONTEXT.md, "Cue"), trimmed; null for none or a blank one. Never stored. */
function cueOf(cue: string | null | undefined): string | null {
    const text = cue?.trim() ?? '';
    return text === '' ? null : text;
}

function nudgeOf(story: StoryEntity, chat: ChatEntity, characterId: number | null | undefined): string | null {
    if (characterId === null || characterId === undefined) return null;
    const character = story.characters.find((candidate) => candidate.id === characterId);
    if (!character) throw new CharacterNotFoundError();
    if (chat.sittingOutIds().includes(character.id)) throw new NudgeSittingOutError(character.name);
    return character.name;
}

/** The Chat's Messages as the Reach-out rules read them (.scratch/reach-outs/spec.md). */
function reachOutMessages(chat: ChatEntity): ReachOutMessage[] {
    return chat.messages.map((message) => ({
        id: message.id,
        position: message.position,
        kind: message.kind === MessageKind.User ? 'user' : 'ai',
        reachOut: message.reachOut ?? false,
        epilogue: message.epilogue ?? false,
        createdAt: message.createdAt,
    }));
}
