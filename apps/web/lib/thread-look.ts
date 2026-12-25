import { devicePreference } from './device-preference';

/**
 * Whether the Chat's thread shows a large picture of who speaks (Settings, "Pictures in the Chat").
 * Kept in this browser's storage; On until it is turned off.
 */
const threadPictures = devicePreference<boolean>({
    key: 'storytell.threadPictures',
    fallback: true,
    parse: (stored) => (stored === 'on' ? true : stored === 'off' ? false : null),
    serialise: (on) => (on ? 'on' : 'off'),
});

/** Whether the thread reads like a novel (Settings, "Chat text"), or as chat bubbles. Novel until it is changed. */
const threadNovel = devicePreference<boolean>({
    key: 'storytell.threadText',
    fallback: true,
    parse: (stored) => (stored === 'novel' ? true : stored === 'bubbles' ? false : null),
    serialise: (novel) => (novel ? 'novel' : 'bubbles'),
});

export const setThreadPictures = threadPictures.set;

/** This device's choice; On while rendering on the server. */
export const useThreadPictures = threadPictures.useValue;

export const setThreadNovel = threadNovel.set;

/** This device's choice; Novel while rendering on the server. */
export const useThreadNovel = threadNovel.useValue;
