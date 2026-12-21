// Redraws a few relights with their own light wording. Usage: node fix.mjs <repo>
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const repo = process.argv[2];
const env = Object.fromEntries(readFileSync(path.join(repo, '.env'), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z_0-9]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, '')]));
async function cf(prompt, input) {
    const form = new FormData();
    form.append('prompt', prompt); form.append('width', '832'); form.append('height', '1248');
    form.append('input_image_0', new Blob([input], { type: 'image/jpeg' }), 'day.jpg');
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`, { method: 'POST', headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` }, body: form });
    const j = await r.json().catch(() => ({}));
    if (!j.success) throw new Error(`${r.status} ${JSON.stringify(j.errors ?? j).slice(0, 300)}`);
    return Buffer.from(j.result.image, 'base64');
}
const keep = 'Edit this picture. Keep the same place, layout, objects, camera and art style exactly.';
const jobs = [
    ['pandemonium', 'evening', `${keep} Change only the light: a deeper blood-red crimson sky with dark smoke, the fires glowing brighter orange. The sky stays red, never blue. No people, no text, no watermark.`],
    ['pandemonium', 'night', `${keep} Change only the light: very dark, a near-black deep crimson sky, the hall lit only by red-orange fires and gold glints. The sky stays dark red, never blue. No people, no text, no watermark.`],
    ['ballroom', 'night', `${keep} Change only the light: night, the windows dark blue, the hall lit warmly by the candles in the crystal chandeliers and wall sconces. Nothing burning on the stage, no moon inside the hall. No people, no text, no watermark.`],
];
for (const [slug, when, prompt] of jobs) {
    try { writeFileSync(`${slug}-${when}.jpg`, await cf(prompt, readFileSync(`${slug}-day.jpg`))); console.log(slug, when); }
    catch (e) { console.log(slug, when, 'FAILED', e.message); }
}
