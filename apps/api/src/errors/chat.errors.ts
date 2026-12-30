import { AppError } from './app-error.js';

import type { MissingField } from '../manager/story/playable.js';

export class ChatNotFoundError extends AppError {
    constructor() {
        super('404.004.001', 'Chat not found.');
    }
}

/** Starting a Chat or sending needs every required Story field filled. */
export class StoryNotPlayableError extends AppError {
    constructor(readonly missing: MissingField[]) {
        super(
            '422.004.002',
            `The Story isn't playable yet. Still to fill in: ${missing.map((field) => field.label).join(', ')}.`,
        );
    }
}

/** Retry when the Chat isn't waiting for a reply to a User Message. */
export class NoTurnToRetryError extends AppError {
    constructor() {
        super('409.004.003', 'There is no failed turn to retry.');
    }
}

/** A second send while this Chat's turn is still being written. */
export class TurnInProgressError extends AppError {
    constructor() {
        super('409.004.004', 'The AI is still writing this turn.');
    }
}

/** A send or a Message edit with nothing but whitespace. */
export class EmptyMessageError extends AppError {
    constructor() {
        super('422.004.005', 'Write something to send.');
    }
}

export class MessageNotFoundError extends AppError {
    constructor() {
        super('404.004.006', 'Message not found.');
    }
}

/** A previous AI Message's background call was still pending past the wait (spec: story 68). */
export class BackgroundStillSavingError extends AppError {
    constructor() {
        super('409.004.007', 'The previous turn is still saving its Memory, Bonds, Arcs and Scene. Try again in a moment.');
    }
}

/** The names of the background calls, in the plain words the failed notice reads them in. */
export type BackgroundCallName = 'Bonds, Arcs and Scene' | 'Memories';

/** A previous AI Message's background call failed, its automatic retry too; it must be retried before the next turn. */
export class BackgroundFailedError extends AppError {
    constructor(failed: BackgroundCallName[] = ['Bonds, Arcs and Scene']) {
        const judge = failed.includes('Bonds, Arcs and Scene');
        const memory = failed.includes('Memories');
        const what = judge && memory ? 'the Memories, feelings and Scene' : memory ? 'the Memories' : 'the feelings and the Scene';
        super('409.004.008', `Couldn't save ${what} from the last reply. Retry before sending.`);
    }
}

/** A judge retry on a Message whose judge did not fail, or that is not the latest AI Message. */
export class NoFailedJudgeError extends AppError {
    constructor() {
        super('409.004.009', 'Nothing to retry on that Message: its Bonds, Arcs and Scene did not fail to update.');
    }
}

/** An extraction retry on a Message whose extraction did not fail, or that is not the latest AI Message. */
export class NoFailedExtractionError extends AppError {
    constructor() {
        super('409.004.010', 'Nothing to retry on that Message: its Memories did not fail to update.');
    }
}

export class MemoryNotFoundError extends AppError {
    constructor() {
        super('404.004.011', 'Memory not found.');
    }
}

/** A Memory added or edited with nothing but whitespace. */
export class EmptyMemoryError extends AppError {
    constructor() {
        super('422.004.012', 'Write what to remember.');
    }
}

/** No Belief with that id in this Chat (.scratch/memory-by-meaning/spec.md, "API"). */
export class BeliefNotFoundError extends AppError {
    constructor() {
        super('404.004.024', 'Belief not found.');
    }
}

/** A Belief added or edited with nothing but whitespace. */
export class EmptyBeliefError extends AppError {
    constructor() {
        super('422.004.025', 'Write what they believe.');
    }
}

/** A Continue while the last User Message still awaits its reply: Retry is the way on. */
export class AwaitingReplyError extends AppError {
    constructor() {
        super('409.004.013', 'Your last message is still waiting for its reply. Retry it first.');
    }
}

/** A Regenerate on a Message other than the Chat's newest AI Message, or on the Opening. */
export class NotRegenerableError extends AppError {
    constructor() {
        super('409.004.014', 'Only the newest reply can be written again, and never the Opening.');
    }
}

/** The model's Suggested replies could not be read as three suggestions of the three kinds. Nothing stored. */
export class UnreadableSuggestionsError extends AppError {
    constructor(reason: string) {
        super('502.004.015', `Couldn't suggest replies (${reason}). Try again.`);
    }
}

/** The Story so far saved with nothing but whitespace. */
export class EmptyStorySoFarError extends AppError {
    constructor() {
        super('422.004.016', 'Write what has happened so far.');
    }
}

/** The user tried to save a Story so far while the Chat has none: the whole Chat still fits, so it would cover nothing. */
export class NoStorySoFarError extends AppError {
    constructor() {
        super('409.004.017', 'This Chat has no Story so far yet: the whole Chat still fits in what the AI reads.');
    }
}

/** A Reply version chosen that the Message does not have: only the newest AI Message has more than one. */
export class ReplyVersionNotFoundError extends AppError {
    constructor() {
        super('404.004.018', 'That reply has no such version.');
    }
}

/** Write for me's answer held nothing for the user once its label and any Character line were taken off. Nothing stored. */
export class UnreadableWriteForMeError extends AppError {
    constructor() {
        super('502.004.019', "Couldn't write it. Try again.");
    }
}

/** A Diary entry asked of a Character who already wrote one at the Chat's newest AI Message (.scratch/diary/spec.md). No call. */
export class NothingNewForDiaryError extends AppError {
    constructor(name: string) {
        super('409.004.026', `${name} has already written about this. Play on, then ask again.`);
    }
}

/** The play model's Diary entry came back empty. Nothing stored. */
export class UnreadableDiaryEntryError extends AppError {
    constructor() {
        super('502.004.027', "Couldn't write the diary entry. Try again.");
    }
}

export class DiaryEntryNotFoundError extends AppError {
    constructor() {
        super('404.004.028', 'Diary entry not found in this Chat.');
    }
}

/** A suggested Ending waved away in a Chat that has none: it reached no Ending, or the author's (.scratch/endings/spec.md). Nothing changes. */
export class NoSuggestedEndingError extends AppError {
    constructor() {
        super('409.004.030', 'This Chat has no suggested ending to dismiss.');
    }
}

/** An Epilogue asked for right after one (.scratch/endings/spec.md). No call; nothing stored. */
export class AlreadyEpilogueError extends AppError {
    constructor() {
        super('409.004.029', 'The story already has its epilogue. Use Again to write it anew, or play on.');
    }
}

/** The background model's Thai reading came back empty. Nothing stored. */
export class UnreadableThaiReadingError extends AppError {
    constructor() {
        super('502.004.020', "Couldn't make a Thai reading. Try again.");
    }
}

/** Read aloud on a User Message: only AI Messages have a play queue (.scratch/read-aloud/spec.md). */
export class NotReadableError extends AppError {
    constructor() {
        super('404.004.022', 'Only AI Messages can be read aloud.');
    }
}

/** A Read aloud item outside the Message's play queue as it stands now. No call is made. */
export class SpeechItemNotFoundError extends AppError {
    constructor() {
        super('404.004.023', 'That part of the Message is not in its reading. Start reading it again.');
    }
}

/** A nudge on a Character sitting out of the Chat (.scratch/speaker-controls/spec.md). Nothing stored. */
export class NudgeSittingOutError extends AppError {
    constructor(name: string) {
        super('409.004.021', `${name} is sitting out. Bring them back before nudging them.`);
    }
}

/** A fact set in the Facts panel (.scratch/facts-panel/spec.md) whose topic has no letters or digits. */
export class FactWithoutTopicError extends AppError {
    constructor() {
        super('422.004.031', `Give the fact a topic, such as "Nara's age".`);
    }
}

/** A new fact set in the Facts panel when the Chat already holds the most it keeps. */
export class TooManyFactsError extends AppError {
    constructor(max: number) {
        super('422.004.032', `This Chat already holds ${max} facts. Delete one to add another.`);
    }
}

// Items (.scratch/story-items/spec.md). Numbered from 140, the range kept for them.

/** An Item set in the Items sheet whose name has no letters or digits. */
export class ItemWithoutNameError extends AppError {
    constructor() {
        super('422.004.140', 'Give the item a name, such as "the brass key".');
    }
}

/** An Item set as held with no one holding it. */
export class ItemWithoutHolderError extends AppError {
    constructor() {
        super('422.004.141', 'Say who has the item, or mark it gone.');
    }
}

/** A new held Item when the Chat already holds the most it keeps. */
export class TooManyItemsError extends AppError {
    constructor(max: number) {
        super('422.004.142', `This Chat already holds ${max} items. Delete one or mark it gone to add another.`);
    }
}

// People met (.scratch/people-met/spec.md). Numbered from 144, the next free codes after the Items'.

/** A person met in the People met sheet whose name has no letters or digits. */
export class PersonWithoutNameError extends AppError {
    constructor() {
        super('422.004.144', 'Give the person a name, such as "Bertram".');
    }
}

/** A new person met when the Chat already lists the most it keeps. */
export class TooManyPeopleError extends AppError {
    constructor(max: number) {
        super('422.004.145', `This Chat already lists ${max} people met. Delete one to add another.`);
    }
}

/** A person met set to a name a Character of the cast or the user already has. */
export class NotAPersonMetError extends AppError {
    constructor() {
        super('422.004.146', 'That name is a Character of the cast, or the user; People met keeps only people the story made up.');
    }
}

// Loose ends (.scratch/open-threads/spec.md). Numbered from 147, the next free codes after the People met's.

/** A loose end set in the Loose ends sheet whose text has no letters or digits. */
export class LooseEndWithoutTextError extends AppError {
    constructor() {
        super('422.004.147', 'Give the loose end a few words, such as "I promised Nara the key by the festival".');
    }
}

/** A new open loose end when the Chat already keeps the most open ones. */
export class TooManyLooseEndsError extends AppError {
    constructor(max: number) {
        super('422.004.148', `This Chat already keeps ${max} loose ends open. Keep or break one to add another.`);
    }
}

/** A Place's room asked for in a Chat that has not been there (Map step 2b). Nothing changes. */
export class PlaceNotOpenError extends AppError {
    constructor() {
        super('403.004.143', "The story hasn't been to this Place yet, so its room is still closed.");
    }
}

/** A spot in a painted Room where nobody can stand (.scratch/painted-rooms/spec.md): off the ground, on a thing, behind a house or cut off. Nothing changes. */
export class NobodyCanStandThereError extends AppError {
    constructor() {
        super('422.004.149', 'Nobody can stand there.');
    }
}

// Move on, and Chapters (.scratch/scene-chapters/spec.md). Numbered from 090, clear of the codes other features add after 030.

/** A Move on to the Scene the Chat is already on, to free play from free play, to a Scene not in the Story, or in a Story with no Scenes. Nothing changes. */
export class NotAMoveError extends AppError {
    constructor() {
        super('422.004.090', 'Choose another Scene to move on to.');
    }
}

/** No Chapter with that id in this Chat: taken back with its Scene advance, or another Chat's. */
export class ChapterNotFoundError extends AppError {
    constructor() {
        super('404.004.091', 'Chapter not found in this Chat.');
    }
}

/** A Chapter summary saved with nothing but whitespace. Nothing changes. */
export class EmptyChapterError extends AppError {
    constructor() {
        super('422.004.092', 'Write something to save.');
    }
}

/** Try again on a Chapter whose summary did not fail: written, being written, or with no Messages. No call. */
export class ChapterNotFailedError extends AppError {
    constructor() {
        super('409.004.093', 'This Chapter has nothing to try again.');
    }
}

/** Starting or declining a Sudden event the story proposed, when the Chat shows no such proposal now (.scratch/ai-events/spec.md). Nothing changes. */
export class NoEventProposalError extends AppError {
    constructor() {
        super('409.004.041', 'That event is no longer on offer: the story has moved on.');
    }
}

// Turn a Chat into a novel (.scratch/chat-novel/spec.md). Numbered from 130.

/** Write all (or a write naming chapters) when every Book chapter that can be written is written and up to date. No call. */
export class NothingToWriteError extends AppError {
    constructor() {
        super('409.004.130', 'Every chapter of the Book is written and up to date.');
    }
}

/** A write for a Book chapter whose Chapter has no Messages, or was taken back. No call. */
export class BookChapterNotWritableError extends AppError {
    constructor(number: number) {
        super('422.004.131', `Chapter ${number} has nothing to write from: its Chapter is empty or was taken back.`);
    }
}

/** No Chapter and no Book chapter with that number in this Chat. */
export class BookChapterNotFoundError extends AppError {
    constructor() {
        super('404.004.132', 'Chapter not found in this Book.');
    }
}

/** An edit or a removal of a Book chapter while it is waiting to be written or being written. Nothing changes. */
export class BookChapterBusyError extends AppError {
    constructor() {
        super('409.004.133', 'This chapter is being written. Wait for it to finish.');
    }
}

/** An EPUB asked for while no Book chapter is written. */
export class EmptyBookError extends AppError {
    constructor() {
        super('409.004.134', 'Write a chapter of the Book first.');
    }
}

/** A Book chapter saved with a blank title or text. Nothing changes. */
export class EmptyBookChapterError extends AppError {
    constructor() {
        super('422.004.135', 'Give the chapter a title and some text.');
    }
}
