import { describe, expect, it, vi } from 'vitest';

import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import { isTheirs, PersonAtlas, withoutTheirs } from '../lib/painted-people';
import { pictureOf } from '../lib/painted-picture';
import { PaintedRoomData, PaintedTable, TimeOfDay } from '../lib/painted-room';
import { poseOf } from '../lib/painted-seated';
import { Town } from '../lib/painted-town';

// Who has a picture of their own comes when it is there (town-kit/indoors/SEATED.md, "A picture for each person").

const hall = paintedRoomOf('brambleford-guild-hall-5') as PaintedRoomData;
const WAYS = ['s', 'se', 'e', 'ne', 'n'];
const namesOf = (look: string) => [
    ...WAYS.flatMap((way) => [`${look}_stand_${way}`, ...Array.from({ length: 8 }, (_, k) => `${look}_walk_${way}_${k}`)]),
    ...['se', 'ne'].flatMap((way) => ['rest', 'drink_0', 'drink_1', 'laugh_0', 'turn_0'].map((pose) => `${look}_sit_${way}_${pose}`)),
];
const walkers = [...new Set(hall.townspeople.walkers.map((one) => one.look ?? one.person))];
const sheets = Object.fromEntries(walkers.map((look) => [look, `${look}-1`]));
const numbers = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function town({ people = sheets as Record<string, string>, pictures = [] as string[], tables = hall.townspeople.tables as PaintedTable[] | undefined, time = 'evening' as TimeOfDay, seed = 5 } = {}) {
    const data: PaintedRoomData = { ...hall, townspeople: { ...hall.townspeople, tables, sheets: people } };
    const events = { say: vi.fn(), enter: vi.fn(), stopped: vi.fn(), effect: vi.fn() };
    return new Town(data, { key: data.key, timeOfDay: time, doors: [{ key: 'village', toPlaceId: 2, open: true }] }, { owner: null, from: null, characters: [], pictures: new Set(pictures) }, events, numbers(seed));
}
function run(one: Town, seconds: number, each: () => void = () => {}) {
    for (let i = 0; i < seconds * 30; i++) {
        one.step(1 / 30, null);
        each();
    }
}

describe('somebody with a picture of their own', () => {
    it('is not in the Room before it has come, in no way; then walks their round, with these pictures only', () => {
        const one = town();
        run(one, 5);
        expect(one.people).toEqual([]);
        expect(one.folk).toEqual([]);
        const there = new Set<string>();
        for (const look of walkers) {
            namesOf(look).forEach((name) => there.add(name));
            one.join(namesOf(look));
            run(one, 0.5);
        }
        expect(one.people.map(({ look }) => look).sort()).toEqual([...walkers].sort());
        expect(one.folk).toHaveLength(walkers.length);
        const did = new Set<string>();
        run(one, 200, () => {
            for (const who of one.people) {
                did.add(who.doing);
                expect(there.has(pictureOf(who, (name) => there.has(name), who.stay && poseOf(who.stay, false)).name)).toBe(true);
            }
        });
        expect([...did]).toEqual(expect.arrayContaining(['walk', 'stand', 'sit']));
        one.join(namesOf(walkers[0]));
        expect(one.people, 'nobody twice').toHaveLength(walkers.length);
    });

    it('who has none is there from the start, as in every Room of today', () => {
        const [first, ...rest] = walkers;
        const one = town({ people: { [first]: `${first}-1` }, pictures: rest.flatMap(namesOf) });
        expect(one.people.map(({ look }) => look)).not.toContain(first);
        expect(one.people).toHaveLength(rest.length);
        one.join(namesOf(first));
        expect(one.people).toHaveLength(walkers.length);
        for (const who of one.people) expect(hall.townspeople.people).toContain(who.person);
    });

    it('stands at their first stop with reduced motion, and moves nobody else', () => {
        const [first, ...rest] = walkers;
        const one = town({ people: { [first]: `${first}-1` }, pictures: rest.flatMap(namesOf) });
        one.reduced = true;
        const before = one.people.map(({ at }) => ({ ...at }));
        one.join(namesOf(first));
        expect(one.people.slice(0, -1).map(({ at }) => at)).toEqual(before);
        expect(one.people.at(-1)!.moving).toBe(false);
    });

    it('may sit at a table or stand at a post for good, whose place is kept until they come', () => {
        const tables: PaintedTable[] = [{ key: 'watch', seats: [{ col: 13, row: 8, face: 'sw', who: 'watch' }] }];
        const one = town({ tables, people: { watch: 'watch-1' } });
        expect(one.guests).toEqual([]);
        one.join(['watch_rest_sw_0', 'watch_salute_sw_0', 'watch_salute_sw_1']);
        expect(one.guests.map(({ look }) => look)).toEqual(['watch']);
        expect(one.everyone).toContain(one.guests[0]);
    });
});

describe('the list of a picture', () => {
    const good: PersonAtlas = { who: 'sword', width: 100, height: 100, rects: { sword_stand_se: [12, 12, 40, 60, 20, 58, 0.57] } };
    it('is of that person, and all of it is inside', () => {
        expect(isTheirs('sword', good)).toBe(true);
        expect(isTheirs('guard', good)).toBe(false);
        expect(isTheirs('sword', { ...good, rects: {} })).toBe(false);
        expect(isTheirs('sword', { ...good, height: 60 })).toBe(false);
        expect(isTheirs('sword', { ...good, rects: { ...good.rects, guard_stand_se: [12, 12, 4, 6, 2, 5, 0.57] } })).toBe(false);
    });

    it('takes the place of their old pictures in the Room, and of nothing else', () => {
        const rects = { smith_0: 1, smith2_0: 2, smith_anvil: 3, bench: 4 };
        const room = (own?: Record<string, string>) => ({ things: [{ ...hall.things[0], picture: 'smith_anvil' }], townspeople: { ...hall.townspeople, sheets: own } });
        expect(withoutTheirs(rects, room({ smith: 'smith-1' }))).toEqual({ smith2_0: 2, smith_anvil: 3, bench: 4 });
        expect(withoutTheirs(rects, room())).toBe(rects);
    });
});
