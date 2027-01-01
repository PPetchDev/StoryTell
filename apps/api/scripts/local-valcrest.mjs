/**
 * Sets up the painted Room Valcrest on local data (.scratch/painted-rooms/spec.md), with no AI call:
 * its Places, its key, and a Chat whose story is there, with some doors open.
 *
 *   node apps/api/scripts/local-valcrest.mjs [--indoors] [--time night] [--open cathedral,guild] [--key valcrest-3] [--story <id> --chat <id>]
 *
 * Needs `npm run dev` running. Without --story it makes a new Story; with --story and --chat it uses
 * that Chat, so run it again with another --time to see another light. --open lists the doors whose
 * Places the Chat has been at (cathedral, guild, palace, exchange, townhouse, chapter-house, east-road, or none); a door once open
 * stays open. --time is dawn, morning, noon, afternoon, evening, night or none. --key is the layout of
 * the town; left out, a Place keeps the one it has, and a new one gets valcrest-3.
 * --indoors joins the other painted Rooms to it: the Cathedral, and Brambleford with the Tea House behind
 * its door, the Guild Hall, Thornbury's Store, Brambleford Green, The Hushwood, the Lakeside Cottage beyond it and Mirror Lake,
 * Valcrest Guild Headquarters, The Aurum Exchange, The Opal Palace, The Royal Archives, Azure Order Chapter House,
 * Croix Townhouse and Beneath Mirror Lake. Their other neighbours
 * are grid Rooms; each without a layout gets its doors back to them. All are open. A Room somebody laid out on
 * the grid stays as it is. It also puts the smaller Places of The Silver Fox inside their bigger ones, for the World Map,
 * with Beneath Mirror Lake hidden until the Chat has been there, and gives the Story its painted World Map.
 *
 * Where a Chat is comes from play, so this writes it into the database itself. It therefore runs only
 * against a local dev or test database, and only when --api answers from that same database.
 */
import { parseArgs } from 'node:util';
import pg from 'pg';

const PLACE = 'Valcrest';
const DEFAULT_KEY = 'valcrest-3';
/** The painted Rooms indoors, by the Place each is. */
const INDOORS = { 'The Cathedral of Saint Lumen': 'cathedral-1', 'Brambleford Tea House': 'brambleford-tea-house-1' };
const VILLAGE = 'Brambleford';
const VILLAGE_KEY = 'brambleford-3';
const COTTAGE = "Rin's Lakeside Cottage";
const COTTAGE_KEY = 'lakeside-cottage-2';
const WOOD = 'The Hushwood';
const WOOD_KEY = 'hushwood-2';
const LAKE = 'Mirror Lake';
const GREEN = 'Brambleford Green';
const HALL = 'Brambleford Guild Hall';
const STORE = "Thornbury's Store";
const HEADQUARTERS = 'Valcrest Guild Headquarters';
const EXCHANGE = 'The Aurum Exchange';
const PALACE = 'The Opal Palace';
const ARCHIVES = 'The Royal Archives';
const CHAPTER_HOUSE = 'Azure Order Chapter House';
const TOWNHOUSE = 'Croix Townhouse';
/** The World Map of The Silver Fox: the smaller Places, by the bigger one each lies inside. */
const INSIDE = {
    [PLACE]: ['The Opal Palace', 'The Royal Archives', 'The Cathedral of Saint Lumen', 'Valcrest Guild Headquarters', 'The Aurum Exchange', 'Azure Order Chapter House', 'Croix Townhouse'],
    [VILLAGE]: ['Brambleford Guild Hall', "Thornbury's Store", 'Brambleford Tea House', 'Brambleford Green'],
    'Mirror Lake': ['Beneath Mirror Lake'],
};
const HIDDEN = 'Beneath Mirror Lake';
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
    const byLake = values.indoors ? (await call('GET', `/painted-rooms/${COTTAGE_KEY}`)).doors.map((door) => door.place) : [];
    const inWood = values.indoors ? (await call('GET', `/painted-rooms/${WOOD_KEY}`)).doors.map((door) => door.place) : [];
    const outdoors = values.indoors ? [VILLAGE, COTTAGE, WOOD, LAKE, GREEN, HALL, STORE, HEADQUARTERS, EXCHANGE, PALACE, ARCHIVES, CHAPTER_HOUSE, TOWNHOUSE] : [];
    const onGrid = [...new Set([...around, ...byLake, ...inWood])].filter((name) => name !== PLACE && !inside.includes(name) && !outdoors.includes(name));
    for (const name of new Set([PLACE, ...painted.doors.map((door) => door.place), ...inside, ...around, ...outdoors, ...onGrid, ...(values.indoors ? Object.values(INSIDE).flat() : [])])) {
        if (!named(name)) ({ places } = await call('POST', `/stories/${storyId}/places`, { name }));
    }
    const square = `/stories/${storyId}/places/${named(PLACE).id}`;
    const key = values.key ?? (await call('GET', `${square}/room`)).paintedRoom ?? DEFAULT_KEY;
    await call('PUT', `${square}/painted-room`, { key });
    for (const name of inside) await call('PUT', `/stories/${storyId}/places/${named(name).id}/painted-room`, { key: INDOORS[name] });
    for (const [bigger, smaller] of values.indoors ? Object.entries(INSIDE) : []) {
        for (const name of smaller) await call('PATCH', `/stories/${storyId}/places/${named(name).id}`, { insideId: named(bigger).id, ...(name === HIDDEN ? { hiddenUntilVisited: true } : {}) });
    }
    if (values.indoors) await call('PUT', `/stories/${storyId}/places/world-map`, { key: 'silver-fox-1' });
    if (values.indoors) {
        const village = `/stories/${storyId}/places/${named(VILLAGE).id}`;
        const { room } = await call('GET', `${village}/room`);
        // What this script gave the village while it was a grid Room: no pieces, a door to the Tea House and one to Valcrest.
        const stopgap = room?.pieces.length === 0 && room.doors.map((door) => `${door.col},${door.row} ${door.toPlaceId}`).join() === `6,0 ${named('Brambleford Tea House').id},6,17 ${named(PLACE).id}`;
        if (stopgap) await call('PUT', `${village}/room`, { room: null });
        if (!room || stopgap) await call('PUT', `${village}/painted-room`, { key: VILLAGE_KEY });
        const cottage = `/stories/${storyId}/places/${named(COTTAGE).id}`;
        if (!(await call('GET', `${cottage}/room`)).room) await call('PUT', `${cottage}/painted-room`, { key: COTTAGE_KEY });
        const same = (one, other) => ['col', 'row', 'w', 'h', 'toPlaceId'].every((part) => one[part] === other[part]);
        const back = (name, i) => ({ col: 6, row: i === 0 ? 17 : 0, w: 2, h: 1, toPlaceId: named(name).id });
        const wood = `/stories/${storyId}/places/${named(WOOD).id}`;
        const { room: woodRoom } = await call('GET', `${wood}/room`);
        // What this script gave the wood while it was a grid Room: no pieces, a door to the village and later one to the Cottage.
        const woodStopgap = woodRoom?.pieces.length === 0 && woodRoom.doors.length > 0 && woodRoom.doors.every((door) => [VILLAGE, COTTAGE].some((name, i) => same(door, back(name, i))));
        if (woodStopgap) await call('PUT', `${wood}/room`, { room: null });
        if (!woodRoom || woodStopgap) await call('PUT', `${wood}/painted-room`, { key: WOOD_KEY });
        // The same for those that came last, with the doors each had on the grid.
        for (const [name, key, before] of [
            [LAKE, 'mirror-lake-2', [COTTAGE, WOOD]],
            [GREEN, 'brambleford-green-1', [VILLAGE]],
            [HALL, 'brambleford-guild-hall-5', [VILLAGE]],
            [STORE, 'thornburys-store-2', [VILLAGE]],
            [HEADQUARTERS, 'valcrest-guild-hq-3', [PLACE]],
            [EXCHANGE, 'aurum-exchange-1', [PLACE]],
            [PALACE, 'opal-palace-3', [PLACE]],
            [ARCHIVES, 'royal-archives-2', [PALACE]],
            [CHAPTER_HOUSE, 'azure-order-1', [PLACE]],
            [TOWNHOUSE, 'croix-townhouse-1', [PLACE]],
            [HIDDEN, 'mirror-lake-deep-1', [LAKE]],
        ]) {
            const place = `/stories/${storyId}/places/${named(name).id}`;
            const { room: laid } = await call('GET', `${place}/room`);
            const ours = laid?.pieces.length === 0 && laid.doors.length > 0 && laid.doors.every((door) => before.some((to, i) => same(door, back(to, i))));
            if (ours) await call('PUT', `${place}/room`, { room: null });
            if (!laid || ours) await call('PUT', `${place}/painted-room`, { key });
        }
        for (const name of onGrid) {
            const place = `/stories/${storyId}/places/${named(name).id}/room`;
            const now = await call('GET', place);
            // One door each to the painted Rooms that lead here: the first at the front, the second at the back.
            const doors = [[VILLAGE, around], [COTTAGE, byLake], [WOOD, inWood]].filter(([, leadsTo]) => leadsTo.includes(name)).map(([to], i) => back(to, i));
            // Fewer of the same doors and no pieces: what this script laid out before the next painted Room was there.
            const mine = now.room?.pieces.length === 0 && now.room.doors.length < doors.length && now.room.doors.length > 0 && now.room.doors.every((one) => doors.some((other) => same(one, other)));
            if (mine || (!now.room && !now.paintedRoom)) await call('PUT', place, { room: { pieces: [], doors } });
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
    const visited = new Set([PLACE, ...doors.map((door) => door.place), ...(values.indoors ? [...inside, ...outdoors, ...onGrid] : [])]);
    for (const name of visited) {
        await db.query('INSERT INTO "chat_visited_place" ("chat_id", "place_id") VALUES ($1, $2) ON CONFLICT DO NOTHING', [chatId, named(name).id]);
    }
    await db.query('UPDATE "chat" SET "time_of_day" = $2 WHERE "id" = $1', [chatId, values.time === 'none' ? null : values.time]);
    await db.query('COMMIT');

    const room = await call('GET', `/stories/${storyId}/chats/${chatId}/rooms/${named(PLACE).id}`);
    console.log(JSON.stringify(room, null, 2));
    const page = (name) => `${values.web}/stories/${storyId}/chats/${chatId}/map/room/${named(name).id}`;
    console.log(`\nStory ${storyId}, Chat ${chatId}: ${page(PLACE)}`);
    for (const name of values.indoors ? [...inside, ...outdoors, ...onGrid] : []) console.log(`${name}: ${page(name)}`);
    console.log(`Another light: node apps/api/scripts/local-valcrest.mjs --story ${storyId} --chat ${chatId} --time night`);
} finally {
    await db.end();
}
