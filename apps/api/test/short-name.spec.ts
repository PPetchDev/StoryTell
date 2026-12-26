import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { TITLES } from '../src/manager/chat/names.js';
import { shortName } from '../src/manager/story/short-name.js';

// .scratch/ink-look/issues/01-signature-and-last-line-api.md: Home calls a speaker as the Chat does. The Chat's rule is the web's.

type ShortNames = (cast: readonly { id: number; name: string }[]) => ReadonlyMap<number, string>;

const ours = (cast: readonly string[]) => cast.map((name, index) => shortName(name, cast.filter((_other, at) => at !== index)));

const CASTS = [
    ['Oriel Vane', 'Dame Petra Lind', 'Dr. Tomas Reed', 'Captain Sir Hugh Penn', 'Princess Ilse of Farrow'],
    ['Wilhelmina "Bill" Harrow', 'Augusta “Gus” Pell', 'Bill Stone'],
    ['Anna Vale', 'Lady Anna Reed', 'anna', 'Tam'],
    ['The Captain', 'Old Marrow', 'Mother', 'J. Cole', 'คุณหญิง มาลี', 'มาลี', ' Two  Spaces ', 'Vane, Oriel', ''],
    [...TITLES, ...[...TITLES].map((title, index) => `${title} Name${index}`)],
];

describe('shortName', () => {
    it('is the given name, a nickname in quotes, and whole when two would be called the same', () => {
        expect(ours(CASTS[0])).toEqual(['Oriel', 'Petra', 'Tomas', 'Hugh', 'Ilse']);
        expect(ours(CASTS[1])).toEqual(['Wilhelmina "Bill" Harrow', 'Gus', 'Bill Stone']);
        expect(ours(CASTS[2])).toEqual(['Anna Vale', 'Lady Anna Reed', 'anna', 'Tam']);
    });

    it("answers what the web's own rule does", async () => {
        const web = pathToFileURL(path.resolve(import.meta.dirname, '../../web/lib/short-name.ts')).href;
        const { shortNames } = (await import(/* @vite-ignore */ web)) as { shortNames: ShortNames };
        for (const cast of CASTS) expect(ours(cast)).toEqual([...shortNames(cast.map((name, id) => ({ id, name }))).values()]);
    });
});
