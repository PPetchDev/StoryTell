import { devicePreference } from './device-preference';

/**
 * Whether the Personas page's first-visit line has been shown on this device (brief
 * 2026-12-08-personas-gallery, 3.1). Blocked or empty storage reads as not seen, so the long line
 * simply shows again.
 */
export const personasHelperSeen = devicePreference<boolean>({
    key: 'storytell.personasHelperSeen',
    fallback: false,
    parse: (stored) => stored === '1',
    serialise: (seen) => (seen ? '1' : null),
});
