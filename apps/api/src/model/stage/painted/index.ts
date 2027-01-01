import { AURUM_EXCHANGE_2 } from './aurum-exchange-2.js';
import { AZURE_ORDER_1 } from './azure-order-1.js';
import { BRAMBLEFORD_4 } from './brambleford-4.js';
import { BRAMBLEFORD_GREEN_1 } from './brambleford-green-1.js';
import { BRAMBLEFORD_GUILD_HALL_1 } from './brambleford-guild-hall-1.js';
import { BRAMBLEFORD_GUILD_HALL_6 } from './brambleford-guild-hall-6.js';
import { BRAMBLEFORD_TEA_HOUSE_1 } from './brambleford-tea-house-1.js';
import { CATHEDRAL_1 } from './cathedral-1.js';
import { CROIX_TOWNHOUSE_1 } from './croix-townhouse-1.js';
import { HUSHWOOD_2 } from './hushwood-2.js';
import { LAKESIDE_COTTAGE_2 } from './lakeside-cottage-2.js';
import { MIRROR_LAKE_2 } from './mirror-lake-2.js';
import { MIRROR_LAKE_DEEP_1 } from './mirror-lake-deep-1.js';
import { OPAL_PALACE_3 } from './opal-palace-3.js';
import { paintedRoom, withSheets } from './painted-room.js';
import type { PaintedRoom, PaintedRoomData } from './painted-room.js';
import { PEOPLE } from './people.js';
import { ROYAL_ARCHIVES_2 } from './royal-archives-2.js';
import { THORNBURYS_STORE_2 } from './thornburys-store-2.js';
import { VALCREST_2 } from './valcrest-2.js';
import { VALCREST_4 } from './valcrest-4.js';
import { VALCREST_GUILD_HQ_4 } from './valcrest-guild-hq-4.js';

const NOW = [
    VALCREST_4,
    CATHEDRAL_1,
    BRAMBLEFORD_TEA_HOUSE_1,
    BRAMBLEFORD_4,
    LAKESIDE_COTTAGE_2,
    HUSHWOOD_2,
    MIRROR_LAKE_2,
    BRAMBLEFORD_GREEN_1,
    BRAMBLEFORD_GUILD_HALL_6,
    THORNBURYS_STORE_2,
    VALCREST_GUILD_HQ_4,
    AURUM_EXCHANGE_2,
    OPAL_PALACE_3,
    ROYAL_ARCHIVES_2,
    AZURE_ORDER_1,
    CROIX_TOWNHOUSE_1,
    MIRROR_LAKE_DEEP_1,
];

/** The Hall as its key of before can show it: that one's pictures have nobody who sits, so no seats, and nothing that speaks of who sits there. */
function withoutSitters(data: PaintedRoomData): PaintedRoomData {
    const { tables: _tables, sit: _sit, ...townspeople } = data.townspeople;
    const gone = ['feast', 'players'];
    return {
        ...data,
        uses: data.uses.filter(({ key }) => !gone.includes(key)),
        things: data.things.map(({ use, ...thing }) => (use === undefined || gone.includes(use) ? thing : { ...thing, use })),
        townspeople,
    };
}

/**
 * Keys of before: Valcrest without its four doors, the first Guild Hall, and those whose Room is the same in all but its pictures. A Place keeps its key until
 * it is given the new one, so they are served until no Place has one; the web keeps their pictures as long.
 */
const FORMER = [
    VALCREST_2,
    BRAMBLEFORD_GUILD_HALL_1,
    { ...VALCREST_4, key: 'valcrest-3' },
    { ...BRAMBLEFORD_4, key: 'brambleford-3' },
    { ...BRAMBLEFORD_GUILD_HALL_6, key: 'brambleford-guild-hall-5' },
    { ...VALCREST_GUILD_HQ_4, key: 'valcrest-guild-hq-3' },
    { ...AURUM_EXCHANGE_2, key: 'aurum-exchange-1' },
    { ...withoutSitters(BRAMBLEFORD_GUILD_HALL_6), key: 'brambleford-guild-hall-4' },
    { ...BRAMBLEFORD_4, key: 'brambleford-2' },
    { ...LAKESIDE_COTTAGE_2, key: 'lakeside-cottage-1' },
    { ...HUSHWOOD_2, key: 'hushwood-1' },
    { ...MIRROR_LAKE_2, key: 'mirror-lake-1' },
];

/** Every painted Room there is. A changed picture or layout gets a new key. */
const PAINTED_ROOMS: ReadonlyMap<string, PaintedRoom> = new Map([...NOW, ...FORMER].map((data) => [data.key, paintedRoom(withSheets(data, PEOPLE))]));

export const PAINTED_ROOM_KEYS: readonly string[] = [...PAINTED_ROOMS.keys()];

/** The painted Room with that key; null for a key not on the list, and for none. */
export function paintedRoomOf(key: string | null): PaintedRoom | null {
    return key === null ? null : (PAINTED_ROOMS.get(key) ?? null);
}
