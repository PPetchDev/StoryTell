// Restyles each Place's day picture into flat anime art on ModelScope Qwen-Image-2.1, then relights that anime day to evening and night.
// Usage: node anime.mjs <repo> [slug...]   Output: anime/<slug>-<light>.jpg. Skips files that exist.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [repo, ...only] = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'anime');
mkdirSync(out, { recursive: true });
const env = Object.fromEntries(
    readFileSync(path.join(repo, '.env'), 'utf8')
        .split(/\r?\n/)
        .map((line) => line.match(/^([A-Z_0-9]+)=(.*)$/))
        .filter(Boolean)
        .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, '')]),
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const places = JSON.parse(readFileSync(path.join(here, 'places.json'), 'utf8')).filter((p) => only.length === 0 || only.includes(p.slug));

async function modelscope(prompt, input) {
    const base = 'https://api-inference.modelscope.ai/v1';
    const auth = { Authorization: `Bearer ${env.MODELSCOPE_API_TOKEN}` };
    const response = await fetch(`${base}/images/generations`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json', 'X-ModelScope-Async-Mode': 'true' },
        body: JSON.stringify({ model: 'Qwen/Qwen-Image-2.1', prompt, image_url: [`data:image/jpeg;base64,${input.toString('base64')}`], size: '832x1248' }),
    });
    const text = await response.text();
    let taskId;
    try { taskId = JSON.parse(text).task_id; } catch { taskId = undefined; }
    if (!taskId) throw new Error(`${response.status} ${text.slice(0, 300)}`);
    for (let attempt = 0; attempt < 200; attempt++) {
        await sleep(3000);
        const task = await (await fetch(`${base}/tasks/${taskId}`, { headers: { ...auth, 'X-ModelScope-Task-Type': 'image_generation' } })).json().catch(() => ({}));
        if (task.task_status === 'SUCCEED') return Buffer.from(await (await fetch(task.output_images[0])).arrayBuffer());
        if (task.task_status === 'FAILED') throw new Error(`task failed ${JSON.stringify(task).slice(0, 300)}`);
    }
    throw new Error('timed out');
}

const STYLE = 'Redraw this picture as a 2D anime background art for a visual novel: crisp clean line art, flat cel-shaded colours with soft simple gradients, bright saturated anime palette, simplified painterly anime detail like an anime film background. Not photorealistic, not 3D, no realistic textures. Keep the same place, layout, objects and camera exactly. No people, no text, no watermark.';
const KEEP = 'Edit this picture. Keep the same place, layout, objects, camera and the same 2D anime cel-shaded art style exactly.';
const LIGHT = {
    evening: 'Change only the light and the sky, to warm evening light at dusk, the first lamps glowing.',
    night: 'Change only the light and the sky, to night, a dark sky, lit only by lamps, candles or moonlight.',
};
const UNDER = {
    night: 'Change only the light: even darker, the braziers burned low, only embers and the faint violet glow of the circle.',
};
const HELL = {
    evening: 'Change only the light: a deeper blood-red crimson sky with dark smoke, the fires glowing brighter orange. The sky stays red, never blue.',
    night: 'Change only the light: very dark, a near-black deep crimson sky, lit only by red-orange fires and gold glints. The sky stays dark red, never blue.',
};
const tail = ' No people, no text, no watermark.';

for (const place of places) {
    const day = path.join(out, `${place.slug}-day.jpg`);
    try {
        if (!existsSync(day)) {
            writeFileSync(day, await modelscope(STYLE, readFileSync(path.join(here, `${place.slug}-day.jpg`))));
            console.log(place.slug, 'day');
        }
        const input = readFileSync(day);
        for (const when of ['evening', 'night']) {
            const file = path.join(out, `${place.slug}-${when}.jpg`);
            if (existsSync(file)) continue;
            if (place.underground && when === 'evening') { writeFileSync(file, input); continue; }
            const light = place.slug === 'pandemonium' ? HELL : place.underground ? UNDER : LIGHT;
            writeFileSync(file, await modelscope(`${KEEP} ${light[when]}${tail}`, input));
            console.log(place.slug, when);
        }
    } catch (error) {
        console.log(place.slug, 'FAILED', error.message);
    }
}
