/**
 * The Chat's own icons, drawn once: the composer's tools, the send slot, Dictate and the Novel toggle
 * use them, and the Chat tour shows the very same ones (brief 2026-12-08-chat, section 9.4).
 */

import { QuoteIcon } from '@/components/icons';

/** ⚡ Suggest replies. */
export function SuggestGlyph({ size = 18 }: { size?: number }) {
    return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
            <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
        </svg>
    );
}

/** A bookmark: Saved replies. */
export function SavedGlyph({ size = 18 }: { size?: number }) {
    return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1z" />
        </svg>
    );
}

/** An asterisk: Action, *like this*. */
export function ActionGlyph({ size = 18 }: { size?: number }) {
    return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
            <path d="M12 4v16M5.1 8l13.8 8M5.1 16l13.8-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
    );
}

/**
 * Cue the Narrator: the app's quote mark, a few words of your own (the same one Bring back uses to put a
 * line into the Cue). Never a speaker: that reads as sound, as Read aloud (brief 2026-12-08-chat, review).
 */
export function CueGlyph({ size = 18 }: { size?: number }) {
    return <QuoteIcon size={size} />;
}

/** A paper plane: Send. */
export function SendGlyph({ size = 18 }: { size?: number }) {
    return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
            <path d="M3.4 20.4l17.4-7.5c.8-.4.8-1.5 0-1.8L3.4 3.6c-.7-.3-1.4.3-1.3 1l1.5 6.1c.1.4.5.7.9.8L12 12l-7.5.5c-.4 0-.8.4-.9.8l-1.5 6.1c-.1.7.6 1.3 1.3 1z" />
        </svg>
    );
}

/** A microphone: Dictate. */
export function MicGlyph({ size = 20 }: { size?: number }) {
    return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
        </svg>
    );
}

/** A figure over a text box, the speaker large and their words below: the Visual novel view. Filled while it is on. */
export function NovelGlyph({ on = false, size = 20 }: { on?: boolean; size?: number }) {
    return (
        <svg
            viewBox="0 0 24 24"
            width={size}
            height={size}
            aria-hidden="true"
            fill={on ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <circle cx="12" cy="6.5" r="2.5" />
            <path d="M7.5 14c.6-2.4 2.3-3.8 4.5-3.8s3.9 1.4 4.5 3.8" fill="none" />
            <rect x="3" y="15" width="18" height="6" rx="1.5" />
        </svg>
    );
}
