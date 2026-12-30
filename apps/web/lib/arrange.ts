import { Place, PlaceFloor } from './places';

// Arrange the Map (brief 2026-12-10-story-map-step-2a): where a Place sits on the Map, and its Floor.

export const FLOORS: readonly PlaceFloor[] = ['wood', 'stone', 'grass', 'rug'];
export const FLOOR_LABEL: Record<PlaceFloor, string> = { wood: 'Wood', stone: 'Stone', grass: 'Grass', rug: 'Rug' };

/** A dragged dot lands on every second unit, so dots line up. */
export const DRAG_SNAP = 2;
/** The dot is 44px; its centre stays 22px inside the canvas, so the whole dot shows. */
export const DOT = 44;

export const clampUnit = (value: number) => Math.min(100, Math.max(0, Math.round(value)));
export const snapUnit = (value: number, step = DRAG_SNAP) => clampUnit(Math.round(value / step) * step);

export interface Spot {
    x: number;
    y: number;
}

export const isPlaced = (place: Place): place is Place & Spot => place.x !== null && place.y !== null;

/** "5 of 12 Places are on the World Map." and its two ends. */
export function onMapLine(placed: number, total: number): string {
    if (total === 1) return placed === 1 ? 'The Place is on the World Map.' : 'The Place is not on the World Map.';
    if (placed === 0) return `None of the ${total} Places are on the World Map.`;
    if (placed === total) return `All ${total} Places are on the World Map.`;
    return `${placed} of ${total} Places are on the World Map.`;
}

/** On the 480 x 600 canvas two 44px dots touch closer than 10 units across or 8 down. */
export const CLOSE_ACROSS = 10;
export const CLOSE_DOWN = 8;

/** The placed Place nearest to `spot` that sits too close to it (not `self`), if any. */
export function closeTo(spot: Spot, places: readonly Place[], self: number): Place | null {
    let best: Place | null = null;
    let bestDistance = Infinity;
    for (const other of places) {
        if (other.id === self || !isPlaced(other)) continue;
        const across = Math.abs(other.x - spot.x);
        const down = Math.abs(other.y - spot.y);
        if (across >= CLOSE_ACROSS || down >= CLOSE_DOWN) continue;
        const distance = across * across + down * down;
        if (distance < bestDistance) {
            best = other;
            bestDistance = distance;
        }
    }
    return best;
}

/** The empty spot nearest the middle, even units: where "Put on the Map" puts a Place. */
export function nearestEmptySpot(places: readonly Place[], self: number): Spot {
    let best: Spot = { x: 50, y: 50 };
    let bestDistance = Infinity;
    for (let y = 0; y <= 100; y += 2) {
        for (let x = 0; x <= 100; x += 2) {
            const distance = (x - 50) ** 2 + (y - 50) ** 2;
            if (distance >= bestDistance) continue;
            if (closeTo({ x, y }, places, self)) continue;
            best = { x, y };
            bestDistance = distance;
        }
    }
    return best;
}

/** A whole number from 0 to 100 typed in a field; null when it is anything else. */
export function parseUnit(text: string): number | null {
    const trimmed = text.trim();
    if (!/^\d{1,3}$/.test(trimmed)) return null;
    const value = Number(trimmed);
    return value <= 100 ? value : null;
}

/** The first 14 characters of a Place's name, then "…". */
export const chipName = (name: string) => (name.length > 14 ? `${name.slice(0, 14).trimEnd()}…` : name);

/** Where a dot's centre sits on a canvas: its spot, kept 22px inside so the whole 44px dot shows. */
export const edgeStyle = (x: number, y: number) => ({
    left: `clamp(${DOT / 2}px, ${x}%, calc(100% - ${DOT / 2}px))`,
    top: `clamp(${DOT / 2}px, ${y}%, calc(100% - ${DOT / 2}px))`,
});
