import { SESSION_COOKIE, sessionKey, signSession } from '../src/api/auth/session.js';
import { AccountModelService } from '../src/model/account/account.service.js';
import { AccountRole } from '../src/model/account/entities/account.entity.js';
import { StageModelService } from '../src/model/stage/stage.service.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Map, step 2a: the author lays a Story's Places out on the Map (x, y from 0 to 100 on the 4:5
// canvas) and picks each one's floor. A Place without x and y is laid out by the Map itself.

const SECRET = 'm'.repeat(40);
const DAY = 24 * 60 * 60 * 1000;

interface Picture {
    status: string;
    imagePath: string | null;
}

interface Place {
    id: number;
    name: string;
    looks: string;
    x: number | null;
    y: number | null;
    floor: 'wood' | 'stone' | 'grass' | 'rug' | null;
    pictures: Record<'day' | 'evening' | 'night', Picture | null>;
}

interface Places {
    places: Place[];
    met: { key: string; pictures: Record<'day' | 'evening' | 'night', Picture | null> }[];
}

function jpeg(label: string): Buffer {
    return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(label)]);
}

describe('Map: Places laid out by the author (HTTP)', () => {
    let t: TestApp;
    let owner: string;
    let member: string;

    beforeAll(async () => {
        t = await startTestApp({ loginPassword: 'lantern-keeper-1890', sessionSecret: SECRET });
        const accounts = t.app.get(AccountModelService);
        const rin = await accounts.save({ email: 'map-member@example.com', role: AccountRole.Member, monthlyCapUsd: 5 });
        const cookie = (id: number) => `${SESSION_COOKIE}=${signSession(sessionKey(SECRET), id, Date.now() + 60 * DAY)}`;
        owner = cookie(accounts.owner.id);
        member = cookie(rin.id);
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    const places = (storyId: number) => `/api/stories/${storyId}/places`;
    const layout = (storyId: number) => `/api/stories/${storyId}/places/layout`;
    const arrange = (storyId: number, body: unknown, cookie = owner) => t.http.patch(layout(storyId)).set('Cookie', cookie).send(body as object);

    async function createStory(cookie = owner): Promise<number> {
        const { body } = await t.http.post('/api/stories').set('Cookie', cookie).send({ title: 'The Moonwood' }).expect(201);
        return body.id as number;
    }

    async function addPlaces(storyId: number, ...names: string[]): Promise<Place[]> {
        let last: Places = { places: [], met: [] };
        for (const name of names) last = (await t.http.post(places(storyId)).set('Cookie', owner).send({ name }).expect(201)).body as Places;
        return last.places;
    }

    async function listed(storyId: number): Promise<Places> {
        return (await t.http.get(places(storyId)).set('Cookie', owner).expect(200)).body as Places;
    }

    it('a new Place has no position and no floor, and the list says so with nulls', async () => {
        const storyId = await createStory();
        const [house] = await addPlaces(storyId, "Rin's tree-house");
        expect(house).toEqual({ id: expect.any(Number), name: "Rin's tree-house", looks: '', x: null, y: null, floor: null, insideId: null, hiddenUntilVisited: false, pictures: { day: null, evening: null, night: null } });
        expect((await listed(storyId)).places[0]).toMatchObject({ x: null, y: null, floor: null });
    });

    it('saves positions and floors for several Places in one request, and leaves the others alone', async () => {
        const storyId = await createStory();
        const [house, camp, stream] = await addPlaces(storyId, 'The hut', 'The camp', 'The stream');

        const saved = (
            await arrange(storyId, {
                places: [
                    { id: house.id, x: 0, y: 100, floor: 'wood' },
                    { id: camp.id, x: 55, y: 20, floor: 'grass' },
                ],
            }).expect(200)
        ).body as Places;

        const shape = (place: Place) => ({ id: place.id, x: place.x, y: place.y, floor: place.floor });
        expect(saved.places.map(shape)).toEqual([
            { id: house.id, x: 0, y: 100, floor: 'wood' },
            { id: camp.id, x: 55, y: 20, floor: 'grass' },
            { id: stream.id, x: null, y: null, floor: null },
        ]);
        expect((await listed(storyId)).places.map(shape)).toEqual(saved.places.map(shape));

        // Only what a row names changes: a floor alone keeps the position, a position alone keeps the floor.
        await arrange(storyId, { places: [{ id: house.id, floor: 'stone' }, { id: camp.id, x: 60, y: 25 }] }).expect(200);
        expect((await listed(storyId)).places.map(shape)).toEqual([
            { id: house.id, x: 0, y: 100, floor: 'stone' },
            { id: camp.id, x: 60, y: 25, floor: 'grass' },
            { id: stream.id, x: null, y: null, floor: null },
        ]);

        // An empty list changes nothing and answers the Places.
        expect(((await arrange(storyId, { places: [] }).expect(200)).body as Places).places.map(shape)).toEqual((await listed(storyId)).places.map(shape));
    });

    it('null clears: a null x and y pair clears the position, a null floor clears the floor', async () => {
        const storyId = await createStory();
        const [house, camp] = await addPlaces(storyId, 'The hut', 'The camp');
        await arrange(storyId, { places: [{ id: house.id, x: 10, y: 20, floor: 'rug' }, { id: camp.id, x: 30, y: 40, floor: 'stone' }] }).expect(200);

        const cleared = (await arrange(storyId, { places: [{ id: house.id, x: null, y: null }, { id: camp.id, floor: null }] }).expect(200)).body as Places;

        expect(cleared.places.map(({ x, y, floor }) => ({ x, y, floor }))).toEqual([
            { x: null, y: null, floor: 'rug' },
            { x: 30, y: 40, floor: null },
        ]);
    });

    it('refuses a position off the canvas, a half position, an unknown floor, a Place twice, and saves nothing', async () => {
        const storyId = await createStory();
        const [house, camp] = await addPlaces(storyId, 'The hut', 'The camp');
        await arrange(storyId, { places: [{ id: house.id, x: 50, y: 50, floor: 'wood' }] }).expect(200);
        const before = (await listed(storyId)).places;

        for (const bad of [
            { id: camp.id, x: 101, y: 0 },
            { id: camp.id, x: -1, y: 0 },
            { id: camp.id, x: 0, y: 100.5 },
            { id: camp.id, x: '5', y: 5 },
            { id: camp.id, floor: 'lava' },
            { id: 'one', x: 1, y: 1 },
            { x: 1, y: 1 },
        ]) {
            await arrange(storyId, { places: [{ id: house.id, x: 1, y: 1 }, bad] }).expect(400);
        }
        await arrange(storyId, {}).expect(400);
        await arrange(storyId, { places: 'all' }).expect(400);
        await arrange(storyId, { places: Array.from({ length: 31 }, () => ({ id: house.id, floor: 'wood' })) }).expect(400);

        for (const half of [
            { id: camp.id, x: 5 },
            { id: camp.id, y: 5 },
            { id: camp.id, x: 5, y: null },
            { id: camp.id, x: null, y: 5 },
        ]) {
            const refused = await arrange(storyId, { places: [{ id: house.id, x: 1, y: 1 }, half] }).expect(422);
            expect(refused.body.error.code).toBe('422.003.161');
        }

        const twice = await arrange(storyId, { places: [{ id: camp.id, x: 1, y: 1 }, { id: camp.id, floor: 'rug' }] }).expect(422);
        expect(twice.body.error.code).toBe('422.003.161');

        expect((await listed(storyId)).places).toEqual(before);
    });

    it("refuses a Place of another Story, and another Account's Story, and saves nothing", async () => {
        const storyId = await createStory();
        const otherId = await createStory();
        const [house] = await addPlaces(storyId, 'The hut');
        const [elsewhere] = await addPlaces(otherId, 'The far shore');

        const notHere = await arrange(storyId, { places: [{ id: house.id, x: 5, y: 5 }, { id: elsewhere.id, x: 9, y: 9 }] }).expect(404);
        expect(notHere.body.error.code).toBe('404.003.160');
        expect((await listed(storyId)).places[0]).toMatchObject({ x: null, y: null });
        expect((await listed(otherId)).places[0]).toMatchObject({ x: null, y: null });

        const notYours = await arrange(storyId, { places: [{ id: house.id, x: 5, y: 5 }] }, member).expect(404);
        expect(notYours.body.error.code).toBe('404.003.001');
        expect((await listed(storyId)).places[0]).toMatchObject({ x: null, y: null });

        expect((await arrange(999999, { places: [] }).expect(404)).body.error.code).toBe('404.003.001');
    });

    it('add, change, upload and remove still work, and keep the position and floor of the Places', async () => {
        const storyId = await createStory();
        const [house] = await addPlaces(storyId, 'The hut');
        await arrange(storyId, { places: [{ id: house.id, x: 12, y: 88, floor: 'stone' }] }).expect(200);

        const renamed = (await t.http.patch(`${places(storyId)}/${house.id}`).set('Cookie', owner).send({ name: 'The old hut', looks: 'Moss roof.' }).expect(200)).body as Places;
        expect(renamed.places[0]).toMatchObject({ name: 'The old hut', looks: 'Moss roof.', x: 12, y: 88, floor: 'stone' });

        const uploaded = (await t.http.put(`${places(storyId)}/${house.id}/pictures/day`).set('Cookie', owner).attach('image', jpeg('hut'), 'hut.jpg').expect(200)).body as Places;
        expect(uploaded.places[0]).toMatchObject({ x: 12, y: 88, floor: 'stone', pictures: { day: { status: 'ready' } } });

        t.gateway.scriptImage('place_picture', { image: { bytes: jpeg('hut-evening'), mimeType: 'image/jpeg' } });
        const drawn = (await t.http.post(`${places(storyId)}/${house.id}/draw`).set('Cookie', owner).send({ light: 'evening' }).expect(201)).body as Places;
        expect(drawn.places[0]).toMatchObject({ x: 12, y: 88, floor: 'stone', pictures: { evening: { status: 'ready' } } });

        const [, added] = (await t.http.post(places(storyId)).set('Cookie', owner).send({ name: 'The camp' }).expect(201)).body.places as Place[];
        expect(added).toMatchObject({ name: 'The camp', x: null, y: null, floor: null });

        const left = (await t.http.delete(`${places(storyId)}/${added.id}`).set('Cookie', owner).expect(200)).body as Places;
        expect(left.places).toEqual([expect.objectContaining({ id: house.id, x: 12, y: 88, floor: 'stone' })]);
    });

    it('a place met in play is not a Place: it has no position and cannot be laid out', async () => {
        const storyId = await createStory();
        const [house] = await addPlaces(storyId, 'The hut');
        const stage = t.app.get(StageModelService);
        const claim = await stage.claimPlaceDrawing(storyId, 'by the stream', 'day');
        await stage.finishPlace(claim!.id, `stage/story-${storyId}/place-met.jpg`);

        await arrange(storyId, { places: [{ id: house.id, x: 40, y: 60, floor: 'grass' }] }).expect(200);

        const { met } = await listed(storyId);
        expect(met).toEqual([{ key: 'by the stream', pictures: { day: { status: 'ready', imagePath: `stage/story-${storyId}/place-met.jpg` }, evening: null, night: null } }]);
    });
});
