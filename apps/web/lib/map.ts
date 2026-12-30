import { devicePreference } from './device-preference';
import { referenceImageUrl } from './story';
import { MetPlace, Place, PLACE_LIGHTS, PlacePictures } from './places';

// The Map (CONTEXT.md, "Map"; brief 2026-12-10-story-map-step-1): a look at the Story's Places. Nothing here writes.

export type MapView = 'map' | 'list';

/** Which view of the Map this device last used; the Map by default. */
const viewKeptAs = (key: string) =>
    devicePreference<MapView>({
        key,
        fallback: 'map',
        parse: (stored) => (stored === 'list' || stored === 'map' ? stored : null),
        serialise: (view) => (view === 'list' ? 'list' : null),
    });
const mapView = viewKeptAs('storytell.mapView');
/** Its own: a List chosen on the Map of dots says nothing of the painting, which its first opening must show. */
const paintedMapView = viewKeptAs('storytell.paintedMapView');

export const setMapView = mapView.set;
export const useMapView = mapView.useValue;
export const setPaintedMapView = paintedMapView.set;
export const usePaintedMapView = paintedMapView.useValue;

/** Characters on a Map cell: the first few, then a "+N" chip for the rest. */
export const MAP_BADGES_SHOWN = 3;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** How a Chat's Place sits among a Story's Places. */
export type CurrentPlace =
    | { kind: 'none' }
    /** There is no Chat: the Map was opened from the Story. */
    | { kind: 'no-chat' }
    | { kind: 'listed'; placeId: number; name: string }
    /** A Place the story named that is not one of the Story's Places. */
    | { kind: 'met'; name: string };

export function currentPlace(chat: { place: string | null } | null, places: readonly Place[]): CurrentPlace {
    if (chat === null) return { kind: 'no-chat' };
    const name = chat.place?.trim();
    if (!name) return { kind: 'none' };
    const listed = places.find((place) => same(place.name, name));
    return listed ? { kind: 'listed', placeId: listed.id, name: listed.name } : { kind: 'met', name };
}

/** The picture a Place shows small: Day, else Evening, else Night; the everyday ones only. */
export function placePicturePath(pictures: PlacePictures | undefined): string | null {
    if (!pictures) return null;
    for (const light of PLACE_LIGHTS) {
        const picture = pictures[light];
        if (picture && picture.status === 'ready' && picture.imagePath) return picture.imagePath;
    }
    return null;
}

export const placePictureUrl = (path: string | null, width: number): string | null => (path ? `${referenceImageUrl(path)}?w=${width}` : null);

/**
 * The width the Map asks a Place picture at: one of the API's THUMBNAIL_WIDTHS
 * (apps/api image-store.service.ts). The Map used to ask 160, which that list does not hold, and
 * every dot's picture answered 400 (owner order 2026-12-19: change the Map, not the API).
 */
export const MAP_PICTURE_WIDTH = 320;

/** Whether a Place's dot shows its picture: there is a URL, and it has not failed to load. */
export const showsPicture = (url: string | null, failedUrl: string | null): url is string => url !== null && url !== failedUrl;

/** The pictures of a met Place the story named, by the words it used. */
export function metPictures(met: readonly MetPlace[], name: string): PlacePictures | undefined {
    return met.find((one) => same(one.key, name))?.pictures;
}

/** "Mia, Rue" for the first two names, then "and N more". */
export function hereNames(names: readonly string[]): string {
    if (names.length <= 2) return names.join(', ');
    return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/** The three fills the placeholder badges cycle through, with the text each reads on. */
export const BADGE_FILLS = ['bg-accent-fill text-accent-text', 'bg-surface text-text', 'bg-quiet-fill text-text'] as const;
