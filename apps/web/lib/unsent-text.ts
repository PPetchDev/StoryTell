import { useEffect, useRef } from 'react';

import type { Message } from './chat';

/**
 * Unsent text (CONTEXT.md; .scratch/keep-a-half-written-message/spec.md): what the user has typed in
 * a Chat's composer and not sent, kept on this device per Chat until it is sent, erased, its Chat is
 * deleted here, or someone signs out here. It never sends itself.
 */
const PREFIX = 'storytell:unsent:';
const unsentKey = (chatId: number) => `${PREFIX}${chatId}`;
const sendKey = (chatId: number) => `${PREFIX}send:${chatId}`;

/**
 * A Send whose Message has not been seen in the Chat yet. The composer empties as a Send starts, so
 * until then this keeps its words (.scratch/backlog/issues/16-keep-the-text-of-a-lost-send.md). It
 * belongs to the tab it was made in (`sessionStorage`): it outlives a reload, and no other tab sees it.
 */
interface OpenSend {
    at: number;
    /** What the user typed. */
    typed: string;
    /** What was sent: `typed` after the Replace rules. */
    sent: string;
    /** The Chat's newest Message as it was sent; its own Message comes after it. */
    after: number;
    /** Its words are in the Unsent text again. */
    putBack: boolean;
}

function readSend(chatId: number): OpenSend | null {
    try {
        return JSON.parse(window.sessionStorage.getItem(sendKey(chatId)) ?? 'null') as OpenSend | null;
    } catch {
        return null;
    }
}

function saveSend(chatId: number, send: OpenSend | null): void {
    try {
        if (send === null) window.sessionStorage.removeItem(sendKey(chatId));
        else window.sessionStorage.setItem(sendKey(chatId), JSON.stringify(send));
    } catch {
        // As in saveUnsent.
    }
}

const arrived = (send: OpenSend, messages: Message[]) =>
    messages.some((message) => message.kind === 'user' && message.id > send.after && message.text === send.sent);

/** The words of a lost Send, with what was typed after it kept below. */
const withLost = (typed: string, current: string) => (current === '' ? typed : `${typed}\n\n${current}`);

/** The same undone; words the user has changed since are theirs, and stay. */
function withoutLost(typed: string, current: string): string {
    if (current === typed) return '';
    return current.startsWith(`${typed}\n\n`) ? current.slice(typed.length + 2) : current;
}

function readUnsent(chatId: number): string {
    try {
        return window.localStorage.getItem(unsentKey(chatId)) ?? '';
    } catch {
        // No storage (a private window): the composer works from memory only.
        return '';
    }
}

function saveUnsent(chatId: number, text: string): void {
    try {
        if (text === '') window.localStorage.removeItem(unsentKey(chatId));
        else window.localStorage.setItem(unsentKey(chatId), text);
    } catch {
        // As above; a full quota keeps the text in memory only.
    }
}

/** Forgets one Chat's Unsent text: the Chat was deleted from this device. */
export function forgetUnsentText(chatId: number): void {
    saveUnsent(chatId, '');
    saveSend(chatId, null);
}

/** Forgets every Chat's Unsent text on this device: someone is signing out. */
export function forgetAllUnsentText(): void {
    try {
        for (const storage of [window.localStorage, window.sessionStorage]) {
            for (const key of Object.keys(storage)) if (key.startsWith(PREFIX)) storage.removeItem(key);
        }
    } catch {
        // Nothing could be kept, so nothing is left to forget.
    }
}

/**
 * An edit of a Message that was saved and never reached the API, by the Message's id: its edit box opens
 * with these words again. In this tab's memory only, as an open edit is.
 */
const lostEdits = new Map<number, string>();
export const keepLostEdit = (messageId: number, text: string) => void lostEdits.set(messageId, text);
export const lostEditOf = (messageId: number) => lostEdits.get(messageId);
export const forgetLostEdit = (messageId: number) => void lostEdits.delete(messageId);

/**
 * Keeps the composer's text as the Chat's Unsent text. On opening, a kept text fills the composer
 * only if it is still empty, so a Branch's handed-off text wins. Until the composer holds some text
 * after that, an empty composer is the render before the restore landed, and is not written over it.
 * The Chat screen is keyed by its Chat, so `chatId` never changes under a mounted hook.
 *
 * `sending` keeps the words of a Send until its Message shows in `messages`. A Chat opened without
 * that Message gets them back in the composer; if it shows after all, that copy goes.
 */
export function useUnsentText(chatId: number, text: string, setText: (update: (current: string) => string) => void, messages: Message[]) {
    const restoringRef = useRef(false);
    // Before the restore below, so a Send that arrived is never put back.
    useEffect(() => {
        const send = readSend(chatId);
        if (!send || !arrived(send, messages)) return;
        saveSend(chatId, null);
        if (!send.putBack) return;
        saveUnsent(chatId, withoutLost(send.typed, readUnsent(chatId)));
        setText((current) => withoutLost(send.typed, current));
    }, [chatId, messages, setText]);
    useEffect(() => {
        const send = readSend(chatId);
        if (send && !send.putBack) {
            saveSend(chatId, { ...send, putBack: true });
            saveUnsent(chatId, withLost(send.typed, readUnsent(chatId)));
        }
        const kept = readUnsent(chatId);
        if (kept === '') return;
        restoringRef.current = true;
        setText((current) => (current === '' ? kept : current));
    }, [chatId, setText]);
    useEffect(() => {
        if (restoringRef.current) {
            if (text === '') return;
            restoringRef.current = false;
        }
        saveUnsent(chatId, text);
    }, [chatId, text]);

    const sending = (typed: string, sent: string) => {
        const send: OpenSend = { at: Date.now(), typed, sent, after: Math.max(0, ...messages.map((message) => message.id)), putBack: false };
        saveSend(chatId, send);
        return {
            /** Whether its own Message is there; a Chat that grew may have grown in another tab. */
            arrived: (stored: Message[]) => arrived(send, stored),
            /** Its Message isn't there, or nobody knows: the words are Unsent text again, on the device before the page can go. */
            putBack: () => {
                const open = readSend(chatId);
                // The Chat was opened again meanwhile, and has them back already.
                if (open && (open.at !== send.at || open.putBack)) return;
                saveSend(chatId, { ...send, putBack: true });
                saveUnsent(chatId, withLost(typed, readUnsent(chatId)));
                setText((current) => withLost(typed, current));
            },
        };
    };
    return { sending };
}
