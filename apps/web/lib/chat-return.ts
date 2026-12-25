/**
 * Where the thread stood when a row of "About this Chat" (or the panel beside the Chat) led to the
 * Map, the pictures or another page: coming back opens it there again, once. Kept for the tab only.
 */
export interface ChatPlace {
    messageId: number;
    /** How far the Message's top was above the thread's, in px; the thread only. */
    offset?: number;
    /** The step on show; the Visual novel view only. */
    step?: string;
    /** The newest Message then: with another one since, the Chat opens as it always does. */
    newestId: number;
}

const keyOf = (chatId: number) => `storytell:return:${chatId}`;

export function keepChatPlace(chatId: number, place: ChatPlace | null): void {
    try {
        if (place) window.sessionStorage.setItem(keyOf(chatId), JSON.stringify(place));
        else window.sessionStorage.removeItem(keyOf(chatId));
    } catch {
        // No storage (a private window): the Chat opens as it always did.
    }
}

/** The place kept, when it still stands: no Message has come or gone at the end since. */
export function readChatPlace(chatId: number, newestId: number | null): ChatPlace | null {
    try {
        const place = JSON.parse(window.sessionStorage.getItem(keyOf(chatId)) ?? 'null') as ChatPlace | null;
        return place && place.newestId === newestId ? place : null;
    } catch {
        return null;
    }
}
