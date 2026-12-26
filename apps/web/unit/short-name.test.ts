import { describe, expect, it } from 'vitest';

import { shortNames } from '../lib/short-name';

const short = (...names: string[]) => [...shortNames(names.map((name, id) => ({ id, name }))).values()];

describe('shortNames', () => {
    it('is the given name, after any title', () => {
        expect(short('Oriel Vane', 'Dame Petra Lind', 'Lady Maud d’Orme', 'Princess Ilse of Farrow', 'Dr. Tomas Reed', 'Captain Sir Hugh Penn')).toEqual(['Oriel', 'Petra', 'Maud', 'Ilse', 'Tomas', 'Hugh']);
        expect(short('Mira')).toEqual(['Mira']);
    });
    it('is the nickname where one stands in quotes', () => {
        expect(short('Wilhelmina "Bill" Harrow', 'Augusta “Gus” Pell')).toEqual(['Bill', 'Gus']);
    });
    it('stays whole where two would be called the same, or where no word of it is a name', () => {
        expect(short('Anna Vale', 'Lady Anna Reed', 'Tam')).toEqual(['Anna Vale', 'Lady Anna Reed', 'Tam']);
        expect(short('The Captain', 'Old Marrow', 'Mother', 'J. Cole', 'คุณหญิง มาลี')).toEqual(['The Captain', 'Old Marrow', 'Mother', 'J. Cole', 'คุณหญิง มาลี']);
    });
});
