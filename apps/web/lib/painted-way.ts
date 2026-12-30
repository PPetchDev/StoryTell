// The way out at first look (Nao's review of 2026-12-30): where the way to a door leaves the screen, and where its label can
// stand without lying on anything. Numbers only, in px of the page: no React and no drawing.

export interface Point {
    x: number;
    y: number;
}
export interface Box {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

const inside = ({ x, y }: Point, box: Box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
/** So finely a way is looked along. */
const STEP = 4;

/** The last point of a way, from its start, that is still in sight; `leaves` when it goes on out of sight from there. */
export function leavesAt(way: readonly Point[], sight: Box): Point & { leaves: boolean } {
    let last = way[0];
    for (const [i, to] of way.entries()) {
        const from = way[Math.max(0, i - 1)];
        const parts = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / STEP));
        for (let k = 1; k <= parts; k++) {
            const point = { x: from.x + ((to.x - from.x) * k) / parts, y: from.y + ((to.y - from.y) * k) / parts };
            if (!inside(point, sight)) return { ...last, leaves: true };
            last = point;
        }
    }
    return { ...last, leaves: false };
}

/** The left top corner nearest to `wanted` where something of this size lies within `area` and `air` away from everything in `others`; null when there is none. */
export function clearSpot(wanted: Point, size: { width: number; height: number }, area: Box, others: readonly Box[], air: number): Point | null {
    const [right, bottom] = [area.right - size.width, area.bottom - size.height];
    const clamp = (value: number, to: number, from: number) => Math.max(from, Math.min(to, value));
    // The nearest free corner is the wanted one, or lies against the side of something on one axis or both.
    const across = [clamp(wanted.x, right, area.left), ...others.flatMap((one) => [one.left - air - size.width, one.right + air])];
    const down = [clamp(wanted.y, bottom, area.top), ...others.flatMap((one) => [one.top - air - size.height, one.bottom + air])];
    let best: Point | null = null;
    let least = Infinity;
    for (const x of across) {
        for (const y of down) {
            if (x < area.left || x > right || y < area.top || y > bottom) continue;
            if (others.some((one) => x < one.right + air && x + size.width > one.left - air && y < one.bottom + air && y + size.height > one.top - air)) continue;
            const far = Math.hypot(x - wanted.x, y - wanted.y);
            if (far < least) [best, least] = [{ x, y }, far];
        }
    }
    return best;
}
