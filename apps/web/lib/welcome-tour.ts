import { devicePreference } from './device-preference';

/**
 * Whether the first-run tour has been seen on this device (brief home-make-me, section 8). Blocked
 * or empty storage reads as not seen, so a tab whose storage is blocked keeps it dismissed only
 * until a reload (the helper holds the choice for the tab).
 */
const tourSeen = devicePreference<boolean>({
    key: 'storytell.tourSeen',
    fallback: false,
    parse: (stored) => stored === '1',
    serialise: (seen) => (seen ? '1' : null),
});

export const setTourSeen = tourSeen.set;

/** True once the tour has been finished or dismissed on this device; false while rendering on the server. */
export const useTourSeen = tourSeen.useValue;
