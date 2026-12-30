import { BRAMBLEFORD_2 } from './brambleford-2.js';
import { BRAMBLEFORD_TEA_HOUSE_1 } from './brambleford-tea-house-1.js';
import { CATHEDRAL_1 } from './cathedral-1.js';
import { paintedRoom } from './painted-room.js';
import type { PaintedRoom } from './painted-room.js';
import { VALCREST_2 } from './valcrest-2.js';

/** Every painted Room there is. A changed picture or layout is a new file with a new key. */
const PAINTED_ROOMS: ReadonlyMap<string, PaintedRoom> = new Map([VALCREST_2, CATHEDRAL_1, BRAMBLEFORD_TEA_HOUSE_1, BRAMBLEFORD_2].map((data) => [data.key, paintedRoom(data)]));

export const PAINTED_ROOM_KEYS: readonly string[] = [...PAINTED_ROOMS.keys()];

/** The painted Room with that key; null for a key not on the list, and for none. */
export function paintedRoomOf(key: string | null): PaintedRoom | null {
    return key === null ? null : (PAINTED_ROOMS.get(key) ?? null);
}
