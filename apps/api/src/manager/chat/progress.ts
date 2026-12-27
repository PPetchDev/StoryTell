import { BackgroundStatus } from '../../model/chat/entities/message.entity.js';

/** What is still being worked out after a reply (.scratch/speed/issues/02-after-a-reply.md). */
export interface ChatProgress {
    /** The newest reply's Judge or Memory extraction is pending, or Diary entries are being written. */
    working: boolean;
    /** A word to compare: another one when a part of the work has ended, or another Message is the newest. */
    state: string;
}

/** The newest AI Message with background calls, as far as they go. */
export interface ReplyProgress {
    id: number;
    stateRevision: number;
    versionOrdinal: number | null;
    judgeStatus: BackgroundStatus | null;
    memoryStatus: BackgroundStatus | null;
}

/** The newest row of each kind the work writes after the Judge and Memory extraction; 0 for none. */
export interface LaterRecords {
    diaryId: number;
    meanwhileId: number;
    bondChangeId: number;
}

/**
 * The one reckoning behind the Chat's `progress` and the small read of it, so the two can be compared.
 * `state` moves at most three times after a reply: the Judge done, Memory extraction done, the Diary
 * done. So the Diary counts only once both calls are in, and its entries only once all are.
 */
export function chatProgress(newestMessageId: number | null, reply: ReplyProgress | null, diaryWriting: boolean, later: LaterRecords): ChatProgress {
    const calls = [reply?.judgeStatus ?? null, reply?.memoryStatus ?? null];
    const called = calls.includes(BackgroundStatus.Pending);
    const working = called || diaryWriting;
    const at = [newestMessageId ?? 0, reply?.id ?? 0, reply?.stateRevision ?? 0, reply?.versionOrdinal ?? 1].join('.');
    const after = called ? '' : diaryWriting ? ',writing' : `,${[later.diaryId, later.meanwhileId, later.bondChangeId].join('.')}`;
    return { working, state: `${at}:${calls.map((status) => status ?? 'none').join(',')}${after}` };
}

/** The newest AI Message whose background calls ran, as the web's `latestReply` finds it. `messages` oldest first. */
export function newestReplyOf<T extends Pick<ReplyProgress, 'judgeStatus' | 'memoryStatus'>>(messages: readonly T[]): T | null {
    return messages.findLast((message) => (message.judgeStatus ?? null) !== null || (message.memoryStatus ?? null) !== null) ?? null;
}
