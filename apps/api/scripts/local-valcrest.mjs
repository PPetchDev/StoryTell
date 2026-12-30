/**
 * Sets up the painted Room Valcrest on local data (.scratch/painted-rooms/spec.md), with no AI call:
 * its Places, its key, and a Chat whose story is there, with some doors open.
 *
 *   node apps/api/scripts/local-valcrest.mjs [--indoors] [--time night] [--open cathedral,guild] [--key valcrest-2] [--story <id> --chat <id>]
 *
 * Needs `npm run dev` running. Without --story it makes a new Story; with --story and --chat it uses
 * that Chat, so run it again with another --time to see another light. --open lists the doors whose
 * Places the Chat has been at (cathedral, guild, north-street, east-road, or none); a door once open
 * stays open. --time is dawn, morning, noon, afternoon, evening, night or none. --key is the layout of
 * the town; left out, a Place keeps the one it has, and a new one gets valcrest-2.
 * --indoors joins the other painted Rooms to it: the Cathedral, and Brambleford with the Tea House behind
 * its door. The other neighbours of the village are grid Rooms; each without a layout gets a door back to it.
 * All are open. A Room somebody laid out on the grid stays as it is.
 *
 * Where a Chat is comes from play, so this writes it into the database itself. It therefore runs only
 * against a local dev or test database, and only when --api answers from that same database.
 */
import { parseArgs } from 'node:util';
import pg from 'pg';

const PLACE = 'Valcrest';
const DEFAULT_KEY = 'valcrest-2';
/** The painted Rooms indoors, by the Place each is. */
const INDOORS = { 'The Cathedral of Saint Lumen': 'cathedral-1', 'Brambleford Tea House': 'brambleford-tea-house-1' };
const VILLAGE = 'Brambleford';
const VILLAGE_KEY = 'brambleford-2';
const TIMES = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night'];

const { values } = parseArgs({
    options: {
        story: { type: 'string' },
        chat: { type: 'string' },
        time: { type: 'string', default: 'none' },
        open: { type: 'string', default: 'cathedral,guild' },
        key: { type: 'string' },
        indoors: { type: 'boolean', default: false },
        api: { type: 'string', default: 'http://127.0.0.1:4001/api' },
        web: { type: 'string', default: 'http://localhost:3001' },
        database: { type: 'string', default: 'postgres://postgres:postgres@127.0.0.1:54321/storytell_dev' },
    },
});

function stop(message) {
    console.error(message);
    process.exit(2);
}

const local = (url) => ['127.0.0.1', 'localhost'].includes(new URL(url).hostname);
if (!local(values.api) || !local(values.database) || !/^\/(storytell_dev|storytell_e2e|test_\w+)$/.test(new URL(values.database).pathname)) stop('Only a local dev or test database, please.');
if (values.time !== 'none' && !TIMES.includes(values.time)) stop(`--time is one of ${TIMES.join(', ')} or none.`);
if ((values.story === undefined) !== (values.chat === undefined)) stop('Give --story and --chat together, or neither.');

const headers = { 'content-type': 'application/json', ...(process.env.OWNER_API_KEY ? { authorization: `Bearer ${process.env.OWNER_API_KEY}` } : {}) };
async function call(method, path, body) {
    const response = await fetch(`${values.api}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 300)}`);
    return text === '' ? null : JSON.parse(text);
}

const db = new pg.Client({ connectionString: values.database });
await db.connect();
try {
    // Nothing is written before the API and the database are known to be the same app's.
    const painted = await call('GET', `/painted-rooms/${values.key ?? DEFAULT_KEY}`);
    const { stories: listed } = await call('GET', '/stories');
    const titles = new Map((await db.query('SELECT "id", "title" FROM "story"')).rows.map((row) => [row.id, row.title]));
    if (listed.some((story) => titles.get(story.id) !== story.title) || (listed.length === 0 && titles.size > 0)) stop('--api and --database are not the same app. Nothing was changed.');

    const doors = values.open === 'none' ? [] : values.open.split(',').map((key) => painted.doors.find((door) => door.key === key.trim()) ?? stop(`No door "${key}". The doors: ${painted.doors.map((door) => door.key).join(', ')}.`));

    let storyId = Number(values.story);
    let chatId = Number(values.chat);
    if (values.story === undefined) {
        storyId = (await call('POST', '/stories', { title: 'Valcrest (local)' })).id;
        await call('PATCH', `/stories/${storyId}`, { setting: 'A kingdom of white-stone towns.', opening: 'The square is busy.\n\n@Nara: There you are.' });
        await call('PATCH', `/stories/${storyId}/role`, { name: 'Rin', description: 'A traveller.' });
        await call('POST', `/stories/${storyId}/characters`, { name: 'Nara', appearance: 'Tall, dark hair.', personality: 'Warm.', voice: 'Low.' });
    }

    let { places } = await call('GET', `/stories/${storyId}/places`);
    const named = (name) => places.find((place) => place.name.toLowerCase() === name.toLowerCase());
    const inside = values.indoors ? Object.keys(INDOORS) : [];
    const around = values.indoors ? (await call('GET', `/painted-rooms/${VILLAGE_KEY}`)).doors.map((door) => door.place) : [];
    const onGrid = around.filter((name) => name !== PLACE && !inside.includes(name));
    for (const name of new Set([PLACE, ...painted.doors.map((door) => door.place), ...inside, ...around])) {
        if (!named(name)) ({ places } = await call('POST', `/stories/${storyId}/places`, { name }));
    }
    const square = `/stories/${storyId}/places/${named(PLACE).id}`;
    const key = values.key ?? (await call('GET', `${square}/room`)).paintedRoom ?? DEFAULT_KEY;
    await call('PUT', `${square}/painted-room`, { key });
    for (const name of inside) await call('PUT', `/stories/${storyId}/places/${named(name).id}/painted-room`, { key: INDOORS[name] });
    if (values.indoors) {
        const village = `/stories/${storyId}/places/${named(VILLAGE).id}`;
        const { room } = await call('GET', `${village}/room`);
        // What this script gave the village while it was a grid Room: no pieces, a door to the Tea House and one to Valcrest.
        const stopgap = room?.pieces.length === 0 && room.doors.map((door) => `${door.col},${door.row} ${door.toPlaceId}`).join() === `6,0 ${named('Brambleford Tea House').id},6,17 ${named(PLACE).id}`;
        if (stopgap) await call('PUT', `${village}/room`, { room: null });
        if (!room || stopgap) await call('PUT', `${village}/painted-room`, { key: VILLAGE_KEY });
        for (const name of onGrid) {
            const place = `/stories/${storyId}/places/${named(name).id}/room`;
            const now = await call('GET', place);
            if (!now.room && !now.paintedRoom) await call('PUT', place, { room: { pieces: [], doors: [{ col: 6, row: 17, w: 2, h: 1, toPlaceId: named(VILLAGE).id }] } });
        }
    }
    if (values.chat === undefined) chatId = (await call('POST', `/stories/${storyId}/chats`)).id;
    await call('GET', `/stories/${storyId}/chats/${chatId}`);

    // What a Judge's answer would have written: the Place on the newest Message, the visits, the Time of day.
    await db.query('BEGIN');
    await db.query(
        `INSERT INTO "detail_change" ("chat_id", "kind", "value", "message_id") VALUES ($1, 'place', $2, (SELECT max("id") FROM "message" WHERE "chat_id" = $1))`,
        [chatId, named(PLACE).name],
    );
    const visited = new Set([PLACE, ...doors.map((door) => door.place), ...(values.indoors ? [...inside, VILLAGE, ...onGrid] : [])]);
    for (const name of visited) {
        await db.query('INSERT INTO "chat_visited_place" ("chat_id", "place_id") VALUES ($1, $2) ON CONFLICT DO NOTHING', [chatId, named(name).id]);
    }
    await db.query('UPDATE "chat" SET "time_of_day" = $2 WHERE "id" = $1', [chatId, values.time === 'none' ? null : values.time]);
    await db.query('COMMIT');

    const room = await call('GET', `/stories/${storyId}/chats/${chatId}/rooms/${named(PLACE).id}`);
    console.log(JSON.stringify(room, null, 2));
    const page = (name) => `${values.web}/stories/${storyId}/chats/${chatId}/map/room/${named(name).id}`;
    console.log(`\nStory ${storyId}, Chat ${chatId}: ${page(PLACE)}`);
    for (const name of values.indoors ? [...inside, VILLAGE, ...onGrid] : []) console.log(`${name}: ${page(name)}`);
    console.log(`Another light: node apps/api/scripts/local-valcrest.mjs --story ${storyId} --chat ${chatId} --time night`);
} finally {
    await db.end();
}
