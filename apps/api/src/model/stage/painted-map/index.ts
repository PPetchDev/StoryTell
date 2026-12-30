import type { PaintedMap } from './painted-map.js';
import { SILVER_FOX_1 } from './silver-fox-1.js';

/** Every painted World Map there is. A changed painting is a new file with a new key. */
const PAINTED_MAPS: ReadonlyMap<string, PaintedMap> = new Map([SILVER_FOX_1].map((map) => [map.key, map]));

export const PAINTED_MAP_KEYS: readonly string[] = [...PAINTED_MAPS.keys()];

/** The painted World Map with that key; null for a key not on the list, and for none. */
export function paintedMapOf(key: string | null): PaintedMap | null {
    return key === null ? null : (PAINTED_MAPS.get(key) ?? null);
}
