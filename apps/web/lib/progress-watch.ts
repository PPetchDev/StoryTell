import { type Dispatch, type SetStateAction, useEffect, useRef } from 'react';

import { ApiError, apiFetch } from './api';
import { backgroundPending, type Chat, chatApi } from './chat';

/** How often the API is asked while the work after a reply runs: it takes about 13 seconds, a minute at most. */
const ASK_MS = 1_000;
const USUAL_ASKS = 60;
/** Past that, more and more seldom, up to this: a restart can leave it pending for good. */
const SELDOM_MS = 60_000;
/** One question with no answer in this time is let go, and asked again. */
const SILENT_MS = 10_000;

/** The wait before the next question, after `asks` of them brought nothing new. */
export function askAfter(asks: number): number {
    return asks < USUAL_ASKS ? ASK_MS : Math.min(SELDOM_MS, ASK_MS * 1.5 ** (asks - USUAL_ASKS + 1));
}

/**
 * Follows the Judge, Memory extraction and Diary after a reply (.scratch/speed/issues/02-after-a-reply.md):
 * asks the small `/progress`, and reads the whole Chat only when it says that one of them ended. The
 * last to end is one too, so there is no other read. Nothing is asked in a hidden tab; seen again, at once.
 */
export function useProgressWatch(chat: Chat, setChat: Dispatch<SetStateAction<Chat>>): void {
    /** How often the same state was answered, kept while something else of the Chat on screen changes. */
    const asked = useRef({ state: '', times: 0 });
    useEffect(() => {
        const working = chat.progress ? chat.progress.working : backgroundPending(chat);
        if (!working) return;
        const known = chat.progress?.state ?? '';
        if (asked.current.state !== known) asked.current = { state: known, times: 0 };
        let timer: ReturnType<typeof setTimeout> | undefined;
        let reading: AbortController | null = null;

        const rest = () => {
            clearTimeout(timer);
            reading?.abort();
            reading = null;
        };
        const wait = () => {
            timer = setTimeout(() => void ask(), askAfter(asked.current.times));
        };
        const ask = async () => {
            clearTimeout(timer);
            asked.current.times += 1;
            const own = new AbortController();
            reading = own;
            try {
                // An older API sends no `progress`: then the Chat itself is the question, as it was.
                if (chat.progress) {
                    const question = new AbortController();
                    const drop = () => question.abort();
                    const silence = setTimeout(drop, SILENT_MS);
                    own.signal.addEventListener('abort', drop);
                    const now = await chatApi.progress(chat.storyId, chat.id, question.signal).finally(() => clearTimeout(silence));
                    if (own.signal.aborted) return;
                    if (now.state === known) return wait();
                }
                const whole = await apiFetch<Chat>(`/stories/${chat.storyId}/chats/${chat.id}`, { signal: own.signal });
                // The new Chat starts this effect afresh, from its own `progress`.
                if (!own.signal.aborted) setChat(whole);
            } catch (caught) {
                if (own.signal.aborted) return;
                // The Chat is gone or closed to this user: asking again answers the same. Anything else may pass.
                if (caught instanceof ApiError && caught.status < 500) return;
                wait();
            }
        };
        const onVisibility = () => {
            rest();
            if (document.visibilityState !== 'hidden') void ask();
        };

        if (document.visibilityState !== 'hidden') wait();
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            rest();
        };
    }, [chat, setChat]);
}
