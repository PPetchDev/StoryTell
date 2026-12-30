import { APIRequestContext, expect, Page, test } from '@playwright/test';

// The Terrain editor (CONTEXT.md, "Terrain"): paint Grass, Water and Road on the Map, Save, reload.
// Real API. A cell is 32px; the canvas is 640 x 800.

const made: number[] = [];
test.afterEach(async ({ request }) => {
    while (made.length > 0) await request.delete(`/api/stories/${made.pop()}`);
});

async function makeStory(request: APIRequestContext, withPlace = false) {
    const created = await request.post('/api/stories', { data: { title: 'The Lantern Keeper' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    made.push(storyId);
    if (withPlace) await request.post(`/api/stories/${storyId}/places`, { data: { name: 'The cellar', looks: 'Cold.' } });
    return storyId;
}

const canvas = (page: Page) => page.locator('[data-terrain-canvas]');
const tileSets = (page: Page) => page.locator('[data-terrain-tile]');

/** Pixel centre of a cell on the page. */
async function cellPoint(page: Page, x: number, y: number) {
    const box = (await canvas(page).boundingBox())!;
    return { x: box.x + x * 32 + 16, y: box.y + y * 32 + 16 };
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
    const a = await cellPoint(page, ...from);
    const b = await cellPoint(page, ...to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
}

test('paints Water by dragging, Grass erases, and the Grass Buffer refuses Road next to Water', async ({ page, request }) => {
    const storyId = await makeStory(request);
    await page.goto(`/stories/${storyId}/map/terrain`);
    await expect(canvas(page)).toBeVisible();
    await expect(page.locator('[data-terrain-status]')).toHaveText('No changes');
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
    await expect(canvas(page)).toHaveAttribute('data-cells', '500');

    await page.getByRole('button', { name: 'Water', exact: true }).click();
    await drag(page, [3, 3], [8, 3]);
    await expect(page.locator('[data-terrain-status]')).toHaveText('Unsaved changes');
    await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
    // Painted at once: 6 Water cells draw tiles (546 tiles in all, the Water ones use the Water atlas).
    await expect(tileSets(page)).toHaveCount(546);

    await page.getByRole('button', { name: 'Road', exact: true }).click();
    const beside = await cellPoint(page, 5, 4);
    await page.mouse.click(beside.x, beside.y);
    await expect(page.locator('[data-terrain-blocked]')).toContainText('Water and Road cannot touch');
    // A Road one cell away is fine and clears the message.
    const apart = await cellPoint(page, 5, 5);
    await page.mouse.click(apart.x, apart.y);
    await expect(page.locator('[data-terrain-blocked]')).toHaveCount(0);

    // Grass erases.
    await page.getByRole('button', { name: 'Grass', exact: true }).click();
    await drag(page, [3, 3], [8, 3]);
    await page.mouse.click(apart.x, apart.y);
    await expect(page.locator('[data-terrain-status]')).toHaveText('No changes');
});

test('Save, reload: the Terrain is still there, and a reload before Save loses it', async ({ page, request }) => {
    const storyId = await makeStory(request);
    expect((await (await request.get(`/api/stories/${storyId}/map/terrain`)).json()).saved).toBe(false);

    await page.goto(`/stories/${storyId}/map/terrain`);
    await page.getByRole('button', { name: 'Water', exact: true }).click();
    await drag(page, [2, 2], [6, 2]);
    await page.getByRole('button', { name: 'Road', exact: true }).click();
    await drag(page, [2, 6], [9, 6]);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('[data-terrain-status]')).toHaveText('Saved');

    const saved = await (await request.get(`/api/stories/${storyId}/map/terrain`)).json();
    expect(saved.saved).toBe(true);
    expect(saved.grid[2].slice(2, 7)).toBe('wwwww');
    expect(saved.grid[6].slice(2, 10)).toBe('rrrrrrrr');
    expect(saved.grid[2][7]).toBe('g');

    await page.reload();
    await expect(canvas(page)).toBeVisible();
    await expect(page.locator('[data-terrain-status]')).toHaveText('No changes');
    // The saved Terrain comes back: painting Grass over a saved Water cell is a change.
    await page.getByRole('button', { name: 'Grass', exact: true }).click();
    const cell = await cellPoint(page, 3, 2);
    await page.mouse.click(cell.x, cell.y);
    await expect(page.locator('[data-terrain-status]')).toHaveText('Unsaved changes');
    await page.reload();
    expect((await (await request.get(`/api/stories/${storyId}/map/terrain`)).json()).grid[2][3]).toBe('w');
});

test('a failed Save shows the error and keeps the changes; the Save button works again', async ({ page, request }) => {
    const storyId = await makeStory(request);
    await page.goto(`/stories/${storyId}/map/terrain`);
    await page.getByRole('button', { name: 'Water', exact: true }).click();
    await drag(page, [1, 1], [3, 1]);
    await page.route(/\/api\/stories\/\d+\/map\/terrain$/, (route) =>
        route.request().method() === 'PUT' ? route.fulfill({ status: 500, json: { error: { code: '500.000.000', message: 'Boom.' } } }) : route.fallback(),
    );
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('[data-terrain-error]')).toBeVisible();
    await expect(page.locator('[data-terrain-status]')).toHaveText('Unsaved changes');
    await page.unroute(/\/api\/stories\/\d+\/map\/terrain$/);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('[data-terrain-status]')).toHaveText('Saved');
});

test('the Map shows the saved Terrain under the Places, Places stay clickable, and the Map links to the editor', async ({ page, request }) => {
    const storyId = await makeStory(request, true);
    await request.put(`/api/stories/${storyId}/map/terrain`, { data: { grid: Array.from({ length: 25 }, (_, y) => (y === 10 ? 'wwwwwwwwwwwwwwwwwwww' : 'g'.repeat(20))) } });
    const places = await (await request.get(`/api/stories/${storyId}/places`)).json();
    expect((await request.patch(`/api/stories/${storyId}/places/layout`, { data: { places: [{ id: places.places[0].id, x: 50, y: 50 }] } })).ok()).toBe(true);

    await page.goto(`/stories/${storyId}/map`);
    await expect(page.locator('[data-terrain-layer]')).toBeAttached();
    await expect(tileSets(page)).toHaveCount(546);
    expect(await page.locator('[data-terrain-layer]').evaluate((node) => getComputedStyle(node).pointerEvents)).toBe('none');
    await page.getByRole('button', { name: /The cellar/ }).click();
    await expect(page.getByRole('dialog', { name: 'The cellar' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('link', { name: 'Edit Terrain' }).click();
    await expect(page).toHaveURL(`/stories/${storyId}/map/terrain`);
    await expect(canvas(page)).toBeVisible();
});

// ---- UX polish: default Grass on the Map, readable Place labels, Grass Buffer note in view ----
test('a Story with no saved Terrain shows Grass on the Map, and viewing it creates no row', async ({ page, request }) => {
    const storyId = await makeStory(request, true);
    const places = await (await request.get(`/api/stories/${storyId}/places`)).json();
    expect((await request.patch(`/api/stories/${storyId}/places/layout`, { data: { places: [{ id: places.places[0].id, x: 50, y: 50 }] } })).ok()).toBe(true);
    await page.goto(`/stories/${storyId}/map`);
    await expect(page.locator('[data-terrain-layer]')).toBeAttached();
    await expect(tileSets(page)).toHaveCount(546);
    const after = await (await request.get(`/api/stories/${storyId}/map/terrain`)).json();
    expect(after.saved).toBe(false);
    expect(after.updatedAt ?? null).toBeNull();
    expect((after.grid as string[]).every((row) => row === 'g'.repeat(20))).toBe(true);
});

test('Place labels carry a thin halo and stay out of the way of clicks', async ({ page, request }) => {
    const storyId = await makeStory(request, true);
    const places = await (await request.get(`/api/stories/${storyId}/places`)).json();
    expect((await request.patch(`/api/stories/${storyId}/places/layout`, { data: { places: [{ id: places.places[0].id, x: 50, y: 50 }] } })).ok()).toBe(true);
    await page.goto(`/stories/${storyId}/map`);
    const label = page.getByRole('button', { name: /The cellar/ }).locator(':scope > span').last();
    await expect(label).toBeVisible();
    const style = await label.evaluate((node) => ({ shadow: getComputedStyle(node).textShadow, events: getComputedStyle(node).pointerEvents, bg: getComputedStyle(node).backgroundColor }));
    expect(style.shadow).not.toBe('none');
    expect(style.events).toBe('none');
    expect(style.bg).toBe('rgba(0, 0, 0, 0)');
});

for (const [width, height] of [[360, 947], [320, 947], [360, 640], [1280, 900]]) {
    test(`at ${width}x${height} the Grass Buffer note sits outside the canvas, fully visible, uncovered, and the canvas does not move`, async ({ page, request }) => {
        const storyId = await makeStory(request);
        await page.setViewportSize({ width, height });
        await page.goto(`/stories/${storyId}/map/terrain`);
        await expect(canvas(page)).toBeVisible();
        await page.getByRole('button', { name: 'Water', exact: true }).click();
        await drag(page, [3, 3], [8, 3]);
        await page.getByRole('button', { name: 'Road', exact: true }).click();
        const before = (await page.locator('[data-terrain-window]').boundingBox())!;
        const beside = await cellPoint(page, 5, 4);
        await page.mouse.click(beside.x, beside.y);
        const note = page.locator('[data-terrain-blocked]');
        await expect(note).toContainText('Water and Road cannot touch');
        const box = (await note.boundingBox())!;
        // Outside the canvas window: no intersection.
        const win = (await page.locator('[data-terrain-window]').boundingBox())!;
        expect(box.y + box.height, 'note is above the canvas window').toBeLessThanOrEqual(win.y + 0.5);
        // Not on the brush buttons or the Paint / Move buttons.
        for (const name of ['Grass', 'Water', 'Road', 'Paint', 'Move']) {
            const button = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
            const apart = box.y >= button.y + button.height - 0.5 || box.y + box.height <= button.y + 0.5;
            expect(apart, `note overlaps ${name}`).toBe(true);
        }
        // Fully in the viewport, and above the fixed bottom tab bar on a phone.
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        if (width < 1024) {
            const barTop = await page.evaluate(() => Math.min(...Array.from(document.querySelectorAll('nav')).map((n) => n.getBoundingClientRect()).filter((r) => r.bottom > innerHeight - 2 && r.height > 0).map((r) => r.top)));
            expect(barTop).toBeLessThan(height);
            expect(box.y + box.height).toBeLessThanOrEqual(barTop);
        }
        // Nothing covers it: the note itself is on top at its corners and centre.
        const spots = [[box.x + 8, box.y + 8], [box.x + box.width - 8, box.y + 8], [box.x + 8, box.y + box.height - 8], [box.x + box.width - 8, box.y + box.height - 8], [box.x + box.width / 2, box.y + box.height / 2]];
        for (const [x, y] of spots) {
            const onTop = await page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('[data-terrain-blocked]'), [x, y]);
            expect(onTop, `note covered at ${Math.round(x)},${Math.round(y)}`).toBe(true);
        }
        // No scrolling needed, and the canvas window did not move when the note appeared.
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        const after = (await page.locator('[data-terrain-window]').boundingBox())!;
        expect(Math.abs(after.y - before.y)).toBeLessThan(1);
        expect(Math.abs(after.height - before.height)).toBeLessThan(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
}

test.describe('on a phone the Terrain window has no scroll bar; a finger moves it', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 640 } });
    test('no scroll bar is drawn, and the window still scrolls (Move mode, touch)', async ({ page, request }) => {
        const storyId = await makeStory(request);
        await page.goto(`/stories/${storyId}/map/terrain`);
        await expect(canvas(page)).toBeVisible();
        const win = page.locator('[data-terrain-window]');
        const info = await win.evaluate((el) => { const node = el as HTMLElement; return { bar: node.offsetWidth - node.clientWidth - 2, barY: node.offsetHeight - node.clientHeight - 2, width: node.scrollWidth - node.clientWidth, height: node.scrollHeight - node.clientHeight, style: getComputedStyle(node).scrollbarWidth }; });
        expect(info.style).toBe('none');
        expect(info.bar).toBeLessThanOrEqual(0);
        expect(info.barY).toBeLessThanOrEqual(0);
        expect(info.width).toBeGreaterThan(0);
        await page.getByRole('button', { name: 'Move', exact: true }).click();
        await win.evaluate((el) => { el.scrollLeft = 100; });
        expect(await win.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    });
});

// ---- Owner Decision B: every one of the 500 logical cells survives Save and reload ----
// The Terrain Grid is 20 x 25 = 500 persisted cells. The renderer draws 21 x 26 = 546 display tiles from them.
// The two numbers are asserted apart: cells on the API, tiles on the page.

const LOGICAL_CELLS = 500;
const DISPLAY_TILES = 546;

/** The expected grid, built from plain rectangles (not by the editor's code). Water and Road never touch: a Grass cell lies between. */
function expectedGrid(): string[] {
    const rows = Array.from({ length: 25 }, () => Array.from({ length: 20 }, () => 'g'));
    const fill = (letter: string, x0: number, y0: number, x1: number, y1: number) => {
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) rows[y][x] = letter;
    };
    fill('w', 2, 2, 8, 5); // a pond
    fill('r', 1, 9, 18, 9); // a road across
    fill('r', 15, 9, 15, 20); // a road down
    fill('w', 3, 13, 9, 18); // a lake, 3 rows of Grass below the road
    rows[15][6] = 'g'; // an island of Grass in the lake
    rows[2][18] = 'r'; // lone Road cell
    rows[23][19] = 'w'; // lone Water cell in the last column and row
    rows[0][0] = 'w'; // first cell
    fill('r', 0, 22, 4, 22); // short road on the left edge
    return rows.map((row) => row.join(''));
}

test('500 cells: painted in the editor, saved, and read back from the API are exactly the expected grid', async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 1200 });
    const expected = expectedGrid();
    // The expected grid itself is sane: 25 rows of 20, 500 cells, all three letters, and no Water cell touches a Road cell.
    expect(expected).toHaveLength(25);
    expect(expected.every((row) => row.length === 20)).toBe(true);
    const flat = expected.join('');
    expect(flat).toHaveLength(LOGICAL_CELLS);
    expect(new Set(flat)).toEqual(new Set(['g', 'w', 'r']));
    for (let y = 0; y < 25; y++) {
        for (let x = 0; x < 20; x++) {
            if (expected[y][x] !== 'w') continue;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(expected[y + dy]?.[x + dx] ?? 'g', `Water (${x},${y}) touches Road`).not.toBe('r');
        }
    }

    const storyId = await makeStory(request);
    await page.goto(`/stories/${storyId}/map/terrain`);
    await expect(canvas(page)).toBeVisible();

    const brush = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await brush('Water');
    await drag(page, [2, 2], [8, 2]);
    for (const y of [3, 4, 5]) await drag(page, [2, y], [8, y]);
    for (let y = 13; y <= 18; y++) await drag(page, [3, y], [9, y]);
    await drag(page, [0, 0], [0, 0]);
    await drag(page, [19, 23], [19, 23]);
    await brush('Road');
    await drag(page, [1, 9], [18, 9]);
    await drag(page, [15, 9], [15, 20]);
    await drag(page, [18, 2], [18, 2]);
    await drag(page, [0, 22], [4, 22]);
    await brush('Grass');
    await drag(page, [6, 15], [6, 15]); // erase one cell of the lake
    await expect(page.locator('[data-terrain-blocked]')).toHaveCount(0);

    // On the page: 500 cells in the editor, 546 tiles drawn from them. Different numbers, different things.
    await expect(canvas(page)).toHaveAttribute('data-cells', String(LOGICAL_CELLS));
    await expect(tileSets(page)).toHaveCount(DISPLAY_TILES);

    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('[data-terrain-status]')).toHaveText('Saved');

    // From the API: exactly 500 cells, equal to the expected grid cell by cell.
    const read = await (await request.get(`/api/stories/${storyId}/map/terrain`)).json();
    expect(read.saved).toBe(true);
    expect(read.grid).toHaveLength(25);
    const got: string = read.grid.join('');
    expect(got).toHaveLength(LOGICAL_CELLS);
    const wrong: string[] = [];
    for (let i = 0; i < LOGICAL_CELLS; i++) if (got[i] !== flat[i]) wrong.push(`(${i % 20},${Math.floor(i / 20)}) expected ${flat[i]} got ${got[i]}`);
    expect(wrong, 'cells that differ').toEqual([]);
    expect(read.grid).toEqual(expected);

    // Reloaded in the editor: the same 500 cells come back, drawn as 546 tiles; nothing is unsaved.
    await page.reload();
    await expect(canvas(page)).toHaveAttribute('data-cells', String(LOGICAL_CELLS));
    await expect(tileSets(page)).toHaveCount(DISPLAY_TILES);
    await expect(page.locator('[data-terrain-status]')).toHaveText('No changes');
});

test('500 cells: a prepared grid put on the API comes back whole, and the editor shows it unchanged', async ({ page, request }) => {
    const expected = expectedGrid();
    const storyId = await makeStory(request);
    const put = await request.put(`/api/stories/${storyId}/map/terrain`, { data: { grid: expected } });
    expect(put.ok()).toBe(true);
    expect((await put.json()).grid).toEqual(expected);
    const read = await (await request.get(`/api/stories/${storyId}/map/terrain`)).json();
    expect(read.grid).toEqual(expected);
    expect(read.grid.join('')).toHaveLength(LOGICAL_CELLS);

    await page.goto(`/stories/${storyId}/map/terrain`);
    await expect(canvas(page)).toHaveAttribute('data-cells', String(LOGICAL_CELLS));
    await expect(tileSets(page)).toHaveCount(DISPLAY_TILES);
    await expect(page.locator('[data-terrain-status]')).toHaveText('No changes');
    // Saving without a change is not offered, so a round trip through the editor cannot alter the cells.
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
});

// ---- Owner Decision C: touch targets on a phone, 44 x 44 CSS px at least ----

test.describe('touch targets', () => {
    test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

    const MIN = 44;
    type Size = { name: string; width: number; height: number };

    async function measure(page: Page, controls: { name: string; locator: ReturnType<Page['locator']> }[]): Promise<Size[]> {
        const sizes: Size[] = [];
        for (const control of controls) {
            await expect(control.locator, `${control.name} is on the page`).toBeVisible();
            const box = (await control.locator.boundingBox())!;
            sizes.push({ name: control.name, width: Math.round(box.width * 10) / 10, height: Math.round(box.height * 10) / 10 });
        }
        return sizes;
    }

    const editorControls = (page: Page) => [
        { name: 'Back to the World Map', locator: page.getByRole('link', { name: 'Back to the World Map' }) },
        { name: 'Grass', locator: page.getByRole('button', { name: 'Grass', exact: true }) },
        { name: 'Water', locator: page.getByRole('button', { name: 'Water', exact: true }) },
        { name: 'Road', locator: page.getByRole('button', { name: 'Road', exact: true }) },
        { name: 'Paint', locator: page.getByRole('button', { name: 'Paint', exact: true }) },
        { name: 'Move', locator: page.getByRole('button', { name: 'Move', exact: true }) },
        { name: 'Save', locator: page.getByRole('button', { name: 'Save', exact: true }) },
        { name: 'Clear to Grass', locator: page.getByRole('button', { name: 'Clear to Grass', exact: true }) },
    ];

    for (const width of [360, 320]) {
        test(`the editor at ${width} wide: every control is at least ${MIN} x ${MIN}, nothing overflows sideways`, async ({ page, request }) => {
            const storyId = await makeStory(request);
            await page.setViewportSize({ width, height: 640 });
            await page.goto(`/stories/${storyId}/map/terrain`);
            await expect(canvas(page)).toBeVisible();
            const sizes = await measure(page, editorControls(page));
            console.log(`editor ${width}: ${sizes.map((one) => `${one.name} ${one.width}x${one.height}`).join(' | ')}`);
            for (const size of sizes) {
                expect(size.width, `${size.name} width at ${width}`).toBeGreaterThanOrEqual(MIN);
                expect(size.height, `${size.name} height at ${width}`).toBeGreaterThanOrEqual(MIN);
            }
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        });

        test(`the Map at ${width} wide: the Edit Terrain link is at least ${MIN} x ${MIN}`, async ({ page, request }) => {
            const storyId = await makeStory(request, true);
            const places = await (await request.get(`/api/stories/${storyId}/places`)).json();
            expect((await request.patch(`/api/stories/${storyId}/places/layout`, { data: { places: [{ id: places.places[0].id, x: 50, y: 50 }] } })).ok()).toBe(true);
            await page.setViewportSize({ width, height: 640 });
            await page.goto(`/stories/${storyId}/map`);
            const sizes = await measure(page, [{ name: 'Edit Terrain', locator: page.getByRole('link', { name: 'Edit Terrain' }) }]);
            console.log(`map ${width}: ${sizes.map((one) => `${one.name} ${one.width}x${one.height}`).join(' | ')}`);
            for (const size of sizes) {
                expect(size.width, `${size.name} width at ${width}`).toBeGreaterThanOrEqual(MIN);
                expect(size.height, `${size.name} height at ${width}`).toBeGreaterThanOrEqual(MIN);
            }
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        });
    }
});
