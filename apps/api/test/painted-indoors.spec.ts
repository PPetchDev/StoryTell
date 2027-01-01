import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { canStand } from '../src/model/stage/painted/painted-room.js';
import type { PaintedRoom, PaintedStand } from '../src/model/stage/painted/painted-room.js';
import { asMade } from './harness/painted-as-made.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// The painted Rooms indoors (.scratch/painted-rooms/spec.md, "Indoors"): the Cathedral, the Tea House, the two guild halls, Thornbury's Store, the Exchange, the Opal Palace, the Royal Archives,
// the Chapter House, the Croix Townhouse and Beneath Mirror Lake, and the way
// between them, Valcrest and a grid Room. What holds for every painted Room is in painted-rooms.spec.ts.

const CATHEDRAL = 'The Cathedral of Saint Lumen';
const TEA_HOUSE = 'Brambleford Tea House';
const HALL = 'Brambleford Guild Hall';
const STORE = "Thornbury's Store";
const HEADQUARTERS = 'Valcrest Guild Headquarters';
const EXCHANGE = 'The Aurum Exchange';
const PALACE = 'The Opal Palace';
const ARCHIVES = 'The Royal Archives';
const CHAPTER_HOUSE = 'Azure Order Chapter House';
const TOWNHOUSE = 'Croix Townhouse';
const UNDER_LAKE = 'Beneath Mirror Lake';
const KEYS = {
    [CATHEDRAL]: 'cathedral-1',
    [TEA_HOUSE]: 'brambleford-tea-house-1',
    [HALL]: 'brambleford-guild-hall-6',
    [STORE]: 'thornburys-store-2',
    [HEADQUARTERS]: 'valcrest-guild-hq-4',
    [EXCHANGE]: 'aurum-exchange-2',
    [PALACE]: 'opal-palace-3',
    [ARCHIVES]: 'royal-archives-2',
    [CHAPTER_HOUSE]: 'azure-order-1',
    [TOWNHOUSE]: 'croix-townhouse-1',
    [UNDER_LAKE]: 'mirror-lake-deep-1',
};
/** With the first Guild Hall, which is served until no Place has it. */
const INDOORS = [...Object.values(KEYS), 'brambleford-guild-hall-1'].map((key) => paintedRoomOf(key)!);
const LAST_THREE = [KEYS[CHAPTER_HOUSE], KEYS[TOWNHOUSE], KEYS[UNDER_LAKE]];
const TIMES = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night', 'none'] as const;
const LOOKS = ['day', 'evening', 'night'] as const;
const NO_OPS = '{"operations":[]}';
const judged = (place: string | null) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });

const textsOf = ({ townspeople, uses, doors }: PaintedRoom) => [
    townspeople.roseLine,
    ...townspeople.people.flatMap((person) => [person.name, person.line]),
    ...uses.flatMap((use) => [use.line, use.label, ...(use.againLine ? [use.againLine] : [])]),
    ...doors.flatMap((door) => [door.label, ...(door.closedLine ? [door.closedLine] : [])]),
];

it('is on the list beside Valcrest', () => {
    expect(PAINTED_ROOM_KEYS).toEqual(expect.arrayContaining(['valcrest-2', 'cathedral-1', 'brambleford-tea-house-1']));
});

/** The pieces with somebody painted on them who cannot move: none in any Room (spec.md, "Nobody who cannot move"). */
const STILL_PEOPLE = /^(bg4|hq3|ex)(front|back)\d$|^(bg4|hq3)(se|sw|ne|nw)$|^hq3clerk$|^ex(clerk|lens|shout|red|arms|cat|settee)$/;

const namesIn = (file: string) => Object.keys((JSON.parse(readFileSync(new URL(`../../web/public/room/${file}.json`, import.meta.url), 'utf8')) as { rects: object }).rects);
/** The names of a Room's pictures, as the web has them: who has a picture of their own has all of theirs there, and none of the Room's. */
const picturesOf = (key: string) => {
    const sheets = Object.entries(paintedRoomOf(key)!.townspeople.sheets ?? {});
    return [...namesIn(`painted/${key}/things-4`).filter((name) => !sheets.some(([look]) => name.startsWith(`${look}_`))), ...sheets.flatMap(([, file]) => namesIn(`people/${file}`))];
};

it('has nobody painted in any Room who cannot move, and no use that speaks of somebody who is not there', () => {
    for (const key of PAINTED_ROOM_KEYS) {
        const { things, uses, townspeople } = paintedRoomOf(key)!;
        const seated = (townspeople.tables ?? []).flatMap((table) => (table.seats.some((seat) => seat.who) ? [table.use] : []));
        expect(things.map((thing) => thing.picture).filter((picture) => STILL_PEOPLE.test(picture)), key).toEqual([]);
        for (const use of uses) if (!seated.includes(use.key)) expect(use.name, key).not.toMatch(/players|party at the table|captain|traders/i);
    }
});

describe.each(PAINTED_ROOM_KEYS.filter((key) => paintedRoomOf(key)!.townspeople.tables).map((key) => [key, paintedRoomOf(key)!] as const))('who sits in %s', (key, { things, uses, townspeople }) => {
    const { tables = [], walkers, sit } = townspeople;
    const seats = tables.flatMap((table) => table.seats);
    const pictures = picturesOf(key);
    const mirror: Partial<Record<PaintedStand['face'], string>> = { se: 'sw', sw: 'se', ne: 'nw', nw: 'ne' };
    /** What somebody can do on a seat that way, by the pictures the web has. */
    const posesOf = (who: string, face: PaintedStand['face']) => pictures.filter((name) => name.startsWith(`${who}_sit_${face}_`) || name.startsWith(`${who}_sit_${mirror[face]}_`)).map((name) => name.split('_')[3]);

    /** The same for who stands at a post of their own: <who>_<act>_<way>_<n>. */
    const actsOf = (who: string, face: PaintedStand['face']) => pictures.map((name) => name.split('_')).filter(([one, , way]) => one === who && (way === face || way === mirror[face])).map(([, act]) => act);

    it('is there with pictures at rest and of something they do, on a bench or a stool of the Room, or standing at a post', () => {
        for (const { who, look, face, on } of seats) {
            if (on !== undefined) expect(things[on].picture).toMatch(/bench|stool|round/);
            if (!who) continue;
            const poses = on === undefined ? actsOf(look ?? who, face) : posesOf(look ?? who, face);
            expect(poses, who).toContain('rest');
            expect(poses.filter((pose) => pose !== 'rest' && pose !== 'doze').length, who).toBeGreaterThan(0);
        }
        for (const table of tables) if (table.use) expect(uses.map((use) => use.key)).toContain(table.use);
    });

    it('comes and goes with pictures both ways, to a table that has a free seat, and one seat more than people', () => {
        expect(sit!.from).toBeGreaterThanOrEqual(30);
        for (const time of TIMES) {
            const come = walkers.flatMap(({ person, look, rounds }) => rounds[time].flatMap((step) => ('stop' in step && step.sit ? [{ who: look ?? person, table: step.sit }] : [])));
            for (const { who, table } of come) {
                expect(tables.find((one) => one.key === table)!.seats.some((seat) => !seat.who), `${who} ${table}`).toBe(true);
                for (const face of ['se', 'ne'] as const) expect(posesOf(who, face), `${who} ${face}`).toEqual(expect.arrayContaining(['rest', 'drink']));
            }
            if (come.length > 0) expect(seats.filter((seat) => !seat.who).length, time).toBeGreaterThan(new Set(come.map(({ who }) => who)).size);
        }
    });
});

describe.each(INDOORS.map((room) => [room.key, room] as const))('the data of %s', (_, room) => {
    const { stops, doors, walkers, people } = room.townspeople;
    const ground = room.ground.rows.flatMap((line, j) => [...line].flatMap((one, i) => (one === '1' ? [{ col: i / 2 - 10, row: j / 2 - 10 }] : [])));

    it('has its ground inside its walls, and nobody in shadow', () => {
        expect(room.ground.rows).toHaveLength(128);
        expect([...room.ground.rows, ...room.ground.shade].every((row) => /^[01]{160}$/.test(row))).toBe(true);
        expect(room.ground.shade.join('')).not.toContain('1');
        const { cols, rows } = room.indoors!.walls;
        expect(ground.length).toBeGreaterThan(100);
        expect(ground.filter(({ col, row }) => col <= 0 || row <= 0 || col >= cols || row >= rows)).toEqual([]);
        expect(room.chimneys).toEqual([]);
    });

    it('has the start, every step and every stop on the ground, and everything to use within reach of it', () => {
        expect([room.start, ...room.doors.map((door) => door.step), ...stops, ...doors].filter((spot) => !canStand(room, spot))).toEqual([]);
        for (const one of [...room.doors, ...room.uses]) expect(ground.some((spot) => Math.hypot(spot.col - one.col, spot.row - one.row) < one.reach), one.key).toBe(true);
    });

    it('puts whoever comes in by its door right before it, facing the room, and not at the start', () => {
        const ahead: Partial<Record<PaintedStand['face'], [number, number]>> = { se: [1, 0], sw: [0, 1], ne: [0, -1] };
        for (const { key, step, ...door } of room.doors) {
            expect(Math.hypot(step.col - door.col, step.row - door.row), key).toBeLessThanOrEqual(1);
            const [col, row] = ahead[step.face]!;
            expect(canStand(room, { col: step.col + col, row: step.row + row }), key).toBe(true);
            expect({ col: step.col, row: step.row }).not.toEqual({ col: room.start.col, row: room.start.row });
            // The townspeople go in and out at the same step; beneath the lake there are none.
            if (room.key !== KEYS[UNDER_LAKE]) expect(doors.find((one) => one.key === key)).toMatchObject({ col: step.col, row: step.row });
        }
    });

    it('names only what it has, each key once, and never three people at one stop', () => {
        for (const keys of [room.doors, room.uses, people, stops, doors].map((list) => list.map((one) => one.key))) expect(new Set(keys).size).toBe(keys.length);
        const uses = room.uses.map((use) => use.key);
        expect(room.things.flatMap((thing) => (thing.use ? [thing.use] : [])).filter((key) => !uses.includes(key))).toEqual([]);
        expect([...new Set(walkers.map((walker) => walker.person))].sort()).toEqual(people.map((person) => person.key).sort());
        for (const time of TIMES) {
            for (const { rounds } of walkers) {
                expect(rounds[time].length).toBeGreaterThan(0);
                for (const step of rounds[time]) expect('stop' in step ? stops.some((one) => one.key === step.stop) : doors.some((one) => one.key === step.door), JSON.stringify(step)).toBe(true);
            }
            for (const { key } of stops) expect(walkers.filter(({ rounds }) => rounds[time].some((step) => 'stop' in step && step.stop === key)).length, `${time} ${key}`).toBeLessThanOrEqual(2);
        }
    });

    it('has its light for day, evening and night: sun by day and evening only, none beneath the lake, and lamps that are brightest at night', () => {
        const { looks, lights, fire } = room.indoors!;
        expect(LOOKS.map((look) => looks[look].sun?.picture ?? null)).toEqual(room.key === KEYS[UNDER_LAKE] ? [null, null, null] : ['sun-day', 'sun-evening', null]);
        for (const look of LOOKS) {
            expect([looks[look].colour, looks[look].glass].flat().every((part) => part > 0 && part < 3)).toBe(true);
            expect(looks[look].sun?.strength ?? 1).toBeGreaterThan(0);
        }
        const { art } = room;
        expect(lights.length).toBeGreaterThan(0);
        let lamps = 0;
        for (const { x, y, across, down, colour, burns } of [...lights, ...(fire ? [{ ...fire, across: fire.width, down: fire.height, colour: [1, 1, 1] }] : [])]) {
            expect(x > art.left && x < art.left + art.width / art.scale && y > art.top && y < art.top + art.height / art.scale).toBe(true);
            expect(across > 0 && down > 0 && colour.length === 3).toBe(true);
            // The low sun through a glass front lies on the floor in the evening and at no other time.
            // The last three have the light of their windows and arches among these too, which is never a lamp: weaker by night, or gone.
            if (burns.night === 0 || (LAST_THREE.includes(room.key) && burns.night < 1)) {
                if (!LAST_THREE.includes(room.key)) expect(burns).toEqual({ day: 0, evening: 1, night: 0 });
                expect(LOOKS.every((look) => burns[look] >= 0 && burns[look] <= 1) && LOOKS.some((look) => burns[look] > 0), JSON.stringify(burns)).toBe(true);
                continue;
            }
            lamps++;
            expect(burns.night).toBe(1);
            expect(burns.day >= 0 && burns.day <= burns.evening && burns.evening <= 1).toBe(true);
        }
        expect(lamps).toBeGreaterThan(lights.length / 2);
        // Brighter than a night outdoors, which is 84, 92, 158 of 255 (apps/web/lib/painted-room.ts), in all but the blue.
        expect(looks.night.colour[0] + looks.night.colour[1]).toBeGreaterThan((84 + 92) / 255);
    });
});

describe('Painted Rooms indoors (HTTP)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    const places = (storyId: number) => `/api/stories/${storyId}/places`;

    /** A Story with these Places, those with a painted Room given it. */
    async function createStory(names: string[]) {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom of white-stone towns.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const ids: Record<string, number> = {};
        for (const name of names) {
            ids[name] = ((await t.http.post(places(storyId)).send({ name }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
            const key = { Valcrest: 'valcrest-2', ...KEYS }[name];
            if (key) await t.http.put(`${places(storyId)}/${ids[name]}/painted-room`).send({ key }).expect(200);
        }
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        const room = (name: string) => `/api/stories/${storyId}/chats/${chatId}/rooms/${ids[name]}`;
        return { storyId, chatId, ids, room, doors: async (name: string) => (await t.http.get(room(name)).expect(200)).body.painted.doors };
    }

    async function play(storyId: number, chatId: number, place: string | null) {
        t.gateway.scriptText('turn', { text: '@Nara: Come along.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; tries < 250; tries++) {
            const chat = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body;
            if (chat.messages.at(-1).judge?.status !== 'pending') return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The Judge never finished.');
    }

    async function sql<T extends pg.QueryResultRow>(text: string): Promise<T[]> {
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            return (await client.query<T>(text)).rows;
        } finally {
            await client.end();
        }
    }

    it('serves their walls and light; Valcrest is answered to the byte as it was when it went live, but for the way its river runs and how fast they walk', async () => {
        for (const room of INDOORS) {
            const { body } = await t.http.get(`/api/painted-rooms/${room.key}`).expect(200);
            // A hidden door is nobody's to read there: painted-last-three.spec.ts.
            expect(body).toEqual(JSON.parse(JSON.stringify({ ...room, doors: room.doors.filter((door) => !door.hidden) })));
            expect(body).not.toHaveProperty('flow');
            expect(Object.keys(body.indoors)).toEqual(expect.arrayContaining(['walls', 'looks', 'lights']));
        }
        const { text } = await t.http.get('/api/painted-rooms/valcrest-2').expect(200);
        expect(createHash('sha256').update(asMade(text).replace('"flow":"se",', '')).digest('hex')).toBe('fcee4c6bd9647bef61176d60995998a27e5a8fef39f6fc7165849c49b628172e');
    });

    it('joins Valcrest and the Cathedral both ways, each open once the Chat has been there', async () => {
        const { storyId, chatId, ids, room, doors } = await createStory(['Valcrest', CATHEDRAL]);
        await play(storyId, chatId, 'Valcrest');
        expect((await doors('Valcrest'))[0]).toEqual({ key: 'cathedral', toPlaceId: ids[CATHEDRAL], open: false });
        expect((await t.http.get(room(CATHEDRAL)).expect(403)).body.error.code).toBe('403.004.143');
        await play(storyId, chatId, CATHEDRAL);
        expect((await doors('Valcrest'))[0]).toEqual({ key: 'cathedral', toPlaceId: ids[CATHEDRAL], open: true });
        expect(await doors(CATHEDRAL)).toEqual([{ key: 'valcrest', toPlaceId: ids.Valcrest, open: true }]);

        // Each side's step is a spot the API keeps; the altar is not.
        const save = (name: string, owner: object) => t.http.put(`${room(name)}/state`).send({ owner });
        for (const [name, key, door] of [[CATHEDRAL, 'cathedral-1', 'valcrest'], ['Valcrest', 'valcrest-2', 'cathedral']]) {
            const { col, row } = paintedRoomOf(key)!.doors.find((one) => one.key === door)!.step;
            expect((await save(name, { col, row }).expect(200)).body.owner).toEqual({ col, row });
        }
        expect((await save(CATHEDRAL, { col: 7, row: 1.5 }).expect(422)).body.error.code).toBe('422.004.149');
    });

    it('leads from the Cathedral to a Valcrest the Chat has not seen: closed', async () => {
        const { storyId, chatId, ids, doors } = await createStory(['Valcrest', CATHEDRAL]);
        await play(storyId, chatId, CATHEDRAL);
        expect(await doors(CATHEDRAL)).toEqual([{ key: 'valcrest', toPlaceId: ids.Valcrest, open: false }]);
    });

    it('leads from the Tea House to a Brambleford laid out on the grid, that is answered as every other', async () => {
        const { storyId, chatId, ids, room, doors } = await createStory([TEA_HOUSE, 'Brambleford']);
        const layout = { pieces: [], doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: ids[TEA_HOUSE] }] };
        await t.http.put(`${places(storyId)}/${ids.Brambleford}/room`).send({ room: layout }).expect(200);
        await play(storyId, chatId, TEA_HOUSE);
        expect(await doors(TEA_HOUSE)).toEqual([{ key: 'village', toPlaceId: ids.Brambleford, open: false }]);
        await play(storyId, chatId, 'Brambleford');
        expect(await doors(TEA_HOUSE)).toEqual([{ key: 'village', toPlaceId: ids.Brambleford, open: true }]);
        const village = (await t.http.get(room('Brambleford')).expect(200)).body;
        expect(Object.keys(village)).toEqual(['place', 'room', 'currentPlaceId', 'owner', 'characters']);
        expect(village.room).toEqual(layout);
    });

    it('never puts their townspeople or texts in a prompt or in the database', async () => {
        const { storyId, chatId, room } = await createStory(['Valcrest', ...Object.keys(KEYS), 'Brambleford']);
        for (const [name, key] of Object.entries(KEYS)) {
            await play(storyId, chatId, name);
            await t.http.get(room(name)).expect(200);
            await t.http.get(`/api/painted-rooms/${key}`).expect(200);
            await play(storyId, chatId, null);
        }
        await play(storyId, chatId, 'Brambleford');
        const prompts = JSON.stringify(t.gateway.textCalls());
        expect(t.gateway.textCalls('turn')).toHaveLength(2 * Object.keys(KEYS).length + 1);
        const tables = await sql<{ name: string }>(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
        let stored = '';
        for (const { name } of tables) stored += (await sql<{ rows: string | null }>(`SELECT string_agg(to_jsonb(x.*)::text, ' ') AS rows FROM "${name}" x`))[0].rows ?? '';
        for (const whole of [prompts, stored]) expect(whole).toContain('A kingdom of white-stone towns.');
        expect(stored).toContain('cathedral-1');

        const inside = (whole: string) => (text: string) => new RegExp(`(?<!\\w)${JSON.stringify(text).slice(1, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`).test(whole);
        const texts = INDOORS.flatMap(textsOf);
        expect(texts.length).toBeGreaterThan(45);
        expect(texts.filter(inside(prompts))).toEqual([]);
        expect(texts.filter(inside(stored))).toEqual([]);
        expect(prompts).not.toMatch(/cathedral-1|tea-house-1|guild-hall-\d|store-\d|guild-hq-\d|aurum-exchange-\d|opal-palace-\d|royal-archives-\d/);
        expect(prompts + stored).not.toMatch(/candles-end|by-the-fire|counter-low|"rounds"|sun-evening/);
    });
});
