import pg from 'pg';
import { DataSource } from 'typeorm';

import { SESSION_COOKIE, sessionKey, signSession } from '../src/api/auth/session.js';
import { AccountModelService } from '../src/model/account/account.service.js';
import { AccountRole } from '../src/model/account/entities/account.entity.js';
import { StoryMapTerrainEntity } from '../src/model/map-terrain/map-terrain.entities.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Map Terrain, M3 (Shared/Terrain Audit/World-Map-Slice/API-contract.md): one Terrain grid per
// Story, 25 rows of 20 letters from g, w, r; Forest off; the Grass Buffer enforced.

const GRASS_ROW = 'g'.repeat(20);
const allGrass = (): string[] => Array.from({ length: 25 }, () => GRASS_ROW);

/** An all-Grass grid with the given cells changed, each as [x, y, letter]. */
function gridWith(...cells: Array<[number, number, string]>): string[] {
    const rows = allGrass().map((row) => [...row]);
    for (const [x, y, letter] of cells) rows[y][x] = letter;
    return rows.map((row) => row.join(''));
}

/** Water across row 2, Road across row 5, Grass between: a valid grid. */
const RIVER_AND_ROAD = (() => {
    const rows = allGrass();
    rows[2] = 'w'.repeat(20);
    rows[5] = 'r'.repeat(20);
    rows[10] = 'ggwwwgggggrrrggggggg';
    return rows;
})();

describe('Map Terrain', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    async function createStory(title = 'The Hushwood'): Promise<number> {
        const { body } = await t.http.post('/api/stories').send({ title }).expect(201);
        return body.id as number;
    }

    async function terrainRows(storyId?: number): Promise<Array<{ story_id: number; grid: unknown }>> {
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            const { rows } = storyId === undefined
                ? await client.query('SELECT story_id, grid FROM story_map_terrain')
                : await client.query('SELECT story_id, grid FROM story_map_terrain WHERE story_id = $1', [storyId]);
            return rows;
        } finally {
            await client.end();
        }
    }

    const put = (storyId: number, body: unknown) => t.http.put(`/api/stories/${storyId}/map/terrain`).send(body as object);

    it('answers all Grass, not saved, for a Story with no Terrain, and creates no row', async () => {
        const storyId = await createStory();

        const { body } = await t.http.get(`/api/stories/${storyId}/map/terrain`).expect(200);

        expect(body).toEqual({ storyId, grid: allGrass(), saved: false, updatedAt: null });
        expect(await terrainRows(storyId)).toEqual([]);
    });

    it('saves a grid and loads the same 500 cells back; a second save replaces it in the one row', async () => {
        const storyId = await createStory();

        const saved = (await put(storyId, { grid: RIVER_AND_ROAD }).expect(200)).body;
        expect(saved).toEqual({ storyId, grid: RIVER_AND_ROAD, saved: true, updatedAt: expect.any(String) });
        expect(Number.isNaN(Date.parse(saved.updatedAt))).toBe(false);

        const loaded = (await t.http.get(`/api/stories/${storyId}/map/terrain`).expect(200)).body;
        expect(loaded).toEqual(saved);
        expect(loaded.grid.join('')).toHaveLength(500);

        const next = gridWith([0, 0, 'w'], [1, 0, 'w']);
        await put(storyId, { grid: next }).expect(200);
        expect((await t.http.get(`/api/stories/${storyId}/map/terrain`).expect(200)).body.grid).toEqual(next);
        expect(await terrainRows(storyId)).toEqual([{ story_id: storyId, grid: next }]);

        // Saving all Grass keeps the row: the author drew it so.
        expect((await put(storyId, { grid: allGrass() }).expect(200)).body).toMatchObject({ grid: allGrass(), saved: true });
    });

    it('keeps each Story to its own Terrain', async () => {
        const first = await createStory('First');
        const second = await createStory('Second');

        await put(first, { grid: RIVER_AND_ROAD }).expect(200);

        expect((await t.http.get(`/api/stories/${second}/map/terrain`).expect(200)).body).toMatchObject({ grid: allGrass(), saved: false });
    });

    it.each([
        ['no grid', {}],
        ['grid null', { grid: null }],
        ['grid a string', { grid: GRASS_ROW.repeat(25) }],
        ['24 rows', { grid: allGrass().slice(1) }],
        ['26 rows', { grid: [...allGrass(), GRASS_ROW] }],
        ['a row of 19', { grid: [GRASS_ROW.slice(1), ...allGrass().slice(1)] }],
        ['a row of 21', { grid: [`${GRASS_ROW}g`, ...allGrass().slice(1)] }],
        ['a row that is not a string', { grid: [20, ...allGrass().slice(1)] }],
        ['rows of arrays', { grid: allGrass().map((row) => [...row]) }],
    ])('refuses bad dimensions (%s) with 422.003.176 and saves nothing', async (_, body) => {
        const storyId = await createStory();
        await put(storyId, { grid: RIVER_AND_ROAD }).expect(200);

        const { body: error } = await put(storyId, body).expect(422);

        expect(error.error.code).toBe('422.003.176');
        expect((await t.http.get(`/api/stories/${storyId}/map/terrain`).expect(200)).body.grid).toEqual(RIVER_AND_ROAD);
    });

    it.each([['G'], ['W'], ['x'], [' '], ['1'], ['-'], ['ｇ'], ['é']])('refuses the letter %j with 422.003.176', async (letter) => {
        const storyId = await createStory();

        const { body } = await put(storyId, { grid: gridWith([7, 3, letter]) }).expect(422);

        expect(body.error.code).toBe('422.003.176');
        expect(await terrainRows(storyId)).toEqual([]);
    });

    it('refuses an emoji cell, even where it would make the row 20 UTF-16 units', async () => {
        const storyId = await createStory();
        // 18 letters + one emoji (2 UTF-16 units) is 20 units but 19 characters.
        const grid = [`${'g'.repeat(18)}🌲`, ...allGrass().slice(1)];

        expect((await put(storyId, { grid }).expect(422)).body.error.code).toBe('422.003.176');
        expect(await terrainRows(storyId)).toEqual([]);
    });

    it('refuses Forest: 422.003.177 naming the cell, and saves nothing', async () => {
        const storyId = await createStory();
        await put(storyId, { grid: RIVER_AND_ROAD }).expect(200);

        const { body } = await put(storyId, { grid: gridWith([3, 0, 'f']) }).expect(422);

        expect(body.error.code).toBe('422.003.177');
        expect(body.error.message).toMatch(/Forest/);
        expect(body.error.message).toMatch(/column 3, row 0/);
        expect((await t.http.get(`/api/stories/${storyId}/map/terrain`).expect(200)).body.grid).toEqual(RIVER_AND_ROAD);
    });

    it('checks Forest before the Grass Buffer, as terrain-rules does', async () => {
        const storyId = await createStory();

        // Forest beside Water would also break the buffer; the disabled terrain is told first.
        const { body } = await put(storyId, { grid: gridWith([0, 0, 'f'], [1, 0, 'w']) }).expect(422);

        expect(body.error.code).toBe('422.003.177');
    });

    it.each([
        ['side by side', gridWith([4, 4, 'w'], [5, 4, 'r'])],
        ['one above the other', gridWith([4, 4, 'w'], [4, 5, 'r'])],
        ['corner to corner', gridWith([4, 4, 'w'], [5, 5, 'r'])],
        ['the other diagonal', gridWith([5, 4, 'r'], [4, 5, 'w'])],
        ['on the last row and column', gridWith([18, 24, 'w'], [19, 24, 'r'])],
    ])('refuses Water touching Road (%s) with 422.003.178 and saves nothing', async (_, grid) => {
        const storyId = await createStory();
        await put(storyId, { grid: RIVER_AND_ROAD }).expect(200);

        const { body } = await put(storyId, { grid }).expect(422);

        expect(body.error.code).toBe('422.003.178');
        expect(body.error.message).toMatch(/Grass/);
        expect((await t.http.get(`/api/stories/${storyId}/map/terrain`).expect(200)).body.grid).toEqual(RIVER_AND_ROAD);
    });

    it('accepts Water and Road with one Grass cell between them', async () => {
        const storyId = await createStory();

        await put(storyId, { grid: gridWith([4, 4, 'w'], [6, 4, 'r'], [4, 6, 'r']) }).expect(200);
    });

    it('answers 404.003.001 for a Story that does not exist, and 400 for an id that is not a number', async () => {
        expect((await t.http.get('/api/stories/999999/map/terrain').expect(404)).body.error.code).toBe('404.003.001');
        expect((await put(999999, { grid: allGrass() }).expect(404)).body.error.code).toBe('404.003.001');
        expect(await terrainRows(999999)).toEqual([]);
        await t.http.get('/api/stories/abc/map/terrain').expect(400);
    });

    it('answers the 404 before checking the grid', async () => {
        expect((await put(999999, { grid: ['bad'] }).expect(404)).body.error.code).toBe('404.003.001');
    });

    it('leaves the Story\'s Places as they were', async () => {
        const storyId = await createStory();
        await t.http.post(`/api/stories/${storyId}/places`).send({ name: 'The mill' }).expect(201);
        const before = (await t.http.get(`/api/stories/${storyId}/places`).expect(200)).body;

        await put(storyId, { grid: RIVER_AND_ROAD }).expect(200);

        expect((await t.http.get(`/api/stories/${storyId}/places`).expect(200)).body).toEqual(before);
    });

    it('goes with its Story when the Story is deleted', async () => {
        const storyId = await createStory();
        const other = await createStory('Kept');
        await put(storyId, { grid: RIVER_AND_ROAD }).expect(200);
        await put(other, { grid: RIVER_AND_ROAD }).expect(200);

        await t.http.delete(`/api/stories/${storyId}`).expect(204);

        expect(await terrainRows(storyId)).toEqual([]);
        expect(await terrainRows(other)).toHaveLength(1);
    });

    it('migrates every column the entity declares, and the migration undoes and redoes cleanly', async () => {
        const metadata = t.app.get(DataSource).getMetadata(StoryMapTerrainEntity);
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        try {
            const { rows } = await client.query<{ column_name: string; is_nullable: 'YES' | 'NO' }>(
                `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'story_map_terrain'`,
            );
            expect(rows.map((row) => row.column_name).sort()).toEqual(metadata.columns.map((column) => column.databaseName).sort());
            expect(rows.every((row) => row.is_nullable === 'NO')).toBe(true);
            const unique = await client.query(
                `SELECT 1 FROM pg_indexes WHERE tablename = 'story_map_terrain' AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%(story_id)%'`,
            );
            expect(unique.rows).toHaveLength(1);
        } finally {
            await client.end();
        }

        const dataSource = createDataSource(t.databaseUrl);
        await dataSource.initialize();
        try {
            // PaintedRooms, Signature, IntroducedAs, Introductions, StageWeather, ExpressionFrames, MessageRevision, QuietMessage, StoryCompany, BondStretch and LooseEnds follow MapTerrain, so they come down first, in that order.
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            await dataSource.undoLastMigration({ transaction: 'all' });
            expect(await dataSource.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'story_map_terrain'`)).toEqual([]);
            expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual([
                'MapTerrain1764730000000',
                'PeopleMet1764740000000',
                'LooseEnds1764750000000',
                'BondStretch1764760000000',
                'StoryCompany1764770000000',
                'QuietMessage1764780000000',
                'MessageRevision1764790000000',
                'ExpressionFrames1764800000000',
                'StageWeather1764810000000',
                'Introductions1764820000000',
                'IntroducedAs1764830000000',
                'Signature1764840000000',
                'PaintedRooms1764850000000',
                'PlacesInside1764860000000',
                'PaintedMap1764870000000',
            ]);
        } finally {
            await dataSource.destroy();
        }
    });
});

describe('Map Terrain: another Account', () => {
    const SECRET = 'x'.repeat(40);
    const DAY = 24 * 60 * 60 * 1000;
    let t: TestApp;
    let owner: string;
    let member: string;

    beforeAll(async () => {
        t = await startTestApp({ loginPassword: 'lantern-keeper-1890', sessionSecret: SECRET });
        const accounts = t.app.get(AccountModelService);
        const rin = await accounts.save({ email: 'rin@example.com', role: AccountRole.Member, monthlyCapUsd: 5 });
        const cookie = (id: number) => `${SESSION_COOKIE}=${signSession(sessionKey(SECRET), id, Date.now() + 60 * DAY)}`;
        owner = cookie(accounts.owner.id);
        member = cookie(rin.id);
    });

    afterAll(async () => {
        await t.close();
    });

    it("answers 404 for another Account's Story on GET and PUT, and leaves its Terrain as it was", async () => {
        const { body: story } = await t.http.post('/api/stories').set('Cookie', owner).send({ title: 'Mine' }).expect(201);
        const path = `/api/stories/${story.id}/map/terrain`;
        await t.http.put(path).set('Cookie', owner).send({ grid: RIVER_AND_ROAD }).expect(200);

        expect((await t.http.get(path).set('Cookie', member).expect(404)).body.error.code).toBe('404.003.001');
        expect((await t.http.put(path).set('Cookie', member).send({ grid: allGrass() }).expect(404)).body.error.code).toBe('404.003.001');

        expect((await t.http.get(path).set('Cookie', owner).expect(200)).body.grid).toEqual(RIVER_AND_ROAD);
    });

    it('lets a member save and load the Terrain of their own Story', async () => {
        const { body: story } = await t.http.post('/api/stories').set('Cookie', member).send({ title: 'Theirs' }).expect(201);
        const path = `/api/stories/${story.id}/map/terrain`;

        await t.http.put(path).set('Cookie', member).send({ grid: RIVER_AND_ROAD }).expect(200);

        expect((await t.http.get(path).set('Cookie', member).expect(200)).body).toMatchObject({ grid: RIVER_AND_ROAD, saved: true });
        expect((await t.http.get(path).set('Cookie', owner).expect(404)).body.error.code).toBe('404.003.001');
    });
});
