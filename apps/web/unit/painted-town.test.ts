import { describe, expect, it, vi } from 'vitest';

import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import { isOutside, Townsperson } from '../lib/painted-day';
import { distance, Ground, PaintedRoomData, PaintedRoomInChat, placeThings, Spot, tucksAway } from '../lib/painted-room';
import { Town, TownEvents, Usable } from '../lib/painted-town';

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
        const characters = [{ id: 1, name: 'Nara', at: null, look: 'letter-1' }, { id: 2, name: 'Mother Liora Halvendel', at: null, look: 'liora', own: 'liora' }];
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

describe.each([
    ['brambleford-guild-hall-1', 'Juniper "June" Verdane', [{ col: 5, row: 1.5 }, { col: 1, row: 1 }], [{ col: 3, row: 4.5 }, { col: 6.5, row: 4.5 }]],
    ['brambleford-guild-hall-6', 'Juniper "June" Verdane', [{ col: 1, row: 1 }, { col: 11, row: 2.5 }], [{ col: 2.5, row: 5 }, { col: 7.5, row: 5 }, { col: 14, row: 1.5 }]],
    ['thornburys-store-2', 'Hazel Thornbury', [{ col: 1.5, row: 0.5 }, { col: 6.5, row: 1.5 }], [{ col: 2.5, row: 4 }, { col: 8, row: 3 }, { col: 8, row: 2 }]],
] as const)('behind the counter of %s', (key, name, behind, before) => {
    const data = paintedRoomOf(key) as PaintedRoomData;
    const [own] = data.standing!;
    const times = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night'] as const;
    const others = ['Nara', 'Rin', 'Tobias'];
    const open = (seed: number, time: (typeof times)[number], more: { owner?: Spot; from?: number; at?: Spot; hidden?: (spot: Spot) => boolean } = {}) =>
        new Town(data, { key, timeOfDay: time, doors: [{ key: 'village', toPlaceId: 1, open: true }] }, { owner: more.owner ?? null, from: more.from ?? null, hidden: more.hidden, characters: [...others, name].map((one, id) => ({ id, name: one, at: id === 0 ? (more.at ?? null) : null, look: `letter-${id}` })) }, { say() {}, enter() {}, stopped() {}, effect() {} }, numbers(seed));
    const closed = own.rows && new Ground({ ...data.ground, rows: own.rows });
    const theirs = (one: Town, spot: Spot) => (closed ? closed.isGround(spot) : one.ground.isGround(spot) && !(one as unknown as { shared: Ground }).shared.isGround(spot));

    it('is all of it theirs, nothing before it, and nothing a townsperson comes for', () => {
        const one = open(1, 'noon');
        expect(behind.map((spot) => theirs(one, spot))).toEqual(behind.map(() => true));
        expect(before.map((spot) => theirs(one, spot))).toEqual(before.map(() => false));
        expect(data.townspeople.stops.filter((stop) => theirs(one, stop))).toEqual([]);
    });

    it('stands whose it is, at every opening', { timeout: 60_000 }, () => {
        for (const time of times) for (let i = 0; i < 60; i++) for (const from of [undefined, 1]) {
            const { characters } = open(i * 77 + 5, time, { from });
            expect(characters.map((one) => one.id), 'nobody is left out').toEqual([0, 1, 2, 3]);
            expect(distance(characters[3].at, own)).toBe(0);
        }
    });

    it.skipIf(closed)('makes room for whoever has the very spot already: they stand beside, still behind it', () => {
        for (const more of [{ owner: own }, { at: own }]) {
            const one = open(5, 'noon', more);
            expect(theirs(one, one.characters[3].at)).toBe(true);
            for (const other of [one.owner, one.characters[0]]) expect(distance(one.characters[3].at, other.at)).toBeGreaterThanOrEqual(1);
        }
    });

    it('walks nobody else, and no Character stops behind a thing', { timeout: 60_000 }, () => {
        const things = placeThings(data.things, () => ({ width: 60, height: 60 }));
        const hidden = (spot: Spot) => things.some((thing) => tucksAway(thing, spot));
        for (const time of times) {
            const one = open(9, time, { hidden });
            // Somebody in the way may stop them anywhere, but they go on at once.
            const since = new Map<number, number>();
            for (let i = 0; i < 240 * 20; i++) {
                one.step(1 / 20, null);
                const walking = [...one.people.filter(isOutside), ...one.characters.slice(0, 3)];
                expect(walking.filter((who) => theirs(one, who.at)).map((who) => who.look)).toEqual([]);
                for (const who of one.characters.slice(0, 3)) {
                    const behind = !who.moving && who.path.length === 0 && hidden(who.at) && data.standing!.every((spot) => distance(spot, who.at) > 0);
                    since.set(who.id, behind ? (since.get(who.id) ?? 0) + 1 / 20 : 0);
                }
                expect(Math.max(...since.values()), 'seconds behind a thing').toBeLessThan(1);
            }
        }
    });
});

describe.each([
    ['brambleford-guild-hall-6', 'Juniper "June" Verdane', 'Talk to June', { col: 4, row: 4.5 }],
    ['thornburys-store-2', 'Hazel Thornbury', 'Talk to Hazel', { col: 2.5, row: 4 }],
] as const)('the closed counter of %s', (key, name, words, before) => {
    const data = paintedRoomOf(key) as PaintedRoomData;
    const [own] = data.standing!;
    const theirs = new Ground({ ...data.ground, rows: own.rows! });
    const open = (more: { owner?: Spot; at?: Spot; nara?: Spot; alone?: boolean } = {}) => {
        const say = vi.fn<TownEvents['say']>();
        const characters = [{ id: 1, name: 'Nara', at: more.nara ?? null, look: 'letter-1' }, { id: 2, name, at: more.at ?? null, look: 'letter-2' }];
        const room = more.alone ? { ...data, townspeople: { ...data.townspeople, walkers: [] } } : data;
        return { say, one: new Town(room, { key, timeOfDay: 'noon', doors: [{ key: 'village', toPlaceId: 1, open: true }] }, { owner: more.owner ?? null, from: null, characters }, { say, enter() {}, stopped() {}, effect() {} }, numbers(3)) };
    };

    it('keeps the owner out, wherever they tap or push, and anybody else who was saved there', () => {
        const { one } = open({ owner: own, nara: own });
        expect(theirs.isGround(one.owner.at)).toBe(false);
        expect(theirs.isGround(one.characters[0].at)).toBe(false);
        expect(one.characters[1].at).toEqual({ col: own.col, row: own.row });
        one.walkTo(own);
        for (const push of [{ cols: -1, rows: -1 }, { cols: 0, rows: -1 }, { cols: 1, rows: -1 }, { cols: -1, rows: 0 }]) {
            for (let i = 0; i < 60 * 8; i++) {
                one.step(1 / 60, i < 60 * 4 ? null : push);
                expect(theirs.isGround(one.owner.at)).toBe(false);
            }
        }
    });

    it('has them stroll behind it, saves their spot there, and puts them back on it', () => {
        const { one } = open({ owner: own });
        const who = one.characters[1];
        let walked = 0;
        for (let i = 0; i < 300 * 20; i++) {
            one.step(1 / 20, null);
            expect(theirs.isGround(who.at)).toBe(true);
            expect(distance(who.at, own)).toBeLessThanOrEqual(1.001);
            walked = Math.max(walked, distance(who.at, own));
        }
        expect(walked).toBeGreaterThan(0.4);
        const saved = one.spots().characters[1];
        expect(theirs.isGround(saved)).toBe(true);
        const beside = { col: own.col + 0.5, row: own.row };
        expect(open({ at: beside, owner: one.owner.at }).one.characters[1].at).toEqual(beside);
    });

    it('is talked across: the owner walks up to it, both turn to each other, and she waits until the box closes', () => {
        const { one, say } = open();
        const who = one.characters[1];
        const usable = one.usableOf(who)!;
        expect(one.across).toContain(usable);
        expect(one.label(usable)).toBe(words);
        one.walkToUse(usable);
        for (let i = 0; i < 60 * 20 && !one.busy; i++) one.step(1 / 60, null);
        expect(say).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name, inChat: true }));
        expect(distance(one.owner.at, own)).toBeLessThanOrEqual(3);
        expect(one.current).toBe(usable);
        const at = { ...who.at };
        run(one, 20);
        expect(who.at).toEqual(at);
        one.listenAgain();
        expect(who.held).toBe(false);
    });

    it('has their label before the counter, without a tap', () => {
        const { one } = open({ owner: before, alone: true });
        run(one, 0.1);
        expect(one.label(one.current!)).toBe(words);
    });
});

describe.each([
    ['valcrest-guild-hq-4', 'Cecile Rosier', 'Talk to Cecile', 'crystal', 'valcrest'],
    ['aurum-exchange-2', 'Countess Vespera Croix', 'Talk to Vespera', 'desk', 'valcrest'],
] as const)('a desk of their own in %s', (key, name, words, desk, door) => {
    const data = paintedRoomOf(key) as PaintedRoomData;
    const [own] = data.standing!;
    const open = (owner: Spot | null = null) => {
        const say = vi.fn<TownEvents['say']>();
        const alone = { ...data, townspeople: { ...data.townspeople, walkers: [] } };
        return { say, one: new Town(alone, { key, timeOfDay: 'noon', doors: [{ key: door, toPlaceId: 1, open: true }] }, { owner, from: null, characters: [{ id: 2, name, at: null, look: 'letter-2' }] }, { say, enter() {}, stopped() {}, effect() {} }, numbers(3)) };
    };

    it('is where they stand, and the owner walks up to its other side to talk', () => {
        const { one, say } = open();
        const [who] = one.characters;
        expect(who.at).toEqual({ col: own.col, row: own.row });
        const usable = one.usableOf(who)!;
        expect(one.label(usable)).toBe(words);
        one.walkToUse(usable);
        for (let i = 0; i < 60 * 30 && !one.busy; i++) one.step(1 / 60, null);
        expect(say).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name, inChat: true }));
        const ahead = own.face === 'se' ? one.owner.at.col - own.col : one.owner.at.row - own.row;
        expect(ahead, 'with the desk between them').toBeGreaterThan(1.5);
        expect(distance(one.owner.at, own)).toBeLessThan(4);
        one.listenAgain();
        expect(one.label(one.current!), 'before what lies on the desk').toBe(words);
    });

    it('has no label at the first look, and what lies on it keeps its own from the list', () => {
        const { one, say } = open();
        run(one, 0.1);
        expect(one.current?.kind).not.toBe('character');
        one.walkToUse(one.things.find((thing) => thing.kind === 'thing' && thing.use.key === desk)!);
        for (let i = 0; i < 60 * 30 && !one.busy; i++) one.step(1 / 60, null);
        expect(say.mock.calls[0][0].name).toBe(data.uses.find((use) => use.key === desk)!.name);
    });
});

describe('a Character with nothing before them', () => {
    const open = (key: string, name: string, seed: number) => {
        const data = paintedRoomOf(key) as PaintedRoomData;
        const say = vi.fn<TownEvents['say']>();
        const doors = data.doors.map((door) => ({ key: door.key, toPlaceId: 1, open: true }));
        const one = new Town(data, { key, timeOfDay: 'noon', doors }, { owner: null, from: null, characters: [{ id: 1, name, at: null, look: 'letter-1' }] }, { say, enter() {}, stopped() {}, effect() {} }, numbers(seed));
        run(one, 3 + ((seed * 7) % 40));
        return { one, say, who: one.characters[0] };
    };
    const talkTo = (one: Town, usable: Usable = one.across[0]) => {
        one.walkToUse(usable);
        for (let i = 0; i < 60 * 40 && !one.busy; i++) one.step(1 / 60, null);
    };

    it.each([
        ['mirror-lake-deep-1', 'Mira', true],
        ['azure-order-1', 'Dame Isolde Blauvelt', true],
        ['croix-townhouse-1', 'Countess Vespera Croix', true],
        ['opal-palace-3', 'Lady Aurelie Vellacourt', true],
        ['opal-palace-3', 'Scarlett Embervale', false],
        ['valcrest-4', 'Scarlett Embervale', false],
    ])('in %s %s and the owner stand side by side to talk, wherever she has wandered', { timeout: 60_000 }, (key, name, hasSpot) => {
        for (let seed = 1; seed <= 15; seed++) {
            const { one, say, who } = open(key, name, seed);
            expect(who.home !== null).toBe(hasSpot);
            talkTo(one);
            expect(say, `seed ${seed}`).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name, inChat: true }));
            const beside = Math.abs(one.owner.at.col - one.owner.at.row - (who.at.col - who.at.row)) * 24;
            expect(beside, `seed ${seed}: neither over the other`).toBeGreaterThan(28);
            expect(distance(one.owner.at, who.at)).toBeLessThan(1.7);
            const at = { ...who.at };
            run(one, 10);
            expect(who.at, 'she waits until the box closes').toEqual(at);
            one.listenAgain();
            expect(who.held).toBe(false);
        }
    });

    it('answers a tap and has a label beside the owner, also with no spot of her own; and walks on when the owner turns away', () => {
        const { one, who } = open('royal-archives-2', 'Scarlett Embervale', 4);
        const usable = one.usableOf(who)!;
        expect(one.label(usable)).toBe('Talk to Scarlett');
        one.walkToUse(usable);
        expect(who.held).toBe(true);
        one.walkTo(one.owner.at);
        expect(who.held).toBe(false);
        expect(one.current).not.toBe(usable);
        talkTo(one, usable);
        one.listenAgain();
        expect(one.current).toBe(usable);
    });
});

it('before Hazel her name comes before the basket, which has the label from beside her', () => {
    const data = paintedRoomOf('thornburys-store-2') as PaintedRoomData;
    const alone = { ...data, townspeople: { ...data.townspeople, walkers: [] } };
    const at = (owner: Spot) => {
        const one = new Town(alone, { key: data.key, timeOfDay: 'noon', doors: [] }, { owner, from: null, characters: [{ id: 2, name: 'Hazel Thornbury', at: null, look: 'letter-2' }] }, { say() {}, enter() {}, stopped() {}, effect() {} }, numbers(3));
        run(one, 0.1);
        return one.label(one.current!);
    };
    expect([at({ col: 3.5, row: 4 }), at({ col: 4, row: 4 }), at({ col: 4.5, row: 4 })]).toEqual(['Talk to Hazel', 'Talk to Hazel', 'Talk to Hazel']);
    expect(at({ col: 5.5, row: 4 })).toBe('Look at the basket');
});

it('from the door of the larger Guild Hall a tap at the far end of the Mess Hall walks there, through the way in the low wall', () => {
    const data = paintedRoomOf('brambleford-guild-hall-6') as PaintedRoomData;
    const one = new Town(data, { key: data.key, timeOfDay: 'noon', doors: [{ key: 'village', toPlaceId: 1, open: true }] }, { owner: null, from: null, characters: [] }, { say() {}, enter() {}, stopped() {}, effect() {} }, numbers(3));
    expect(one.walkTo({ col: 23, row: 3 })).toEqual({ col: 23, row: 3 });
    const through: number[] = [];
    for (let i = 0; i < 60 * 25 && distance(one.owner.at, { col: 23, row: 3 }) > 0.01; i++) {
        one.step(1 / 60, null);
        if (Math.abs(one.owner.at.col - 11.5) < 0.1) through.push(one.owner.at.row);
    }
    expect(one.owner.at).toEqual({ col: 23, row: 3 });
    expect(through.length).toBeGreaterThan(0);
    for (const row of through) expect(row >= 10 && row <= 12).toBe(true);
});

it('a thing tucks away who stands right behind it, not who shows over it, beside it or before it', () => {
    const [table] = placeThings([{ picture: 'table', col: 5, row: 5, w: 2, h: 1 }], () => ({ width: 80, height: 60 }));
    const at = (col: number, row: number) => tucksAway(table, { col, row });
    expect([at(4.5, 4), at(3.5, 4)]).toEqual([true, true]);
    expect([at(2, 2), at(7, 3), at(5, 6)]).toEqual([false, false, false]);
});
