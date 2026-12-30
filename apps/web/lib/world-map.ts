import type { Place, PlaceLight, PlacePictures } from './places';
import type { RoomsList } from './room';

// Which Places are met where (CONTEXT.md, "World Map" and "Inside"; brief 2026-12-30-world-map-brief): the World Map shows
// the big ones, and whoever goes into one finds those inside it and the ways out. No React here.

type Known = Pick<Place, 'id' | 'name' | 'insideId'>;

/** The Places the World Map shows: those that lie inside none. */
export const bigPlaces = <T extends Known>(places: readonly T[]): T[] => places.filter((place) => place.insideId === null);

/** What a player may read of the author's list, where no Chat says what it has seen: nothing hidden, nor what lies inside that. */
export function openlyShown<T extends Known & { hiddenUntilVisited?: boolean }>(places: readonly T[]): T[] {
    const hidden = new Set(places.filter((place) => place.hiddenUntilVisited).map((place) => place.id));
    return places.filter((place) => !hidden.has(place.id) && (place.insideId === null || !hidden.has(place.insideId)));
}

/** The big Place that one lies inside; null for a big one. */
export function biggerOf<T extends Known>(places: readonly T[], id: number | null): T | null {
    const insideId = places.find((place) => place.id === id)?.insideId ?? null;
    return insideId === null ? null : (places.find((place) => place.id === insideId) ?? null);
}

/** Where the story is, for whoever stands at `here`: its Place, then the big one that lies in, as a door to that is on the way. Empty when it is here or nowhere. */
export function towardsStory(places: readonly Known[], here: number, current: number | null): number[] {
    if (current === null || current === here) return [];
    const bigger = biggerOf(places, current)?.id;
    return bigger === undefined || bigger === here ? [current] : [current, bigger];
}

/** The door to name first: one that leads to where the story is, else the first open one in the Room's data. */
export function firstWay<T extends { toPlaceId: number; open: boolean }>(doors: readonly T[], towards: readonly number[]): T | null {
    const open = doors.filter((door) => door.open);
    for (const id of towards) {
        const door = open.find((one) => one.toPlaceId === id);
        if (door) return door;
    }
    return open[0] ?? null;
}

/** One line of "In this Place". */
export interface WayRow<D> {
    placeId: number;
    name: string;
    open: boolean;
    storyHere: boolean;
    /** The door there from here; null when it is reached without one. */
    door: D | null;
}

/** The two lists of "In this Place": what lies inside it, door or not, and where its other doors lead. */
export function waysOf<D extends { toPlaceId: number; open: boolean }>(
    here: number,
    doors: readonly D[],
    { places, rooms, current }: { places: readonly Known[]; rooms: RoomsList['places']; current: number | null },
): { inside: WayRow<D>[]; out: WayRow<D>[] } {
    const isOpen = new Map(rooms.map((one) => [one.id, one.open]));
    const row = (place: Known, door: D | null): WayRow<D> => ({ placeId: place.id, name: place.name, open: door?.open ?? isOpen.get(place.id) ?? false, storyHere: place.id === current, door });
    const order = (one: WayRow<D>) => (one.storyHere ? 0 : one.open ? 1 : 2);
    const sorted = (rows: WayRow<D>[]) => rows.map((one, i) => ({ one, i })).sort((a, b) => order(a.one) - order(b.one) || a.i - b.i).map(({ one }) => one);

    const inside = places.filter((place) => place.insideId === here).map((place) => row(place, doors.find((door) => door.toPlaceId === place.id) ?? null));
    const known = new Map(places.map((place) => [place.id, place]));
    const bigger = biggerOf(places, here);
    const out = doors.flatMap((door) => {
        const place = known.get(door.toPlaceId);
        return !place || place.insideId === here || place.id === bigger?.id ? [] : [row(place, door)];
    });
    // Whoever is inside has been at the big one too.
    const back = bigger ? [{ ...row(bigger, doors.find((door) => door.toPlaceId === bigger.id) ?? null), open: true }] : [];
    return { inside: sorted(inside), out: [...back, ...sorted(out)] };
}

/** The List beside a painted World Map: every big Place with those inside it under it, where the story is first in both. */
export function listOrder<T extends Known>(places: readonly T[], current: number | null): T[] {
    const first = (rows: T[], id: number | null | undefined) => [...rows.filter((place) => place.id === id), ...rows.filter((place) => place.id !== id)];
    return first(bigPlaces(places), biggerOf(places, current)?.id ?? current).flatMap((big) => [big, ...first(places.filter((place) => place.insideId === big.id), current)]);
}

/** One tap from a big Place towards the story: by a door here, at once into what lies inside without one, else by the World Map. Null when it is here or nowhere, and in a Place inside another, whose way is the big one. */
export function wayToStory<D extends { toPlaceId: number; open: boolean }>(places: readonly Known[], here: number, current: number | null, doors: readonly D[]): { by: 'door'; door: D } | { by: 'inside'; placeId: number; name: string } | { by: 'map' } | null {
    const story = places.find((place) => place.id === current);
    if (!story || current === here || biggerOf(places, here)) return null;
    const towards = towardsStory(places, here, current);
    const door = firstWay(doors.filter((one) => towards.includes(one.toPlaceId)), towards);
    if (door) return { by: 'door', door };
    return story.insideId === here ? { by: 'inside', placeId: story.id, name: story.name } : { by: 'map' };
}

/** The line under a Place's name. */
export function whereTheStoryIs(places: readonly Known[], here: number, current: number | null): string | null {
    const bigger = biggerOf(places, here);
    if (current === here) return bigger ? `In ${bigger.name}. The story is here.` : 'The story is here.';
    if (bigger) return `In ${bigger.name}`;
    const story = places.find((place) => place.id === current);
    return story ? `The story is at ${story.name}.` : null;
}

/** The picture of a Place in this light, else in the next one there is. */
export function pictureInLight(pictures: PlacePictures | undefined, light: PlaceLight): string | null {
    for (const one of [light, 'day', 'evening', 'night'] as const) {
        const picture = pictures?.[one];
        if (picture?.status === 'ready' && picture.imagePath) return picture.imagePath;
    }
    return null;
}
