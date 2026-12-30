import { describe, expect, it, vi } from 'vitest';

import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import { isOutside, Townsperson } from '../lib/painted-day';
import { distance, PaintedRoomData, PaintedRoomInChat, Spot } from '../lib/painted-room';
import { Town, TownEvents } from '../lib/painted-town';

const room = paintedRoomOf('valcrest-2') as PaintedRoomData;
const inChat: PaintedRoomInChat = {
    key: 'valcrest-2',
    timeOfDay: null,
    doors: [
        { key: 'cathedral', toPlaceId: 2, open: true },
        { key: 'guild', toPlaceId: 4, open: false },
        { key: 'north-street', toPlaceId: null, open: false },
        { key: 'east-road', toPlaceId: 5, open: false },
    ],
};

/** The same numbers every run. */
function numbers(seed: number) {
    let at = seed;
    return () => {
        at = (at * 16807) % 2147483647;
        return at / 2147483647;
    };
}

function town(start: { owner?: Spot; from?: number; characters?: Array<{ id: number; name: string; at: Spot | null; look: string }> } = {}, seed = 7) {
    const events = { say: vi.fn<TownEvents['say']>(), enter: vi.fn<TownEvents['enter']>(), stopped: vi.fn<TownEvents['stopped']>(), effect: vi.fn<TownEvents['effect']>() };
    return { events, town: new Town(room, inChat, { owner: start.owner ?? null, from: start.from ?? null, characters: start.characters ?? [] }, events, numbers(seed)) };
}
const run = (one: Town, seconds: number, held: { cols: number; rows: number } | null = null) => {
    for (let t = 0; t < seconds; t += 1 / 60) one.step(1 / 60, held);
};

describe('where the owner starts', () => {
    it('is the saved spot, else the start; and the step of the door they came back through', () => {
        expect(town().town.owner.at).toEqual({ col: 20, row: 24 });
        expect(town({ owner: { col: 28, row: 48.5 } }).town.owner.at).toEqual({ col: 28, row: 48.5 });
        expect(town({ owner: { col: 20, row: 12 } }).town.owner.at, 'in the fountain').toEqual({ col: 20, row: 24 });
        const { step } = room.doors.find((door) => door.key === 'cathedral')!;
        const back = town({ owner: { col: 28, row: 48.5 }, from: 2 }).town.owner;
        expect(back.at).toEqual({ col: step.col, row: step.row });
        expect(back.face).toBe(step.face);
    });
});

describe('walking', () => {
    it('never leaves the ground, whichever way a key is held', () => {
        for (const held of [{ cols: 1, rows: 1 }, { cols: -1, rows: -1 }, { cols: 1, rows: -1 }, { cols: -1, rows: 1 }, { cols: 0, rows: -2 }]) {
            const one = town().town;
            for (let i = 0; i < 1200; i++) {
                one.step(1 / 60, held);
                expect(one.ground.isGround(one.owner.at)).toBe(true);
            }
        }
    });

    it('goes one tile for a short tap on the pad', () => {
        const one = town().town;
        one.tapPush({ cols: 0, rows: 1 });
        run(one, 1);
        expect(one.owner.at.col).toBeCloseTo(20, 5);
        expect(one.owner.at.row).toBeCloseTo(25, 3);
    });

    it('uses what it walked to, once there, and not when the owner turns away', () => {
        const { town: one, events } = town();
        const fountain = one.things.find((thing) => thing.kind === 'thing' && thing.use.key.includes('fountain'))!;
        one.walkToUse(fountain);
        run(one, 6);
        expect(events.say).toHaveBeenCalledTimes(1);
        expect(events.say.mock.calls[0][0].name).toBe('The Lantern Fountain');
        expect(events.effect).toHaveBeenCalledWith('splash', expect.anything());
        one.listenAgain();
        one.use(fountain);
        expect(events.say.mock.calls[1][0].line).toContain('2');

        const other = town();
        other.town.walkToUse(fountain);
        run(other.town, 0.3);
        run(other.town, 0.3, { cols: 1, rows: 0 });
        run(other.town, 6);
        expect(other.events.say).not.toHaveBeenCalled();
    });

    it('stands still while something is said', () => {
        const { town: one } = town();
        one.use(one.things[0]);
        const at = { ...one.owner.at };
        run(one, 1, { cols: 1, rows: 1 });
        one.walkTo({ col: 8, row: 8 });
        run(one, 1);
        expect(one.owner.at).toEqual(at);
    });
});

describe('doors', () => {
    it('are used from their step, from the list, a tap or E alike', () => {
        for (const key of ['cathedral', 'guild', 'east-road']) {
            const { step } = room.doors.find((door) => door.key === key)!;
            const from = room.doors.find((door) => door.key === key)!;
            for (const how of ['walkToUse', 'use'] as const) {
                const { town: one, events } = town({ owner: new Town(room, inChat, { owner: null, from: null, characters: [] }, { say() {}, enter() {}, stopped() {}, effect() {} }).ground.nearest({ col: from.col + 1.2, row: from.row + 1 })! });
                one[how](one.doors.find((door) => door.kind === 'door' && door.door.key === key)!);
                run(one, 5);
                expect(events.enter.mock.calls.length + events.say.mock.calls.length, `${key} by ${how}`).toBe(1);
                expect(distance(one.owner.at, step), `${key} by ${how}`).toBeLessThan(0.05);
            }
        }
    });

    it('open ones lead on, closed ones say so, and one to a Place the Story has not got is not there', () => {
        const { town: one, events } = town();
        expect(one.doors.map((door) => one.label(door))).toEqual(['Enter the Cathedral', 'Valcrest Guild Headquarters (closed)', 'Brambleford (closed)']);
        one.use(one.doors[0]);
        run(one, 20);
        expect(events.enter.mock.calls[0][0].toPlaceId).toBe(2);
        expect(events.say).not.toHaveBeenCalled();

        const closed = town();
        closed.town.use(closed.town.doors[1]);
        run(closed.town, 20);
        expect(closed.events.enter).not.toHaveBeenCalled();
        expect(closed.events.say.mock.calls[0][0]).toMatchObject({ name: 'Valcrest Guild Headquarters', more: "You haven't been there yet." });
    });
});

describe('townspeople and Characters', () => {
    it('walk the town for ten minutes, on the ground, and never stop on top of the owner', () => {
        const characters = [{ id: 1, name: 'Nara', at: null, look: 'letter-1' }, { id: 2, name: 'Mother Liora Halvendel', at: null, look: 'liora' }];
        const one = town({ characters }).town;
        for (const who of one.characters) expect(distance(who.at, one.owner.at)).toBeLessThanOrEqual(8);
        const from = one.people.map((who) => ({ ...who.at }));
        const others = [...one.people, ...one.characters];
        let close = 0;
        const went = new Set<number>();
        for (let i = 0; i < 600 * 20; i++) {
            one.step(1 / 20, null);
            one.people.forEach((who, k) => distance(who.at, from[k]) > 2 && went.add(k));
            for (const who of others) {
                // A straight way may cut a half tile's very corner.
                if (who.lift === 0 && (!('doing' in who) || isOutside(who as Townsperson)) && !one.ground.isGround(who.at) && distance(who.at, one.ground.nearest(who.at)!) > 0.4) throw new Error(`${who.look} is off the ground`);
                if (!who.moving && distance(who.at, one.owner.at) < 0.9) close++;
            }
        }
        expect(close).toBe(0);
        expect(went.size, 'everybody goes somewhere').toBe(22);
    });

    it('are thirteen names, walked to one by one, who wait and answer with their line', () => {
        expect(room.townspeople.people).toHaveLength(13);
        for (const person of room.townspeople.people) {
            const { town: one, events } = town();
            // Some are indoors when the Room opens.
            for (let i = 0; i < 6000 && !one.personNamed(person.name); i++) one.step(1 / 60, null);
            one.walkToUse(one.personNamed(person.name)!);
            run(one, 40);
            expect(events.say, person.name).toHaveBeenCalledTimes(1);
            const { at } = one.people.find((who) => who.held)!;
            const beside = Math.abs(one.owner.at.col - one.owner.at.row - (at.col - at.row)) * 24;
            expect(beside, `${person.name} and the owner side by side, neither over the other`).toBeGreaterThan(28);
            expect(events.say.mock.calls[0][0]).toEqual({ name: person.name, line: person.line, more: null });
        }
    });

    it('get the rose once', () => {
        const { town: one, events } = town();
        one.use(one.things.find((thing) => thing.kind === 'thing' && thing.use.gives === 'rose')!);
        one.listenAgain();
        const courier = one.personNamed('A courier')!;
        expect(one.label(courier)).toBe('Give the rose to a courier');
        one.use(courier);
        expect(events.say.mock.calls[1][0].line).toBe(room.townspeople.roseLine);
        one.listenAgain();
        expect(one.label(courier)).toBe('Talk to a courier');
    });
});

describe('reduced motion', () => {
    it('puts the owner on the spot at once, moves a tile a key, and nobody else moves', () => {
        const { town: one, events } = town({ characters: [{ id: 1, name: 'Nara', at: null, look: 'letter-1' }] });
        one.reduced = true;
        const others = [...one.people, ...one.characters].map((who) => ({ ...who.at }));
        one.walkTo({ col: 8, row: 12 });
        expect(distance(one.owner.at, { col: 8, row: 12 })).toBeLessThan(1);
        expect(events.stopped).toHaveBeenCalledTimes(1);
        const { col, row } = one.owner.at;
        one.step(1 / 60, { cols: 1, rows: 1 });
        one.step(1 / 60, null);
        expect(one.owner.at).toEqual({ col: col + 1, row: row + 1 });
        expect(one.owner.moving).toBe(false);
        run(one, 30);
        expect([...one.people, ...one.characters].map((who) => who.at)).toEqual(others);
    });
});

describe('what is saved', () => {
    it('is half tiles the API lets somebody stand on, for the owner and the Characters only', () => {
        const one = town({ characters: [{ id: 3, name: 'Nara', at: null, look: 'letter-3' }] }).town;
        run(one, 3.3, { cols: 1, rows: 0.3 });
        const saved = one.spots();
        expect(Object.keys(saved)).toEqual(['owner', 'characters']);
        expect(saved.characters).toHaveLength(1);
        for (const spot of [saved.owner, saved.characters[0]]) {
            expect(spot.col * 2).toBe(Math.round(spot.col * 2));
            expect(one.ground.isGround(spot)).toBe(true);
        }
    });
});

describe('a Room that says where Characters stand', () => {
    const hall = paintedRoomOf('brambleford-guild-hall-1') as PaintedRoomData;
    const [counter, ...good] = hall.standing!;
    const JUNE = 'juniper  "June" Verdane ';
    const times = ['morning', 'noon', 'evening', 'night'] as const;
    const open = (characters: Array<[string, Spot | null]>, seed: number, time: (typeof times)[number] = 'night', data = hall, owner: Spot | null = null) =>
        new Town(data, { key: hall.key, timeOfDay: time, doors: [{ key: 'village', toPlaceId: 1, open: true }] }, { owner, from: null, characters: characters.map(([name, at], id) => ({ id, name, at, look: `letter-${id}` })) }, { say() {}, enter() {}, stopped() {}, effect() {} }, numbers(seed));
    const seeds = Array.from({ length: 40 }, (_, i) => i * 77 + 5);

    it('keeps the counter for June, whoever comes before her in the list and whoever stands before it', () => {
        for (const time of times)
            for (const seed of seeds) {
                const { characters } = open([['Nara', null], [JUNE, null], ['Hazel', null]], seed, time);
                expect(characters.map((one) => one.id)).toEqual([0, 1, 2]);
                expect(characters[1]).toMatchObject({ at: { col: counter.col, row: counter.row }, face: counter.face });
                // Her letter is over the counter, not behind it.
                expect(characters.map((one) => one.lift > 0)).toEqual([false, true, false]);
                for (const one of [characters[0], characters[2]]) expect(distance(one.at, counter)).toBeGreaterThanOrEqual(1.5);
            }
    });

    it('gives the others the good spots in turn, and with somebody before those a free one no further to the side', () => {
        const quiet: PaintedRoomData = { ...hall, townspeople: { ...hall.townspeople, walkers: [] } };
        expect(open([['Nara', null], ['Hazel', null], ['Tobin', null]], 5, 'night', quiet).characters.map(({ at, face }) => ({ ...at, face }))).toEqual(good.map(({ col, row, face }) => ({ col, row, face })));
        const across = good.map((spot) => spot.col - spot.row);
        for (const time of times)
            for (const seed of seeds) {
                const { characters } = open([['Nara', null], [JUNE, null], ['Hazel', null], ['Tobin', null]], seed, time);
                expect(characters).toHaveLength(4);
                for (const { at } of characters.filter((one) => one.id !== 1)) {
                    expect(at.col - at.row).toBeGreaterThanOrEqual(Math.min(...across));
                    expect(at.col - at.row).toBeLessThanOrEqual(Math.max(...across));
                }
            }
    });

    it('moves nobody from a saved spot: not for a good one, and not for whoever has none', () => {
        const saved = { col: good[0].col, row: good[0].row };
        const quiet: PaintedRoomData = { ...hall, townspeople: { ...hall.townspeople, walkers: [] } };
        const { characters } = open([['Nara', null], ['Hazel', saved], [JUNE, { col: 8, row: 10.5 }]], 5, 'night', quiet);
        expect(characters[1].at).toEqual(saved);
        expect(characters[1].face, 'as when put there').toBe(good[0].face);
        expect(characters[2].at).toEqual({ col: 8, row: 10.5 });
        expect(characters[0].at).toEqual({ col: good[1].col, row: good[1].row });
    });

    it('has June stroll a tile from her counter at most, also with the owner before it', () => {
        for (const owner of [null, { col: 4.5, row: 5 }]) {
            const one = open([[JUNE, null], ['Nara', null]], 9, 'noon', hall, owner);
            let walked = 0;
            for (let i = 0; i < 300 * 20; i++) {
                one.step(1 / 20, null);
                expect(distance(one.characters[0].at, counter)).toBeLessThanOrEqual(1.001);
                walked = Math.max(walked, distance(one.characters[0].at, counter));
            }
            expect(walked, 'but she does stroll').toBeGreaterThan(0.4);
        }
    });
});
