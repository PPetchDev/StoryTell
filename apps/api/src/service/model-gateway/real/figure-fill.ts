import type { Picture } from './soft-key.ts';

/**
 * Fills the holes a colour key leaves in the figure (.scratch/soft-cutout/spec.md, "A second opinion").
 * Shaded skin or cloth can have the background's very colour, and the key then clears it wherever it
 * is. A matting model tells the figure by its drawing, not its colour: where it is sure, well inside its
 * own outline, the cut-out is filled from the picture. The outline itself stays as the key cut it, which
 * is finer than the model's. The distances and areas were measured on 230 pictures at 832 pixels wide.
 */

/** The model is sure a pixel is figure from here up, of 255. */
const SURE_FIGURE = 235;
/** How far inside the model's sure area a pixel must lie. Nearer its rim, the key decides. */
const INSIDE = 2.5;
/** As good as fully there already: nothing to fill. */
const THERE = 250;

/** A small hole closed in by the figure is filled where the model only leans to figure: a stone in a crown. */
const HOLE_BELOW = 200;
const HOLE_AREA = 900;
const HOLE_LEAN = 130;
const HOLE_LEAST = 100;
/** But not a hole of the background's colour nearly throughout, larger than this: a gap. */
const GAP_FLAT = 6;
const GAP_FLAT_SHARE = 0.85;
const GAP_AREA = 60;

/** Nor one with a wide middle near the background's colour, where the model only half sees figure: a gap in hair. */
const HOLE_GAP = { reach: 20, wide: 2.2, area: 30, share: 0.6, meanBelow: 200 };

/**
 * A hole shut in by the figure whose middle is not near the background's colour at all is figure, whatever
 * the model says: a blue stone, pale cloth. What is seen through a gap is the background, a little off.
 */
const FAR_HOLE = { from: 25, wide: 1, area: 8, share: 0.6, rim: 1.5, rimFrom: 14 };

/**
 * What is a real gap and stays open even where the model is sure of figure: it paints over gaps between
 * curls. A gap is a patch within `reach` of the background's colour that ends at a drawn line or another
 * colour all round: over `share` of its rim, something `drawn` or further from the background's colour
 * lies within `beside` pixels. Shaded cloth, fur and skin fade out of the background's colour instead.
 */
const GAP = { reach: 18, area: 5, drawn: 50, beside: 4, share: 0.88 };
/** Where the model's mean over a patch is no less than this, it has no doubt, and only a patch wider than twice `wide` is a gap: the edging of a sash is drawn round too. */
const NO_DOUBT = { from: 254.7, wide: 4.5 };
/** Skin, pale cloth and gold are yellower than the background. A patch as much yellower as this is a gap only where the model doubts it. */
const YELLOW = { from: 14, unlessBelow: 244 };
/** A gap keeps this much of what lies round it as cut, as far as the colour is near the background's. */
const PATCH_RIM = 3;
const PATCH_RIM_REACH = 60;
/** A pixel at the rim of the sure area is blended in only this far from the background's colour. */
const BLEND_REACH = 14;

/** `cut`, the key's answer (four bytes a pixel), is filled in place. `matte`: how much each pixel is figure, one byte a pixel. */
export function fillFigure(cut: Buffer, { rgb, width, height }: Picture, background: number[], matte: Buffer, measuredWidth: number): void {
    const count = width * height;
    const scale = Math.max(1, width / measuredWidth);
    const area = scale * scale;
    const steps = (distance: number) => Math.max(1, Math.round(distance * scale));
    const queue = new Int32Array(count);
    const off = new Uint8Array(count);
    for (let pixel = 0; pixel < count; pixel++) {
        off[pixel] = Math.max(Math.abs(rgb[pixel * 3] - background[0]), Math.abs(rgb[pixel * 3 + 1] - background[1]), Math.abs(rgb[pixel * 3 + 2] - background[2]));
    }
    const mask = (test: (pixel: number) => boolean) => {
        const out = new Uint8Array(count);
        for (let pixel = 0; pixel < count; pixel++) if (test(pixel)) out[pixel] = 1;
        return out;
    };

    /** The pixels within `reach` steps of one that is `value` in `of`. The picture's border is no edge. */
    const near = (of: Uint8Array, value: 0 | 1, reach: number) => {
        const far = reach + 1;
        const steps = new Uint8Array(count);
        for (let pixel = 0; pixel < count; pixel++) {
            let least = of[pixel] === value ? 0 : far;
            if (least && pixel % width > 0) least = Math.min(least, steps[pixel - 1] + 1);
            if (least && pixel >= width) least = Math.min(least, steps[pixel - width] + 1);
            steps[pixel] = least;
        }
        for (let pixel = count - 1; pixel >= 0; pixel--) {
            let least = steps[pixel];
            if (least && pixel % width < width - 1) least = Math.min(least, steps[pixel + 1] + 1);
            if (least && pixel < count - width) least = Math.min(least, steps[pixel + width] + 1);
            steps[pixel] = least;
        }
        for (let pixel = 0; pixel < count; pixel++) steps[pixel] = steps[pixel] <= reach ? 1 : 0;
        return steps;
    };
    const shrunk = (of: Uint8Array, reach: number) => {
        const lost = near(of, 0, reach);
        return mask((pixel) => !lost[pixel]);
    };
    /** Walks every joined piece of `of`: `queue` holds the piece's pixels, `size` of them. */
    const eachPiece = (of: Uint8Array, judge: (size: number, atBorder: boolean) => void) => {
        const walked = new Uint8Array(count);
        for (let start = 0; start < count; start++) {
            if (!of[start] || walked[start]) continue;
            let head = 0;
            let tail = 0;
            let atBorder = false;
            const reachTo = (pixel: number) => {
                if (!of[pixel] || walked[pixel]) return;
                walked[pixel] = 1;
                queue[tail++] = pixel;
            };
            reachTo(start);
            while (head < tail) {
                const pixel = queue[head++];
                const x = pixel % width;
                if (x === 0 || x === width - 1 || pixel < width || pixel >= count - width) atBorder = true;
                if (x > 0) reachTo(pixel - 1);
                if (x < width - 1) reachTo(pixel + 1);
                if (pixel >= width) reachTo(pixel - width);
                if (pixel < count - width) reachTo(pixel + width);
            }
            judge(tail, atBorder);
        }
    };

    const alphaOf = (pixel: number) => cut[pixel * 4 + 3];
    const sure = shrunk(mask((pixel) => matte[pixel] >= SURE_FIGURE), steps(INSIDE));
    const fill = mask((pixel) => sure[pixel] === 1 && alphaOf(pixel) < THERE);

    const closedIn = new Uint8Array(count);
    const middle = shrunk(mask((pixel) => alphaOf(pixel) < HOLE_BELOW), steps(HOLE_GAP.wide));
    eachPiece(mask((pixel) => alphaOf(pixel) < HOLE_BELOW), (size, atBorder) => {
        if (atBorder || size >= HOLE_AREA * area) return;
        let lean = 0;
        let flat = 0;
        let inMiddle = 0;
        let nearby = 0;
        for (let index = 0; index < size; index++) {
            lean += matte[queue[index]];
            if (off[queue[index]] <= GAP_FLAT) flat++;
            if (!middle[queue[index]]) continue;
            inMiddle++;
            if (off[queue[index]] <= HOLE_GAP.reach) nearby++;
        }
        if (lean / size < HOLE_LEAN || (flat / size > GAP_FLAT_SHARE && size > GAP_AREA * area)) return;
        if (inMiddle && nearby / inMiddle > HOLE_GAP.share && size >= HOLE_GAP.area * area && lean / size < HOLE_GAP.meanBelow) return;
        for (let index = 0; index < size; index++) closedIn[queue[index]] = 1;
    });
    const aroundHoles = near(closedIn, 1, steps(1));
    for (let pixel = 0; pixel < count; pixel++) if (aroundHoles[pixel] && alphaOf(pixel) < THERE && matte[pixel] >= HOLE_LEAST) fill[pixel] = 1;

    const far = new Uint8Array(count);
    const cleared = mask((pixel) => alphaOf(pixel) < 128);
    const clearedMiddle = shrunk(cleared, steps(FAR_HOLE.wide));
    eachPiece(cleared, (size, atBorder) => {
        if (atBorder || size < FAR_HOLE.area * area) return;
        let inMiddle = 0;
        let away = 0;
        for (let index = 0; index < size; index++) {
            if (!clearedMiddle[queue[index]]) continue;
            inMiddle++;
            if (off[queue[index]] >= FAR_HOLE.from) away++;
        }
        if (!inMiddle || away / inMiddle < FAR_HOLE.share) return;
        for (let index = 0; index < size; index++) far[queue[index]] = 1;
    });
    const byFar = near(far, 1, steps(FAR_HOLE.rim));
    for (let pixel = 0; pixel < count; pixel++) {
        far[pixel] = byFar[pixel] && alphaOf(pixel) < THERE && off[pixel] > FAR_HOLE.rimFrom ? 1 : 0;
        if (far[pixel]) fill[pixel] = 1;
    }

    const backgroundYellow = (background[0] + background[1]) / 2 - background[2];
    const beside = Math.round(GAP.beside * scale);
    /** Whether something far from the background's colour lies close by. */
    const isDrawn = (pixel: number) => {
        const x = pixel % width;
        const y = (pixel / width) | 0;
        for (let down = Math.max(0, y - beside); down <= Math.min(height - 1, y + beside); down++) {
            for (let across = Math.max(0, x - beside); across <= Math.min(width - 1, x + beside); across++) if (off[down * width + across] >= GAP.drawn) return true;
        }
        return false;
    };
    /** At the rim of a patch beside the figure. Beside what is open anyway there is no line to look for. */
    const isRim = (pixel: number, patch: Uint8Array) => {
        const x = pixel % width;
        let figure = false;
        for (const next of [x > 0 ? pixel - 1 : pixel, x < width - 1 ? pixel + 1 : pixel, pixel >= width ? pixel - width : pixel, pixel < count - width ? pixel + width : pixel]) {
            if (patch[next]) continue;
            if (!fill[next] && alphaOf(next) < THERE) return false;
            figure = true;
        }
        return figure;
    };
    const nearColour = mask((pixel) => fill[pixel] === 1 && !far[pixel] && off[pixel] <= GAP.reach);
    const thick = near(shrunk(nearColour, steps(1)), 1, steps(1));
    const wide = shrunk(nearColour, steps(NO_DOUBT.wide));
    const gap = new Uint8Array(count);
    eachPiece(nearColour, (size) => {
        let sum = 0;
        let yellow = 0;
        let thicker = 0;
        let isWide = false;
        for (let index = 0; index < size; index++) {
            const pixel = queue[index];
            sum += matte[pixel];
            yellow += (rgb[pixel * 3] + rgb[pixel * 3 + 1]) / 2 - rgb[pixel * 3 + 2];
            if (thick[pixel]) thicker++;
            if (wide[pixel]) isWide = true;
        }
        const mean = sum / size;
        if (thicker < GAP.area * area || (mean >= NO_DOUBT.from && !isWide)) return;
        if (yellow / size - backgroundYellow > YELLOW.from && mean >= YELLOW.unlessBelow) return;
        let rim = 0;
        let drawn = 0;
        for (let index = 0; index < size; index++) {
            const pixel = queue[index];
            // Cut off by the picture's border, a patch has no line there.
            const cutOff = pixel % width === 0 || pixel % width === width - 1 || pixel < width || pixel >= count - width;
            if (!cutOff && !isRim(pixel, nearColour)) continue;
            rim++;
            if (!cutOff && isDrawn(pixel)) drawn++;
        }
        if (drawn >= rim * GAP.share) for (let index = 0; index < size; index++) gap[queue[index]] = 1;
    });
    // Outward from the gaps, a step at a time, only through what is near the background's colour.
    let head = 0;
    let tail = 0;
    for (let pixel = 0; pixel < count; pixel++) if (gap[pixel]) queue[tail++] = pixel;
    for (let step = steps(PATCH_RIM); step > 0; step--) {
        const end = tail;
        const reachTo = (pixel: number) => {
            if (gap[pixel] || !fill[pixel] || off[pixel] > PATCH_RIM_REACH) return;
            gap[pixel] = 1;
            queue[tail++] = pixel;
        };
        while (head < end) {
            const pixel = queue[head++];
            const x = pixel % width;
            if (x > 0) reachTo(pixel - 1);
            if (x < width - 1) reachTo(pixel + 1);
            if (pixel >= width) reachTo(pixel - width);
            if (pixel < count - width) reachTo(pixel + width);
        }
    }
    for (let pixel = 0; pixel < count; pixel++) if (gap[pixel] && !far[pixel]) fill[pixel] = 0;

    // A filled pixel is the picture's own; one beside it takes a share, so no step shows at the rim.
    const rim = near(sure, 1, 1);
    const spread = 0.6 * scale;
    const span = Math.ceil(spread * 3);
    const weights: number[] = [];
    for (let away = -span; away <= span; away++) weights.push(Math.exp(-(away * away) / (2 * spread * spread)));
    const whole = weights.reduce((sum, weight) => sum + weight, 0);
    const shareOf = (pixel: number) => {
        const x = pixel % width;
        const y = (pixel / width) | 0;
        let sum = 0;
        for (let down = -span; down <= span; down++) {
            if (y + down < 0 || y + down >= height) continue;
            for (let across = -span; across <= span; across++) {
                if (x + across < 0 || x + across >= width || !fill[pixel + down * width + across]) continue;
                sum += weights[down + span] * weights[across + span];
            }
        }
        return sum / (whole * whole);
    };
    const besideFill = near(fill, 1, span);
    for (let pixel = 0; pixel < count; pixel++) {
        if (!besideFill[pixel]) continue;
        const share = fill[pixel] ? 1 : rim[pixel] && off[pixel] > BLEND_REACH ? shareOf(pixel) : 0;
        const before = alphaOf(pixel) / 255;
        if (share <= before) continue;
        for (let channel = 0; channel < 3; channel++) {
            cut[pixel * 4 + channel] = Math.round((cut[pixel * 4 + channel] * before + rgb[pixel * 3 + channel] * (share - before)) / share);
        }
        cut[pixel * 4 + 3] = Math.round(share * 255);
    }
}
