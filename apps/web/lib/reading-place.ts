import type { Message } from './chat';

/**
 * Where the user stopped reading a Chat (.scratch/pick-up-where-you-stopped/spec.md): the newest
 * Message read to its end, one per Chat on this device, shared by the thread and the Visual novel
 * view. It only moves forward. Kept in local storage like the Book's place; a storage error keeps
 * nothing, and the Chat opens as it always did.
 */
const PREFIX = 'storytell:reading:';
const readingKey = (chatId: number) => `${PREFIX}${chatId}`;

export function readReadingPlace(chatId: number): number | null {
    try {
        const raw = window.localStorage.getItem(readingKey(chatId));
        const id = raw === null ? NaN : Number(raw);
        return Number.isInteger(id) ? id : null;
    } catch {
        return null;
    }
}

/**
 * Moves the place to `messageId` when it comes after the place kept, in the Chat's order. A kept
 * place no longer among the Messages (taken back) gives way to any.
 */
export function saveReadingPlace(chatId: number, messageId: number, order: readonly number[]): void {
    const kept = readReadingPlace(chatId);
    if (kept !== null && order.indexOf(kept) >= order.indexOf(messageId)) return;
    try {
        window.localStorage.setItem(readingKey(chatId), String(messageId));
    } catch {
        // No storage (a private window): the Chat opens as it always did.
    }
}

/** Forgets a Chat's place: the Chat was deleted from this device. */
export function forgetReadingPlace(chatId: number): void {
    try {
        window.localStorage.removeItem(readingKey(chatId));
    } catch {
        // Nothing was kept.
    }
}

/** The AI Messages that came after the place: the first of them, and how many. */
export interface NewReplies {
    firstId: number;
    count: number;
}

/** What came after the place, or null when nothing did, or the place is unknown or gone. */
export function newRepliesSince(messages: readonly Message[], placeId: number | null): NewReplies | null {
    if (placeId === null) return null;
    const at = messages.findIndex((message) => message.id === placeId);
    if (at < 0) return null;
    const after = messages.slice(at + 1).filter((message) => message.kind === 'ai');
    return after.length === 0 ? null : { firstId: after[0].id, count: after.length };
}

/** "1 new reply", "3 new replies": the line's words and its accessible name. */
export const newRepliesLabel = (count: number): string => `${count} new ${count === 1 ? 'reply' : 'replies'}`;

/** The line's element id: the thread opens with it at the top. */
export const NEW_REPLIES_ID = 'new-replies';
