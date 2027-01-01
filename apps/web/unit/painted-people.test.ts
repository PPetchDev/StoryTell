import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../../api/src/model/stage/painted/index';
import { PEOPLE } from '../../api/src/model/stage/painted/people';
import { characterFile, CHARACTER_FILES, isTheirs, lookOf, PersonAtlas, withoutTheirs } from '../lib/painted-people';
import { pictureOf } from '../lib/painted-picture';
import { covers } from '../lib/painted-day';
import { behindPost, PaintedRoomData, PaintedTable, placeThings, Spot, TimeOfDay, tucksAway } from '../lib/painted-room';
import { poseOf } from '../lib/painted-seated';
import { CharacterWalker, Town } from '../lib/painted-town';
import { tilesOf } from '../lib/painted-walker';

// Who has a picture of their own comes when it is there (town-kit/indoors/SEATED.md, "A picture for each person").

const hall = paintedRoomOf('brambleford-guild-hall-6') as PaintedRoomData;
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

describe('the townspeople on the list of pictures', () => {
    const rounds = PAINTED_ROOM_KEYS.flatMap((key) => paintedRoomOf(key)!.townspeople.walkers.map(({ person, look = person, rounds }) => ({ look, steps: Object.values(rounds).flat() })));
    const sits = new Set(rounds.filter(({ steps }) => steps.some((step) => 'sit' in step)).map(({ look }) => look));

    it.each(Object.entries(PEOPLE))('%s: %s has all it takes to walk, and to sit for who sits anywhere', (look, file) => {
        const atlas = JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../public/room/people/${file}.json`), 'utf8')) as PersonAtlas;
        expect(isTheirs(look, atlas)).toBe(true);
        expect(rounds.some((one) => one.look === look), 'walks somewhere').toBe(true);
        const walk = WAYS.flatMap((way) => [`${look}_stand_${way}`, ...Array.from({ length: 16 }, (_, k) => `${look}_walk_${way}_${k}`)]);
        const poses = ['rest', 'drink_0', 'drink_1', 'drink_2', 'toast_0', 'talk_0', 'talk_1', 'laugh_0', 'turn_0'];
        const sit = sits.has(look) ? ['se', 'ne'].flatMap((way) => poses.map((pose) => `${look}_sit_${way}_${pose}`)) : [];
        expect([...walk, ...sit].filter((name) => !(name in atlas.rects))).toEqual([]);
    });
});

describe('a main Character with a picture of their own', () => {
    const JUNE = 'Juniper "June" Verdane';
    const steps = (look: string) => WAYS.flatMap((way) => [`${look}_stand_${way}`, ...Array.from({ length: 16 }, (_, k) => `${look}_walk_${way}_${k}`)]);
    function room({ at = null as { col: number; row: number } | null, name = JUNE, seed = 5 } = {}) {
        const data: PaintedRoomData = { ...hall, townspeople: { ...hall.townspeople, walkers: [], tables: [] } };
        const events = { say: vi.fn(), enter: vi.fn(), stopped: vi.fn(), effect: vi.fn() };
        const characters = [{ id: 1, name, at, look: 'letter-1', own: 'june' }, { id: 2, name: 'Nara', at: null, look: 'letter-2', own: null }];
        const one = new Town(data, { key: data.key, timeOfDay: 'evening', doors: [] }, { owner: null, from: null, characters }, events, numbers(seed));
        return { one, june: one.characters[0], other: one.characters[1] };
    }
    const names = new Set(steps('june'));
    const shown = (who: CharacterWalker) => pictureOf(who, (name) => names.has(name), who.stay && poseOf(who.stay, false));

    it('is the letter over the counter until it has come, then herself on the ground, where she stood', () => {
        const { one, june } = room();
        run(one, 3);
        expect(shown(june).name).toBe('letter-1');
        expect(june.lift).toBeGreaterThan(0);
        expect(june.stay, 'a letter does not breathe').toBeNull();
        const at = { ...june.at };
        one.join(steps('june'));
        expect(june.at).toEqual(at);
        expect(june.lift).toBe(0);
        expect(shown(june).name).toMatch(/^june_/);
        expect(june.badge).toEqual({ look: 'letter-1', lift: expect.any(Number) });
    });

    it('is herself with reduced motion too, and stands', () => {
        const { one, june } = room();
        one.reduced = true;
        one.join(steps('june'));
        run(one, 5);
        expect(shown(june)).toEqual({ name: 'june_stand_se', mirrored: true });
        expect(june.moving).toBe(false);
    });

    it('behind her counter looks about, takes a step and faces the Room again, and is never still for long', () => {
        for (const seed of [1, 2, 3, 4, 5]) {
            const { one, june } = room({ seed });
            one.join(steps('june'));
            const pictures = new Set<string>();
            let [still, longest, away, turned] = [0, 0, 0, 0];
            let last = '';
            run(one, 120, () => {
                const now = shown(june);
                const words = `${now.name} ${now.mirrored} ${june.stay?.body.side.toFixed(2)}`;
                still = words === last ? still + 1 / 30 : 0;
                last = words;
                longest = Math.max(longest, still);
                pictures.add(now.name);
                away = !june.moving && june.face !== june.home!.face ? away + 1 / 30 : 0;
                turned = Math.max(turned, away);
                expect(Math.hypot(june.at.col - june.home!.col, june.at.row - june.home!.row)).toBeLessThanOrEqual(1.5);
            });
            expect([...pictures].some((name) => name.startsWith('june_walk_')), `seed ${seed}`).toBe(true);
            expect([...pictures].filter((name) => name.startsWith('june_stand_')).length, `seed ${seed}`).toBeGreaterThan(1);
            expect(longest, `seed ${seed}: more than breathing`).toBeLessThan(6);
            expect(turned, `seed ${seed}: her back to the Room`).toBeLessThan(0.2);
        }
    });

    it('turns to the owner who talks with her, and back to the Room after it', () => {
        const { one, june } = room();
        one.join(steps('june'));
        run(one, 1);
        const way = june.home!.face;
        one.use(one.across[0]);
        june.face = 'n';
        run(one, 1);
        expect(june.held).toBe(true);
        expect(june.face).toBe('n');
        one.listenAgain();
        run(one, 1);
        expect(june.face, 'not at once').toBe('n');
        run(one, 1);
        expect(june.face).toBe(way);
    });

    it('anywhere else walks with all 16 steps, the feet as fast as the ground, and turns through the sides', () => {
        const pictures = new Set<string>();
        const ways = new Set<string>();
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const { one, june } = room({ name: 'June Somebody', seed });
            one.join(steps('june'));
            expect(june.home).toBeNull();
            expect(tilesOf(june)).toBe(1.22);
            let before: string = june.shows;
            run(one, 90, () => {
                if (june.moving) pictures.add(shown(june).name);
                const eighths = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
                const off = Math.abs(eighths.indexOf(before) - eighths.indexOf(june.shows));
                expect(Math.min(off, 8 - off), `${before} to ${june.shows}`).toBeLessThanOrEqual(1);
                before = june.shows;
                ways.add(june.shows);
            });
        }
        for (let k = 0; k < 16; k++) expect([...pictures].some((name) => name.endsWith(`_${k}`)), `step ${k}`).toBe(true);
        expect(ways.size).toBeGreaterThan(4);
    });

    it('leaves who has none as they were: a letter, no weight to shift, and the same way for the same chance', () => {
        const walk = (own: boolean) => {
            const { one, other } = room();
            if (own) one.join([]);
            const out: string[] = [];
            run(one, 60, () => out.push(`${other.at.col.toFixed(3)} ${other.at.row.toFixed(3)} ${shown(other).name}`));
            expect(other.stay).toBeNull();
            expect(shown(other).name).toBe('letter-2');
            return out;
        };
        expect(walk(true)).toEqual(walk(false));
    });

    it('has everything in her file, for every name in the list, and shares her look with no townsperson', () => {
        const folder = path.resolve(import.meta.dirname, '../public/room/people');
        const painted = path.resolve(import.meta.dirname, '../../api/src/model/stage/painted');
        const rooms = readdirSync(painted).flatMap((file) => paintedRoomOf(file.replace(/\.ts$/, '')) ?? []) as PaintedRoomData[];
        expect(rooms.length).toBeGreaterThan(5);
        const taken = new Set(rooms.flatMap(({ townspeople: { walkers = [], tables = [] } }) => [...walkers.map((one) => one.look ?? one.person), ...tables.flatMap(({ seats }) => seats.flatMap((seat) => seat.look ?? seat.who ?? []))]));
        for (const [name, file] of CHARACTER_FILES) {
            const look = lookOf(file);
            expect(characterFile(name)).toBe(file);
            expect(file).toMatch(/^[a-z]+-[1-9]\d*$/);
            expect(taken.has(look), `${look} is somebody else`).toBe(false);
            expect(existsSync(path.join(folder, `${file}.webp`)), file).toBe(true);
            const atlas = JSON.parse(readFileSync(path.join(folder, `${file}.json`), 'utf8')) as PersonAtlas;
            expect(isTheirs(look, atlas)).toBe(true);
            expect(steps(look).filter((one) => !(one in atlas.rects)), `${file} lacks`).toEqual([]);
            expect(statSync(path.join(folder, `${file}.webp`)).size).toBeLessThanOrEqual(350_000);
        }
        expect(characterFile('Nobody')).toBeNull();
        expect(characterFile('constructor')).toBeNull();
    });
});

describe('several main Characters in one Room', () => {
    const painted = path.resolve(import.meta.dirname, '../public/room');
    const [AURELIE, VESPERA, ISOLDE, SCARLETT, CECILE, MIRA, HAZEL, JUNE] = ['Lady Aurelie Vellacourt', 'Countess Vespera Croix', 'Dame Isolde Blauvelt', 'Scarlett Embervale', 'Cecile Rosier', 'Mira', 'Hazel Thornbury', 'Juniper "June" Verdane'];
    const LIORA = 'Mother Liora Halvendel';

    it.each([
        ['cathedral-1', [LIORA, ISOLDE, AURELIE]],
        ['opal-palace-3', [AURELIE, VESPERA, ISOLDE, SCARLETT]],
        ['thornburys-store-2', [HAZEL, SCARLETT, MIRA]],
        ['valcrest-guild-hq-4', [CECILE, SCARLETT, JUNE, ISOLDE]],
        ['aurum-exchange-2', [VESPERA, JUNE, CECILE, SCARLETT]],
        ['azure-order-1', [ISOLDE, AURELIE, CECILE, SCARLETT]],
        ['croix-townhouse-1', [VESPERA, JUNE, SCARLETT, LIORA]],
        ['mirror-lake-deep-1', [MIRA, SCARLETT, LIORA, JUNE]],
        ['brambleford-guild-hall-6', [JUNE, CECILE, HAZEL, SCARLETT]],
    ])('%s: each as herself, the first at her own spot, nobody over somebody for long, and nobody behind a pillar', { timeout: 60_000 }, (key, cast) => {
        const data = paintedRoomOf(key) as PaintedRoomData;
        const atlas = JSON.parse(readFileSync(path.join(painted, 'painted', key, 'things-4.json'), 'utf8')) as { rects: Record<string, number[]>; middles: Record<string, [number, number]> };
        const things = placeThings(data.things, (picture) => {
            const rect = atlas.rects[picture];
            return rect ? { width: rect[2] * rect[6], height: rect[3] * rect[6], middle: atlas.middles[picture] } : null;
        });
        const post = (spot: Spot) => things.some((thing) => behindPost(thing, spot));
        for (const time of ['morning', 'evening'] as const)
            for (const seed of [82, 159, 231, 236]) {
                const characters = cast.map((name, id) => ({ id, name, at: null, look: `letter-${id}`, own: characterFile(name) && lookOf(characterFile(name)!) }));
                const start = { owner: null, from: null, characters, pictures: new Set(Object.keys(atlas.rects)), hidden: (spot: Spot) => things.some((thing) => tucksAway(thing, spot)), behindPost: post };
                const one = new Town(data, { key, timeOfDay: time, doors: [] }, start, { say() {}, enter() {}, stopped() {}, effect() {} }, numbers(seed));
                for (const name of cast) if (characterFile(name)) one.join(Object.keys((JSON.parse(readFileSync(path.join(painted, 'people', `${characterFile(name)}.json`), 'utf8')) as PersonAtlas).rects));
                expect(one.characters.map(({ look }) => look).filter((look) => look.startsWith('letter-'))).toEqual([]);
                const own = data.standing!.find((spot) => spot.for === cast[0])!;
                expect(one.characters[0].at).toEqual({ col: own.col, row: own.row });
                const over = new Map<string, number>();
                for (let i = 0; i < 120 * 20; i++) {
                    one.step(1 / 20, null);
                    const still = one.everyone.filter((who) => !who.moving);
                    for (const who of one.characters) {
                        if (who.home && !who.moving && who.path.length === 0) expect(post(who.at), `${who.look} at ${who.at.col},${who.at.row}`).toBe(false);
                        for (const other of still) {
                            if (who === other) continue;
                            const pair = `${who.look} and ${other.look} ${other.at.col.toFixed(1)}`;
                            const lasts = !who.moving && covers(who.at, other.at) ? (over.get(pair) ?? 0) + 1 / 20 : 0;
                            over.set(pair, lasts);
                            if (lasts > 6) expect.fail(`${time} ${seed}: ${pair} for ${lasts.toFixed(1)} s`);
                        }
                    }
                }
            }
    });

    it('has a picture for everybody a Room keeps a spot for', () => {
        const source = path.resolve(import.meta.dirname, '../../api/src/model/stage/painted');
        const names = readdirSync(source).flatMap((file) => paintedRoomOf(file.replace(/\.ts$/, ''))?.standing?.flatMap((spot) => spot.for ?? []) ?? []);
        expect(new Set(names).size).toBeGreaterThan(5);
        expect(names.filter((name) => characterFile(name) === null)).toEqual([]);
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
