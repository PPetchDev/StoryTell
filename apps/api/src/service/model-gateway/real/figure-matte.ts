import { availableParallelism } from 'node:os';
import { pathToFileURL } from 'node:url';

import sharp from 'sharp';

import type { Picture } from './soft-key.ts';

/**
 * Where the figure is, as the matting model of the app's own background remover sees it (own-cutout.ts),
 * for the soft cut-out to check its holes against (figure-fill.ts). soft-cutout-job.ts runs it, in a
 * process of its own, so this file holds only syntax Node runs as it is.
 */

/** The model reads a square of this side. */
export const MATTE_SIDE = 1024;
/** What the model was trained to have taken from each colour channel, after scaling to 0..1. */
export const MATTE_MEAN = [0.485, 0.456, 0.406];

/** The model as it is asked: a square of colours in (planes of red, green, blue), how much of each pixel is figure out. */
export type MatteModel = (input: Float32Array, side: number) => Promise<Float32Array>;

/**
 * One answer of the model in the file at `modelPath`, and its memory given back: an enlargement, with a
 * model of its own, comes after it. A file that is not `.onnx` is a module whose default export is the
 * model, which is how a test stands in for it.
 */
async function ask(modelPath: string, input: Float32Array): Promise<Float32Array> {
    if (!modelPath.endsWith('.onnx')) return ((await import(pathToFileURL(modelPath).href)) as { default: MatteModel }).default(input, MATTE_SIDE);
    const ort = await import('onnxruntime-node');
    // One core is left for the app.
    const inference = await ort.InferenceSession.create(modelPath, { intraOpNumThreads: Math.max(1, availableParallelism() - 1) });
    try {
        const answer = await inference.run({ [inference.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, MATTE_SIDE, MATTE_SIDE]) });
        // Copied: the answer's own memory goes with the model.
        return Float32Array.from(answer[inference.outputNames[0]].data as Float32Array);
    } finally {
        await inference.release();
    }
}

/**
 * How much of each pixel is figure, 0 to 255, one byte a pixel, at `size` times the picture's own size.
 * The picture is laid in the middle of the model's square with its shape kept.
 */
export async function figureMatte({ rgb, width, height }: Picture, modelPath: string, size = 1): Promise<Buffer> {
    const share = MATTE_SIDE / Math.max(width, height);
    const wide = Math.max(1, Math.round(width * share));
    const tall = Math.max(1, Math.round(height * share));
    const left = (MATTE_SIDE - wide) >> 1;
    const top = (MATTE_SIDE - tall) >> 1;
    const small = await sharp(rgb, { raw: { width, height, channels: 3 } }).resize(wide, tall, { fit: 'fill' }).raw().toBuffer();

    const plane = MATTE_SIDE * MATTE_SIDE;
    const input = new Float32Array(3 * plane);
    for (let channel = 0; channel < 3; channel++) {
        input.fill(-MATTE_MEAN[channel], channel * plane, (channel + 1) * plane);
        for (let y = 0; y < tall; y++) {
            for (let x = 0; x < wide; x++) input[channel * plane + (top + y) * MATTE_SIDE + left + x] = small[(y * wide + x) * 3 + channel] / 255 - MATTE_MEAN[channel];
        }
    }
    const answer = await ask(modelPath, input);
    if (answer.length !== plane) throw new Error(`The matting model answered ${answer.length} values, not ${plane}.`);

    const seen = Buffer.alloc(wide * tall);
    for (let y = 0; y < tall; y++) {
        for (let x = 0; x < wide; x++) seen[y * wide + x] = Math.max(0, Math.min(255, Math.round(answer[(top + y) * MATTE_SIDE + left + x] * 255)));
    }
    const sized = await sharp(seen, { raw: { width: wide, height: tall, channels: 1 } })
        .resize(width * size, height * size, { fit: 'fill', kernel: 'cubic' })
        .raw()
        .toBuffer({ resolveWithObject: true });
    // A one-channel picture can come back with three.
    if (sized.info.channels === (1 as number)) return sized.data;
    const matte = Buffer.alloc(width * size * height * size);
    for (let pixel = 0; pixel < matte.length; pixel++) matte[pixel] = sized.data[pixel * sized.info.channels];
    return matte;
}
