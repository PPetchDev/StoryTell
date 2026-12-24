import { type Dispatch, type SetStateAction, useEffect } from 'react';

import { ApiError } from './api';
import { backgroundPending, type Chat, chatApi } from './chat';

/** How often the stage is re-read while only its drawings run: a picture takes about 25 seconds. */
const STAGE_POLL_MS = 5_000;

/**
 * Follows the dressed stage while it draws and nothing else of the Chat is under way
 * (.scratch/living-stage/issues/08-light-watching.md): reads `/stage`, never the whole Chat, and
 * changes only `stage` in the Chat on screen. While the reply's background calls run, the screen
 * re-reads the whole Chat, the stage with it, so this waits. Nothing is read in a hidden tab; seen
 * again, it reads at once.
 */
export function useStageWatch(chat: Chat, setChat: Dispatch<SetStateAction<Chat>>): void {
    useEffect(() => {
        if (backgroundPending(chat) || !((chat.stage?.drawing ?? 0) > 0)) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let reading: AbortController | null = null;

        const rest = () => {
            clearTimeout(timer);
            reading?.abort();
            reading = null;
        };
        const wait = () => {
            timer = setTimeout(() => void read(), STAGE_POLL_MS);
        };
        const read = async () => {
            const own = new AbortController();
            reading = own;
            try {
                const { stage } = await chatApi.stage(chat.storyId, chat.id, own.signal);
                if (own.signal.aborted) return;
                // The same stage changes nothing, so a long thread is not drawn again for it.
                if (JSON.stringify(stage) !== JSON.stringify(chat.stage)) {
                    // Only on the Chat it was asked for: after a new reply or a rollback it is an old stage.
                    setChat((current) => (current === chat ? { ...current, stage } : current));
                }
            } catch (caught) {
                if (own.signal.aborted) return;
                // The Chat is gone or closed to this user: asking again answers the same. Out of reach for a
                // moment, or an error there, it waits and asks again: the reader asked for nothing just now.
                if (caught instanceof ApiError && caught.status < 500) return;
            }
            // A changed stage starts this effect afresh, which clears this wait.
            wait();
        };
        const onVisibility = () => {
            rest();
            if (document.visibilityState !== 'hidden') void read();
        };

        if (document.visibilityState !== 'hidden') wait();
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            rest();
        };
    }, [chat, setChat]);
}
