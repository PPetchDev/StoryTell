// Draws each Place in day, then relights the day picture to evening and night, on Cloudflare flux-2-klein-4b (free).
// Usage: node draw.mjs <repo> [slug...]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [repo, ...only] = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries(
    readFileSync(path.join(repo, '.env'), 'utf8')
        .split(/\r?\n/)
        .map((line) => line.match(/^([A-Z_0-9]+)=(.*)$/))
        .filter(Boolean)
        .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, '')]),
);
const LIGHT = {
    day: 'clear daylight',
    evening: 'warm evening light at dusk, the first lamps glowing',
    night: 'night, a dark sky, lit only by firelight, lamps or moonlight',
};
const places = JSON.parse(readFileSync(path.join(here, 'places.json'), 'utf8')).filter((p) => only.length === 0 || only.includes(p.slug));

async function cloudflare(prompt, input) {
    const form = new FormData();
    form.append('prompt', prompt);
    form.append('width', '832');
    form.append('height', '1248');
    if (input) form.append('input_image_0', new Blob([input], { type: 'image/jpeg' }), 'day.jpg');
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
        body: form,
    });
    const json = await response.json().catch(() => ({}));
    if (!json.success) throw new Error(`${response.status} ${JSON.stringify(json.errors ?? json).slice(0, 300)}`);
    return Buffer.from(json.result.image, 'base64');
}

const UNDER = {
    day: 'dim light from a few small braziers only, deep shadows',
    evening: 'dim light from a few small braziers only, deep shadows',
    night: 'even darker: the braziers burned low, only embers and the faint violet glow of the stones',
};
const tag = process.env.TAG ? `-${process.env.TAG}` : '';
for (const place of places) {
    const light = place.underground ? UNDER : LIGHT;
    const day = path.join(here, `${place.slug}${tag}-day.jpg`);
    try {
        if (!existsSync(day)) {
            const prompt = [
                `A background painting for a visual novel: ${place.name}: ${place.looks}, in ${light.day}.`,
                'An empty scene with no people and no characters in it, seen at eye level as if standing there. Detailed, painterly, soft depth, European high-fantasy. No text, no watermark.',
            ].join('\n');
            writeFileSync(day, await cloudflare(prompt));
            console.log(place.slug, 'day');
        }
        const input = readFileSync(day);
        for (const when of ['evening', 'night']) {
            const file = path.join(here, `${place.slug}${tag}-${when}.jpg`);
            if (existsSync(file)) continue;
            if (place.underground && when === 'evening') {
                writeFileSync(file, input);
                continue;
            }
            const what = place.underground ? 'the light' : 'the light and the sky';
            const prompt = `Edit this picture. Keep the same place, layout, objects, camera and art style exactly. Change only ${what}, to ${light[when]}. No people, no text, no watermark.`;
            writeFileSync(file, await cloudflare(prompt, input));
            console.log(place.slug, tag, when);
        }
    } catch (error) {
        console.log(place.slug, 'FAILED', error.message);
    }
}
