import { describe, expect, it } from 'vitest';

import { biggerOf, bigPlaces, firstWay, listOrder, openlyShown, pictureInLight, towardsStory, waysOf, wayToStory, whereTheStoryIs } from '../lib/world-map';

const place = (id: number, name: string, insideId: number | null = null, hiddenUntilVisited = false) => ({ id, name, insideId, hiddenUntilVisited });
const [VALCREST, PALACE, ARCHIVES, VILLAGE, TEA, GREEN, WOOD, LAKE, BENEATH] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const PLACES = [place(VALCREST, 'Valcrest'), place(PALACE, 'The Opal Palace', VALCREST), place(ARCHIVES, 'The Royal Archives', VALCREST), place(VILLAGE, 'Brambleford'), place(TEA, 'Brambleford Tea House', VILLAGE), place(GREEN, 'Brambleford Green', VILLAGE), place(WOOD, 'The Hushwood'), place(LAKE, 'Mirror Lake'), place(BENEATH, 'Beneath Mirror Lake', LAKE, true)];
const rooms = (...open: number[]) => PLACES.map(({ id }) => ({ id, open: open.includes(id) }));
const door = (toPlaceId: number, open = true) => ({ toPlaceId, open });
const names = (rows: Array<{ name: string }>) => rows.map((one) => one.name);

describe('the World Map', () => {
    it('shows the Places inside none, in the order of the Story', () => {
        expect(names(bigPlaces(PLACES))).toEqual(['Valcrest', 'Brambleford', 'The Hushwood', 'Mirror Lake']);
        expect(biggerOf(PLACES, GREEN)?.name).toBe('Brambleford');
        expect(biggerOf(PLACES, VILLAGE)).toBeNull();
    });

    it('with no Chat, tells nothing of a hidden Place nor of what lies inside one', () => {
        expect(names(openlyShown(PLACES))).not.toContain('Beneath Mirror Lake');
        const hiddenLake = PLACES.map((one) => ({ ...one, hiddenUntilVisited: one.id === LAKE }));
        expect(names(openlyShown(hiddenLake)).filter((name) => /Mirror/.test(name))).toEqual([]);
    });
});

describe('the door named at first look', () => {
    const doors = [door(TEA), door(VALCREST), door(GREEN)];

    it('leads to where the story is, or to the big Place that lies in', () => {
        expect(firstWay(doors, towardsStory(PLACES, VILLAGE, GREEN))?.toPlaceId).toBe(GREEN);
        expect(firstWay(doors, towardsStory(PLACES, VILLAGE, PALACE))?.toPlaceId).toBe(VALCREST);
        expect(firstWay([door(WOOD), door(VILLAGE)], towardsStory(PLACES, TEA, GREEN))?.toPlaceId, 'from one inside to its neighbour').toBe(VILLAGE);
    });

    it('is the first open one when the story is here, nowhere, out of reach or behind a closed door; none when none is open', () => {
        for (const current of [VILLAGE, null, LAKE]) expect(firstWay(doors, towardsStory(PLACES, VILLAGE, current))?.toPlaceId).toBe(TEA);
        expect(firstWay([door(TEA), door(GREEN, false)], [GREEN])?.toPlaceId).toBe(TEA);
        expect(firstWay([door(TEA, false)], [TEA])).toBeNull();
    });
});

describe('In this Place', () => {
    it('in a big one: those inside, with a door or without, first where the story is, then the open, then the closed; the other doors are ways out', () => {
        const doors = [door(PALACE, false), door(VILLAGE)];
        const { inside, out } = waysOf(VALCREST, doors, { places: PLACES, rooms: rooms(VALCREST, VILLAGE, ARCHIVES), current: ARCHIVES });
        expect(inside.map(({ name, open, storyHere, door: way }) => [name, open, storyHere, way !== null])).toEqual([['The Royal Archives', true, true, false], ['The Opal Palace', false, false, true]]);
        expect(names(out)).toEqual(['Brambleford']);
    });

    it('in one inside: the big one comes first and is always open, even with no door there', () => {
        const { inside, out } = waysOf(ARCHIVES, [door(PALACE)], { places: PLACES, rooms: [], current: null });
        expect(inside).toEqual([]);
        expect(out.map(({ name, open, door: way }) => [name, open, way !== null])).toEqual([['Valcrest', true, false], ['The Opal Palace', true, true]]);
    });

    it('in a Story without any inside: every door is a way out, and nothing else is listed', () => {
        const flat = PLACES.map((one) => ({ ...one, insideId: null }));
        const { inside, out } = waysOf(VILLAGE, [door(TEA, false), door(GREEN)], { places: flat, rooms: rooms(GREEN), current: null });
        expect(inside).toEqual([]);
        expect(names(out)).toEqual(['Brambleford Green', 'Brambleford Tea House']);
    });

    it('never names a door to a Place the Chat was not told of', () => {
        const { inside, out } = waysOf(LAKE, [door(BENEATH, false), door(WOOD)], { places: PLACES.filter((one) => one.id !== BENEATH), rooms: rooms(LAKE), current: LAKE });
        expect(names([...inside, ...out])).toEqual(['The Hushwood']);
    });
});

describe('the line under the name', () => {
    it('says where the story is', () => {
        expect(whereTheStoryIs(PLACES, VILLAGE, GREEN)).toBe('The story is at Brambleford Green.');
        expect(whereTheStoryIs(PLACES, VILLAGE, VILLAGE)).toBe('The story is here.');
        expect(whereTheStoryIs(PLACES, GREEN, GREEN)).toBe('In Brambleford. The story is here.');
        expect(whereTheStoryIs(PLACES, TEA, GREEN)).toBe('In Brambleford');
        expect(whereTheStoryIs(PLACES, VILLAGE, null)).toBeNull();
    });

    it('is a way towards the story from every big Place: a door, else at once inside, else the World Map', () => {
        const [toGreen, toVillage] = [door(GREEN), door(VILLAGE)];
        expect(wayToStory(PLACES, VILLAGE, GREEN, [door(TEA), toGreen])).toEqual({ by: 'door', door: toGreen });
        expect(wayToStory(PLACES, WOOD, GREEN, [door(LAKE), toVillage]), 'by the big Place it lies in').toEqual({ by: 'door', door: toVillage });
        expect(wayToStory(PLACES, VALCREST, ARCHIVES, [door(PALACE)])).toEqual({ by: 'inside', placeId: ARCHIVES, name: 'The Royal Archives' });
        expect(wayToStory(PLACES, LAKE, GREEN, [door(WOOD)]), 'never a door that leads elsewhere').toEqual({ by: 'map' });
        expect(wayToStory(PLACES, WOOD, GREEN, [door(VILLAGE, false)]), 'nor a closed one').toEqual({ by: 'map' });
        for (const [here, current] of [[VILLAGE, VILLAGE], [VILLAGE, null], [TEA, GREEN]] as const) expect(wayToStory(PLACES, here, current, [toGreen])).toBeNull();
    });
});

describe('the List beside a painted World Map', () => {
    it('has the big Place with the story first, and in it the Place of the story; the rest as the Story lists them', () => {
        const told = PLACES.filter((one) => one.id !== BENEATH);
        expect(names(listOrder(told, GREEN))).toEqual(['Brambleford', 'Brambleford Green', 'Brambleford Tea House', 'Valcrest', 'The Opal Palace', 'The Royal Archives', 'The Hushwood', 'Mirror Lake']);
        expect(names(listOrder(told, WOOD))[0]).toBe('The Hushwood');
        expect(names(listOrder(told, null))).toEqual(['Valcrest', 'The Opal Palace', 'The Royal Archives', 'Brambleford', 'Brambleford Tea House', 'Brambleford Green', 'The Hushwood', 'Mirror Lake']);
    });
});

it('a Place shows its picture in the light of the hour, else by day, evening and night', () => {
    const ready = (imagePath: string) => ({ status: 'ready' as const, imagePath });
    expect(pictureInLight({ day: ready('d'), evening: null, night: ready('n') }, 'night')).toBe('n');
    expect(pictureInLight({ day: ready('d'), evening: null, night: ready('n') }, 'evening')).toBe('d');
    expect(pictureInLight({ day: { status: 'drawing', imagePath: null }, evening: null, night: ready('n') }, 'day')).toBe('n');
    expect(pictureInLight(undefined, 'day')).toBeNull();
});
