/**
 * Sets up the painted Room Valcrest on local data (.scratch/painted-rooms/spec.md), with no AI call:
 * its Places, its key, and a Chat whose story is there, with some doors open.
 *
 *   node apps/api/scripts/local-valcrest.mjs [--time night] [--open cathedral,guild] [--key valcrest-2] [--story <id> --chat <id>]
 *
 * Needs `npm run dev` running. Without --story it makes a new Story; with --story and --chat it uses
 * that Chat, so run it again with another --time to see another light. --open lists the doors whose
 * Places the Chat has been at (cathedral, guild, north-street, east-road, or none); a door once open
 * stays open. --time is dawn, morning, noon, afternoon, evening, night or none. --key is the layout of
 * the town; left out, a Place keeps the one it has, and a new one gets valcrest-2.
 *
 * Where a Chat is comes from play, so this writes it into the database itself. It therefore runs only
 * against a local dev or test database, and only when --api answers from that same database.
 */
import { parseArgs } from 'node:util';
import pg from 'pg';

const PLACE = 'Valcrest';
const DEFAULT_KEY = 'valcrest-2';
const TIMES = ['dawn', 'morning', 'noon', 'afternoon', 'evening', 'night'];

const { values } = parseArgs({
    options: {
        story: { type: 'string' },
        chat: { type: 'string' },
        time: { type: 'string', default: 'none' },
        open: { type: 'string', default: 'cathedral,guild' },
        key: { type: 'string' },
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
    for (const name of [PLACE, ...painted.doors.map((door) => door.place)]) {
        if (!named(name)) ({ places } = await call('POST', `/stories/${storyId}/places`, { name }));
    }
    const square = `/stories/${storyId}/places/${named(PLACE).id}`;
    const key = values.key ?? (await call('GET', `${square}/room`)).paintedRoom ?? DEFAULT_KEY;
    await call('PUT', `${square}/painted-room`, { key });
    if (values.chat === undefined) chatId = (await call('POST', `/stories/${storyId}/chats`)).id;
    await call('GET', `/stories/${storyId}/chats/${chatId}`);

    // What a Judge's answer would have written: the Place on the newest Message, the visits, the Time of day.
    await db.query('BEGIN');
    await db.query(
        `INSERT INTO "detail_change" ("chat_id", "kind", "value", "message_id") VALUES ($1, 'place', $2, (SELECT max("id") FROM "message" WHERE "chat_id" = $1))`,
        [chatId, named(PLACE).name],
    );
    for (const name of [PLACE, ...doors.map((door) => door.place)]) {
        await db.query('INSERT INTO "chat_visited_place" ("chat_id", "place_id") VALUES ($1, $2) ON CONFLICT DO NOTHING', [chatId, named(name).id]);
    }
    await db.query('UPDATE "chat" SET "time_of_day" = $2 WHERE "id" = $1', [chatId, values.time === 'none' ? null : values.time]);
    await db.query('COMMIT');

    const room = await call('GET', `/stories/${storyId}/chats/${chatId}/rooms/${named(PLACE).id}`);
    console.log(JSON.stringify(room, null, 2));
    console.log(`\nStory ${storyId}, Chat ${chatId}: ${values.web}/stories/${storyId}/chats/${chatId}/map/room/${named(PLACE).id}`);
    console.log(`Another light: node apps/api/scripts/local-valcrest.mjs --story ${storyId} --chat ${chatId} --time night`);
} finally {
    await db.end();
}
