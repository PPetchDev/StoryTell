import { BRAMBLEFORD_3 } from './brambleford-3.js';
import { BRAMBLEFORD_GREEN_1 } from './brambleford-green-1.js';
import { BRAMBLEFORD_GUILD_HALL_1 } from './brambleford-guild-hall-1.js';
import { BRAMBLEFORD_GUILD_HALL_4 } from './brambleford-guild-hall-4.js';
import { BRAMBLEFORD_TEA_HOUSE_1 } from './brambleford-tea-house-1.js';
import { CATHEDRAL_1 } from './cathedral-1.js';
import { HUSHWOOD_2 } from './hushwood-2.js';
import { LAKESIDE_COTTAGE_2 } from './lakeside-cottage-2.js';
import { MIRROR_LAKE_2 } from './mirror-lake-2.js';
import { paintedRoom } from './painted-room.js';
import type { PaintedRoom } from './painted-room.js';
import { THORNBURYS_STORE_2 } from './thornburys-store-2.js';
import { VALCREST_2 } from './valcrest-2.js';

const NOW = [VALCREST_2, CATHEDRAL_1, BRAMBLEFORD_TEA_HOUSE_1, BRAMBLEFORD_3, LAKESIDE_COTTAGE_2, HUSHWOOD_2, MIRROR_LAKE_2, BRAMBLEFORD_GREEN_1, BRAMBLEFORD_GUILD_HALL_4, THORNBURYS_STORE_2];

/**
 * Keys of before: the first Guild Hall, and those whose Room is the same in all but its pictures. A Place keeps its key until
 * it is given the new one, so they are served until no Place has one; the web keeps their pictures as long.
 */
const FORMER = [
    BRAMBLEFORD_GUILD_HALL_1,
    { ...BRAMBLEFORD_3, key: 'brambleford-2' },
    { ...LAKESIDE_COTTAGE_2, key: 'lakeside-cottage-1' },
    { ...HUSHWOOD_2, key: 'hushwood-1' },
    { ...MIRROR_LAKE_2, key: 'mirror-lake-1' },
];

/** Every painted Room there is. A changed picture or layout gets a new key. */
const PAINTED_ROOMS: ReadonlyMap<string, PaintedRoom> = new Map([...NOW, ...FORMER].map((data) => [data.key, paintedRoom(data)]));

export const PAINTED_ROOM_KEYS: readonly string[] = [...PAINTED_ROOMS.keys()];

/** The painted Room with that key; null for a key not on the list, and for none. */
export function paintedRoomOf(key: string | null): PaintedRoom | null {
    return key === null ? null : (PAINTED_ROOMS.get(key) ?? null);
}
