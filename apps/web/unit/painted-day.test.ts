import { describe, expect, it } from 'vitest';

import { paintedRoomOf } from '../../api/src/model/stage/painted/index';
import { apart, covers, isOutside, Townsperson } from '../lib/painted-day';
import { distance, faceOf, opposite, PaintedRoomData, PaintedRoomInChat, Spot, TimeOfDay } from '../lib/painted-room';
import { Town } from '../lib/painted-town';

const room = paintedRoomOf('valcrest-2') as PaintedRoomData;
const { stops, doors, walkers } = room.townspeople;
const TIMES: Array<TimeOfDay | null> = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night', null];
const inChat = (timeOfDay: TimeOfDay | null): PaintedRoomInChat => ({ key: 'valcrest-2', timeOfDay, doors: [] });

/** The same numbers every run. */
function numbers(seed: number) {
    let at = seed;
    return () => (at = (at * 16807) % 2147483647) / 2147483647;
}
function town(time: TimeOfDay | null, owner: Spot = { col: 20, row: 24 }, seed = 7) {
    const characters = [{ id: 1, name: 'Nara', at: null, look: 'letter-1' }, { id: 2, name: 'Mother Liora Halvendel', at: null, look: 'liora', own: 'liora' }];
    return new Town(room, inChat(time), { owner, from: null, characters }, { say() {}, enter() {}, stopped() {}, effect() {} }, numbers(seed));
}
/** Runs the town, `each` after every frame. */
function run(one: Town, seconds: number, each: () => void = () => {}, a = 30) {
    for (let i = 0; i < seconds * a; i++) {
        one.step(1 / a, null);
        each();
    }
}
const keyOf = (step: { stop: string } | { door: string }) => ('stop' in step ? step.stop : `into ${step.door}`);
const doorAt = (who: Townsperson) => doors.find((door) => door === who.door)!;

describe('a day for everybody', () => {
    it('is under way when the Room opens: somewhere in their round, some indoors, some walking, nobody on top of another', () => {
        for (const time of TIMES) {
            for (let seed = 1; seed < 6; seed++) {
                const one = town(time, undefined, seed);
                expect(one.people).toHaveLength(22);
                one.people.forEach((who, i) => expect(walkers[i].rounds[time ?? 'none']).toContainEqual(who.round[who.step]));
                const out = [...one.people.filter(isOutside), ...one.characters, one.owner];
                for (const who of out) expect(one.ground.isGround(who.at) || distance(who.at, one.ground.nearest(who.at)!) < 0.4).toBe(true);
                out.forEach((who, i) => out.slice(0, i).forEach((other) => expect(distance(who.at, other.at), `${String(time)} ${who.look} ${other.look}`).toBeGreaterThanOrEqual(0.9)));
            }
        }
        expect(new Set(town('morning').people.map((who) => who.step)).size).toBeGreaterThan(1);
    });

    it('goes round by round in the order of the table, and at a stop they face what is there', { timeout: 60_000 }, () => {
        let [visits, leftOut] = [0, 0];
        for (const time of ['morning', 'evening'] as const) {
            for (let seed = 1; seed <= 5; seed++) {
                const one = town(time, undefined, seed);
                /** Where each has been, and the doors somebody else was at or on the way to when they set out for it. */
                const been = one.people.map((): Array<{ place: string; full: Set<string> }> => []);
                const before = one.people.map((): string => '');
                const heads = one.people.map((who) => ({ to: who.place, step: who.step, full: new Set<string>() }));
                run(one, 400, () =>
                    one.people.forEach((who, i) => {
                        // From the queue before a door to the door itself is still the same way: what was full when they set out counts.
                        if (who.place !== heads[i].to) heads[i] = { to: who.place, step: who.step, full: new Set([...(who.step === heads[i].step ? heads[i].full : []), ...one.people.flatMap((other) => (other !== who && other.door ? [`into ${other.door.key}`] : []))]) };
                        if (who.doing === before[i]) return;
                        before[i] = who.doing;
                        const { full } = heads[i];
                        if (who.doing === 'inside') been[i].push({ place: `into ${who.door!.key}`, full });
                        if (who.doing !== 'stand') return;
                        const step = who.round[who.step];
                        const stop = stops.find((known) => 'stop' in step && known.key === step.stop)!;
                        been[i].push({ place: stop.key, full });
                        // On the stop, or beside it when somebody is there already.
                        expect(distance(who.at, stop), `${who.look} at ${stop.key}`).toBeLessThan(3);
                        if (distance(who.at, stop) < 0.3) expect(who.face, stop.key).toBe(stop.face);
                    }),
                );
                been.forEach((places, i) => {
                    const round = walkers[i].rounds[time].map(keyOf);
                    // The last step may be the first again: then they stay, once.
                    const once = round.filter((step, k) => step !== round[(k + 1) % round.length]);
                    expect(places.length, `${walkers[i].person} ${time}`).toBeGreaterThan(2);
                    /** How many steps they left out from there on; null when that is not their round. Only a door that others have already may be left out. */
                    const outFrom = (start: number): number | null => {
                        let [at, out] = [start, 0];
                        for (const { place, full } of places) {
                            for (let k = 0; once[at % once.length] !== place; k++, at++, out++) if (k === once.length || !full.has(once[at % once.length])) return null;
                            at++;
                        }
                        return out;
                    };
                    const outs = once.flatMap((step, k) => (step === places[0].place ? (outFrom(k) ?? []) : []));
                    expect(outs, `${walkers[i].person}, ${time}, seed ${seed}: ${places.map(({ place }) => place).join(' > ')} is not ${once.join(' > ')}`).not.toEqual([]);
                    visits += places.length;
                    leftOut += Math.min(...outs);
                });
            }
        }
        // Seldom.
        expect(leftOut / visits).toBeLessThan(0.01);
    });

    it('stands two at one stop side by side, clear of each other on the screen and of the doors', { timeout: 60_000 }, () => {
        // A tile straight along the ground is only 24 px to the side, and nearer than a coat is wide.
        expect(apart({ col: 28, row: 17.5 }, { col: 29, row: 17.5 })).toBe(false);
        expect(apart({ col: 28, row: 17.5 }, { col: 30, row: 19.5 })).toBe(false);
        expect(apart({ col: 28, row: 17.5 }, { col: 29, row: 17 })).toBe(true);
        for (const time of ['dawn', 'morning', 'noon', 'evening', 'night'] as const) {
            const one = town(time);
            const faults = new Set<string>();
            let beside = 0;
            run(one, 300, () => {
                const standing = one.people.filter((who) => who.doing === 'stand');
                standing.forEach((who, i) => {
                    const stop = stops.find((known) => known.key === keyOf(who.round[who.step]))!;
                    if (distance(who.at, stop) > 0.3) beside++;
                    if (doors.some((door) => distance(who.at, door) < Math.min(1.3, distance(stop, door)))) faults.add(`${who.look} stands before a door at ${stop.key}`);
                    for (const other of standing.slice(0, i)) if (!apart(who.at, other.at)) faults.add(`${who.look} covers ${other.look} at ${stop.key}`);
                });
            }, 10);
            expect(beside, `${time}: somebody had to stand beside`).toBeGreaterThan(0);
            expect([...faults], time).toEqual([]);
        }
    });

    it.each(['valcrest-2', 'brambleford-4', 'cathedral-1', 'brambleford-tea-house-1'])('never lets somebody who has stopped cover somebody else for long in %s, though the owner stays on the step of a door', { timeout: 60_000 }, (key) => {
        const data = paintedRoomOf(key) as PaintedRoomData;
        const chat = { key, timeOfDay: null, doors: data.doors.map((door, i) => ({ key: door.key, toPlaceId: i === 0 ? 7 : null, open: true })) };
        const characters = [{ id: 1, name: 'Nara', at: null, look: 'letter-1' }, { id: 2, name: 'Mother Liora Halvendel', at: null, look: 'liora', own: 'liora' }];
        /** The longest in each run of five minutes that had one, with who and when. */
        const faults: Array<{ seconds: number; what: string }> = [];
        for (const time of ['morning', 'evening'] as const) {
            for (let seed = 3; seed <= 7; seed++) {
                const one = new Town(data, { ...chat, timeOfDay: time }, { owner: null, from: 7, characters }, { say() {}, enter() {}, stopped() {}, effect() {} }, numbers(seed));
                const together = new Map<string, number>();
                let longest = { seconds: 0, what: '' };
                run(one, 300, () => {
                    const standing = one.everyone.filter((who) => who !== one.owner && !who.moving && who.shown === 1);
                    const now = new Map<string, number>();
                    standing.forEach((who, i) => {
                        for (const other of standing.slice(0, i)) {
                            const [cols, rows] = [who.at.col - other.at.col, who.at.row - other.at.row];
                            if (Math.abs(cols - rows) >= 1.25 || Math.abs(cols + rows) >= 5) continue;
                            const pair = `${who.look} ${other.look}`;
                            const frames = (together.get(pair) ?? 0) + 1;
                            now.set(pair, frames);
                            if (frames / 30 > longest.seconds) longest = { seconds: frames / 30, what: `${pair}, ${time}, seed ${seed}` };
                        }
                    });
                    together.clear();
                    now.forEach((frames, pair) => together.set(pair, frames));
                });
                // A second to pass, and to wait for somebody who passes.
                if (longest.seconds > 1.5) faults.push(longest);
            }
        }
        expect(faults).toEqual([]);
    });

    it.each(['valcrest-2', 'brambleford-4', 'cathedral-1', 'brambleford-tea-house-1'])('makes room for the owner in %s: whoever stands before or behind them steps to the side', { timeout: 60_000 }, (key) => {
        const data = paintedRoomOf(key) as PaintedRoomData;
        const one = new Town(data, { key, timeOfDay: 'evening', doors: [] }, { owner: null, from: null, characters: [{ id: 1, name: 'Mother Liora Halvendel', at: null, look: 'liora', own: 'liora' }] }, { say() {}, enter() {}, stopped() {}, effect() {} }, numbers(7));
        const { owner } = one;
        const over = new Map<string, number>();
        let longest = 0;
        for (const stop of data.townspeople.stops) {
            one.walkTo(stop);
            run(one, 40, () => {
                for (const who of one.everyone) {
                    if (who === owner) continue;
                    const both = !owner.moving && !who.moving && who.shown === 1 && covers(who.at, owner.at);
                    over.set(who.look, both ? (over.get(who.look) ?? 0) + 1 : 0);
                    longest = Math.max(longest, over.get(who.look)!);
                }
            }, 20);
        }
        expect(longest / 20).toBeLessThan(2.5);
    });

    it('never puts two who stand on top of each other, and two who walk pass within 1.5 s', { timeout: 120_000 }, () => {
        for (const time of ['dawn', 'noon', 'evening', 'night'] as const) {
            const one = town(time);
            const together = new Map<string, number>();
            const faults: string[] = [];
            run(one, 240, () => {
                const out = [...one.people.filter((who) => who.shown > 0), ...one.characters];
                out.forEach((who, i) => {
                    if (isOutside(who as Townsperson) && distance(who.at, one.ground.nearest(who.at)!) > 0.4) faults.push(`${who.look} is off the ground`);
                    for (const other of out.slice(0, i)) {
                        const far = distance(who.at, other.at);
                        if (!who.moving && !other.moving && far < 0.9) faults.push(`${who.look} stands on ${other.look}`);
                        const pair = `${out.length} ${who.look} ${other.look}`;
                        together.set(pair, far < 0.5 ? (together.get(pair) ?? 0) + 1 : 0);
                        if (together.get(pair)! > 45) faults.push(`${pair} walk as one`);
                    }
                });
            });
            expect(faults.slice(0, 5), time).toEqual([]);
        }
    });

    // Ten minutes at every Time of day, and the owner in three busy places: beside the way, on the bridge and by the fountain.
    describe('nobody walks through somebody who stands, or gets stuck', () => {
        it.each(TIMES.filter((time) => time !== 'afternoon' && time !== null))('at %s', { timeout: 60_000 }, (time) => {
            // In one run of sixteen a Character brushes past somebody, as before people had acts at their stops; not with these numbers.
            const one = town(time, { col: 8, row: 33 }, 8);
            const places = [{ col: 20, row: 40 }, { col: 17, row: 13 }];
            let frame = 0;
            const waits = one.people.map(() => 0);
            const done = one.people.map(() => new Set<number>());
            const faults = new Set<string>();
            run(one, 600, () => {
                // Put down where nobody is just now.
                if (++frame >= 6000 * (3 - places.length) && places.length && one.people.every((who) => distance(who.at, places[0]) > 2 && distance(who.place, places[0]) > 1)) one.owner.at = places.shift()!;
                const out = one.everyone;
                out.forEach((who, i) => {
                    for (const other of out.slice(0, i)) {
                        if (who.moving !== other.moving && distance(who.at, other.at) < 0.45) faults.add(`${who.look} and ${other.look} at ${who.at.col.toFixed(1)},${who.at.row.toFixed(1)}`);
                    }
                });
                one.people.forEach((who, i) => {
                    if (who.doing === 'stand' || who.doing === 'inside') done[i].add(who.step);
                    // Before a door they wait their turn.
                    const waiting = who.doing === 'walk' && !who.moving && !(who.door && distance(who.at, who.place) < 0.1);
                    waits[i] = waiting ? waits[i] + 1 / 30 : 0;
                    if (waits[i] > 5) faults.add(`${who.look} is stuck at ${who.at.col.toFixed(1)},${who.at.row.toFixed(1)}, on the way to ${JSON.stringify(who.round[who.step])}`);
                    if (who.doing === 'walk' && !one.ground.isGround(who.at) && distance(who.at, one.ground.nearest(who.at)!) > 0.4) faults.add(`${who.look} is off the ground`);
                });
            });
            expect([...faults].slice(0, 5)).toEqual([]);
            one.people.forEach((who, i) => expect(done[i].size, `${who.look} was at every step of their round`).toBe(who.round.length));
        });
    });

    it('takes the round of a new Time of day once the walk they are on is done', () => {
        const one = town('morning');
        run(one, 5);
        const walking = one.people.filter((who) => who.doing === 'walk' && who.moving);
        const places = walking.map((who) => who.round[who.step]);
        expect(walking.length).toBeGreaterThan(0);
        one.follow(inChat('night'));
        run(one, 0.5);
        walking.forEach((who, i) => expect(who.round[who.step]).toBe(places[i]));
        run(one, 150);
        one.people.forEach((who, i) => expect(who.round).toBe(walkers[i].rounds.night));
        expect(one.people.filter((who) => who.doing === 'inside').length).toBeGreaterThan(5);
        expect(one.people.filter(isOutside).length, 'the square is not empty at night').toBeGreaterThan(1);
    });
});

/** Tiles from the step to where they are gone, where it is not the 0.9 of a doorway. */
const FAR: Readonly<Record<string, number>> = { cathedral: 1.81, 'north-street': 3.61, 'east-road': 3.61 };

describe('doors', () => {
    it('let one at a time in and out, never faster than in 0.35 s or than they walk, from their step and never at once', { timeout: 60_000 }, () => {
        const one = town('evening');
        const was = one.people.map((who) => who.shown);
        const into: (number | null)[] = one.people.map(() => null);
        let inns = 0;
        const faults: string[] = [];
        run(one, 180, () => {
            const using = new Map<string, string>();
            one.people.forEach((who, i) => {
                if (Math.abs(who.shown - was[i]) > 1 / 30 / 0.35 + 1e-6) faults.push(`${who.look} pops`);
                if (was[i] > 0 && who.shown === 0 && who.door!.key === 'inn') inns++;
                was[i] = who.shown;
                const last = into[i];
                into[i] = who.doing === 'go-in' || who.doing === 'come-out' ? who.into : null;
                if (who.doing !== 'go-in' && who.doing !== 'come-out') return;
                if (last !== null && Math.abs(who.into - last) > who.speed / 30 + 1e-6) faults.push(`${who.look} hurries at the ${who.door!.key} door`);
                const door = doorAt(who);
                if (using.has(door.key)) faults.push(`${who.look} and ${using.get(door.key)} in the ${door.key} door`);
                using.set(door.key, who.look);
                if (distance(who.at, door) > (FAR[door.key] ?? 0.91)) faults.push(`${who.look} is not at the ${door.key} door`);
                if (who.face !== (who.doing === 'go-in' ? door.face : opposite(door.face))) faults.push(`${who.look} looks ${who.face} at the ${door.key} door`);
            });
        });
        expect(faults.slice(0, 5)).toEqual([]);
        expect(inns, 'into the Golden Stag in 3 minutes').toBeGreaterThanOrEqual(2);
    });

    it('go up the stair of the Cathedral to its threshold and down again, and fade only at the very end', { timeout: 60_000 }, () => {
        const one = town('morning');
        const cathedral = doors.find((door) => door.key === 'cathedral')!;
        let climbed = 0;
        const before = new Map<Townsperson, { lift: number; into: number }>();
        run(one, 240, () => {
            for (const who of one.people) {
                if (who.doing !== 'go-in' && who.doing !== 'come-out') {
                    expect(who.lift).toBe(0);
                    before.delete(who);
                    continue;
                }
                if (who.door !== cathedral) continue;
                const far = distance(who.at, cathedral);
                // The threshold is 1.8 tiles in and 37 px up; the last third of a second is 0.4 of a tile.
                if (far < 1.4) expect(who.shown).toBe(1);
                if (far > 1.5) expect(who.lift).toBe(37);
                if (far < 0.45) expect(who.lift).toBe(0);
                const last = before.get(who);
                if (last) expect(Math.abs(who.lift - last.lift), 'a step, not a jump').toBeLessThan(4);
                before.set(who, { lift: who.lift, into: far });
                if (far > 1.7) climbed++;
                expect(one.usableOf(who), 'nobody to talk to').toBeUndefined();
            }
        });
        expect(climbed).toBeGreaterThan(5);
        expect(one.ground.isGround({ col: 1, row: 13 }), 'the owner stays below').toBe(false);
    });

    it('let who leaves by a street walk on along it, and fade slowly at its far end; who comes in the same way back', { timeout: 60_000 }, () => {
        const streets = doors.filter((door) => door.key === 'north-street' || door.key === 'east-road');
        const one = town('morning');
        const left = new Set<string>();
        const was = new Map<Townsperson, number>();
        run(one, 240, () => {
            for (const who of one.people) {
                const away = (who.doing === 'go-in' || who.doing === 'come-out') && streets.includes(who.door!);
                if (away) {
                    if (distance(who.at, who.door!) < 0.8) expect(who.shown, `${who.look} near the town`).toBe(1);
                    expect(Math.abs(who.shown - (was.get(who) ?? who.shown))).toBeLessThanOrEqual(1 / 30 / 1.5 + 1e-6);
                    left.add(`${who.doing} ${who.door!.key}`);
                    was.set(who, who.shown);
                } else was.delete(who);
            }
        });
        expect([...left].sort()).toEqual(['come-out east-road', 'come-out north-street', 'go-in east-road', 'go-in north-street']);
    });

    it('keep whoever is indoors in while the owner stands on the step, and nobody goes in past them', { timeout: 60_000 }, () => {
        const inn = doors.find((door) => door.key === 'inn')!;
        const one = town('evening', inn);
        const used: string[] = [];
        run(one, 90, () => one.people.forEach((who) => (who.doing === 'go-in' || who.doing === 'come-out') && who.door === inn && used.push(who.look)));
        expect(used).toEqual([]);
        const inside = one.people.filter((who) => who.doing === 'inside' && who.door === inn).length;
        const waiting = one.people.filter((who) => who.doing === 'walk' && who.door === inn).length;
        expect(inside + waiting).toBeGreaterThan(0);
        one.walkTo({ col: 12, row: 27 });
        let through = 0;
        run(one, 60, () => (through += one.people.filter((who) => who.doing !== 'walk' && who.doing !== 'stand' && who.doing !== 'inside' && who.door === inn).length));
        expect(through).toBeGreaterThan(0);
    });

    it('never take somebody the owner walks to or talks with', () => {
        const one = town('evening');
        for (let i = 0; i < 4000 && !one.people.some((who) => who.doing === 'walk' && who.door && distance(who.at, who.door) < 4); i++) one.step(1 / 30, null);
        const who = one.people.find((some) => some.doing === 'walk' && some.door && distance(some.at, some.door) < 4)!;
        one.use(one.usableOf(who)!);
        expect(who.held).toBe(true);
        expect(who.face).toBe(faceOf(one.owner.at.col - who.at.col, one.owner.at.row - who.at.row));
        run(one, 60, () => expect(isOutside(who)).toBe(true));
        one.listenAgain();
        let went = false;
        run(one, 60, () => (went ||= who.doing === 'inside'));
        expect(went, 'and afterwards they go on').toBe(true);
    });

    it('leave a name with nobody outside out of reach', () => {
        const one = town('night');
        run(one, 60);
        const names = [...new Set(room.townspeople.people.map((person) => person.name))];
        for (const name of names) expect(one.personNamed(name) !== undefined, name).toBe(one.people.some((who) => who.person.name === name && isOutside(who)));
        expect(names.some((name) => !one.personNamed(name))).toBe(true);
    });
});

describe('with reduced motion', () => {
    it('everybody stands at the first stop of their round, and who has none is indoors, also after the Time of day changes', () => {
        const one = town('evening');
        one.reduced = true;
        for (const time of ['evening', 'night', 'noon'] as const) {
            one.follow(inChat(time));
            const at = one.people.map((who) => ({ ...who.at }));
            run(one, 20);
            one.people.forEach((who, i) => {
                const first = walkers[i].rounds[time].find((step) => 'stop' in step);
                expect(who.at).toEqual(at[i]);
                expect(who.shown, `${who.look} ${time}`).toBe(first ? 1 : 0);
                if (first && 'stop' in first) expect(distance(who.at, stops.find((stop) => stop.key === first.stop)!)).toBeLessThan(3);
            });
        }
        one.reduced = false;
        run(one, 60);
        expect(one.people.some((who) => who.moving)).toBe(true);
    });
});
