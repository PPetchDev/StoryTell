import { devicePreference } from './device-preference';

/**
 * Whether the Story editor's tour has been seen on this device (brief 2026-12-08-story-editor,
 * section 9). Blocked or empty storage reads as not seen; the helper keeps a dismissal for the tab.
 */
const editorTourSeen = devicePreference<boolean>({
    key: 'storytell.editorTourSeen',
    fallback: false,
    parse: (stored) => stored === '1',
    serialise: (seen) => (seen ? '1' : null),
});

export const setEditorTourSeen = editorTourSeen.set;

/** True once the editor tour has been finished or dismissed on this device; false while rendering on the server. */
export const useEditorTourSeen = editorTourSeen.useValue;
