/**
 * Imports the rooms of a Story's Places from the `# Rooms` section of its story.md (Map step 2b,
 * brief section 11 item 2), checked against its `# Map` section and the Story's Places.
 *
 *   OWNER_API_KEY=... node apps/api/scripts/import-rooms.ts --story <id> --file <story.md> [--api <url>] [--apply]
 *
 * Without --apply it only reads and checks: it prints each error as "Place, line N: message", or
 * the rooms it would save. With --apply and no errors it saves each room (PUT .../places/:id/room);
 * with any error it saves nothing. Places with no block keep their room. --api defaults to
 * http://127.0.0.1:4000/api. The key is read from the environment only and never printed.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { formatRoomsErrors, parseRoomsText } from '../src/model/stage/room-layout.ts';
import type { RoomsTextPlace } from '../src/model/stage/room-layout.ts';

const { values } = parseArgs({
    options: {
        story: { type: 'string' },
        file: { type: 'string' },
        api: { type: 'string', default: 'http://127.0.0.1:4000/api' },
        apply: { type: 'boolean', default: false },
    },
});

const storyId = Number(values.story);
if (!Number.isInteger(storyId) || storyId <= 0 || !values.file) {
    console.error('Usage: node apps/api/scripts/import-rooms.ts --story <id> --file <story.md> [--api <url>] [--apply]');
    process.exit(2);
}
const key = process.env.OWNER_API_KEY;
if (!key) {
    console.error('Set OWNER_API_KEY in the environment first.');
    process.exit(2);
}
const api = values.api!.replace(/\/+$/, '');
const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${api}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
}

const text = readFileSync(values.file, 'utf8');
const { places } = await call<{ places: RoomsTextPlace[] }>('GET', `/stories/${storyId}/places`);
const { rooms, errors } = parseRoomsText(
    text,
    places.map(({ id, name, x, y }) => ({ id, name, x, y })),
);

for (const { place, placeId, line } of rooms) {
    const { paintedRoom } = await call<{ paintedRoom?: string }>('GET', `/stories/${storyId}/places/${placeId}/room`);
    if (paintedRoom) errors.push({ place, line, message: `This Place has the painted Room "${paintedRoom}"; take that off first.` });
}

if (errors.length > 0) {
    console.error(formatRoomsErrors(errors));
    console.error(`\n${errors.length} error(s); nothing saved.`);
    process.exit(1);
}
for (const room of rooms) console.log(`${room.place} (Place ${room.placeId}): ${room.room.pieces.length} pieces, ${room.room.doors.length} doors`);
if (!values.apply) {
    console.log(`\n${rooms.length} room(s) read and checked. Dry run: add --apply to save them.`);
    process.exit(0);
}
for (const room of rooms) await call('PUT', `/stories/${storyId}/places/${room.placeId}/room`, { room: room.room });
console.log(`\nSaved ${rooms.length} room(s).`);
