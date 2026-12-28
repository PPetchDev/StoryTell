import { writeFileSync } from 'node:fs';

import middle from './middle.ts';

/**
 * A stand-in for the matting model whose process never ends by itself: it holds its own exit for good, as
 * the real model's sometimes does on a busy computer. It leaves the process's id in the file LINGERS_AT names.
 */
export default async function lingers(input: Float32Array, side: number): Promise<Float32Array> {
    writeFileSync(process.env.LINGERS_AT!, String(process.pid));
    process.on('exit', () => {
        for (;;);
    });
    return middle(input, side);
}
