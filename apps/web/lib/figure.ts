/** A small copy is enough to see how wide someone stands. */
const [WIDTH, HEIGHT] = [32, 48];
/** The part of a picture where the head and what is beside it are. */
const UPPER = 0.4;
/** From this share of the picture's width: wings, among the cast of today, and nobody's hat or hair. */
const WIDE = 0.9;
/** Less than this is the soft edge of a Cut-out. */
const SEEN = 32;

/** Whether what is drawn reaches over most of the width in the upper part. `pixels` are RGBA, row by row. */
export function reachesWide(pixels: ArrayLike<number>, width: number, height: number): boolean {
    let [left, right] = [width, -1];
    for (let y = 0; y < Math.round(height * UPPER); y++) {
        for (let x = 0; x < width; x++) {
            if (pixels[(y * width + x) * 4 + 3] < SEEN) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
        }
    }
    return right >= left && (right - left + 1) / width >= WIDE;
}

/** Whether a loaded Cut-out is a wide figure; false where it cannot be looked at. */
export function isWideFigure(image: HTMLImageElement): boolean {
    try {
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [WIDTH, HEIGHT];
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(image, 0, 0, WIDTH, HEIGHT);
        return reachesWide(context.getImageData(0, 0, WIDTH, HEIGHT).data, WIDTH, HEIGHT);
    } catch {
        return false;
    }
}
