import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { Logger } from '@nestjs/common';
import sharp from 'sharp';

import { SoftCutout, softCutout } from '../src/service/model-gateway/real/soft-cutout.js';

type Colour = [number, number, number];
type Box = [number, number, number, number];
/** The muted brown Mira and Cordelia are drawn on: the colour of shaded skin. */
const BROWN: Colour = [176, 138, 131];
const SKIN: Colour = [246, 218, 206];
/** Skin and cloth in shade, close enough to the background for the colour key to clear it. */
const SHADED: Colour = [180, 140, 128];
const SHADED_CLOTH: Colour = [176, 149, 131];
/** The background as it shows in a gap: a little off its flat colour. */
const SHADED_GAP: Colour = [165, 134, 128];
const BLUE: Colour = [40, 110, 200];

const W = 120;
const H = 120;
const FIGURE: Box = [30, 30, 90, 90];

const paint = <T>(boxes: { at: Box; as: T }[], each: (pixel: number, as: T) => void) => {
    for (const { at: [left, top, right, bottom], as } of boxes) for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) each(y * W + x, as);
};
/** A figure on the brown background, with boxes painted over it in order. */
function picture(...boxes: { at: Box; as: Colour }[]) {
    const rgb = Buffer.alloc(W * H * 3);
    paint([{ at: [0, 0, W, H], as: BROWN }, { at: FIGURE, as: SKIN }, ...boxes], (pixel, colour) => rgb.set(colour, pixel * 3));
    return { rgb, width: W, height: H };
}
/** The model's answer: the figure's whole box is figure, but where a box says less. */
function matte(...boxes: { at: Box; as: number }[]) {
    const out = Buffer.alloc(W * H);
    paint([{ at: FIGURE, as: 255 }, ...boxes], (pixel, value) => (out[pixel] = value));
    return out;
}
const at = (rgba: Buffer, x: number, y: number) => [...rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];

// .scratch/soft-cutout/issues/01-holes-in-the-figure.md
describe('A soft cut-out with the matting model as a second opinion', () => {
    const crease: Box = [45, 58, 75, 60];

    it('keeps a crease of shaded skin that has the colour of the background', () => {
        const drawn = picture({ at: crease, as: SHADED });

        expect(at(softCutout(drawn)!, 60, 59)[3]).toBe(0);
        expect(at(softCutout(drawn, matte())!, 60, 59)).toEqual([...SHADED, 255]);
    });

    it('keeps a wide piece of cloth near the colour of the background, down to the foot of the picture', () => {
        const cloth: Box = [40, 80, 80, H];
        const drawn = picture({ at: [30, 80, 90, H], as: SKIN }, { at: cloth, as: SHADED_CLOTH });
        const model = matte({ at: [30, 80, 90, H], as: 255 });

        expect(at(softCutout(drawn)!, 60, 100)[3]).toBe(0);
        const cut = softCutout(drawn, model)!;
        expect(at(cut, 60, 100)).toEqual([...SHADED_CLOTH, 255]);
        expect(at(cut, 60, H - 1)).toEqual([...SHADED_CLOTH, 255]);
    });

    it('leaves a real gap open where the model painted over it', () => {
        const cut = softCutout(picture({ at: [30, 30, 90, 90], as: BLUE }, { at: [50, 50, 66, 66], as: BROWN }), matte())!;

        for (const [x, y] of [[50, 50], [58, 58], [65, 65]]) expect(at(cut, x, y)[3]).toBe(0);
        expect(at(cut, 40, 40)).toEqual([...BLUE, 255]);
    });

    it('leaves a gap in the shade of a curl open, where the model has a little doubt', () => {
        const curl: Box = [50, 50, 60, 60];

        const cut = softCutout(picture({ at: [30, 30, 90, 90], as: BLUE }, { at: curl, as: SHADED_GAP }), matte({ at: curl, as: 249 }))!;

        for (const [x, y] of [[50, 50], [55, 55], [59, 59]]) expect(at(cut, x, y)[3]).toBe(0);
    });

    it('keeps shaded cloth at a hem, which the model doubts as much but is yellower than the background', () => {
        const hem: Box = [50, 50, 60, 60];
        const cloth: Colour = [177, 142, 119];
        const drawn = picture({ at: hem, as: cloth });

        expect(at(softCutout(drawn)!, 55, 55)[3]).toBe(0);
        expect(at(softCutout(drawn, matte({ at: hem, as: 249 }))!, 55, 55)).toEqual([...cloth, 255]);
    });

    it('leaves a broad gap open where the model has no doubt at all, down to its narrow end', () => {
        const gap: Colour = [166, 136, 121];
        const cut = softCutout(picture({ at: [30, 30, 90, 90], as: BLUE }, { at: [48, 50, 60, 62], as: BROWN }, { at: [60, 54, 72, 59], as: BROWN }, { at: [40, 70, 52, 82], as: gap }), matte())!;

        for (const [x, y] of [[54, 56], [70, 56], [46, 76]]) expect(at(cut, x, y)[3]).toBe(0);
    });

    it("keeps a broad piece of cloth that fades out of the background's very colour, with no line round it", () => {
        const fading = Array.from({ length: 8 }, (_, ring) => ({ at: [36 + ring * 2, 36 + ring * 2, 84 - ring * 2, 84 - ring * 2] as Box, as: BROWN.map((value) => value + (7 - ring) * 6) as Colour }));
        const drawn = picture(...fading);

        expect(at(softCutout(drawn)!, 60, 60)[3]).toBe(0);
        const cut = softCutout(drawn, matte())!;
        for (let x = 36; x < 84; x++) expect(at(cut, x, 60)[3]).toBe(255);
    });

    it("leaves a broad gap open a good way off the background's colour, where the model has no doubt and a line is drawn round it", () => {
        const drawn = picture({ at: [30, 30, 90, 90], as: BLUE }, { at: [44, 40, 60, 80], as: [173, 129, 115] }, { at: [50, 58, 54, 62], as: BROWN });

        expect(at(softCutout(drawn)!, 52, 50)[3]).toBe(0);
        const cut = softCutout(drawn, matte())!;

        for (const [x, y] of [[44, 40], [52, 60], [59, 79]]) expect(at(cut, x, y)[3]).toBe(0);
    });

    it("keeps the long thin edging of a sash in the background's very colour, where the model has no doubt", () => {
        const edging: Box = [40, 56, 80, 60];
        const drawn = picture({ at: edging, as: BROWN });

        expect(at(softCutout(drawn)!, 60, 58)[3]).toBe(0);
        expect(at(softCutout(drawn, matte())!, 60, 58)).toEqual([...BROWN, 255]);
    });

    it('leaves a gap in yellow hair open, down to its edge, where the model only half sees figure', () => {
        const curl: Box = [50, 50, 62, 62];
        const cut = softCutout(picture({ at: [30, 30, 90, 90], as: BLUE }, { at: curl, as: [184, 142, 125] }), matte({ at: curl, as: 170 }))!;

        for (const [x, y] of [[50, 50], [56, 56], [61, 61]]) expect(at(cut, x, y)[3]).toBe(0);
    });

    it("keeps a stone the colour key cleared though it is far from the background's colour, where the model sees no figure", () => {
        const stone: Box = [50, 50, 62, 62];
        const dark: Colour = [142, 104, 97];
        const drawn = picture({ at: [49, 49, 63, 63], as: BROWN }, { at: stone, as: dark });

        expect(at(softCutout(drawn)!, 56, 56)[3]).toBe(0);
        expect(at(softCutout(drawn, matte({ at: [49, 49, 63, 63], as: 60 }))!, 56, 56)).toEqual([...dark, 255]);
    });

    it("changes nothing outside the model's figure and at the outline", () => {
        const drawn = picture({ at: crease, as: SHADED });
        const alone = softCutout(drawn)!;
        const cut = softCutout(drawn, matte())!;

        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < 33 || x >= 87 || y < 33 || y >= 87) expect(at(cut, x, y)).toEqual(at(alone, x, y));
    });

    describe('in its own process', () => {
        const model = (name: string) => path.join(import.meta.dirname, 'harness', 'matte-models', name);
        const doubled = path.join(import.meta.dirname, 'harness', 'enlarge-models', 'doubled.ts');
        const encoded = async () => ({ bytes: await sharp(picture({ at: crease, as: SHADED }).rgb, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), mimeType: 'image/png' });
        const alphaOf = async (soft: SoftCutout, x: number, y: number) => {
            const { data, info } = await sharp((await soft.removeBackground(await encoded())).bytes).raw().toBuffer({ resolveWithObject: true });
            return [info.width, data[(y * info.width + x) * 4 + 3]];
        };

        it('is asked where its file is there, for a picture as drawn and for one enlarged first', async () => {
            expect(await alphaOf(new SoftCutout(undefined, model('middle.ts')), 60, 59)).toEqual([W, 255]);
            expect(await alphaOf(new SoftCutout(doubled, model('middle.ts')), 120, 118)).toEqual([W * 2, 255]);
        });

        it('without its file the cut-out is the one the colour alone gives', async () => {
            const missing = await new SoftCutout(undefined, model('missing.ts')).removeBackground(await encoded());

            expect(missing.bytes.equals((await new SoftCutout().removeBackground(await encoded())).bytes)).toBe(true);
            expect(await alphaOf(new SoftCutout(undefined, model('missing.ts')), 60, 59)).toEqual([W, 0]);
        });

        describe('that goes wrong', () => {
            let folder: string;
            beforeEach(async () => (folder = await mkdtemp(path.join(tmpdir(), 'matte-'))));
            afterEach(async () => {
                vi.restoreAllMocks();
                vi.unstubAllEnvs();
                await rm(folder, { recursive: true, force: true });
            });

            it('a broken model file leaves the cut-out to the colour alone, with a warning', async () => {
                const broken = path.join(folder, 'broken.onnx');
                await writeFile(broken, 'half a download');
                const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

                const cut = await new SoftCutout(undefined, broken).removeBackground(await encoded());

                expect(warned).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('made by colour alone'));
                expect(cut.bytes.equals((await new SoftCutout().removeBackground(await encoded())).bytes)).toBe(true);
                expect(warned).toHaveBeenCalledTimes(1);
            });

            it('a process that would never end by itself is gone after its answer, and the next picture is cut', async () => {
                const note = path.join(folder, 'pid');
                vi.stubEnv('LINGERS_AT', note);
                const soft = new SoftCutout(undefined, model('lingers.ts'));
                const ids: number[] = [];

                for (let picture = 0; picture < 2; picture++) {
                    expect(await alphaOf(soft, 60, 59)).toEqual([W, 255]);
                    ids.push(Number(await readFile(note, 'utf8')));
                }

                const alive = () => ids.filter((id) => running(id));
                try {
                    await vi.waitFor(() => expect(alive()).toEqual([]), { timeout: 5000, interval: 50 });
                } finally {
                    for (const id of alive()) process.kill(id, 'SIGKILL');
                }
                expect(new Set(ids).size).toBe(2);
            });
        });
    });
});

function running(id: number): boolean {
    try {
        process.kill(id, 0);
        return true;
    } catch {
        return false;
    }
}
