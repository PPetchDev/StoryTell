import { describe, expect, it } from 'vitest';

import type { Chat } from '../lib/chat';
import { barLine, nothingYet, recordRows, steerLine, whereLine } from '../lib/door';

const scene = { id: 4, name: 'The long night' } as Chat['currentScene'];
const end = (state: 'open' | 'kept') => ({ text: 'A promise', state }) as unknown as NonNullable<Chat['looseEnds']>[number];
const names = (id: number) => (id === 1 ? 'Mira' : null);

describe('the second line of the bar', () => {
    it('is the Place and the time, kept apart so only the Place is cut', () => {
        expect(barLine({ place: 'The bathhouse', timeOfDay: 'evening', currentScene: scene, identityName: 'Ash' })).toEqual({ where: 'The bathhouse', time: 'evening' });
    });
    it("is the Scene's name without a Place, and the identity without either", () => {
        expect(barLine({ place: null, timeOfDay: 'night', currentScene: scene, identityName: 'Ash' })).toEqual({ where: 'The long night', time: 'night' });
        expect(barLine({ place: null, timeOfDay: null, currentScene: null, identityName: 'Ash' })).toEqual({ where: 'as Ash', time: null });
    });
});

describe("the door's lines", () => {
    it('say what the Chat has, or a plain fixed line', () => {
        expect(whereLine({ place: 'The bathhouse', timeOfDay: 'evening', weather: 'rain' })).toBe('The bathhouse, evening, rain');
        expect(whereLine({ place: null, timeOfDay: 'night', weather: null })).toBe('Night');
        expect(whereLine({ place: null, timeOfDay: null, weather: null })).toBe("The Story's Places and who is here");
        expect(steerLine({ authorsNote: ' ', sittingOut: [] }, null)).toBe("Cue, note, who's in, ending");
        expect(steerLine({ authorsNote: 'Slow burn', sittingOut: [1, 2] }, 'rain')).toBe("Cue set. Author's note set. 2 sitting out");
    });
});

describe('the records on What has happened', () => {
    it('fold only where nothing was ever written; one the API left out is never called empty', () => {
        const rows = recordRows({ looseEnds: [end('kept')], people: [], items: undefined, facts: [], conditions: [{ characterId: null, condition: 'soaked' }, { characterId: 9, condition: 'gone' }] } as unknown as Chat, names);
        expect(rows.map(({ key, line, empty }) => [key, line, empty])).toEqual([
            ['loose', 'None open', false],
            ['people', '0', true],
            ['items', 'Who has what', false],
            ['facts', '0', true],
            ['conditions', 'You: soaked', false],
        ]);
        expect(nothingYet(rows.filter((row) => row.empty))).toBe('Nothing yet: people met, established facts');
    });
});
