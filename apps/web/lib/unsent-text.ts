import { useEffect, useRef } from 'react';

/**
 * Unsent text (CONTEXT.md; .scratch/keep-a-half-written-message/spec.md): what the user has typed in
 * a Chat's composer and not sent, kept on this device per Chat until it is sent, erased, its Chat is
 * deleted here, or someone signs out here. It never sends itself.
 */
const PREFIX = 'storytell:unsent:';
const unsentKey = (chatId: number) => `${PREFIX}${chatId}`;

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
}

/** Forgets every Chat's Unsent text on this device: someone is signing out. */
export function forgetAllUnsentText(): void {
    try {
        const storage = window.localStorage;
        const keys: string[] = [];
        for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            if (key?.startsWith(PREFIX)) keys.push(key);
        }
        for (const key of keys) storage.removeItem(key);
    } catch {
        // Nothing could be kept, so nothing is left to forget.
    }
}

/**
 * Keeps the composer's text as the Chat's Unsent text. On opening, a kept text fills the composer
 * only if it is still empty, so a Branch's handed-off text wins. Until the composer holds some text
 * after that, an empty composer is the render before the restore landed, and is not written over it.
 * The Chat screen is keyed by its Chat, so `chatId` never changes under a mounted hook.
 */
export function useUnsentText(chatId: number, text: string, setText: (update: (current: string) => string) => void): void {
    const restoringRef = useRef(false);
    useEffect(() => {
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
}
