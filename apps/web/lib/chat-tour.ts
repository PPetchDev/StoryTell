import { devicePreference } from './device-preference';

/**
 * Whether the Chat tour has been seen on this device (brief 2026-12-08-chat, section 9.2). Blocked
 * or empty storage reads as not seen; the helper keeps a dismissal for the tab, so it never comes
 * back by itself before a reload.
 */
const chatTourSeen = devicePreference<boolean>({
    key: 'storytell.chatTourSeen',
    fallback: false,
    parse: (stored) => stored === '1',
    serialise: (seen) => (seen ? '1' : null),
});

export const setChatTourSeen = chatTourSeen.set;

/** True once the Chat tour has been finished or dismissed on this device; false while rendering on the server. */
export const useChatTourSeen = chatTourSeen.useValue;

/**
 * Whether the Visual novel view's first-use band has been put away with Got it (brief 2026-12-08-chat,
 * section 10, N2). Separate from the Chat tour.
 */
const novelHintSeen = devicePreference<boolean>({
    key: 'storytell.novelHintSeen',
    fallback: false,
    parse: (stored) => stored === '1',
    serialise: (seen) => (seen ? '1' : null),
});

export const setNovelHintSeen = novelHintSeen.set;

export const useNovelHintSeen = novelHintSeen.useValue;
