import { PAINTED_ROOM_KEYS, paintedRoomOf } from '../src/model/stage/painted/index.js';
import { withSheets } from '../src/model/stage/painted/painted-room.js';
import { BRAMBLEFORD_GUILD_HALL_6 } from '../src/model/stage/painted/brambleford-guild-hall-6.js';
import { VALCREST_GUILD_HQ_4 } from '../src/model/stage/painted/valcrest-guild-hq-4.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// A picture for each person (.scratch/painted-rooms/spec.md): one list of files for every painted Room, each told only of its own people.
// The list is this file's own, so that it holds whatever the kit has written into people.ts.
const SWORD = 'sword-7';
vi.mock('../src/model/stage/painted/people.js', () => ({ PEOPLE: { sword: 'sword-7', courier: 'courier-2', nobody: 'nobody-1' } }));

const uses = (key: string, look: string) => {
    const { walkers, tables = [] } = paintedRoomOf(key)!.townspeople;
    return walkers.some((one) => (one.look ?? one.person) === look) || tables.some(({ seats }) => seats.some((seat) => (seat.look ?? seat.who) === look));
};

it('tells each Room of the people it has, by the one list, and of nobody else', () => {
    expect(paintedRoomOf('brambleford-guild-hall-6')!.townspeople.sheets).toMatchObject({ sword: SWORD });
    for (const key of PAINTED_ROOM_KEYS) {
        const { sheets = {} } = paintedRoomOf(key)!.townspeople;
        expect(Object.keys(sheets).sort(), key).toEqual(['courier', 'sword'].filter((look) => uses(key, look)));
    }
    // More than one Room has the courier: all ask for one file.
    const files = PAINTED_ROOM_KEYS.flatMap((key) => paintedRoomOf(key)!.townspeople.sheets?.courier ?? []);
    expect(files.length).toBeGreaterThan(1);
    expect(new Set(files)).toEqual(new Set(['courier-2']));
});

it('leaves a Room as it was when nobody in it has one, and never changes its data', () => {
    expect(withSheets(BRAMBLEFORD_GUILD_HALL_6, {})).toBe(BRAMBLEFORD_GUILD_HALL_6);
    expect(withSheets(VALCREST_GUILD_HQ_4, { beard: 'beard-1' })).toBe(VALCREST_GUILD_HQ_4);
    expect(withSheets(BRAMBLEFORD_GUILD_HALL_6, { beard: 'beard-1' }).townspeople.sheets).toEqual({ beard: 'beard-1' });
    expect(BRAMBLEFORD_GUILD_HALL_6.townspeople).not.toHaveProperty('sheets');
});

it('goes by whose pictures somebody has, not by who they are', () => {
    const { townspeople } = BRAMBLEFORD_GUILD_HALL_6;
    const twin = { ...BRAMBLEFORD_GUILD_HALL_6, townspeople: { ...townspeople, tables: [], walkers: [{ ...townspeople.walkers[0], person: 'guard2', look: 'guard' }] } };
    expect(withSheets(twin, { guard: 'guard-1', guard2: 'guard2-1' }).townspeople.sheets).toEqual({ guard: 'guard-1' });
});

it('lets nobody hurry: 1.4 to 1.6 tiles a second in every Room, Hob and Granny Elsie slower, and nobody quicker than the runner and the courier', () => {
    const walkers = PAINTED_ROOM_KEYS.flatMap((key) => paintedRoomOf(key)!.townspeople.walkers.map(({ person, speed }) => ({ key, person, speed })));
    expect(walkers.length).toBeGreaterThan(50);
    const own: Record<string, number> = { elsie: 0.85, hob: 1.3, runner: 1.6, courier: 1.6 };
    expect(walkers.filter(({ person, speed }) => (person in own ? speed !== own[person] : speed < 1.4 || speed > 1.6))).toEqual([]);
});

it('has who has a picture of their own walk at one pace in every Room', async () => {
    const { PEOPLE } = await vi.importActual<typeof import('../src/model/stage/painted/people.js')>('../src/model/stage/painted/people.js');
    const paces = new Map<string, Set<number>>();
    for (const key of PAINTED_ROOM_KEYS) for (const { person, look = person, speed } of paintedRoomOf(key)!.townspeople.walkers) if (look in PEOPLE) paces.set(look, (paces.get(look) ?? new Set()).add(speed));
    expect([...paces].filter(([, all]) => all.size !== 1).map(([look]) => look)).toEqual([]);
});

describe('GET /painted-rooms/:key', () => {
    let t: TestApp;
    beforeAll(async () => {
        t = await startTestApp();
    });
    afterAll(async () => {
        await t.close();
    });

    it('answers with them, and without the field where there is nobody', async () => {
        const told = async (key: string) => (await t.http.get(`/api/painted-rooms/${key}`).expect(200)).body.townspeople;
        expect((await told('brambleford-guild-hall-6')).sheets).toMatchObject({ sword: SWORD });
        const without = PAINTED_ROOM_KEYS.find((key) => !uses(key, 'courier') && !uses(key, 'sword'))!;
        expect(await told(without)).not.toHaveProperty('sheets');
    });
});
