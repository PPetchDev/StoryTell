import { describe, expect, it, vi } from 'vitest';

import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import { isOutside, isSeated } from '../lib/painted-day';
import { bear, bendOf, body } from '../lib/painted-body';
import { pictureOf } from '../lib/painted-picture';
import { distance, DrawOrder, PaintedPerson, PaintedRoomData, PaintedRound, PaintedTable, placeThings, TimeOfDay } from '../lib/painted-room';
import { guestThings, isBusy, poseOf, withSitters } from '../lib/painted-seated';
import { Town, TownEvents } from '../lib/painted-town';
import trial from './fixtures/seated-hall.json';

// People who sit (town-kit/indoors/SEATED.md), in the Guild Hall with the seats of the trial of 2026-12-31, whatever
// the Room has by now; the names of the pictures are those the drawings are to have.

const hall = paintedRoomOf('brambleford-guild-hall-6') as PaintedRoomData;
const changed = trial as unknown as { things: Record<string, string>; tables: PaintedTable[]; sit: { from: number; to: number }; uses: PaintedRoomData['uses']; people: PaintedPerson[]; rounds: Record<string, PaintedRound> };
const { townspeople } = hall;
const room: PaintedRoomData = {
    ...hall,
    // Those of the two tables stay away with the people, until these are drawn.
    uses: [...hall.uses.filter(({ key }) => changed.uses.every((one) => one.key !== key)), ...changed.uses],
    things: hall.things.map((thing, i) => ({ ...thing, picture: changed.things[i] ?? thing.picture })),
    townspeople: {
        ...townspeople,
        tables: changed.tables,
        sit: changed.sit,
        people: [...townspeople.people, ...changed.people],
        walkers: townspeople.walkers.map((one) => (changed.rounds[one.person] ? { ...one, rounds: Object.fromEntries(Object.keys(one.rounds).map((time) => [time, changed.rounds[one.person]])) as typeof one.rounds } : one)),
    },
};
const guests = changed.tables.flatMap(({ seats }) => seats.flatMap(({ who, face }) => (who ? [{ who, face }] : [])));
const POSES = ['rest', 'drink_0', 'drink_1', 'drink_2', 'laugh_0', 'laugh_1', 'turn_0', 'turn_1'];
const pictures = new Set([
    ...townspeople.walkers.map(({ person }) => `${person}_0`),
    ...guests.flatMap(({ who, face }) => [...POSES, 'doze_0'].map((pose) => `${who}_sit_${face}_${pose}`)),
    ...Object.keys(changed.rounds).flatMap((who) => ['se', 'ne'].flatMap((face) => POSES.map((pose) => `${who}_sit_${face}_${pose}`))),
]);
const has = (name: string) => pictures.has(name);

function numbers(seed: number) {
    let at = seed;
    return () => (at = (at * 16807) % 2147483647) / 2147483647;
}
function town({ time = 'evening' as TimeOfDay, seed = 7, data = room, shown = pictures as ReadonlySet<string> } = {}) {
    const events = { say: vi.fn<TownEvents['say']>(), enter: vi.fn<TownEvents['enter']>(), stopped: vi.fn<TownEvents['stopped']>(), effect: vi.fn<TownEvents['effect']>() };
    const inChat = { key: data.key, timeOfDay: time, doors: [{ key: 'village', toPlaceId: 2, open: true }] };
    return { events, one: new Town(data, inChat, { owner: null, from: null, characters: [], pictures: shown }, events, numbers(seed)) };
}
function run(one: Town, seconds: number, each: () => void = () => {}, a = 30) {
    for (let i = 0; i < seconds * a; i++) {
        one.step(1 / a, null);
        each();
    }
}
const moves = (one: Pick<Town['guests'][number], 'stay'>) => isBusy(one.stay);
const seated = (one: Town) => [...one.guests, ...one.people].flatMap(({ stay }) => (stay?.seat ? [{ stay: { ...stay, seat: stay.seat } }] : []));

describe('those who always sit at their table', () => {
    it('are there with their pictures, and a Room without tables has nobody who sits', () => {
        const { one } = town();
        expect(one.guests.map(({ look }) => look)).toEqual(guests.map(({ who }) => who));
        for (const who of one.guests) expect(pictureOf(who, has, who.stay && poseOf(who.stay, false))).toEqual({ name: `${who.look}_sit_${who.face}_rest`, mirrored: false });
        expect(town({ data: { ...hall, townspeople: { ...townspeople, tables: [] } } }).one.guests).toEqual([]);
        expect(town({ shown: new Set() }).one.guests, 'without pictures').toEqual([]);
    });

    it('each do something often, in their own time, and at every table somebody always does', () => {
        const { one } = town();
        const began = new Map(one.guests.map((who) => [who, [] as Array<{ at: number; act: string }>]));
        const before = new Map<unknown, unknown>();
        const still = new Map(changed.tables.map(({ key }) => [key, 0]));
        let [time, busy] = [0, 0];
        run(one, 300, () => {
            time += 1 / 30;
            for (const who of one.guests) {
                const { act } = who.stay;
                if (act && before.get(who) !== act) began.get(who)!.push({ at: time, act });
                before.set(who, act);
                expect(has(pictureOf(who, has, who.stay && poseOf(who.stay, false)).name)).toBe(true);
            }
            const all = seated(one);
            busy += all.filter(moves).length / all.length;
            for (const { key } of changed.tables) {
                const table = seated(one).filter(({ stay }) => stay.seat.table.key === key);
                still.set(key, table.length < 2 || table.some(moves) ? 0 : still.get(key)! + 1 / 30);
                expect(still.get(key), key).toBeLessThan(1);
            }
        });
        expect(busy / (300 * 30), 'the share of them that moves at a time').toBeGreaterThan(0.4);
        expect(busy / (300 * 30)).toBeLessThan(0.85);
        for (const [who, all] of began) {
            expect(all.length, who.look).toBeGreaterThan(300 / 6);
            expect(new Set(all.map(({ act }) => act)).size, who.look).toBeGreaterThanOrEqual(6);
            const gaps = all.slice(1).map(({ at }, i) => at - all[i].at);
            expect(Math.max(...gaps) - Math.min(...gaps), who.look).toBeGreaterThan(2);
        }
    });

    it('are quieter late at night, and some doze then only', () => {
        const count = (time: TimeOfDay) => {
            const { one } = town({ time });
            const out = { moving: 0, dozing: 0 };
            run(one, 300, () => one.guests.forEach((who) => (moves(who) ? out.moving++ : who.stay.act === 'doze' && out.dozing++)));
            return out;
        };
        const [evening, night] = [count('evening'), count('night')];
        expect(night.moving).toBeLessThan(evening.moving * 0.6);
        expect(night.moving).toBeGreaterThan(0);
        expect(evening.dozing).toBe(0);
        expect(night.dozing).toBeGreaterThan(0);
    });

    it('sit still with reduced motion, and so does who comes by', () => {
        const { one } = town();
        run(one, 20);
        one.reduced = true;
        const all = () => [...one.guests, ...one.people].map((who) => ({ at: { ...who.at }, picture: who.stay && poseOf(who.stay, false) }));
        const then = all();
        run(one, 30);
        expect(all()).toEqual(then);
        expect(then.every(({ picture }) => picture === null || picture === 'rest')).toBe(true);
        expect(one.people.some(isSeated)).toBe(true);
    });

    it('talk when they have words; of the others the owner listens to the table', () => {
        for (const seed of [1, 2, 3]) {
            for (const [i] of town().one.guests.entries()) {
                const { one, events } = town({ seed });
                const who = one.guests[i];
                const usable = one.usableOf(who)!;
                expect(usable.kind).toBe(who.person ? 'person' : 'thing');
                expect(one.walkToUse(usable), who.look).not.toBeNull();
                run(one, 20);
                expect(events.say, who.look).toHaveBeenCalledTimes(1);
                expect(who.face, 'nobody turns on their seat').toBe(who.stay.seat.face);
                one.listenAgain();
                expect(who.held).toBe(false);
            }
        }
    });

    it('leave the label to the table, but for who stands right beside one of them', () => {
        const { one } = town();
        const who = one.guests.find(({ person }) => person)!;
        const at = (col: number, row: number) => {
            one.owner.at = one.ground.nearest({ col, row })!;
            one.step(1 / 60, null);
            return one.current?.kind === 'person' ? one.current.who : one.current?.kind === 'thing' ? one.current.use.key : null;
        };
        expect(at(who.at.col, who.at.row - 1)).toBe(who);
        expect(at(16.5, 7.5)).toBe('feast');
    });
});

describe('a table together', () => {
    /** Every act of everybody of the feast in turn, with who and when. */
    function acts(seed: number, seconds = 240) {
        const { one } = town({ seed });
        const out: Array<{ look: string; act: string; at: number; pose: string }> = [];
        const before = new Map<string, string | null>();
        let time = 0;
        run(one, seconds, () => {
            time += 1 / 30;
            for (const { look, stay } of one.guests) {
                if (stay.seat.table.key !== 'feast') continue;
                if (stay.act && before.get(look) !== stay.act) out.push({ look, act: stay.act, at: time, pose: poseOf(stay, false) });
                before.set(look, stay.act);
            }
        });
        return out;
    }

    it('raises the mugs one after the other and drinks together', () => {
        const toasts = acts(5).filter(({ act }) => act === 'toast');
        const rounds = toasts.filter(({ at }, i) => i === 0 || at - toasts[i - 1].at > 2).map(({ at }) => toasts.filter((one) => one.at >= at && one.at < at + 3));
        expect(rounds.length).toBeGreaterThan(2);
        expect(rounds.some((round) => new Set(round.map(({ look }) => look)).size === 4)).toBe(true);
        const whole = rounds.find((round) => round.length === 4)!;
        expect(whole[3].at - whole[0].at).toBeGreaterThan(0.5);
        for (const { pose } of whole) expect(pose, 'the mug half way').toMatch(/^drink_[01]$/);
    });

    it('talks in turns, and laughs are answered', () => {
        const all = acts(9);
        const said = all.filter(({ act }) => act === 'turn');
        expect(said.filter(({ look }, i) => i > 0 && said[i - 1].look !== look).length).toBeGreaterThan(said.length / 2);
        const laughs = all.filter(({ act }) => act === 'laugh');
        expect(laughs.some(({ look, at }) => laughs.some((one) => one.look !== look && Math.abs(one.at - at) < 1))).toBe(true);
    });
});

describe('how they hold themselves', () => {
    it('goes on softly, never far, and nobody is ever quite still', () => {
        const { one } = town();
        const last = new Map<string, readonly number[]>();
        let [fastest, furthest] = [0, 0];
        const moved = new Map<string, number>();
        let time = 0;
        run(one, 60, () => {
            time += 1 / 30;
            for (const { look, face, stay } of one.guests) {
                const { head } = bendOf(stay.body, face, time, 0.3);
                const before = last.get(look) ?? head;
                const far = Math.hypot(head[0] - before[0], head[1] - before[1]);
                fastest = Math.max(fastest, far);
                furthest = Math.max(furthest, Math.hypot(...head));
                moved.set(look, (moved.get(look) ?? 0) + far);
                last.set(look, head);
            }
        });
        expect(fastest, 'px of the drawing in a thirtieth of a second').toBeLessThan(1.6);
        expect(furthest).toBeLessThan(16);
        for (const [look, far] of moved) expect(far / 60, look).toBeGreaterThan(1);
    });

    it('comes to the same place however long a frame takes', () => {
        const [slow, quick] = [body(), body()];
        const none = () => 0.5;
        bear(slow, { lean: 1 }, 1, none);
        for (let i = 0; i < 60; i++) bear(quick, { lean: 1 }, 1 / 60, none);
        expect(slow.lean).toBeCloseTo(quick.lean, 3);
        expect(slow.lean).toBeGreaterThan(0.95);
        expect(slow.lean).toBeLessThanOrEqual(1);
    });
});

describe('somebody who comes by', () => {
    it('walks to a free seat, sits, drinks, gets up and goes on; one seat, one person', { timeout: 60_000 }, () => {
        for (const seed of [3, 11, 42]) {
            const { one } = town({ seed });
            const did = new Map(one.people.map((who) => [who.look, new Set<string>()]));
            const acts = new Set<string>();
            run(one, 400, () => {
                const taken = [...one.guests.map((who) => who.stay.seat.on + who.stay.seat.face + who.at.col), ...one.people.flatMap((who) => (who.seat ? [who.seat.on + who.seat.face + who.seat.col] : []))];
                expect(new Set(taken).size).toBe(taken.length);
                for (const who of one.people) {
                    if (did.get(who.look)!.has('sit') || who.doing === 'sit') did.get(who.look)!.add(who.doing);
                    if (who.on !== null && who.stay?.act) acts.add(who.stay.act);
                    if (isSeated(who)) {
                        expect(who.at).toEqual({ col: who.seat!.col, row: who.seat!.row });
                        expect(has(pictureOf(who, has, who.stay && poseOf(who.stay, false)).name)).toBe(true);
                    } else if (isOutside(who)) {
                        expect(who.stay?.seat ?? null).toBeNull();
                        expect(who.on).toBeNull();
                        expect(distance(who.at, one.ground.nearest(who.at)!), who.look).toBeLessThan(0.4);
                    }
                }
            });
            for (const look of Object.keys(changed.rounds)) expect([...did.get(look)!], `${look}, ${seed}`).toEqual(expect.arrayContaining(['sit', 'get-up', 'walk', 'stand', 'sit-down']));
            for (const look of ['elsie', 'guard', 'mage']) expect(did.get(look)!.size, look).toBe(0);
            expect(acts).toContain('drink');
        }
    });

    it('stands at the stop when every seat is taken', () => {
        const full = { ...room, townspeople: { ...room.townspeople, tables: changed.tables.map((table) => ({ ...table, seats: table.seats.filter(({ who }) => who) })) } };
        const { one } = town({ data: full });
        run(one, 120, () => expect(one.people.some((who) => who.seat)).toBe(false));
        expect(one.people.filter(({ doing }) => doing === 'stand').length).toBeGreaterThan(2);
    });

    it('is not in the way: an owner behind the seat keeps them there, and goes on', () => {
        const { one } = town();
        run(one, 60);
        for (let i = 0; i < 60 && !one.people.some(isSeated); i++) run(one, 2);
        const who = one.people.find(isSeated)!;
        one.owner.at = { ...who.seat!.from };
        run(one, 90);
        expect(isSeated(who)).toBe(true);
        one.walkTo({ col: 3, row: 11 });
        let up = false;
        run(one, 15, () => (up ||= !isSeated(who)));
        expect(distance(one.owner.at, { col: 3, row: 11 })).toBeLessThan(0.6);
        run(one, 30, () => (up ||= !isSeated(who)));
        expect(up).toBe(true);
    });
});

describe('the drawing', () => {
    it('has a bench with those on it after what is behind them and before their table', () => {
        const things = placeThings(room.things, () => ({ width: 100, height: 70 }));
        const order = new DrawOrder(things.map((thing) => withSitters(thing, changed.tables))).of([]).map((i) => things[i].index);
        const at = (index: number) => order.indexOf(index);
        for (const [bench, table] of [[13, 12], [19, 18], [22, 21], [25, 24], [26, 24]]) expect(at(bench), String(bench)).toBeLessThan(at(table));
        for (const [table, bench] of [[12, 14], [18, 20], [24, 27], [24, 28]]) expect(at(table), String(bench)).toBeLessThan(at(bench));
        expect(guestThings(room.townspeople, things)).toHaveLength(guests.length);
    });
});

describe('somebody who stays at a post', () => {
    /** The Mess Hall's middle, with a guard, a band of two and a couple who dance to it, and a clerk behind the closed counter. */
    const posts: PaintedTable[] = [
        { key: 'guard', seats: [{ col: 13, row: 8, face: 'sw', who: 'watch' }] },
        { key: 'clerk', use: 'counter', seats: [{ col: 7, row: 1.5, face: 'sw', who: 'clerk' }] },
        { key: 'ball', seats: [{ col: 13, row: 16, face: 'ne', who: 'lute' }, { col: 14, row: 12, face: 'ne', who: 'drum', look: 'lute' }, { col: 18.5, row: 8, face: 'se', who: 'pair', circle: { tiles: 0.8, seconds: 6 } }] },
        { key: 'still', seats: [{ col: 17, row: 7.5, face: 'sw', who: 'statue' }, { col: 20, row: 7.5, face: 'sw', who: 'sleeper' }] },
    ];
    const some = (look: string, way: string, acts: Record<string, number>) => Object.entries(acts).flatMap(([act, count]) => Array.from({ length: count }, (_, k) => `${look}_${act}_${way}_${k}`));
    const shown = new Set([
        ...townspeople.walkers.map(({ person }) => `${person}_0`),
        ...some('watch', 'sw', { rest: 1, salute: 4 }),
        ...some('clerk', 'sw', { rest: 1, write: 2, turn: 2 }),
        ...some('lute', 'ne', { rest: 1, play: 3, turn: 2 }),
        ...some('pair', 'se', { rest: 1, dance: 8 }),
        ...some('statue', 'sw', { rest: 1 }),
        ...some('sleeper', 'sw', { rest: 1, doze: 1 }),
        ...some('sword', 'nw', { bow: 5 }),
    ]);
    const data: PaintedRoomData = { ...hall, townspeople: { ...townspeople, tables: posts, walkers: townspeople.walkers.map((one) => (one.person === 'sword' ? { ...one, rounds: Object.fromEntries(Object.keys(one.rounds).map((time) => [time, [{ stop: 'board', act: 'bow' }, { stop: 'map' }]])) as typeof one.rounds } : one)) } };
    const pose = (who: Town['guests'][number]) => pictureOf(who, (name) => shown.has(name), poseOf(who.stay, false)).name;

    it('is there only when they have something to do: nobody is there to be looked at', () => {
        const { one } = town({ data, shown });
        expect(one.guests.map(({ look }) => look)).toEqual(['watch', 'clerk', 'lute', 'lute', 'pair']);
        const without = new Set([...shown].filter((name) => name !== 'hob_0'));
        expect(town({ data, shown: without }).one.people.map(({ look }) => look)).not.toContain('hob');
        expect(town({ data, shown: without }).one.folk.map(({ key }) => key)).not.toContain('hob');
        expect(town({ data, shown }).one.folk.map(({ key }) => key)).toContain('hob');
    });

    it('goes through the pictures of a gesture to the last and back, and holds that longest', () => {
        const { one } = town({ data, shown });
        const [watch] = one.guests;
        const seen: Array<[string, number]> = [];
        run(one, 60, () => {
            expect(shown.has(pose(watch))).toBe(true);
            if (seen.at(-1)?.[0] === pose(watch)) seen.at(-1)![1]++;
            else seen.push([pose(watch), 1]);
        });
        const from = seen.findIndex(([name]) => name === 'watch_salute_sw_0');
        expect(seen.slice(from, from + 7).map(([name]) => name.at(-1))).toEqual(['0', '1', '2', '3', '2', '1', '0']);
        expect(seen[from + 3][1]).toBeGreaterThan(3 * seen[from + 1][1]);
        expect(seen.filter(([name]) => name === 'watch_rest_sw_0').length).toBeGreaterThan(3);
    });

    it('plays with the others of a band, and a couple dances only to that, softly round and round', () => {
        const { one } = town({ data, shown });
        const [, , lute, drum, pair] = one.guests;
        let [together, alone, songs, danced, fastest] = [0, 0, 0, 0, 0];
        let before = { ...pair.at };
        let was = false;
        run(one, 240, () => {
            const playing = [lute, drum].filter(({ stay }) => stay.act === 'play').length;
            if (playing === 2) together++;
            if (playing === 1) alone++;
            if (playing > 0 && !was) songs++;
            was = playing > 0;
            const far = distance(pair.at, before) * 30;
            if (far > 0.01) danced++;
            fastest = Math.max(fastest, far);
            before = { ...pair.at };
            expect(distance(pair.at, { col: 18.5, row: 8 })).toBeCloseTo(0.8, 5);
        });
        expect(songs).toBeGreaterThan(3);
        expect(together).toBeGreaterThan(20 * alone);
        expect(danced).toBeGreaterThan(30 * 40);
        expect(fastest, 'a round of 5 tiles in 6 seconds').toBeLessThan(0.9);
        expect(together).toBeLessThan(240 * 30 * 0.95);
    });

    it('has their place to themselves, and the owner gets past', () => {
        const { one } = town({ data, shown });
        run(one, 240, () => {
            for (const who of one.people.filter(isOutside)) for (const post of one.guests) if (post.look !== 'clerk') expect(distance(who.at, post.at), `${who.look} ${post.look}`).toBeGreaterThan(0.5);
        });
        one.walkTo({ col: 21, row: 8 });
        run(one, 12);
        expect(distance(one.owner.at, { col: 21, row: 8 })).toBeLessThan(0.6);
    });

    it('behind the closed counter is listened to from before it', () => {
        const { one, events } = town({ data, shown });
        const clerk = one.guests.find(({ look }) => look === 'clerk')!;
        one.walkToUse(one.usableOf(clerk)!);
        run(one, 15);
        expect(events.say.mock.calls[0][0].name).toBe('The guild counter');
    });

    it('does what a step of the round asks for once, when they have come there; and otherwise looks about', () => {
        const { one } = town({ data, shown });
        const sword = one.people.find(({ look }) => look === 'sword')!;
        const bows: string[] = [];
        const glances = new Set<string>();
        let was: string | null = null;
        run(one, 300, () => {
            const act = sword.stay?.act ?? null;
            const step = sword.round[sword.step];
            if (act === 'bow' && was !== 'bow' && 'stop' in step) bows.push(step.stop);
            was = act;
            for (const who of one.people) if (who.stay?.act === 'glance') glances.add(who.look);
        });
        expect(bows.length).toBeGreaterThan(1);
        expect(new Set(bows)).toEqual(new Set(['board']));
        expect(glances.size).toBeGreaterThan(4);
    });
});
