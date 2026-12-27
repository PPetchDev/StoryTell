import { readdir } from 'node:fs/promises';

import sharp from 'sharp';

import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * A moving Cover (.scratch/cover-motion/spec.md): an animated WebP uploaded as a Cover keeps every
 * frame, and so do the thumbnails Home shows; a still picture's thumbnail is made as before.
 * Its first frame alone and its lighter file have addresses of their own (.scratch/speed/issues/03-covers-on-home.md).
 */

/** A small animated WebP: three coloured frames. */
async function animatedWebp(): Promise<Buffer> {
    const frames = await Promise.all(
        ['#c0392b', '#2c3e50', '#f1c40f'].map((background) => sharp({ create: { width: 400, height: 600, channels: 3, background } }).png().toBuffer()),
    );
    return sharp(frames, { join: { animated: true } }).webp({ loop: 0, delay: [200, 200, 200] }).toBuffer();
}


describe('A moving Cover', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    const thumbnail = async (imagePath: string, width: number, query = '') =>
        (await t.http.get(`/api/images/${imagePath}?w=${width}${query}`).buffer(true).parse((res, done) => {
                const parts: Buffer[] = [];
                res.on('data', (part: Buffer) => parts.push(part));
                res.on('end', () => done(null, Buffer.concat(parts)));
            }).expect(200)).body as Buffer;

    it('an animated WebP Cover keeps its frames, in the file and in both thumbnails', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Moonwood' }).expect(201)).body.id as number;
        const bytes = await animatedWebp();
        const cover = (await t.http.put(`/api/stories/${storyId}/cover/upload`).attach('image', bytes, 'cover.webp').expect(200)).body.cover;
        expect(cover.imagePath).toMatch(/\.webp$/);

        const original = (await t.http.get(`/api/images/${cover.imagePath}`).buffer(true).parse((res, done) => {
                const parts: Buffer[] = [];
                res.on('data', (part: Buffer) => parts.push(part));
                res.on('end', () => done(null, Buffer.concat(parts)));
            }).expect(200)).body as Buffer;
        expect((await sharp(original).metadata()).pages).toBe(3);
        for (const width of [320, 640]) {
            const meta = await sharp(await thumbnail(cover.imagePath, width)).metadata();
            expect(meta.pages).toBe(3);
            expect(meta.width).toBeLessThanOrEqual(width);
        }
    });

    /** Uploads a moving Cover of `count` frames, 55 ms each, and answers its path. A white bar moves on by one step a frame. */
    const movingCover = async (count: number) => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Mill' }).expect(201)).body.id as number;
        const frames = await Promise.all(
            Array.from({ length: count }, (_, i) =>
                sharp({ create: { width: 720, height: 960, channels: 3, background: '#7a1f2b' } })
                    .composite([{ input: { create: { width: 60, height: 960, channels: 3, background: '#ffffff' } }, left: i * 60, top: 0 }])
                    .png()
                    .toBuffer(),
            ),
        );
        const bytes = await sharp(frames, { join: { animated: true } }).webp({ loop: 0, delay: frames.map(() => 55) }).toBuffer();
        return (await t.http.put(`/api/stories/${storyId}/cover/upload`).attach('image', bytes, 'cover.webp').expect(200)).body.cover.imagePath as string;
    };
    /** The green of the pixel at x, a fraction of the width, halfway down one frame: about 255 on the bar, 31 on the ground. */
    const greenAt = async (bytes: Buffer, page: number, x: number) => {
        const { data, info } = await sharp(bytes, { page }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        return data[(Math.floor(info.height / 2) * info.width + Math.floor(x * info.width)) * info.channels + 1];
    };

    it('still=1 answers the first frame alone, at the width asked for', async () => {
        const path = await movingCover(6);
        for (const width of [320, 640]) {
            const bytes = await thumbnail(path, width, '&still=1');
            const meta = await sharp(bytes).metadata();
            expect([meta.format, meta.pages ?? 1, meta.width]).toEqual(['webp', 1, width]);
            // The bar stands at the left edge on the first frame.
            expect(await greenAt(bytes, 0, 0.04)).toBeGreaterThan(200);
            expect(await greenAt(bytes, 0, 0.5)).toBeLessThan(80);
        }
    });

    it('v=2 answers a lighter moving file: half the frames, the same length and shape, the same first frame', async () => {
        const path = await movingCover(6);
        const plain = await thumbnail(path, 640);
        const light = await thumbnail(path, 640, '&v=2');
        const meta = await sharp(light, { animated: true }).metadata();
        expect(meta.pages).toBe(3);
        expect(meta.delay).toEqual([110, 110, 110]);
        expect(meta.loop).toBe(0);
        expect(meta.width).toBe(480);
        expect(meta.pageHeight).toBe(640);
        expect(light.length).toBeLessThan(plain.length);
        // The second frame kept is the third one: the bar two steps on.
        expect(await greenAt(light, 0, 0.04)).toBeGreaterThan(200);
        expect(await greenAt(light, 1, 2.5 / 12)).toBeGreaterThan(200);
        expect((await sharp(await thumbnail(path, 320, '&v=2')).metadata()).width).toBe(320);
        // The old address answers what it always did.
        expect((await sharp(plain).metadata()).pages).toBe(6);
    });

    it('no thumbnail of a moving Cover has see-through lines where its patches meet', async () => {
        const path = await movingCover(12);
        for (const query of ['', '&v=2']) {
            const bytes = await thumbnail(path, 320, query);
            for (const page of [3, 5]) {
                const { data, info } = await sharp(bytes, { page }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
                let clear = 0;
                for (let at = info.channels - 1; at < data.length; at += info.channels) if (data[at] < 255) clear++;
                expect(clear).toBe(0);
            }
        }
    });

    it('a picture that does not move answers its one thumbnail at all three addresses', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Pier' }).expect(201)).body.id as number;
        for (const format of ['png', 'webp'] as const) {
            const still = await sharp({ create: { width: 800, height: 1200, channels: 3, background: '#1d3a4f' } })[format]().toBuffer();
            const path = (await t.http.put(`/api/stories/${storyId}/cover/upload`).attach('image', still, `cover.${format}`).expect(200)).body.cover.imagePath as string;
            const plain = await thumbnail(path, 640);
            expect(plain.equals(await thumbnail(path, 640, '&still=1'))).toBe(true);
            expect(plain.equals(await thumbnail(path, 640, '&v=2'))).toBe(true);
        }
    });

    it('refuses an address it has no picture for, so no browser keeps a wrong one', async () => {
        const path = await movingCover(2);
        for (const query of ['w=640&still=0', 'w=640&v=1', 'w=640&v=3', 'w=640&still=1&v=2', 'still=1', 'v=2']) {
            const answer = await t.http.get(`/api/images/${path}?${query}`).expect(400);
            expect(answer.body.error.code).toBe('400.002.022');
            expect(answer.headers['cache-control'] ?? '').not.toContain('immutable');
        }
    });

    it('a Cover replaced takes all its thumbnails with it', async () => {
        const path = await movingCover(4);
        for (const query of ['', '&still=1', '&v=2']) await thumbnail(path, 640, query);
        const kept = async () => (await readdir(`${t.imageDir}-thumbnails`, { recursive: true })).filter((file) => file.includes(path.split('/').pop()!));
        expect(await kept()).toHaveLength(3);
        const storyId = Number(/story-(\d+)/.exec(path)![1]);
        const next = await sharp({ create: { width: 80, height: 120, channels: 3, background: '#1d3a4f' } }).png().toBuffer();
        await t.http.put(`/api/stories/${storyId}/cover/upload`).attach('image', next, 'cover.png').expect(200);
        expect(await kept()).toEqual([]);
    });

    it('a still Cover gets a still thumbnail, as before', async () => {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201)).body.id as number;
        const still = await sharp({ create: { width: 800, height: 1200, channels: 3, background: '#1d3a4f' } }).jpeg().toBuffer();
        const cover = (await t.http.put(`/api/stories/${storyId}/cover/upload`).attach('image', still, 'cover.jpg').expect(200)).body.cover;
        const meta = await sharp(await thumbnail(cover.imagePath, 320)).metadata();
        expect(meta.format).toBe('webp');
        expect(meta.pages ?? 1).toBe(1);
        expect(meta.width).toBe(320);
    });
});
